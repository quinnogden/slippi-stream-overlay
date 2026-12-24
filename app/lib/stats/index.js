/**
 * The side panel's player stats: each player's card, their head-to-head, and
 * the loaded event's finished sets. See docs/BRIDGE-API.md (`player_stats`) for
 * what the layout receives, and queries.js / set-history.js for how start.gg's
 * size ceiling and partial histories are handled.
 *
 * Driven by the scoreboard store: a change to the pair on the scoreboard (or to
 * the loaded event) is acted on at once. Loading a set is one store command, so
 * there is no half-loaded pair to wait out.
 *
 * The loaded event's finished sets come from the event service's own reads
 * (every set of every phase group, refreshed on a timer and after a report),
 * so they cost no request of their own and need no token. Players in a
 * singles event's next playable sets are pre-fetched while idle (the event
 * service lists them), so a first-timer's history is usually saved before
 * their set is on air.
 *
 * Singles only: a doubles set (or a crew battle) on the scoreboard has no
 * pair, so no cards, head-to-head or luckystats request — the finished sets,
 * which name teams, are all a doubles event gets.
 *
 * Each pair's Lucky Ranks, classes, regions and win probability come from
 * luckystats.gg (luckystats.js), asked by the start.gg user ids the player-card
 * request already returns. Its own request, so it doesn't wait for the
 * histories. Its head-to-head is never used — start.gg's is the one shown; see
 * normalize.luckyFromResponse.
 *
 * One of these per setup (lib/setups/), each with the pair on its own
 * scoreboard, sharing the saved histories and the LuckyStats client. Only the
 * one on stream looks its pair up (setShown): for a Wii in the background
 * nothing is asked of start.gg or luckystats. Main's alone pre-fetches: it's
 * the same event for all of them.
 *
 * Emits `player_stats` on every change and to each new connection. Without a
 * start.gg token `enabled` is false: no player cards or head-to-head, but the
 * finished sets still come through.
 *
 * Nothing here can end the app or show half a card: an answer of a shape the
 * code didn't expect (a throw in normalize.js, say) puts whatever of the pair
 * wasn't loaded yet in `error` — the side panel draws nothing for that — and
 * the pair is tried again like any failed read. A rejection nobody hears ends
 * a Node process, so every async path here ends in a catch.
 */

const path = require("path");
const { SetHistoryStore } = require("./set-history");
const { setDetailsQuery, playerCardsQuery } = require("./queries");
const { LuckyStatsClient } = require("./luckystats");
const N = require("./normalize");

const COMPLETED_SHOWN  = 12;
const HISTORY_FRESH_MS = 120000; // a pair reloaded within this skips the top-up
const RETRY_MS         = 60000;
const REPORT_DELAY_MS  = 4000;   // start.gg takes a moment to reflect a report
const H2H_PILLS        = 7;      // the head-to-head card lists this many (side-panel.js H2H_SHOWN)
const PREWARM_SETS     = 3;      // how many playable sets' players to pre-fetch

/**
 * @param {object} ctx — { config, store, event, startgg, io } (event: lib/event/event-service.js)
 * @param {{ cacheDir?: string|null, history?: SetHistoryStore, prewarm?: boolean, shown?: boolean, lucky?: LuckyStatsClient|null, log?: Function, retryMs?: number }} [opts]
 *   history: the saved histories, shared; without it, its own in cacheDir.
 *   prewarm: false, no pre-fetching.
 *   shown: whether its setup is on stream to begin with (setShown).
 *   Default: a client with config.LUCKYSTATS_KEY. Null, or one with no key: no luckystats data.
 *   retryMs: how long after a failed read the pair is loaded again (RETRY_MS).
 */
function createPlayerStats(ctx, opts = {}) {
  const { store: scoreboard, event: eventService, startgg, io } = ctx;
  const log = opts.log ?? ((m) => console.log(`[stats] ${m}`));
  const retryMs = opts.retryMs ?? RETRY_MS;
  const cacheDir = opts.cacheDir === undefined
    ? path.join(__dirname, "..", "..", "stats-cache")
    : opts.cacheDir;
  const store = opts.history ?? new SetHistoryStore(startgg, cacheDir, { log });
  const client = opts.lucky === undefined ? new LuckyStatsClient({ apiKey: ctx.config?.LUCKYSTATS_KEY }) : opts.lucky;
  // Read per pair: a key saved in the dock's Settings applies from the next one.
  const luckyNow = () => (client?.enabled ? client : null);

  let snap = {
    enabled: startgg.enabled,
    event: null,
    players: {},
    h2h: null,
    lucky: null,
    completedSets: { state: "none", sets: [] },
    updatedAt: Date.now(),
  };

  // The pair the scoreboard shows, and what has been done about it.
  let loadedKey = null;
  let forceSync = false;
  let shown = opts.shown !== false;
  let gen = 0;          // bumps on every pair load; stale async work checks it
  let busy = false;     // a pair load is running — prewarm waits
  let retryTimer = null;

  let eventSlug = null;
  let queued = [];      // player ids waiting to be pre-fetched

  const details = new Map(); // set id → detail node; finished sets don't change
  const userIds = new Map(); // player id → start.gg user id ("" = no account); never changes
  // The pair's whole head-to-head, every set (the snapshot carries the newest few):
  // the stats popup reads it without the set on the scoreboard.
  let pairSets = null;
  const listeners = new Set();

  function emit() {
    snap.updatedAt = Date.now();
    io.emit("player_stats", snap);
    for (const fn of listeners) {
      try { fn(); } catch (err) { log(`a stats listener failed: ${err?.stack ?? err}`); }
    }
  }

  const START_GG_ID = /^[1-9]\d*$/;

  /**
   * What the scoreboard shows: the singles pair (if any) and the loaded event.
   * A crew battle has no pair to look up: its side panel shows the rosters.
   * Nor has a setup that isn't on stream.
   */
  function readTarget() {
    const sb = scoreboard.scoreboard();
    const players = !shown || sb.isDoubles || sb.crew
      ? []
      : sb.sides.map((side) => side.players[0])
        .filter((p) => START_GG_ID.test(String(p?.playerId ?? "")))
        .map((p) => ({ playerId: String(p.playerId), name: p.tag }));
    return { players, slug: scoreboard.tournament().eventSlug || null };
  }

  // Sorted, so switching sides isn't a new pair.
  const pairKey = (t) => t.players.map((p) => p.playerId).sort().join("|");

  function evaluate() {
    const t = readTarget();

    eventSlug = t.slug;

    const key = pairKey(t);
    if (key === loadedKey) return;
    loadedKey = key;
    loadPair(t);
  }

  // ── The loaded pair ────────────────────────────────────────────────────────

  async function loadPair(t) {
    const my = ++gen;
    clearTimeout(retryTimer);
    const force = forceSync;
    forceSync = false;
    busy = true;

    const pids = t.players.map((p) => p.playerId);
    const samePair = snap.h2h && pids.length === 2 && pids.every((p) => snap.h2h.players.includes(p));

    // A new pair hides its panels until they're right. A refresh of the same
    // pair (after a report) keeps showing the old numbers until the new land.
    if (!samePair) {
      snap.players = Object.fromEntries(t.players.map((p) => [p.playerId, {
        playerId: p.playerId, name: p.name, state: "loading", history: [], run: [],
      }]));
      snap.h2h = pids.length === 2 ? { players: pids, state: "loading", wins: {}, total: 0, recent: [] } : null;
      snap.lucky = luckyNow() && pids.length > 0 ? { players: pids, state: "loading", ratings: {}, matchup: null } : null;
      emit();
    }

    let ok = true;
    try {
      if (pids.length > 0) ok = await loadCards(my, t);
      // Its own request — a first-time head-to-head can take a minute.
      const ratings = loadLucky(my, t);
      if (pids.length === 2) ok = (await loadH2h(my, t, force)) && ok;
      await ratings;
    } catch (err) {
      ok = false;
      if (my === gen) failPair(t, err);
    } finally {
      if (my === gen) busy = false;
    }
    if (my !== gen) return;
    // Either part failing is retried by forgetting the pair was loaded and
    // looking again. The head-to-head is then mostly saved, so a retry for the
    // cards alone costs little.
    if (!ok) {
      log(`retrying the pair in ${retryMs / 1000}s`);
      retryTimer = setTimeout(() => { if (my === gen) { loadedKey = null; evaluate(); } }, retryMs);
    }
    prewarm();
  }

  /**
   * Whatever of the pair wasn't loaded yet goes to `error` (no card, no
   * head-to-head on the side panel); what was keeps showing.
   */
  function failPair(t, err) {
    const error = err?.message ?? String(err);
    log(`the pair's stats failed: ${err?.stack ?? err}`);
    for (const p of t.players) {
      if (snap.players[p.playerId]?.state === "done") continue;
      snap.players[p.playerId] = { playerId: p.playerId, name: p.name, state: "error", error, history: [], run: [] };
    }
    if (snap.h2h && snap.h2h.state !== "done") snap.h2h = { ...snap.h2h, state: "error", error, wins: {}, total: 0, recent: [] };
    emit();
  }

  /** @returns {Promise<boolean>} false when start.gg didn't answer (a stale load says true: nothing to retry) */
  async function loadCards(my, t) {
    const pids = t.players.map((p) => p.playerId);
    const res = await startgg.backgroundQuery(playerCardsQuery(pids, eventSlug));
    if (my !== gen) return true;

    if (!res.ok) {
      log(`player cards failed: ${res.error}`);
      for (const p of t.players) {
        snap.players[p.playerId] = { ...(snap.players[p.playerId] ?? { history: [], run: [] }),
          playerId: p.playerId, name: p.name, state: "error", error: res.error };
      }
      emit();
      return false;
    }

    const ev = res.data?.ev;
    // A run only means something in a singles event; the scoreboard can hold a
    // singles pair while the loaded event is doubles.
    const runNodes = ev && ev.type === 1 ? ev.sets?.nodes ?? [] : [];
    t.players.forEach((p, i) => {
      const node = res.data?.[`p${i}`];
      if (node) userIds.set(p.playerId, node.user?.id ? String(node.user.id) : "");
      snap.players[p.playerId] = {
        playerId: p.playerId,
        name: p.name,
        state: "done",
        history: N.historyFromStandings(res.data?.[`p${i}`]?.recentStandings, ev?.id),
        run: N.runFromEventSets(runNodes, p.playerId),
      };
    });
    emit();
    return true;
  }

  /** @returns {Promise<boolean>} false when a history couldn't be read (a stale load says true) */
  async function loadH2h(my, t, force) {
    const [a, b] = t.players;
    const label = `${a.name || a.playerId} vs ${b.name || b.playerId}`;
    const maxAgeMs = force ? 0 : HISTORY_FRESH_MS;

    if (!store.has(a.playerId) || !store.has(b.playerId)) {
      log(`H2H ${label}: fetching start.gg history (first time for at least one player — can take a minute)`);
    }
    // Sequential: they share one rate budget, and the first answer is useless alone.
    const ra = await store.sync(a.playerId, { maxAgeMs });
    const rb = ra.ok ? await store.sync(b.playerId, { maxAgeMs }) : ra;
    if (my !== gen) return true;

    if (!ra.ok || !rb.ok) {
      const error = (ra.ok ? rb : ra).error;
      log(`H2H ${label} failed: ${error}`);
      snap.h2h = { players: [a.playerId, b.playerId], state: "error", error, wins: {}, total: 0, recent: [] };
      emit();
      return false;
    }

    const h2h = N.headToHead(ra.sets, rb.sets, a.playerId, b.playerId);
    const recent = await pillsFor(h2h.sets.slice(0, H2H_PILLS));
    if (my !== gen) return true;

    const r = N.rivalry(h2h.sets, a.playerId, b.playerId);
    pairSets = { players: [a.playerId, b.playerId], sets: h2h.sets };
    snap.h2h = {
      players: [a.playerId, b.playerId],
      state: "done",
      wins: h2h.wins,
      total: h2h.sets.length,
      recent,
      rivalry: { streak: r.streak, longest: r.longest, events: r.events, firstAt: r.firstAt, lastAt: r.lastAt },
    };
    log(`H2H ${label}: ${h2h.wins[a.playerId]}-${h2h.wins[b.playerId]} over ${h2h.sets.length} set(s)`);
    emit();
    return true;
  }

  /** Lucky Ranks, classes, regions and the win probability, from luckystats.gg. Never rejects. */
  async function loadLucky(my, t) {
    try {
      await readLucky(my, t);
    } catch (err) {
      if (my !== gen) return;
      log(`luckystats failed: ${err?.stack ?? err}`);
      // A refresh of the same pair keeps what it had.
      if (snap.lucky?.state === "done") return;
      snap.lucky = { players: t.players.map((p) => p.playerId), state: "error", error: err?.message ?? String(err), ratings: {}, matchup: null };
      emit();
    }
  }

  async function readLucky(my, t) {
    const pids = t.players.map((p) => p.playerId);
    const lucky = luckyNow();
    if (!lucky || pids.length === 0) return;
    const asked = pids.filter((pid) => userIds.get(pid));
    const userToPlayer = Object.fromEntries(asked.map((pid) => [userIds.get(pid), pid]));
    const set = (state, extra = {}) => {
      snap.lucky = { players: pids, state, ratings: {}, matchup: null, ...extra };
      emit();
    };
    if (asked.length === 0) return set("none"); // no start.gg account, or the cards failed

    const res = await lucky.players(asked.map((pid) => userIds.get(pid)));
    if (my !== gen) return;
    if (!res.ok) {
      log(`luckystats failed: ${res.error}`);
      // A refresh of the same pair keeps what it had.
      if (snap.lucky?.state !== "done") set("error", { error: res.error });
      return;
    }

    const { ratings, matchup } = N.luckyFromResponse(res.data, userToPlayer);
    // Their images, saved locally (once) for the sources to load.
    await Promise.all(Object.values(ratings).map(async (r) => {
      [r.badge, r.regionIcon] = await Promise.all([
        r.classKey ? lucky.badge(r.classKey, r.classSvg) : null,
        r.regionImage ? lucky.regionArt(r.regionImage) : null,
      ]);
      delete r.classSvg;
      delete r.regionImage;
    }));
    if (my !== gen) return;

    const name = (pid) => t.players.find((p) => p.playerId === pid)?.name || pid;
    const line = pids.map((pid) => `${name(pid)} ${ratings[pid]?.rank ? "#" + ratings[pid].rank : ratings[pid] ? "unranked" : "unknown"}`);
    if (matchup) line.push(pids.map((pid) => `${Math.round(matchup.winProbability[pid] * 100)}%`).join(" / "));
    log(`luckystats: ${line.join(" · ")}`);
    set("done", { ratings, matchup });
  }

  /** Round, scores and tournament for the few sets the panel draws. */
  async function pillsFor(sets) {
    const missing = sets.filter((s) => !details.has(s.id)).map((s) => s.id);
    if (missing.length) {
      const res = await startgg.backgroundQuery(setDetailsQuery(missing));
      if (res.ok) missing.forEach((id, i) => { if (res.data?.[`s${i}`]) details.set(id, res.data[`s${i}`]); });
      else log(`set details failed (${res.error}) — pills show without rounds/scores`);
    }
    return sets.map((s) => N.h2hPill(details.get(s.id), s));
  }

  // ── The loaded event ───────────────────────────────────────────────────────

  /** The event service read (or lost) the event: its finished sets, and who's next. */
  function onEvent() {
    try {
      readEvent();
    } catch (err) {
      log(`the event's finished sets failed: ${err?.stack ?? err}`);
      // Unsure which event's they'd be: none, rather than a list that may be stale.
      if (snap.completedSets.state === "error") return;
      snap.completedSets = { state: "error", sets: [] };
      emit();
    }
  }

  function readEvent() {
    const info = eventService?.eventInfo() ?? null;
    const status = eventService?.status().state;
    const next = {
      event: info && { id: info.id, slug: info.slug, name: info.name, singles: info.singles },
      completedSets: !info ? { state: "none", sets: [] }
        : status === "error" && snap.completedSets.state !== "done" ? { state: "error", sets: [] }
        : { state: "done", sets: N.completedFromEventSets(eventService.rawSets()).slice(0, COMPLETED_SHOWN) },
    };
    if (JSON.stringify(next) !== JSON.stringify({ event: snap.event, completedSets: snap.completedSets })) {
      Object.assign(snap, next);
      emit();
    }
    if (startgg.enabled && opts.prewarm !== false) queuePlayable();
  }

  /**
   * The players in the next playable sets, from the event service. A singles
   * event's only: the histories are for a singles head-to-head, and a doubles
   * event's players would spend start.gg's budget on cards never drawn.
   */
  function queuePlayable() {
    queued = snap.event?.singles ? eventService?.playablePlayerIds(PREWARM_SETS) ?? [] : [];
    prewarm();
  }

  /**
   * Crawl upcoming players' histories while nothing else needs the budget, so
   * a first-timer's head-to-head is ready before their set goes on air. One
   * player at a time, and only players with no saved history at all.
   */
  let prewarming = false;
  async function prewarm() {
    if (prewarming) return;
    prewarming = true;
    try {
      while (!busy && queued.length) {
        const pid = queued.shift();
        if (store.has(pid)) continue;
        await store.sync(pid);
      }
    } catch (err) {
      log(`pre-fetching stopped: ${err?.stack ?? err}`);
    } finally {
      prewarming = false;
    }
  }

  // ── Public ─────────────────────────────────────────────────────────────────

  const onStoreChange = ({ keys }) => {
    if (keys.includes("scoreboard") || keys.includes("tournament")) evaluate();
  };

  let following = false;
  function follow() {
    if (following || !startgg.enabled) return; // the snapshot already says enabled: false
    following = true;
    scoreboard.on("change", onStoreChange);
  }

  return {
    start() {
      eventService?.on("change", onEvent);
      onEvent();
      follow();
      if (following) evaluate();
    },

    /** Its setup came on stream, or left it. */
    setShown(on) {
      if (shown === on) return;
      shown = on;
      if (following) evaluate();
    },

    /**
     * A start.gg token or LuckyStats key saved in the dock's Settings (or a login):
     * the pair on the scoreboard is read again with it.
     * @param {{ luckyKey?: string }} [change] — the ratings key, when it changed
     */
    credentialsChanged(change = {}) {
      if (change.luckyKey !== undefined) client?.setKey?.(change.luckyKey);
      snap = { ...snap, enabled: startgg.enabled };
      follow();
      loadedKey = null;
      if (following) evaluate();
      else emit();
    },

    stop() {
      scoreboard.off("change", onStoreChange);
      following = false;
      gen++; // a load still out is for nobody
      eventService?.off("change", onEvent);
      clearTimeout(retryTimer);
    },

    /** The current snapshot, for a new socket and GET /api/player-stats. */
    snapshot: () => snap,

    /** The loaded pair's whole head-to-head — { players, sets } (headToHead's, newest first) — or null. */
    pairHistory: () => pairSets,

    /** `fn()` after every change to the snapshot (the stats popup's rivalry and ratings). */
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    /**
     * A set was reported: the pair's run and their head-to-head just changed.
     * Reload after start.gg has caught up. (The event's finished sets follow
     * the event service's own re-read.)
     */
    onSetReported() {
      if (!startgg.enabled || !shown) return;
      setTimeout(() => {
        forceSync = true;
        loadedKey = null;
        evaluate();
      }, REPORT_DELAY_MS);
    },
  };
}

module.exports = { createPlayerStats };
