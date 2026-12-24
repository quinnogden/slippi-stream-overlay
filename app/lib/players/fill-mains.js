/**
 * fill-mains.js — the Player list's Fill in characters: a character for
 * everyone who has none, from LuckyStats.
 *
 * A player's sets open on their main, and game 1's ports are matched against
 * it, so a name with no character is a guess at every set. LuckyStats knows
 * what most start.gg players main, by start.gg *user* id, which the player
 * list doesn't hold. So:
 *
 *   1. everyone on the list with no character (learned or set by hand), and
 *      the loaded event's entrants who aren't on the list yet (they're added,
 *      as their first set load would);
 *   2. each one's start.gg player: the id saved with them, or their exact tag
 *      (any case) among the entrants of the loaded event's tournament and its
 *      owner's last PAST tournaments. A tag two people share is never used —
 *      the wrong Sam's character is worse than none — and neither is one whose
 *      player is already on the list under another name;
 *   3. LuckyStats' main for each, ASK at a time, every answer placed by the
 *      user id it came back with, never by its position;
 *   4. saved as a listed character (PlayerDb.addCharacter), not a pin, so the
 *      first set Slippi learns from comes before it.
 *
 * Nobody who has a character is touched: checked when they're picked and again
 * as it's saved, since a set can be learned while this runs.
 *
 * start.gg is only read, through the stats' budget, so a report is never held
 * up. The dock follows it on `players_fill`; pressing it again is safe.
 */

const { characterByName } = require("../char_map");
const { PAST_TOURNAMENTS_QUERY, TOURNAMENT_OWNER_QUERY, ENTRANTS_QUERY, playerUsersQuery } = require("../event/queries");

const PAST = 20;            // how many of the owner's past tournaments are searched for tags
const ENTRANTS_PAGE = 60;   // per event; a singles entrant is 4 objects, a doubles one 7
const USERS_PAGE = 100;     // players per start.gg read: 2 objects each
const ASK = 10;             // players per LuckyStats request

const fold = (tag) => String(tag ?? "").trim().toLowerCase();
const bareSlug = (slug) => String(slug ?? "").replace(/^tournament\//, "");
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

/**
 * @param {{ playerDb: import("./player-db").PlayerDb,
 *           event: { players: () => Array<object> },
 *           store: { tournament: () => { slug: string } },
 *           startgg: { backgroundQuery: Function },
 *           lucky: import("../stats/luckystats").LuckyStatsClient,
 *           emit: (event: string, payload: object) => void, log?: Function }} deps
 */
function createFillMains({ playerDb, event, store, startgg, lucky, emit, log = (m) => console.log(`[players] ${m}`) }) {
  // { running, step, result, at }: result is the last run's (finish()).
  let state = { running: false, step: "", result: null, at: null };

  function publish(patch) {
    state = { ...state, ...patch };
    emit("players_fill", state);
  }

  const bare = (rec) => !playerDb.preferredMain(rec);

  /** Read start.gg, or throw: finish() says why, with whatever was already saved kept. */
  async function read(query, variables) {
    const res = await startgg.backgroundQuery(query, variables, { fallback: true });
    if (res.ok) return res.data;
    const err = new Error(res.error || "start.gg didn't answer");
    err.complexity = !!res.complexity;
    throw err;
  }

  /** Every Melee entrant of a tournament, into `people`: playerId → { userId, tags }. */
  async function readEntrants(slug, people) {
    let perPage = ENTRANTS_PAGE;
    for (let page = 1, pages = 1; page <= pages; page++) {
      let data;
      try {
        data = await read(ENTRANTS_QUERY, { slug, page, perPage });
      } catch (err) {
        if (!err.complexity || perPage <= 7) throw err;
        perPage = Math.floor(perPage / 2); // pages are cut differently now: from the start
        page = 0;
        pages = 1;
        continue;
      }
      for (const ev of data?.tournament?.events ?? []) {
        pages = Math.max(pages, ev.entrants?.pageInfo?.totalPages ?? 1);
        for (const ent of ev.entrants?.nodes ?? []) {
          for (const p of ent.participants ?? []) {
            if (p.player?.id == null) continue;
            const id = String(p.player.id);
            const who = people.get(id) ?? { userId: null, tags: new Set() };
            who.userId = p.player.user?.id != null ? String(p.player.user.id) : who.userId;
            for (const t of [p.gamerTag, p.player.gamerTag]) if (fold(t)) who.tags.add(fold(t));
            people.set(id, who);
          }
        }
      }
    }
  }

  /** Everyone entered in the loaded tournament and its owner's last PAST ones. */
  async function readPeople() {
    const people = new Map();
    const current = bareSlug(store.tournament()?.slug);
    if (!current) return people;
    publish({ step: "Reading past events" });
    const owner = (await read(TOURNAMENT_OWNER_QUERY, { slug: current }))?.tournament?.owner?.id;
    const past = owner == null ? [] : (await read(PAST_TOURNAMENTS_QUERY, { ownerId: String(owner), perPage: PAST + 1 }))?.tournaments?.nodes ?? [];
    const slugs = [current, ...past.map((t) => bareSlug(t.slug)).filter((s) => s && s !== current).slice(0, PAST)];
    for (const [i, slug] of slugs.entries()) {
      publish({ step: `Reading past events (${i + 1} of ${slugs.length})` });
      try {
        await readEntrants(slug, people);
      } catch (err) {
        log(`Fill in characters: couldn't read ${slug} (${err.message})`); // the others still help
      }
    }
    return people;
  }

  async function run() {
    const result = { ok: true, asked: 0, filled: [], noMain: [], notFound: [], shared: [], unknown: [], error: null };
    try {
      for (const p of event.players()) {
        if (!playerDb.find(p)) playerDb.upsert({ playerId: p.playerId, tag: p.tag, prefix: p.prefix });
      }
      const todo = playerDb.byTag().filter(bare);
      result.asked = todo.length;
      const everyone = playerDb.byTag();
      const idOwner = new Map(everyone.filter((r) => r.startggPlayerId).map((r) => [String(r.startggPlayerId), r]));
      const sameTag = new Map();
      for (const r of everyone) sameTag.set(fold(r.gamerTag), (sameTag.get(fold(r.gamerTag)) ?? 0) + 1);

      const people = todo.some((r) => !r.startggPlayerId) ? await readPeople() : new Map();
      const byTag = new Map();
      for (const [id, who] of people) for (const t of who.tags) byTag.set(t, [...(byTag.get(t) ?? []), id]);

      const found = []; // { rec, playerId }
      for (const rec of todo) {
        if (rec.startggPlayerId) { found.push({ rec, playerId: String(rec.startggPlayerId) }); continue; }
        const ids = byTag.get(fold(rec.gamerTag)) ?? [];
        if (!ids.length) result.notFound.push(rec.gamerTag);
        else if (ids.length > 1 || sameTag.get(fold(rec.gamerTag)) > 1 || idOwner.has(ids[0])) result.shared.push(rec.gamerTag);
        else found.push({ rec, playerId: ids[0] });
      }

      // The ones found by a saved id alone haven't been read yet.
      const unread = found.filter((f) => !people.has(f.playerId) && /^[1-9]\d*$/.test(f.playerId));
      for (const part of chunks(unread, USERS_PAGE)) {
        publish({ step: "Finding start.gg accounts" });
        const data = await read(playerUsersQuery(part.map((f) => f.playerId)), {});
        part.forEach((f, i) => {
          const user = data?.[`p${i}`]?.user?.id;
          people.set(f.playerId, { userId: user != null ? String(user) : null, tags: new Set() });
        });
      }

      const withUser = [];
      for (const f of found) {
        const userId = people.get(f.playerId)?.userId ?? null;
        if (userId) withUser.push({ ...f, userId });
        else result.noMain.push(f.rec.gamerTag); // no start.gg account, so nothing on LuckyStats
      }

      let asked = 0;
      for (const part of chunks(withUser, ASK)) {
        publish({ step: `Asking LuckyStats (${asked + part.length} of ${withUser.length})` });
        const res = await lucky.players(part.map((f) => f.userId));
        if (!res.ok) throw new Error(`LuckyStats: ${res.error}`);
        const mains = new Map(res.data.players.map((p) => [String(p?.startggUserId), p?.characterName]));
        for (const f of part) fill(f, mains.get(f.userId), result);
        asked += part.length;
      }
    } catch (err) {
      result.ok = false;
      result.error = err?.message ?? String(err);
    }
    finish(result);
  }

  /** One player's answer, saved unless they've got a character since. */
  function fill({ rec, playerId }, name, result) {
    if (!name) return result.noMain.push(rec.gamerTag);
    const ch = characterByName(name);
    if (!ch) {
      log(`Fill in characters: LuckyStats has ${rec.gamerTag} on "${name}", which isn't a character here`);
      return result.unknown.push(rec.gamerTag);
    }
    if (!bare(rec)) return undefined;
    playerDb.upsert({ playerId, tag: rec.gamerTag, prefix: rec.prefix });
    playerDb.addCharacter(rec, { name: ch.name, skin: 0 });
    return result.filled.push({ tag: rec.gamerTag, codename: ch.codename, name: ch.name });
  }

  function finish(result) {
    const names = result.filled.map((f) => `${f.tag} → ${f.name}`).join("; ");
    log(`Fill in characters: ${result.filled.length} of ${result.asked} filled${names ? ` (${names})` : ""}`
      + `${result.error ? ` — stopped: ${result.error}` : ""}`);
    publish({ running: false, step: "", result, at: Date.now() });
  }

  return {
    /** @returns {{ ok: boolean, error?: string }} at once; `players_fill` says how it goes */
    start() {
      if (state.running) return { ok: false, error: "It's already running" };
      if (!lucky.enabled) return { ok: false, error: "It needs the LuckyStats ratings key (Accounts and folders)" };
      publish({ running: true, step: "Starting", result: null });
      run();
      return { ok: true };
    },
    snapshot: () => state,
  };
}

module.exports = { createFillMains };
