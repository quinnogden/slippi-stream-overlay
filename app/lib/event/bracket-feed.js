/**
 * bracket-feed.js — what the bracket overlay draws, published into the store's
 * `bracket` section.
 *
 * One phase group of the loaded event at a time: the one the operator picked
 * (`view.bracketPhaseGroupId`), else the one the set on the scoreboard is in,
 * else the furthest phase that is running. All five views are precomputed
 * here (bracket-model.selectView), so switching views in the dock is a
 * `view` patch the overlay answers from what it already has.
 *
 * The overlay lays the bracket out itself — positions depend on measured card
 * sizes and the fit scale — so this sends the graph, not coordinates.
 *
 * The pages each view is shown on are cut here too (overlays/bracket/layout.js
 * `paginate`, pure), so the dock's page strip and every source agree on them.
 *
 * **Up Next** (`upNext`) is every set being played or ready to play, across
 * every phase group (all the pools at once), from the event service's picker
 * list: the set on the scoreboard first, then the live ones, then the ready
 * ones in the picker's order.
 *
 * Two things are filled in that start.gg doesn't have:
 *   - **A character per singles entrant.** The live one for the two players on
 *     the scoreboard (what Slippi last saw), the player DB's main for everyone
 *     else.
 *   - **The live score of the set on the scoreboard,** while start.gg still
 *     has it unfinished — the bracket shouldn't read 0-0 on a set that is 2-1
 *     on the scoreboard.
 *
 * Every setup's scoreboard counts for both (lib/setups/): a set being played on
 * another Wii has its score and characters here too. The one **on air** is
 * "the set on the scoreboard" above, and leads where they differ.
 */

const { selectView, VIEWS } = require("./bracket-model");
const { characterByName } = require("../char_map");
const Layout = require("../../../overlays/bracket/layout");
const { setupsOf } = require("../setups/setups");

/** Every view the bracket overlay can show: the bracket's five, and Up Next. */
const BRACKET_VIEWS = [...VIEWS, "upnext"];

const ACTIVE = 2;
const COMPLETED = 3;

/**
 * @param {{ event: import("./event-service").EventService,
 *           store: import("../scoreboard/store").ScoreboardStore,
 *           setups?: import("../setups/setups").Setups,
 *           playerDb?: import("../players/player-db").PlayerDb | null }} deps
 */
function createBracketFeed({ event, store, setups: given, playerDb = null }) {
  const setups = setupsOf({ setups: given, store });
  let lastKey = null;

  /** Every setup's scoreboard, the one on air first. */
  function boards() {
    const air = setups.onAir;
    return [air, ...setups.all().filter((s) => s !== air)].map((s) => s.store.scoreboard());
  }

  function publish() {
    const groups = event.groups().filter((g) => g.graph);
    const info = event.eventInfo();
    if (!info || groups.length === 0) {
      lastKey = null;
      store.setBracket(null);
      return;
    }
    const view = store.view();
    const shown = boards();
    const group = pickGroup(groups, view.bracketPhaseGroupId, shown[0].phaseGroupId);
    const live = liveOf(shown);
    const feed = buildFeed(group, groups, info, live, playerDb);
    Object.assign(feed, upNextOf(event, live, playerDb));
    feed.pages = pagesOf(feed);
    store.setBracket(feed);
  }

  // Cutting a view into pages depends on its sets and which have anybody in
  // them, not on scores, so a score bump reuses the last answer.
  const pageCache = new Map();
  function pagesOf(feed) {
    const pages = {};
    for (const v of VIEWS) {
      const view = feed.views[v];
      const known = view.setIds.map((id) => {
        const s = feed.sets[id];
        return s.state !== "pending" || s.slots.some((x) => x.entrantId) ? 1 : 0;
      }).join("");
      const key = `${feed.phaseGroupId}:${v}:${view.setIds.join(",")}:${known}`;
      if (!pageCache.has(key)) {
        if (pageCache.size > 64) pageCache.clear();
        pageCache.set(key, Layout.paginate(feed, v).map(({ key, label, short, setIds, wrap }) => ({ key, label, short, setIds, wrap })));
      }
      pages[v] = pageCache.get(key);
    }
    pages.upnext = Layout.paginateList(feed.upNext).map(({ key, label, short, setIds, wrap }) => ({ key, label, short, setIds, wrap }));
    return pages;
  }

  // A score bump or a character change can change a card; anything else on the
  // scoreboard (an override, a pronoun) can't, so it isn't worth a rebuild.
  function scoreboardKey() {
    return JSON.stringify([store.view(), ...boards().map((sb) => [sb.setId, sb.phaseGroupId,
      sb.sides.map((s) => [s.entrantId, s.score, s.players.map((p) => p.character)])])]);
  }

  const onStore = (_setup, { keys }) => {
    if (keys.includes("scoreboard") || keys.includes("view")) look();
  };
  const look = () => {
    const key = scoreboardKey();
    if (key === lastKey) return;
    lastKey = key;
    publish();
  };
  const onEvent = () => { lastKey = scoreboardKey(); publish(); };

  return {
    start() {
      setups.onEach("change", onStore);
      event.on("change", onEvent);
      onEvent();
      setups.on("on-air", look);
      setups.each(() => { look(); return look; }); // one added or removed
    },
  };
}

/**
 * The group to show: the operator's pick, else the scoreboard's, else the
 * last running group in bracket order (top 8 over pools once it starts),
 * else the last finished one, else the first.
 */
function pickGroup(groups, pinned, onAir) {
  const byId = (id) => (id == null ? null : groups.find((g) => g.id === String(id)));
  return byId(pinned)
    ?? byId(onAir)
    ?? [...groups].reverse().find((g) => Number(g.state) === ACTIVE)
    ?? [...groups].reverse().find((g) => Number(g.state) === COMPLETED)
    ?? groups[0];
}

/**
 * What's on the scoreboards, the one on air winning: { onAirId, sides (entrantId →
 * the side showing it), sets (set id → its own sides, likewise) }.
 */
function liveOf(boards) {
  const sidesOf = (sb) => new Map(sb.sides.filter((s) => s.entrantId).map((s) => [String(s.entrantId), s]));
  const live = { onAirId: boards[0].setId != null ? String(boards[0].setId) : null, sides: new Map(), sets: new Map() };
  for (const sb of [...boards].reverse()) {
    const sides = sidesOf(sb);
    for (const [id, side] of sides) live.sides.set(id, side);
    if (sb.setId != null) live.sets.set(String(sb.setId), sides);
  }
  return live;
}

function buildFeed(group, groups, info, live, playerDb) {
  const graph = group.graph;

  const entrants = {};
  for (const [id, e] of Object.entries(graph.entrants)) {
    entrants[id] = { ...e, character: e.players.length === 1 ? characterOf(e, live.sides.get(id), playerDb) : null };
  }

  const sets = {};
  for (const [id, s] of Object.entries(graph.sets)) {
    let slots = s.slots;
    const sides = live.sets.get(id);
    if (sides && s.state !== "done") {
      slots = s.slots.map((slot) => {
        const side = sides.get(String(slot.entrantId ?? ""));
        return side ? { ...slot, score: side.score } : slot;
      });
    }
    sets[id] = { ...s, slots };
  }

  return {
    phaseGroupId: group.id,
    label: group.label,
    phaseName: group.phaseName,
    bracketType: group.bracketType,
    eventName: info.name,
    tournamentName: info.tournamentName,
    groups: groups.map((g) => ({ id: g.id, label: g.label })),
    preview: graph.preview,
    entrants,
    sets,
    rounds: graph.rounds,
    views: Object.fromEntries(VIEWS.map((v) => [v, selectView(graph, v)])),
  };
}

/**
 * Up Next: every live or ready set in the event, the set on air first. Each
 * row carries what a card draws; its entrants (characters included) go in
 * `upNextEntrants`, since they can come from any group.
 */
function upNextOf(event, live, playerDb) {
  const entrants = {};
  const rows = [];
  for (const row of event.openSets()) {
    if (row.status !== "live" && row.status !== "playable") continue;
    const graph = event.graph(row.phaseGroupId);
    const set = graph?.sets?.[row.setId];
    if (!set) continue;
    const onStream = String(row.setId) === live.onAirId;
    const sides = live.sets.get(String(row.setId));
    const slots = set.slots.map((slot) => {
      const side = sides?.get(String(slot.entrantId ?? ""));
      return { entrantId: slot.entrantId, seed: slot.seed, score: side ? side.score : slot.score, dq: slot.dq, from: slot.from };
    });
    for (const slot of slots) {
      const e = slot.entrantId ? graph.entrants[slot.entrantId] : null;
      if (e && !entrants[e.id]) {
        entrants[e.id] = { ...e, character: e.players.length === 1 ? characterOf(e, live.sides.get(String(e.id)), playerDb) : null };
      }
    }
    rows.push({
      setId: String(row.setId),
      status: onStream ? "onstream" : row.status === "live" ? "live" : "ready",
      state: set.state,
      round: set.name,
      group: row.phase,
      winner: null,
      slots,
    });
  }
  const rank = { onstream: 0, live: 1, ready: 2 };
  rows.sort((a, b) => rank[a.status] - rank[b.status]); // stable: keeps the picker's order
  return { upNext: rows, upNextEntrants: entrants };
}

function characterOf(entrant, side, playerDb) {
  const live = side?.players?.[0]?.character;
  if (live) return { codename: live.codename, name: live.name, skin: live.skin };
  const p = entrant.players[0];
  const rec = playerDb?.find({ playerId: p.playerId, tag: p.tag, prefix: p.prefix });
  const main = rec ? playerDb.preferredMain(rec) : null;
  return main ? characterByName(main.name, main.skin) : null;
}

module.exports = { createBracketFeed, pickGroup, BRACKET_VIEWS };
