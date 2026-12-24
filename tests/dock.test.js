/**
 * dock.test.js
 *
 * The dock (app/public/dock/) run headlessly against the real
 * store, the real overlay channel, and a real Express app built from
 * registerRoutes — so a key press goes through the actual route and store
 * command, and what the dock then shows is the actual state patch.
 *
 * What is pinned here is the operator's side of the failures that reach the
 * broadcast without anyone noticing at the desk:
 *
 *   - the Scoreboard shows what's on stream, and its keys change it;
 *   - a name being typed survives a push arriving mid-word (the Scoreboard is
 *     redrawn on every patch — a score, a game start — and the old panel's
 *     2s repaint ate half-typed values);
 *   - the [L] toggle sends both sides, because JSON turns an omitted array
 *     entry into null and null clears the other side's override;
 *   - Report and a load over a set in progress ask first, and Cancel really
 *     cancels (the old confirm came back on the next redraw);
 *   - a malformed status never freezes the dock;
 *   - the casters are a draft until Put on stream, and a push doesn't undo it;
 *   - a player-list edit to someone on stream shows on stream; a main set
 *     through the same picker lands in the DB; a stale search can't edit
 *     someone else;
 *   - the event roster lists the entrants by seed and sets a main on one the
 *     player list doesn't have yet, by start.gg id — and only an entrant;
 *   - the overlay urls are the full ones OBS needs, and the bound chords
 *     reach the scoreboard's keys;
 *   - Start and Report never show on a manual set; doubles swaps characters
 *     for a team colour, and back to singles asks before dropping a partner;
 *   - on a page without the Scoreboard, the score line's Report presses the real
 *     key and shows its state — one that drifts is a Report that looks live and
 *     isn't — and its question is asked in sight;
 *   - a layout saved on another dock never moves the field being typed in;
 *   - editing pages touches nobody else until Save, and a save from another dock
 *     meanwhile is a question, never overwritten; the score and Report stay up;
 *   - Settings holds every settings block of its series, with the score and
 *     Report still up, and a problem's key goes to the block that settles it;
 *   - the next-step line names the key to press and carries it when it isn't
 *     in the row;
 *   - Follow changes the page only for a game starting or a set reported, and
 *     never under someone busy; a locked device can't edit the pages;
 *   - What's this? catches every press but the page keys and the questions;
 *   - a long list has a search, a short one doesn't, and one being searched
 *     keeps it however short it gets;
 *   - Bair's blocks and pages are there only with Bair on, and a push never
 *     moves or empties the form open in one of the Soon lists;
 *   - hands-off's question names the games on the set that's tapped, asks who
 *     was who when it must, and a push never takes a half-typed search;
 *   - a saved layout reaches the docks and no overlay, a save from an older
 *     one is refused, and a file that can't be used is kept aside.
 *
 * Usage: node tests/dock.test.js
 */

const assert  = require("assert");
const fs      = require("fs");
const os      = require("os");
const { EventEmitter } = require("events");
const path    = require("path");
const express = require("../app/node_modules/express");

const { ScoreboardStore } = require("../app/lib/scoreboard/store");
const { PlayerDb } = require("../app/lib/players/player-db");
const { createOverlayChannel } = require("../app/lib/overlay/channel");
const { registerRoutes } = require("../app/lib/server/routes");
const { resolveOverlayPath } = require("../app/lib/server/overlays");
const { loadPayload, pickerList } = require("../app/lib/event/set-model");
const { buildBracket } = require("../app/lib/event/bracket-model");
const { EventService } = require("../app/lib/event/event-service");
const { CSS_ORDER, CHAR_MAP } = require("../app/lib/char_map");
const { eventFrom, loadCapture, rewind, fakeStartgg } = require("./helpers/fake-startgg");
const { loadOverlay, fakeIo, texts, sleep, fire } = require("./helpers/overlay-sandbox");
const { activeThemePack } = require("../app/lib/server/api/setup");
const { SavedCrews } = require("../app/lib/crew/saved-crews");
const { DockLayout } = require("../app/lib/dock-layout");
const { createReplays } = require("../app/lib/replays");
const { createSeries } = require("../app/lib/series");
const { createSoon } = require("../app/lib/bair/soon");
const { createHandsOff } = require("../app/lib/hands-off");
const { createModes } = require("../app/lib/modes");
const { createState } = require("../app/lib/state");
const { PortMap } = require("../app/lib/ports/port-map");
const Blocks = require("../app/public/dock/blocks");

const ROOT = path.resolve(__dirname, "..");
const PUBLIC = path.join(ROOT, "app", "public");
const OVERLAYS = path.join(ROOT, "overlays");

let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err.stack.split("\n").slice(0, 5).join("\n       ")}`);
  }
}

// ── Real material ─────────────────────────────────────────────────────────────

const finished = eventFrom("hundred-acres-49", "singles");
const graph = buildBracket(finished.sets, { phaseGroupId: finished.phaseGroup.id });
const setNamed = (name) => Object.values(graph.sets).find((s) => s.name === name).id;
const LOSERS_FINAL = loadPayload(graph, setNamed("Losers Final"));   // Player2 (seed 1) vs Player3, 3-1
const fresh = (payload) => ({ ...payload, sides: payload.sides.map((s) => ({ ...s, score: 0 })) });

// An unstarted event, for the picker: its round-1 sets are playable.
const preview = eventFrom("hundred-acres-51", "singles");
const pgraph = buildBracket(preview.sets, { phaseGroupId: preview.phaseGroup.id });

const PLAYER2_ID = LOSERS_FINAL.sides[0].players[0].playerId;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "dock-"));
let dbNo = 0;

/** The player list: Player2 (on the Losers Final's left) and a caster. */
function playerDb() {
  const file = path.join(TMP, `players-${++dbNo}.json`);
  fs.writeFileSync(file, JSON.stringify([
    { prefix: "Team1", gamerTag: "Player2", name: "", pronoun: "", startggPlayerId: PLAYER2_ID,
      mains: { ssbm: [] }, learnedMains: [["Fox", 2], ["Falco", 0]] },
    { prefix: "", gamerTag: "Commentator", name: "", pronoun: "he/him", twitter: "@comms", mains: { ssbm: [] } },
    { prefix: "", gamerTag: "xPlayer", name: "", mains: { ssbm: [] } },
  ]));
  return new PlayerDb(file, { debounceMs: 60000 });
}

const SETUP = {
  base: "http://localhost:5001",
  lan: [{ url: "http://100.70.1.2:5001/dock", name: "Tailscale", tailscale: true }],
  hotkeys: {
    mode: "global",
    bindings: [
      { action: "swapPorts", label: "Swap ports", chord: "Ctrl+Shift+S" },
      { action: "leftPlus", label: "Left +1", chord: "Ctrl+Shift+1" },
    ],
    errors: ['HOTKEYS.switchSides "Shift+X": needs Ctrl, Alt or Win'],
  },
  players: { file: "C:/stream/local_players.json", count: 3 },
  slippiFolder: "C:/Slippi/Spectate",
  startgg: { token: false, shortLink: "100-acres" },
  theme: "hundred-acres",
  themes: ["hundred-acres", "salty-suite"],
};

// The theme switch rewrites overlays/theme.css, so it gets a copy: the real
// switch file over two empty packs. The copy's @import is pinned to the first
// of them, so the test doesn't depend on which pack happens to be on air.
const THEME_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "dock-theme-"));
fs.writeFileSync(path.join(THEME_DIR, "theme.css"),
  fs.readFileSync(path.join(OVERLAYS, "theme.css"), "utf8")
    .replace(/\.\/themes\/[^/]+\/theme\.css/, `./themes/${SETUP.themes[0]}/theme.css`));
for (const pack of SETUP.themes) {
  fs.mkdirSync(path.join(THEME_DIR, "themes", pack), { recursive: true });
  fs.writeFileSync(path.join(THEME_DIR, "themes", pack, "theme.css"), "");
}
process.on("exit", () => fs.rmSync(THEME_DIR, { recursive: true, force: true }));

/** Wait until `cond()` holds (a request, a patch and a redraw take a few ms). */
async function until(cond, what, ms = 1000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return;
    await sleep(5);
  }
  assert.fail(`timed out waiting for: ${what}`);
}

// ── A dock wired to an app ────────────────────────────────────────────────────

/**
 * Hands-off sets over the real event service, on a bracket at its middle: `play(chars, winner)`
 * is a game as Slippi sends it, `main(set, names)` says what a set's two players play.
 */
async function handsOffOn({ store, channel, db }) {
  const capture = rewind(loadCapture("hundred-acres-50"), 0.4);
  for (const e of capture.tournament.events) for (const p of e.phases) for (const g of p.phaseGroups.nodes) g.state = 2;
  const startgg = fakeStartgg(capture);
  const ctx = { config: { BRACKETS: { shortLink: "100-acres", events: { singles: { match: ["melee", "singles"] } } } },
    startgg, store, io: channel, playerDb: db, state: createState(), portMap: new PortMap() };
  ctx.event = new EventService(ctx, { log: () => {} });
  const handsOff = ctx.handsOff = createHandsOff(ctx, { file: null, trialFile: null, log: () => {} });
  const modes = createModes(ctx);
  assert.ok((await ctx.event.switchEvent("singles")).ok);
  ctx.event.stop();
  handsOff.start({ reset: async () => ({ ok: true }), replays: { uploads: { enabled: true, cancel: async () => ({ ok: true }) }, sets: { get: () => null, remove() {}, list: () => [], on() {} } } });
  const start = async (chars) => {
    modes.onGameStart(chars.map((name, playerIndex) => ({ playerIndex, characterId: Number(Object.keys(CHAR_MAP).find((k) => CHAR_MAP[k].display === name)), characterColor: 0 })));
    await handsOff.settled();
  };
  return {
    event: ctx.event, handsOff, start,
    open: () => ctx.event.openSets({}).filter((s) => s.status === "playable"),
    main(set, names) {
      const { set: node, groupId } = ctx.event.findSet(set.setId);
      node.slots.forEach((x, i) => {
        const [p] = ctx.event.graph(groupId).entrants[x.entrantId].players;
        db.upsert(p);
        db.setMain(db.find(p), { name: names[i], skin: 0 });
      });
    },
    async play(chars, winner) {
      await start(chars);
      modes.onGameEnd({ winnerPlayerIndex: winner, isHandwarmer: false, replay: { file: path.join(TMP, "Game.slp"), startMs: 1, lastFrame: 9000, stageId: 31 } });
      await handsOff.settled();
    },
  };
}

async function rig({ hands: withHands = false } = {}) {
  const store = new ScoreboardStore();
  const { io, nsps } = fakeIo();
  const channel = createOverlayChannel({ io, store });
  const db = playerDb();
  const hands = withHands ? await handsOffOn({ store, channel, db }) : null;
  const calls = { report: 0, loadSet: [], swapPorts: 0, gameLive: false, upload: [] };

  // The event service's reads, over the preview graph — or `calls.graph`, a
  // read the test has the app take in (then `event.emit("change")`, as the
  // real one does).
  const event = hands?.event ?? Object.assign(new EventEmitter(), {
    status: () => ({ state: "ok", error: null }),
    snapshot: () => ({ event: { name: "Melee Singles" } }),
    openSets: (opts) => {
      const g = calls.graph ?? pgraph;
      return pickerList(g, opts).map((r) => ({ ...r, phaseGroupId: g.phaseGroupId, phase: "" }));
    },
    groups: () => [{ id: String(pgraph.phaseGroupId), label: "Bracket" }],
    // The real entrant list, over the preview graph.
    players: () => EventService.prototype.players.call({ _groups: [{ graph: pgraph }] }),
    refresh: async () => ({ ok: true }),
    // This week's event, as the real one loads it: the tournament reaches the
    // store — and the dock, as a patch — while the bracket reads are still going.
    switchEvent: async (kind) => {
      const t = { name: "Hundred Acres #51", eventName: "Melee Singles", eventSlug: "tournament/hundred-acres-51/event/melee-singles", kind };
      const refreshed = store.tournament().eventSlug === t.eventSlug;
      store.setTournament(t);
      await sleep(30);
      return { ok: true, refreshed, tournamentName: t.name, eventName: t.eventName };
    },
    loadSet: async (id) => {
      calls.loadSet.push(id);
      store.loadSet(loadPayload(pgraph, id));
      return { ok: true, setId: id };
    },
  });

  // The real stream-set history and Replays feed; LuckyStats stood in for.
  const uploads = {
    enabled: true, connection: { ok: true },
    enqueue: (id) => { calls.upload.push(id); return { ok: true }; },
    currentCollection: () => null, start() {}, checkConnection: async () => ({ ok: true }),
    cancel: async () => ({ ok: true }), refresh: async () => ({ ok: true }),
    tournamentStatus: async () => ({ ok: true }), collectionAction: async () => ({ ok: true }),
  };
  const replays = createReplays({
    config: { SLP_FOLDER: TMP }, store, io: channel,
    startgg: { getSetContext: async () => ({ ok: false, error: "offline" }) },
  }, { file: path.join(TMP, `stream-sets-${dbNo}.json`), uploads });

  const series = createSeries({ file: path.join(TMP, `series-${dbNo}.json`) });
  series.onChange(() => channel.emit("series_changed", { series: series.get() }));
  // The real Starting Soon lists, with no OBS and no clock: a row changes only when the test says.
  const bairSoon = createSoon({
    obs: { setSceneItemsEnabled: async () => ({ ok: true }), onConnected() {}, onObsEvent() {} },
    io: channel, series, timers: { setTimeout: () => 0, clearTimeout() {} },
    file: path.join(TMP, `soon-${dbNo}.json`), slidesDir: path.join(TMP, `slides-${dbNo}`),
  });
  const layoutFile = path.join(TMP, `layout-${dbNo}.json`);
  const dockLayout = new DockLayout(layoutFile);
  channel.emit("dock_layout", { layouts: dockLayout.snapshot() }); // as index.js does at boot
  const app = express();
  app.use(express.json());
  registerRoutes(app, {
    publicDir: PUBLIC,
    iconsDir: path.join(OVERLAYS, "assets", "icons"),
    store,
    event,
    playerDb: db,
    handsOff: hands?.handsOff,
    savedCrews: new SavedCrews(path.join(TMP, `crews-${dbNo}.json`)),
    dockLayout,
    setupInfo: () => SETUP,
    overlaysDir: THEME_DIR,
    series,
    bairSoon,
    emit: channel.emit,
    clipperSettings: { save: () => ({ ok: true }), get: () => ({}) },
    obs: { applySettings() {} },
    refreshControlStatus: async () => ({}),
    clipperSnapshot: () => ({}),
    reportCurrentSet: async () => { calls.report++; return { ok: true, winnerName: "Player2", score: "2-0" }; },
    replays,
    startCurrentSet: async () => ({ ok: true }),
    swapPorts: () => { calls.swapPorts++; return { ok: true }; },
    switchSides: () => store.switchSides(),
    reresolvePorts: () => ({ ok: false, error: "No game in progress" }),
    gameLive: () => calls.gameLive,
    saveClip: async () => ({ ok: false, error: "no OBS here" }),
    playerStatsSnapshot: () => ({}),
  });
  const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;

  const page = await loadOverlay({
    htmlFile: path.join(PUBLIC, "dock", "index.html"),
    resolve: (src) => (src.startsWith("/dock/")
      ? path.join(PUBLIC, "dock", src.slice("/dock/".length))
      : resolveOverlayPath(src, { overlaysDir: OVERLAYS })),
    nsps,
    fetch: (url, opts) => fetch(base + url, opts),
  });
  const Dock = page.window.Dock;
  const side = (i) => page.$(`#side-${i}`);
  const tagInput = (i) => side(i).querySelector(".tag");
  const scoreText = (i) => side(i).querySelector(".score").textContent;
  const keys = (i) => side(i).querySelectorAll(".score-box .key"); // [−, +]
  const button = (root, label) => root.querySelectorAll("button").find((b) => b.textContent === label || b.getAttribute("aria-label") === label);
  const status = (s) => channel.emit("control_status", s);

  return { store, db, base, channel, nsps, page, Dock, calls, event, side, tagInput, scoreText, keys, button, status, replays, series, bairSoon, layoutFile, hands, close: () => server.close() };
}

(async () => {
  console.log("dock");

  await test("the Scoreboard shows the set on stream and follows it", async () => {
    const r = await rig();
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      await until(() => r.tagInput(1).value === "Player3", "the right side's tag");
      assert.strictEqual(r.tagInput(0).value, "Player2");
      assert.strictEqual(r.side(0).querySelector(".prefix").value, "Team1");
      assert.strictEqual(r.page.$("#round").value, "Losers Final");
      assert.strictEqual(r.page.$("#best-of").querySelector("option").textContent, "Auto · Bo5",
        "a top-8 set (loser places 3rd) is Bo5 unless overridden");
      assert.deepStrictEqual([r.scoreText(0), r.scoreText(1)], ["0", "0"]);
      assert.match(texts(r.side(0).querySelector(".side-sub")).join(""), /Seed 1/);

      r.page.$("#best-of").value = "None";
      fire(r.page.$("#best-of"), "change");
      await until(() => r.store.scoreboard().bestOfLabel === "", "None: no best-of for the overlays to show");
      r.store.setOverrides({ bestOf: null });

      r.store.bump(1, 1);
      await until(() => r.scoreText(1) === "1", "the score follows a game recorded by Slippi");

      r.store.setCharacter(0, 0, { codename: "fox", name: "Fox", skin: 2 });
      await until(() => r.side(0).querySelector(".char img").src === "/assets/icons/chara_2_fox_02.png", "the live character's icon");
    } finally { r.close(); }
  });

  await test("+ and − change the score through the app, never below 0", async () => {
    const r = await rig();
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      await until(() => r.scoreText(1) === "0", "the set");
      assert.strictEqual(r.keys(1)[0].disabled, true, "− is off at 0");
      fire(r.keys(1)[1], "click");
      await until(() => r.store.scoreboard().sides[1].score === 1, "the store got the game");
      await until(() => r.scoreText(1) === "1", "the dock shows it");
      assert.strictEqual(r.store.scoreboard().games.length, 1, "+ is one game, not a typed score");
      fire(r.keys(1)[0], "click");
      await until(() => r.scoreText(1) === "0", "− takes it back");
    } finally { r.close(); }
  });

  await test("a name being typed survives a push arriving mid-word, then commits", async () => {
    const r = await rig();
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      await until(() => r.tagInput(0).value === "Player2", "the set");
      const tag = r.tagInput(0);
      tag.focus();
      tag.value = "Play";
      fire(tag, "input");

      r.store.bump(0, 1); // a game ends mid-word: the Scoreboard redraws
      await until(() => r.scoreText(0) === "1", "the push landed");
      assert.strictEqual(tag.value, "Play", "the half-typed name is still there");

      tag.value = "PlayerTwo";
      fire(tag, "input");
      fire(tag, "change");
      r.store.bump(0, 1);
      await until(() => r.scoreText(0) === "2", "a push while it asks whose name it is");
      assert.strictEqual(tag.value, "PlayerTwo");
      fire(r.button(r.page.$("#name-confirm"), "Same player"), "click");
      await until(() => r.store.scoreboard().sides[0].players[0].tag === "PlayerTwo", "the tag reached the scoreboard");
      tag.blur();

      tag.focus();
      tag.value = "oops";
      fire(tag, "input");
      fire(tag, "keydown", { key: "Escape" });
      assert.strictEqual(tag.value, "PlayerTwo", "Escape puts the saved name back");
      fire(tag, "change");
      await sleep(30);
      assert.strictEqual(r.store.scoreboard().sides[0].players[0].tag, "PlayerTwo", "and sends nothing");

      tag.value = "Playa";
      fire(tag, "input");
      fire(tag, "change");
      assert.ok(r.page.$("#name-confirm .confirm"));
      r.store.switchSides();
      await until(() => !r.page.$("#name-confirm .confirm"), "Same player would name the other one now");
      await until(() => tag.value === "Player3", "and the field says who's there");
    } finally { r.close(); }
  });

  await test("the character picker: Melee's select screen, a tap sets, a hold opens costumes", async () => {
    const r = await rig();
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      await until(() => r.tagInput(0).value === "Player2", "the set");
      r.Dock.openPicker(0, 0);
      await until(() => r.page.$$("#picker-grid .tile[data-codename]").length === 26, "26 characters");
      const tiles = r.page.$$("#picker-grid .tile");
      assert.deepStrictEqual(tiles.map((t) => t.dataset.codename || "none"),
        [...CSS_ORDER.map((id) => CHAR_MAP[id].codename), "none"],
        "laid out in character-select order, then None in the last slot");
      assert.ok(r.page.$("#picker").classList.contains("open"));
      assert.match(r.page.$("#picker-who").textContent, /Team1 Player2 — Left/);

      const tileOf = (codename) => r.page.$$("#picker-grid .tile").find((t) => t.dataset.codename === codename);
      fire(tileOf("fox"), "click");
      await until(() => r.store.scoreboard().sides[0].players[0].character?.codename === "fox", "Fox on the scoreboard");
      const p = r.store.scoreboard().sides[0].players[0];
      assert.strictEqual(p.character.skin, 0);
      assert.deepStrictEqual(p.main, p.character, "recorded as the player's main, so the port map matches against it");
      await until(() => !r.page.$("#picker").classList.contains("open"), "the picker closes");

      r.Dock.openPicker(0, 0);
      fire(tileOf("marth"), "contextmenu");
      const costumes = r.page.$$("#picker-costumes .tile");
      assert.ok(costumes.length >= 5, `Marth's costumes are offered (got ${costumes.length})`);
      assert.ok(r.page.$("#picker").classList.contains("open"), "a hold doesn't set anything");
      fire(costumes[3], "click");
      await until(() => r.store.scoreboard().sides[0].players[0].character?.skin === 3, "Marth, costume 4");
      assert.strictEqual(r.store.scoreboard().sides[0].players[0].character.codename, "marth");

      r.Dock.openPicker(0, 0);
      fire(tileOf("marth"), "click");
      await sleep(30);
      assert.strictEqual(r.store.scoreboard().sides[0].players[0].character.skin, 3,
        "tapping the character already shown keeps its costume");

      r.Dock.openPicker(0, 0);
      fire(r.page.$("#picker-none"), "click");
      await until(() => r.store.scoreboard().sides[0].players[0].character === null, "no character");
      r.Dock.openPicker(0, 0);
      assert.ok(r.page.$("#picker-none").classList.contains("current"), "None is lit with nobody set");

      r.channel.emit("auto_report", { pending: { setId: "1", winner: "Player2", score: "2–0", ms: 5000 }, last: null });
      assert.ok(!r.page.$("#picker").classList.contains("open") && !r.page.$("#dock").inert, "the countdown's Cancel can be pressed");
    } finally { r.close(); }
  });

  await test("[L] on one side keeps the other side's override", async () => {
    const r = await rig();
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      r.store.setOverrides({ losers: [true, null] });
      await until(() => r.side(0).querySelector(".l-chip").classList.contains("on"), "left [L] lit");
      assert.ok(r.side(0).querySelector(".l-chip").classList.contains("pinned"), "and marked as set by hand");
      fire(r.side(1).querySelector(".l-chip"), "click");
      await until(() => r.store.scoreboard().sides[1].losers === true, "right [L] on");
      assert.deepStrictEqual(r.store.scoreboard().overrides.losers, [true, true], "the left override survived");

      fire(r.page.$("#btn-text-auto"), "click");
      await until(() => r.store.scoreboard().overrides.losers.every((l) => l === null), "Auto text clears them");
    } finally { r.close(); }
  });

  await test("Report asks first; Cancel cancels; confirming reports once", async () => {
    const r = await rig();
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      r.store.bump(0, 1);
      r.store.bump(0, 1);
      r.status({ currentSet: { canReport: false, reason: "Score is tied" } });
      await until(() => r.scoreText(0) === "2", "the score");
      assert.strictEqual(r.page.$("#btn-report").disabled, true, "off while the app says it can't report");

      r.status({ currentSet: { canReport: true } });
      await until(() => !r.page.$("#btn-report").disabled, "on once it can");
      fire(r.page.$("#btn-report"), "click");
      const ask = () => texts(r.page.$("#report-confirm")).join("");
      assert.match(ask(), /^Not over yet: Team1 Player2 2–0, first to 3/, "a Bo5: it can go in early, but not by mistake");
      assert.ok(r.button(r.page.$("#report-confirm"), "Report anyway").classList.contains("arm"));
      fire(r.button(r.page.$("#report-confirm"), "Cancel"), "click");
      assert.strictEqual(r.page.$("#report-confirm").children.length, 0, "the confirm is gone");
      await sleep(20);
      assert.strictEqual(r.calls.report, 0, "Cancel reported nothing");

      r.store.bump(0, 1);
      await until(() => r.scoreText(0) === "3", "won");
      fire(r.page.$("#btn-report"), "click");
      assert.match(ask(), /^Report Team1 Player2 wins 3–0/);
      fire(r.button(r.page.$("#report-confirm"), "Report it"), "click");
      await until(() => r.calls.report === 1, "one report");
      await sleep(20);
      assert.strictEqual(r.calls.report, 1);

      // start.gg has it: not again, until the score says something else.
      const { setId, sides } = r.store.scoreboard();
      r.store.markReported(setId, { [sides[0].entrantId]: 3, [sides[1].entrantId]: 0 });
      await until(() => r.page.$("#btn-report").disabled, "reported");
      const listed = (score) => r.channel.emit("bracket_ops", { enabled: true, event: { name: "Melee Singles" }, stream: null, streams: [], settings: {}, lastMark: null, queue: [], sets: [],
        recent: [{ setId, status: "done", slots: [{ entrantId: sides[1].entrantId, score: 0 }, { entrantId: sides[0].entrantId, score }] }] });
      listed(2);
      assert.ok(!r.page.$("#btn-report").disabled, "a TO put in another score");
      listed(3);
      assert.ok(r.page.$("#btn-report").disabled);
    } finally { r.close(); }
  });

  await test("the picker: playable first, ON AIR follows the scoreboard, a load over games asks first", async () => {
    const r = await rig();
    try {
      await until(() => r.page.$$(".set-row").length > 0, "the open sets");
      const rows = () => r.page.$$(".set-row");
      assert.ok(rows()[0].classList.contains("playable"), "playable sets lead");

      const first = r.Dock.sets[0];
      fire(rows()[0], "click");
      await until(() => r.calls.loadSet.length === 1, "one tap loads an empty scoreboard");
      assert.strictEqual(r.calls.loadSet[0], first.setId);
      await until(() => rows()[0].classList.contains("air"), "the loaded set is marked on air");
      assert.strictEqual(rows()[0].disabled, true, "and can't be loaded again");

      r.store.bump(0, 1);
      await until(() => r.scoreText(0) === "1", "a game on it");
      fire(rows()[1], "click");
      assert.ok(r.page.$("#sets-list .confirm"), "loading over a game asks first");
      fire(r.button(r.page.$("#sets-list .confirm"), "Cancel"), "click");
      fire(r.page.$("#set-filter"), "input"); // any redraw
      // A boolean, never a node: a failing assert inspects its operands with
      // getters on, and a fake DOM node drags the whole document in — it hangs.
      assert.ok(!r.page.$("#sets-list .confirm"), "Cancel stays cancelled through a redraw");
      assert.strictEqual(r.calls.loadSet.length, 1);

      fire(rows()[1], "click");
      fire(r.button(r.page.$("#sets-list .confirm"), "Load anyway"), "click");
      await until(() => r.calls.loadSet.length === 2, "Load anyway loads");
      await until(() => rows()[1].classList.contains("air"), "and ON AIR moves");

      // Once start.gg has the result there's nothing to lose, unless the score has moved since.
      r.store.bump(0, 1);
      await until(() => r.scoreText(0) === "1", "a game on the second set");
      const { setId, sides } = r.store.scoreboard();
      r.store.markReported(setId, { [sides[0].entrantId]: 1, [sides[1].entrantId]: 0 });
      await until(() => /^Reported/.test(r.page.$("#next-step").textContent), "the report");
      r.store.bump(0, 1);
      await until(() => r.scoreText(0) === "2", "a game after the report");
      fire(rows()[0], "click");
      assert.ok(r.page.$("#sets-list .confirm"), "a score start.gg hasn't got still asks");
      fire(r.button(r.page.$("#sets-list .confirm"), "Cancel"), "click");
      r.store.bump(0, -1);
      await until(() => r.scoreText(0) === "1", "back to what was reported");
      fire(rows()[0], "click");
      await until(() => r.calls.loadSet.length === 3, "a reported set is replaced without asking");
    } finally { r.close(); }
  });

  // Up next used to poll every 90s on its own clock, behind the app's own
  // read of start.gg: a reported set's next one showed a minute or more after
  // the players had sat down. The app now says when its list changes.
  await test("Up next takes a change the app reads in without being asked", async () => {
    const r = await rig();
    try {
      await until(() => r.page.$$(".set-row").length > 0, "the open sets");
      const playable = () => r.Dock.sets.filter((s) => s.status === "playable").map((s) => s.setId);
      // A read where the first ready set has been played: it leaves the list.
      const [gone] = playable();
      const raw = preview.sets.map((s) => (String(s.id) === gone ? { ...s, state: 3, winnerId: s.slots[0].entrant.id } : s));
      r.calls.graph = buildBracket(raw, { phaseGroupId: preview.phaseGroup.id });
      r.event.emit("change");
      await until(() => !playable().includes(gone), "the played set leaves Up next");
    } finally { r.close(); }
  });

  await test("Singles / Doubles: the hint under them says what loaded, a re-press included; the view keys reach the app", async () => {
    const r = await rig();
    try {
      const hint = r.page.$("#bracket-hint");
      const singles = r.page.$("#btn-bracket-singles");
      fire(singles, "click");
      await until(() => hint.textContent === "Loaded: Hundred Acres #51 — Melee Singles", "the hint after the load");
      // The same event again: a re-read, so no tournament patch comes.
      fire(singles, "click");
      assert.ok(singles.disabled, "busy while it reads");
      await until(() => !singles.disabled, "the re-read to finish");
      assert.strictEqual(hint.textContent, "Loaded: Hundred Acres #51 — Melee Singles");

      const fullKey = r.page.$$("#bracket-views .key").find((k) => k.dataset.view === "full");
      fire(fullKey, "click");
      await until(() => r.store.view().bracketView === "full", "the bracket overlay's view");
      await until(() => fullKey.classList.contains("lit"), "the key lights from the patch");
    } finally { r.close(); }
  });

  await test("a malformed status, a dropped socket, a game: none freeze the dock", async () => {
    const r = await rig();
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      await until(() => r.tagInput(0).value === "Player2", "the set");
      const errors = [];
      const consoleError = r.page.window.console.error;
      r.page.window.console.error = (...a) => errors.push(String(a[0]));
      try {
        // Shapes the code tolerates, and one that makes a renderer throw.
        assert.doesNotThrow(() => {
          r.status(null);
          r.status({});
          r.status({ currentSet: null, portMapping: { ports: null }, clipper: { settings: null, recentClips: null } });
          r.status({ portMapping: { method: "character", ports: [null] } });
        }, "a throwing renderer stays inside the dock");
      } finally {
        r.page.window.console.error = consoleError;
      }
      assert.ok(errors.length > 0 && errors.every((e) => e.startsWith("[dock]")),
        `the throw was caught and logged by the dock's guard (${errors.join(" | ")})`);

      r.store.bump(1, 1);
      await until(() => r.scoreText(1) === "1", "still drawing");

      r.channel.emit("slippi_game_start", { players: {}, isDoubles: false });
      await until(() => r.page.$("#lamp").classList.contains("on"), "IN GAME lit");
      r.channel.emit("slippi_game_end", { winner: 1 });
      await until(() => !r.page.$("#lamp").classList.contains("on"), "and out");

      r.page.socket.receive("disconnect");
      assert.ok(r.page.document.body.classList.contains("offline"), "a lost app is said so");
      r.page.socket.receive("connect");
      assert.ok(!r.page.document.body.classList.contains("offline"));
    } finally { r.close(); }
  });

  await test("casters: a draft until Put on stream; a push doesn't undo it; the player list fills it in", async () => {
    const r = await rig();
    try {
      r.store.setCasters([{ tag: "Caster A" }]);
      const tagAt = (n) => r.page.$$("#casters-list .c-tag")[n];
      await until(() => tagAt(0) && tagAt(0).value === "Caster A", "the caster on stream");
      assert.strictEqual(r.page.$("#btn-casters-save").disabled, true, "nothing to put on stream yet");

      tagAt(0).focus();
      tagAt(0).value = "Caster B";
      fire(tagAt(0), "input");
      assert.strictEqual(r.page.$("#casters-stamp").textContent, "Not on stream yet");
      assert.strictEqual(r.store.casters()[0].tag, "Caster A", "typing reaches nothing");

      r.store.setCasters([{ tag: "Caster A", pronoun: "she/her" }]); // another dock, mid-word
      await until(() => r.Dock.casterDraft && r.page.$("#btn-casters-save").disabled === false, "still a draft");
      await sleep(20);
      assert.strictEqual(tagAt(0).value, "Caster B", "the push didn't undo the edit");
      tagAt(0).blur();

      fire(r.page.$("#btn-caster-add"), "click");
      await until(() => r.page.$$("#casters-list .c-tag").length === 2, "a second seat");
      tagAt(1).value = "commentator";
      fire(tagAt(1), "input");
      fire(tagAt(1), "change");
      await until(() => r.page.$$("#casters-list .c-pronoun")[1].value === "he/him", "filled from the player list");
      assert.strictEqual(tagAt(1).value, "Commentator", "with the list's spelling");

      fire(r.page.$("#btn-casters-save"), "click");
      await until(() => r.store.casters().length === 2, "on stream");
      assert.deepStrictEqual(r.store.casters().map((c) => [c.tag, c.pronoun, c.twitter]),
        [["Caster B", "", ""], ["Commentator", "he/him", "@comms"]]);
      await until(() => r.page.$("#btn-casters-save").disabled, "nothing left to send");

      fire(r.page.$$("#casters-list .c-ops .key")[2], "click"); // caster 2: up a seat
      assert.strictEqual(tagAt(0).value, "Commentator");
      fire(r.page.$("#btn-casters-revert"), "click");
      assert.strictEqual(tagAt(0).value, "Caster B", "Revert drops the draft");
      assert.strictEqual(r.store.casters()[0].tag, "Caster B");
    } finally { r.close(); }
  });

  // ── Autocomplete ──
  const menu = (r) => r.page.$("#ac-menu");
  const menuRows = (r) => (menu(r).classList.contains("open") ? menu(r).querySelectorAll(".ac-item") : []);
  const rowNamed = (r, text) => menuRows(r).find((b) => texts(b).join("").includes(text));
  const type = (input, text) => { input.value = text; fire(input, "input"); };
  const focusIn = (input) => { input.focus(); fire(input, "focus"); };

  await test("player autocomplete, no event: the player list; a pick puts the whole player in the slot", async () => {
    const r = await rig();
    try {
      r.store.clearSet();
      await until(() => r.tagInput(0), "the Scoreboard");
      const tag = r.tagInput(0);
      focusIn(tag);
      await until(() => menuRows(r).length === 3, "a click lists the player list");
      assert.deepStrictEqual(menuRows(r).map((b) => texts(b.querySelector(".ac-tag")).join("")), ["Commentator", "Player2", "xPlayer"],
        "no event: the whole player list, A–Z");

      type(tag, "play");
      await until(() => menuRows(r).length === 2, "two matches");
      assert.deepStrictEqual(menuRows(r).map((b) => texts(b).join(" ")), ["Team1 Player2", "xPlayer"],
        "tags starting with the text first, with their prefix");
      assert.strictEqual(texts(menu(r).querySelector(".ac-cap")).join(""), "Player list");

      fire(rowNamed(r, "Player2"), "click");
      await until(() => r.store.scoreboard().sides[0].players[0].tag === "Player2", "the pick reached the scoreboard");
      const p = r.store.scoreboard().sides[0].players[0];
      assert.strictEqual(p.prefix, "Team1");
      assert.strictEqual(p.playerId, PLAYER2_ID, "their start.gg id, for the side panel's stats");
      assert.strictEqual(`${p.main.codename}/${p.main.skin}`, "fox/2", "their learned main");
      assert.strictEqual(`${p.character.codename}/${p.character.skin}`, "fox/2", "shown, with no game running");
      assert.strictEqual(menuRows(r).length, 0, "the menu closed");
      assert.strictEqual(tag.value, "Player2");

      // Mid-game, Slippi's character is the true one: the pick sets only the main.
      r.store.setCharacter(1, 0, { codename: "marth", name: "Marth", skin: 0 });
      r.calls.gameLive = true;
      const right = r.tagInput(1);
      focusIn(right);
      type(right, "Player2");
      await until(() => menuRows(r).length === 1, "the exact match");
      assert.ok(menuRows(r)[0].classList.contains("on"), "an exact match starts highlighted");
      fire(right, "keydown", { key: "Enter" });
      await until(() => r.store.scoreboard().sides[1].players[0].prefix === "Team1", "Enter picked it");
      assert.strictEqual(r.store.scoreboard().sides[1].players[0].character.codename, "marth", "Slippi's character stays");
      assert.strictEqual(r.store.scoreboard().sides[1].players[0].main.codename, "fox");
    } finally { r.close(); }
  });

  await test("player autocomplete, event loaded: only its entrants, and a pick is the start.gg player", async () => {
    const r = await rig();
    try {
      const entrants = EventService.prototype.players.call({ _groups: [{ graph: pgraph }] });
      assert.ok(entrants.length > 4, "the preview event has entrants");
      const bySeed = [...entrants].sort((a, b) => a.seed - b.seed);
      r.store.clearSet();
      r.store.setTournament({ name: "100 Acres", eventName: "Melee Singles", eventSlug: "tournament/x/event/melee-singles", kind: "singles" });
      await until(() => r.tagInput(0), "the Scoreboard");
      const tag = r.tagInput(0);

      focusIn(tag);
      await until(() => menuRows(r).length === entrants.length, "every entrant, on focus");
      assert.strictEqual(texts(menu(r).querySelector(".ac-cap")).join(""), "Entered in this event");
      const top = texts(menuRows(r)[0]).join(" ");
      assert.ok(top.includes(bySeed[0].tag), "top seed first");

      const pick = bySeed[2];
      type(tag, pick.tag);
      await until(() => rowNamed(r, pick.tag), "the entrant");
      fire(rowNamed(r, pick.tag), "click");
      await until(() => r.store.scoreboard().sides[0].players[0].tag === pick.tag, "the pick reached the scoreboard");
      assert.strictEqual(r.store.scoreboard().sides[0].players[0].playerId, pick.playerId);
      assert.ok(r.db.find({ playerId: pick.playerId }), "a new start.gg player is added to the list, as a set load does");
    } finally { r.close(); }
  });

  await test("autocomplete keys: Enter on a partial name commits the text; Escape only closes the menu", async () => {
    const r = await rig();
    try {
      r.store.clearSet();
      await until(() => r.tagInput(0), "the Scoreboard");
      const tag = r.tagInput(0);
      focusIn(tag);
      type(tag, "Play");
      await until(() => menuRows(r).length === 2, "suggestions");
      assert.ok(!menuRows(r).some((b) => b.classList.contains("on")), "nothing highlighted for a partial name");

      fire(tag, "keydown", { key: "Escape" });
      assert.strictEqual(menuRows(r).length, 0, "Escape closed the menu");
      assert.strictEqual(tag.value, "Play", "and kept the typing");

      fire(tag, "keydown", { key: "ArrowDown" });
      await until(() => menuRows(r).length === 2, "↓ reopens");
      fire(tag, "keydown", { key: "ArrowDown" });
      fire(tag, "keydown", { key: "ArrowDown" });
      assert.ok(menuRows(r)[1].classList.contains("on"), "↓ moves down the list");
      fire(tag, "keydown", { key: "Escape" });

      fire(tag, "keydown", { key: "Enter" });
      fire(tag, "change");
      await until(() => r.store.scoreboard().sides[0].players[0].tag === "Play", "the typed text");
      assert.strictEqual(r.store.scoreboard().sides[0].players[0].prefix, "", "no player filled in");
    } finally { r.close(); }
  });

  await test("round, prefix and pronoun suggestions", async () => {
    const r = await rig();
    try {
      const values = await (await fetch(r.base + "/api/players/values")).json();
      assert.deepStrictEqual(JSON.parse(JSON.stringify([values.prefixes, values.pronouns])), [["Team1"], ["he/him"]]);

      r.store.loadSet(fresh(LOSERS_FINAL));
      await until(() => r.Dock.sets.length > 0 && r.tagInput(0).value === "Player2", "the set and the picker");
      const round = r.page.$("#round");
      focusIn(round);
      await until(() => menuRows(r).length > 10, "the round list");
      const roundNames = new Set(r.Dock.sets.map((s) => s.roundName));
      const first = texts(menuRows(r)[0]).join("");
      assert.ok(roundNames.has(first), `the event's own round names first (got ${first})`);
      type(round, "money");
      await until(() => menuRows(r).length === 1, "narrowed");
      fire(menuRows(r)[0], "click");
      await until(() => r.store.scoreboard().round === "Money Match", "the round override");

      const prefix = r.side(1).querySelector(".prefix");
      focusIn(prefix);
      type(prefix, "te");
      await until(() => rowNamed(r, "Team1"), "the list's prefixes");
      fire(rowNamed(r, "Team1"), "click");
      assert.match(r.page.$("#name-confirm").textContent, /^Is Team1 Player3 still Player3\?/);
      fire(r.button(r.page.$("#name-confirm"), "Cancel"), "click");
      await until(() => prefix.value === "", "Cancel puts the field back");
      focusIn(prefix);
      type(prefix, "te");
      await until(() => rowNamed(r, "Team1"), "the list's prefixes again");
      fire(rowNamed(r, "Team1"), "click");
      fire(r.button(r.page.$("#name-confirm"), "Same player"), "click");
      await until(() => r.store.scoreboard().sides[1].players[0].prefix === "Team1", "the prefix");
      assert.strictEqual(r.store.scoreboard().setId, LOSERS_FINAL.setId, "their team, not another player: still start.gg's set");

      // Casters: a picked tag is that person — blanks included.
      r.store.setCasters([{ tag: "Old", prefix: "OldTeam", twitter: "@old" }]);
      const casterField = (k) => r.page.$(`#casters-list .c-${k}`);
      await until(() => casterField("tag") && casterField("tag").value === "Old", "the caster");
      focusIn(casterField("pronoun"));
      await until(() => menuRows(r).length > 0, "pronouns");
      assert.strictEqual(texts(menuRows(r)[0]).join(""), "he/him", "the common pronouns first");
      casterField("pronoun").blur();
      r.store.setTournament({ name: "100 Acres", eventName: "Melee Singles", eventSlug: "tournament/x/event/melee-singles", kind: "singles" });
      focusIn(casterField("tag"));
      await until(() => menuRows(r).length === 3, "a click lists the player list");
      assert.strictEqual(texts(menu(r).querySelector(".ac-cap")).join(""), "Player list",
        "casters aren't entrants: the player list even with an event loaded");
      type(casterField("tag"), "comm");
      await until(() => rowNamed(r, "Commentator"), "the player list");
      fire(rowNamed(r, "Commentator"), "click");
      assert.deepStrictEqual(["tag", "prefix", "pronoun", "twitter"].map((k) => casterField(k).value),
        ["Commentator", "", "he/him", "@comms"]);
      assert.strictEqual(r.store.casters()[0].tag, "Old", "still a draft");
    } finally { r.close(); }
  });

  await test("players: an edit to someone on stream shows on stream; a main goes through the picker", async () => {
    const r = await rig();
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      r.Dock.openBlock("players");
      const rows = () => r.page.$$("#players-list .pl-row");
      await until(() => rows().length === 1, "the scoreboard's player who's in the list");
      const row = () => rows()[0];
      assert.match(texts(row().querySelector(".pl-name")).join(" "), /Player2.*On air/);
      assert.strictEqual(row().querySelector(".char img").src, "/assets/icons/chara_2_fox_02.png", "the learned main");
      assert.deepStrictEqual(row().querySelectorAll(".pl-chars img").map((i) => i.alt), ["Falco"], "and the other one they play");

      fire(row().querySelector(".pl-name"), "click");
      const inputs = row().querySelectorAll(".pl-edit input"); // team, pronouns, twitter
      inputs[1].value = "she/her";
      fire(r.button(row(), "Save"), "click");
      await until(() => r.store.scoreboard().sides[0].players[0].pronoun === "she/her", "on stream at once");
      assert.strictEqual(r.db.find({ tag: "Player2" }).pronoun, "she/her", "and in the player list");
      await until(() => !row().querySelector(".pl-edit"), "the editor closes");

      fire(row().querySelector(".char"), "click");
      assert.strictEqual(r.page.$("#picker-title").textContent, "Characters");
      const known = () => r.page.$$("#picker-known .known-row");
      const names = () => known().map((x) => texts(x).slice(0, 2).join(": "));
      assert.deepStrictEqual(names(), ["Fox: not seen yet", "Falco: not seen yet"]);
      // Off, a tap only adds, and it stays open for the next one.
      r.page.$("#picker-pin").checked = false;
      fire(r.page.$$("#picker-grid .tile").find((t) => t.dataset.codename === "pikachu"), "click");
      await until(() => known().length === 3, "added");
      assert.strictEqual(r.db.preferredMain(r.db.find({ tag: "Player2" })).name, "Fox", "and their sets open on what they did");
      fire(r.button(known()[1], "Pin"), "click");
      await until(() => /^Falco/.test(names()[0]), "a pinned one goes first");
      fire(r.button(known()[0], "Unpin"), "click");
      await until(() => /^Fox/.test(names()[0]), "and back");
      fire(known()[2].querySelector(".ico-off"), "click");
      await until(() => known().length === 2, "taken off, with nothing counted to ask about");
      // One with sets counted on it asks first.
      r.db.learnSet(r.db.find({ tag: "Player2" }), { chars: [{ name: "Falco", skin: 0 }] });
      fire(r.button(known()[1], "Pin"), "click");
      await until(() => /^Falco: 1 set/.test(names()[0]), "with its count");
      fire(known()[0].querySelector(".ico-off"), "click");
      assert.match(r.page.$("#picker-ask").textContent, /Take Falco off Player2\? The 1 set counted on it goes too/);
      fire(r.button(r.page.$("#picker-ask"), "Take it off"), "click");
      await until(() => known().length === 1, "taken off");

      r.page.$("#picker-pin").checked = true;
      const marth = r.page.$$("#picker-grid .tile").find((t) => t.dataset.codename === "marth");
      fire(marth, "click");
      await until(() => r.db.find({ tag: "Player2" }).mains.ssbm.length, "saved in the DB");
      assert.deepStrictEqual(r.db.find({ tag: "Player2" }).mains.ssbm[0], ["Marth", 0, ""]);
      await until(() => !r.page.$("#picker").classList.contains("open"), "the picker closes");
      assert.strictEqual(row().querySelector(".char img").src, "/assets/icons/chara_2_marth_00.png",
        "over what Slippi learned: it's pinned");
      assert.match(row().querySelector(".char").title, /^Marth/, "and the button names it");
      assert.deepStrictEqual(r.store.scoreboard().sides[0].players[0].character, null,
        "a main is for the next set — the one on stream keeps its character");

      r.page.$("#player-search").value = "play";
      fire(r.page.$("#player-search"), "input");
      await until(() => rows().length === 2, "a search");
      assert.deepStrictEqual(rows().map((x) => x.querySelector(".pl-tag").textContent), ["Player2", "xPlayer"],
        "tags starting with it, then containing it");

      const list = async (q) => (await (await fetch(`${r.base}/api/players?${q}`)).json()).players.map((p) => p.tag).join();
      assert.strictEqual(await list("q=player2%20TEAM"), "Player2", "every word, in any order");
      assert.strictEqual(await list("all=1"), "Commentator,Player2,xPlayer", "everyone, A–Z");

      // A ref from a search that no longer means that player.
      const stale = await fetch(`${r.base}/api/players/update`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ref: 1, tag: "Player2", pronoun: "x" }),
      });
      assert.strictEqual(stale.status, 409);
      assert.strictEqual(r.db.find({ tag: "Commentator" }).pronoun, "he/him");
    } finally { r.close(); }
  });

  await test("players: the event roster sets a main on an entrant the list doesn't have yet", async () => {
    const r = await rig();
    try {
      const entrants = EventService.prototype.players.call({ _groups: [{ graph: pgraph }] });
      const bySeed = [...entrants].sort((a, b) => a.seed - b.seed);
      r.store.setTournament({ name: "100 Acres", eventName: "Melee Singles", eventSlug: "tournament/x/event/melee-singles", kind: "singles" });
      r.Dock.openBlock("roster");
      const rows = () => r.page.$$("#roster-list .pl-row");
      const box = r.page.$("#roster-search").parentElement;
      await until(() => rows().length === 8, "the first eight");
      assert.ok(entrants.length > 8 && !box.classList.contains("gone"), "a search bar, for a list with more");
      fire(r.page.$("#roster-list .list-more"), "click");
      assert.strictEqual(rows().length, entrants.length, "Show all");
      assert.deepStrictEqual(rows().map((x) => x.querySelector(".pl-tag").textContent), bySeed.map((p) => p.tag), "by seed");

      const pick = bySeed.find((p) => !r.db.find(p));
      assert.ok(pick, "an entrant who isn't in the player list");
      const rowOf = () => rows().find((x) => x.querySelector(".pl-tag").textContent === pick.tag);
      fire(rowOf().querySelector(".pl-name"), "click");
      assert.strictEqual(r.page.$("#picker-title").textContent, "Characters");
      const before = rows().filter((x) => !x.querySelector(".char.empty")).length;
      fire(r.page.$$("#picker-grid .tile").find((t) => t.dataset.codename === "sheik"), "click");
      await until(() => r.db.find({ playerId: pick.playerId }), "added to the list by start.gg id");
      assert.deepStrictEqual(r.db.find({ playerId: pick.playerId }).mains.ssbm, [["Sheik", 0, ""]]);
      await until(() => rowOf().querySelector(".char img").src === "/assets/icons/chara_2_sheik_00.png", "the row shows it");
      assert.strictEqual(r.page.$("#roster-stamp").textContent, `${before + 1}/${entrants.length} with a main`);

      r.page.$("#roster-missing").checked = true;
      fire(r.page.$("#roster-missing"), "change");
      await until(() => rows().length === entrants.length - before - 1, "No main only hides everyone with one");

      // Eight fit without a search; one with something in it stays, or it couldn't be cleared.
      const search = r.page.$("#roster-search");
      r.page.$("#roster-missing").checked = false;
      search.value = "nobody";
      fire(search, "input");
      assert.match(r.page.$("#roster-list").textContent, /No player matches “nobody”/);
      r.event.players = () => entrants.slice(0, 8);
      r.Dock.closeSheet();
      r.Dock.openBlock("roster");
      await until(() => /^\d+\/8 /.test(r.page.$("#roster-stamp").textContent), "a smaller event");
      assert.ok(!box.classList.contains("gone"));
      fire(search, "keydown", { key: "Escape" });
      assert.strictEqual(rows().length, 8);
      assert.ok(box.classList.contains("gone"));

      const outsider = await fetch(`${r.base}/api/players/character`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: "999999999", op: "pin", codename: "fox" }),
      });
      assert.strictEqual(outsider.status, 404, "a main by start.gg id is for the loaded event's players only");
    } finally { r.close(); }
  });

  await test("setup: full overlay urls, the bound hotkeys, and their chords on the scoreboard's keys", async () => {
    const r = await rig();
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      r.Dock.openBlock("sources");
      await until(() => r.page.$$("#setup-overlays .u-url").length >= 6, "the overlays");
      assert.strictEqual(r.page.$$("#setup-overlays .u-url")[0].value, "http://localhost:5001/o/scoreboard");
      assert.strictEqual(r.page.$("#theme-pack").value, "hundred-acres");
      assert.deepStrictEqual(r.page.$$("#theme-pack option").map((o) => o.textContent), ["Hundred Acres", "Salty Suite", "Bair Necessities"]);
      assert.deepStrictEqual(r.page.$$("#setup-hotkeys .hk-row").map((x) => texts(x).join("")),
        ["Swap portsCtrlShiftS", "Left +1CtrlShift1"]);
      assert.match(texts(r.page.$("#hotkeys-hint")).join(""), /Shift\+X.*needs Ctrl/, "a chord that didn't bind says why");
      assert.strictEqual(r.page.$$("#setup-lan .u-url")[0].value, "http://100.70.1.2:5001/dock");
      assert.match(texts(r.page.$("#setup-files")).join(" "), /No token/);

      await until(() => /\(Ctrl\+Shift\+S\)$/.test(r.page.$("#btn-ports").title), "the swap key names its chord");
      assert.match(r.keys(0)[1].title, /\(Ctrl\+Shift\+1\)$/);
      assert.doesNotMatch(r.keys(1)[1].title, /Ctrl/, "an unbound action names none");
    } finally { r.close(); }
  });

  await test("setup: the theme switch repoints theme.css's @import and tells every overlay", async () => {
    const r = await rig();
    const file = path.join(THEME_DIR, "theme.css");
    const before = fs.readFileSync(file, "utf8");
    const heard = [];
    const overlayNsp = r.nsps["/overlay"];
    const emit = overlayNsp.emit;
    overlayNsp.emit = (event, payload) => { heard.push([event, payload]); return emit.call(overlayNsp, event, payload); };
    try {
      r.Dock.openBlock("theme");
      await until(() => r.page.$("#theme-pack").value === "hundred-acres", "the theme list");
      r.page.$("#theme-pack").value = "salty-suite";
      fire(r.page.$("#theme-pack"), "change");
      await until(() => heard.some(([e]) => e === "theme"), "the overlays told");
      assert.deepStrictEqual(heard.find(([e]) => e === "theme")[1], { pack: "salty-suite" });
      await sleep(30);
      assert.strictEqual(r.page.window.location.reloads, 0, "the dock hears the switch but doesn't reload (a draft would go)");

      const after = fs.readFileSync(file, "utf8");
      assert.strictEqual(activeThemePack(THEME_DIR), "salty-suite");
      // Only the @import changed; and it is still the file's first rule, or
      // the browser drops it and every overlay goes unstyled.
      assert.strictEqual(after, before.replace("./themes/hundred-acres/", "./themes/salty-suite/"));
      assert.match(after.replace(/\/\*[\s\S]*?\*\//g, "").trim(), /^@import url\("\.\/themes\/salty-suite\/theme\.css"\);$/);

      const bad = await fetch(`${r.base}/api/theme`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pack: "../../app" }),
      });
      assert.strictEqual(bad.status, 400, "a pack that isn't a folder under themes/ is refused");
      assert.strictEqual(activeThemePack(THEME_DIR), "salty-suite");

      // Bair Necessities: a series, not a pack. theme.css stays for the
      // Hundred Acres pages; the dock hides their controls; a pack switches back.
      const body = r.page.document.body;
      heard.length = 0;
      r.page.$("#theme-pack").value = "bair";
      fire(r.page.$("#theme-pack"), "change");
      await until(() => body.classList.contains("series-bair"), "Bair on");
      assert.strictEqual(activeThemePack(THEME_DIR), "salty-suite", "the Hundred Acres pack kept");
      assert.ok(!heard.some(([e]) => e === "theme"), "no overlay reloads");
      assert.strictEqual(r.page.$("#theme-pack").value, "bair");
      r.page.$("#theme-pack").value = "salty-suite";
      fire(r.page.$("#theme-pack"), "change");
      await until(() => !body.classList.contains("series-bair"), "Hundred Acres again");
      assert.ok(!heard.some(([e]) => e === "theme"), "the same pack: still no reload");
    } finally {
      fs.writeFileSync(file, before);
      r.close();
    }
  });

  await test("Start and Report only on a start.gg set; Clear score and Clear set work", async () => {
    const r = await rig();
    const gone = (id) => r.page.$(id).classList.contains("gone");
    try {
      r.store.clearSet();
      const none = "No start.gg set loaded";
      r.status({ currentSet: { canReport: false, canStart: false, reason: none, startReason: none } });
      await until(() => r.Dock.status && r.Dock.status.currentSet, "the status");
      assert.ok(gone("#btn-report") && gone("#btn-start"), "a manual set has nothing to report or start");
      assert.strictEqual(r.page.$("#strip-hint").textContent, "", "and no start.gg reason under it");

      r.store.loadSet(fresh(LOSERS_FINAL));
      r.status({ currentSet: { canReport: false, canStart: false, reason: "Score is tied (0–0)", startReason: "Set is already in progress on start.gg" } });
      await until(() => !gone("#btn-report"), "Report shows for a start.gg set");
      assert.ok(!gone("#btn-start") && r.page.$("#btn-start").disabled, "Start too, off once it's started: Report doesn't move");
      assert.match(r.page.$("#btn-start").title, /already in progress/);
      assert.strictEqual(r.page.$("#strip-hint").textContent, "", "a tie is no news");

      r.store.bump(0, 1);
      r.store.bump(1, 1);
      await until(() => !r.page.$("#btn-clear-score").disabled, "Clear score is on once there's a score");
      fire(r.page.$("#btn-clear-score"), "click");
      await until(() => r.store.scoreboard().games.length === 0, "0–0");
      assert.strictEqual(r.store.scoreboard().sides[0].players[0].tag, "Player2", "the names stay");
      await until(() => r.page.$("#btn-clear-score").disabled, "and it's off again at 0–0");

      fire(r.page.$("#btn-clear-set"), "click");
      assert.match(texts(r.page.$("#clear-confirm")).join(""), /Player2.*Player3/, "a start.gg set asks first");
      fire(r.button(r.page.$("#clear-confirm"), "Clear it"), "click");
      await until(() => r.store.scoreboard().setId === null, "cleared");
      await until(() => gone("#btn-report"), "and Report goes with it");
    } finally { r.close(); }
  });

  await test("a different player's name unlinks the start.gg set, with an Undo; capitalisation and the Player list don't ask", async () => {
    const r = await rig();
    const gone = (id) => r.page.$(id).classList.contains("gone");
    const commit = (input, v) => { input.focus(); input.value = v; fire(input, "input"); fire(input, "change"); input.blur(); };
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      r.store.bump(0, 1);
      await until(() => r.tagInput(0).value === "Player2" && !gone("#btn-report"), "a start.gg set");

      commit(r.tagInput(0), "PLAYER2");
      await until(() => r.store.scoreboard().sides[0].players[0].tag === "PLAYER2", "the correction landed");
      let sb = r.store.scoreboard();
      assert.strictEqual(sb.setId, LOSERS_FINAL.setId, "capitalisation alone keeps the set");
      assert.strictEqual(sb.sides[0].players[0].playerId, PLAYER2_ID, "and the player");

      // The Player list corrects the record, not the set: still linked.
      const ref = (await (await fetch(r.base + "/api/players?q=Player2")).json()).players[0];
      await fetch(r.base + "/api/players/update", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ref: ref.ref, tag: ref.tag, prefix: "NewTeam" }) });
      await until(() => r.store.scoreboard().sides[0].players[0].prefix === "NewTeam", "the prefix on stream");
      assert.strictEqual(r.store.scoreboard().setId, LOSERS_FINAL.setId, "a Player-list edit doesn't unlink");

      assert.ok(!r.page.$("#name-confirm .confirm"));

      commit(r.tagInput(1), "Somebody Else");
      fire(r.button(r.page.$("#name-confirm"), "Different player"), "click");
      await until(() => r.store.scoreboard().setId === null, "a different player unlinks the set");
      sb = r.store.scoreboard();
      assert.deepStrictEqual(sb.sides.map((s) => [s.entrantId, s.seed]), [[null, null], [null, null]], "no entrants or seeds");
      assert.strictEqual(sb.sides[1].players[0].playerId, null, "the renamed slot is no longer the start.gg player");
      assert.strictEqual(sb.sides[0].players[0].playerId, PLAYER2_ID, "the other side's player is untouched");
      assert.deepStrictEqual(sb.sides.map((s) => s.score), [1, 0], "the score stays");
      assert.strictEqual(sb.round, "Losers Final", "and the round");
      await until(() => gone("#btn-report"), "Report goes");
      assert.strictEqual(r.page.$(".side-sub").textContent, "", "the seed goes too");
      // The patch can beat the route's reply, which is what carries `detached`.
      await until(() => /unlinked/i.test(r.page.$("#toast-undo").textContent), "and the dock says why");
      await until(() => !r.page.$$(".set-row").some((x) => x.classList.contains("air")), "nothing in Up next is on air");
      r.channel.emit("slippi_clip_saved", { playerName: "Player2" });
      assert.match(r.page.$("#toast").textContent, /^Clip saved/, "beside the Undo, never in its place");
      fire(r.button(r.page.$("#toast-undo"), "Undo"), "click");
      await until(() => r.store.scoreboard().setId === LOSERS_FINAL.setId, "Undo links it again");
      assert.strictEqual(r.store.scoreboard().sides[1].players[0].tag, "Player3");
      assert.deepStrictEqual(r.store.scoreboard().sides.map((s) => s.score), [1, 0]);

      // A suggestion picked into the slot: the same player keeps the set, someone else unlinks it.
      const pickInto = async (who) => {
        const rec = (await (await fetch(r.base + "/api/players?q=" + who)).json()).players[0];
        return (await fetch(r.base + "/api/players/assign", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ side: 0, index: 0, ref: rec.ref, tag: rec.tag }) })).json();
      };
      r.store.loadSet(fresh(LOSERS_FINAL));
      r.store.setPlayer(0, 0, { prefix: "NewTeam" }); // as the Player list left it
      assert.strictEqual((await pickInto("Player2")).detached, false, "picking who's already there");
      assert.strictEqual(r.store.scoreboard().setId, LOSERS_FINAL.setId);
      assert.strictEqual((await pickInto("Commentator")).detached, true, "picking someone else");
      assert.strictEqual(r.store.scoreboard().setId, null);
    } finally { r.close(); }
  });

  await test("doubles: the toggle, a team colour instead of characters, back to singles asks", async () => {
    const r = await rig();
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      await until(() => r.tagInput(0).value === "Player2", "the set");
      assert.ok(r.side(0).querySelector(".char"), "singles: a character per player");
      assert.strictEqual(r.side(0).querySelectorAll(".swatch").length, 0);

      fire(r.page.$("#btn-doubles"), "click");
      await until(() => r.store.scoreboard().isDoubles, "doubles on the scoreboard");
      await until(() => r.side(1).querySelectorAll(".player").length === 2, "two players a side");
      assert.ok(r.page.$("#btn-doubles").classList.contains("lit"));
      assert.strictEqual(r.side(1).querySelectorAll(".char").length, 0, "no characters in doubles");
      assert.strictEqual(r.side(1).querySelectorAll(".prefix").length, 0, "no prefixes: the overlay shows tags alone");
      const swatches = () => r.side(1).querySelectorAll(".swatch");
      assert.strictEqual(swatches().length, 3, "red, blue, green");

      const blue = () => swatches().find((b) => b.classList.contains("blue"));
      fire(blue(), "click");
      await until(() => r.store.scoreboard().sides[1].color === "#1565C0", "the right side is blue");
      await until(() => blue().classList.contains("on"), "and its swatch lit");
      fire(blue(), "click");
      await until(() => r.store.scoreboard().sides[1].color === null, "tapping it again clears it");

      const bad = await fetch(r.base + "/api/side-color", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ side: 0, color: "purple" }),
      });
      assert.strictEqual(bad.status, 400, "only Melee's three");

      r.store.setPlayer(0, 1, { tag: "Partner" });
      await until(() => r.side(0).querySelectorAll(".tag")[1].value === "Partner", "the partner on the Scoreboard");
      fire(r.page.$("#btn-doubles"), "click");
      assert.match(texts(r.page.$("#clear-confirm")).join(""), /Partner/, "dropping a partner asks first");
      fire(r.button(r.page.$("#clear-confirm"), "Cancel"), "click");
      await sleep(20);
      assert.ok(r.store.scoreboard().isDoubles, "Cancel keeps doubles");

      fire(r.page.$("#btn-doubles"), "click");
      fire(r.button(r.page.$("#clear-confirm"), "Singles"), "click");
      await until(() => !r.store.scoreboard().isDoubles, "singles");
      await until(() => r.side(0).querySelector(".char"), "the characters are back");
    } finally { r.close(); }
  });

  await test("crew battle: drafted, saved and started from its block; the Scoreboard and the rosters run it", async () => {
    const r = await rig();
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      r.store.recordGame({ winnerSide: 0 });
      await until(() => r.scoreText(0) === "1", "a set with a game on it");
      r.Dock.openBlock("crew");
      await until(() => r.Dock.savedCrews, "the saved crews read");
      const card = (i) => r.page.$(`#crew-draft .crew-card.s${i}`);
      const type = (el, v) => { el.value = v; fire(el, "input"); };

      // The draft: typed tags — the app fills in what the player list knows.
      type(card(0).querySelector(".crew-name-in"), "ACRES");
      type(card(0).querySelector(".cm-tag"), "Player2");
      fire(r.button(card(0), "+ Member"), "click");
      type(card(0).querySelectorAll(".cm-tag")[1], "Zodd");
      type(card(1).querySelector(".crew-name-in"), "SALTY");
      type(card(1).querySelector(".cm-tag"), "Commentator");
      fire(r.button(card(0), "Save"), "click");
      await until(() => (r.Dock.savedCrews || []).length === 1, "the left crew saved");
      assert.deepStrictEqual(JSON.parse(JSON.stringify(r.Dock.savedCrews[0].members.map((m) => m.tag))), ["Player2", "Zodd"]);

      // Over a set with a game, Start asks first.
      fire(r.page.$("#btn-crew-start"), "click");
      assert.match(texts(r.page.$("#crew-start-confirm")).join(""), /1–0/);
      fire(r.button(r.page.$("#crew-start-confirm"), "Start anyway"), "click");
      await until(() => r.store.scoreboard().crew, "the crew battle on the scoreboard");
      const crew = r.store.scoreboard().crew;
      assert.deepStrictEqual([crew.teams[0].members[0].prefix, crew.teams[0].members[0].icon.codename, crew.teams[0].members[0].icon.skin],
        ["Team1", "fox", 2], "the player list's prefix and main");
      assert.strictEqual(crew.teams[1].members[0].pronoun, "he/him");

      // The Scoreboard: crews, stocks, nobody in.
      await until(() => r.page.$("#strip").classList.contains("crew"), "the Scoreboard in crew mode");
      await until(() => r.page.$("#crew-setup").hidden, "the draft put away");
      assert.strictEqual(r.side(0).querySelector(".crew-sub").textContent, "ACRES");
      assert.match(r.side(0).querySelector(".crew-in").textContent, /Nobody in/);
      assert.strictEqual(r.scoreText(0), "8");
      assert.ok(r.keys(0)[0].disabled && r.keys(0)[1].disabled, "± with nobody in");
      const post = (route, body) => fetch(r.base + route, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      assert.strictEqual((await post("/api/score", { side: 1, delta: -1 })).status, 409, "a stock taken from nobody");
      assert.strictEqual((await post("/api/player", { side: 0, tag: "Typed" })).status, 409, "a name typed over a crew");

      // Sent in from the roster; the Scoreboard's − is his stock.
      const row = (i, n) => r.page.$(`#crew-rosters .crew-card.s${i}`).querySelectorAll(".cm-row")[n];
      await until(() => row(0, 0), "the rosters drawn");
      fire(r.button(row(0, 0), "In"), "click");
      await until(() => r.side(0).querySelector(".crew-in").textContent === "Player2", "Player2 in on the Scoreboard");
      assert.ok(row(0, 0).classList.contains("active"));
      fire(r.keys(0)[0], "click");
      await until(() => r.scoreText(0) === "7", "a stock off the left");
      assert.strictEqual(row(0, 0).querySelector(".cm-stocks").textContent, "3");
      assert.ok(r.button(row(0, 0), "Take off the crew").disabled, "someone who has played can't be taken off");
      assert.ok(!r.button(row(0, 1), "Take off the crew").disabled);

      // A crew game the app couldn't apply is said in the dock.
      r.channel.emit("crew_notice", { ok: false, text: "Game started — nobody sent in for SALTY. Pick them before it ends" });
      assert.match(r.page.$("#toast").textContent, /nobody sent in for SALTY/);

      // Ended: a blank scoreboard, and the draft back as it was.
      fire(r.page.$("#btn-crew-end"), "click");
      fire(r.button(r.page.$("#crew-end-confirm"), "End it"), "click");
      await until(() => !r.store.scoreboard().crew, "the battle ended");
      await until(() => !r.page.$("#strip").classList.contains("crew"), "the Scoreboard back to a set");
      assert.strictEqual(r.tagInput(0).value, "", "the scoreboard is blank");
      assert.ok(!r.page.$("#crew-setup").hidden);
      assert.strictEqual(card(0).querySelector(".crew-name-in").value, "ACRES");

      // A saved crew loads into either side.
      const sel = card(1).querySelector(".crew-saved-sel");
      sel.value = "ACRES";
      fire(sel, "change");
      fire(r.button(card(1), "Load"), "click");
      assert.strictEqual(r.Dock.crewDraft.teams[1].name, "ACRES");
      assert.strictEqual(card(1).querySelectorAll(".cm-tag").length, 2);
    } finally { r.close(); }
  });

  await test("pages: a page shows its blocks, and the score and Report wherever the Scoreboard isn't", async () => {
    const r = await rig();
    const shown = () => r.page.$$("#cols [data-block]").map((n) => n.dataset.block);
    const pageKeys = () => r.page.$$("#page-keys .page-key");
    const line = r.page.$("#score-line");
    const report = line.querySelector("[data-proxy]");
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      r.store.bump(0, 1);
      r.status({ currentSet: { canReport: false, reason: "Score is tied" } });
      await until(() => r.scoreText(0) === "1", "the set");
      assert.deepStrictEqual(pageKeys().map((b) => b.textContent), ["Live", "Break", "Bracket", "Prep", "Wrap up"]);
      assert.deepStrictEqual(shown(), ["score", "upnext", "stats", "ports", "waiting"], "one column, without the blocks for a wide one");
      assert.ok(r.page.$('[data-block="ports"]').classList.contains("short"), "Ports on its main keys");
      assert.strictEqual(line.hidden, true);

      fire(pageKeys()[3], "click");
      assert.deepStrictEqual(shown(), ["event", "obs", "casters", "bestof", "roster"]);
      assert.strictEqual(pageKeys()[3].getAttribute("aria-selected"), "true");
      assert.strictEqual(line.hidden, false, "Prep has no Scoreboard");
      assert.deepStrictEqual(texts(r.page.$("#strip-summary")), ["Player2", "1–0", "Player3"], "tags alone: the line is narrow");
      assert.ok(report.disabled && !report.classList.contains("gone"), "a start.gg set that can't be reported yet");
      assert.match(report.title, /Score is tied/);

      r.status({ currentSet: { canReport: true } });
      await until(() => !report.disabled, "on once it can");
      fire(report, "click");
      assert.match(texts(r.page.$("#report-confirm")).join(""), /Player2.*1–0/);
      assert.ok(!r.page.$("#shelf #report-confirm"), "the question is asked in sight, not in the Scoreboard");
      fire(r.button(r.page.$("#report-confirm"), "Report anyway"), "click");
      await until(() => r.calls.report === 1, "one report");

      // Folded, the Scoreboard says no more than when it isn't there.
      fire(r.page.document, "keydown", { key: "1", target: r.page.document.body });
      assert.deepStrictEqual([shown()[0], line.hidden], ["score", true], "1 is the first page");
      const foldKey = r.page.$("#strip .fold-btn");
      fire(foldKey, "click");
      assert.strictEqual(line.hidden, false);
      fire(foldKey, "click");

      r.page.$("#page").clientWidth = 1100;
      r.Dock.goTo("live");
      assert.deepStrictEqual(r.page.$("#cols").children.map((c) => c.children.map((n) => n.dataset.block)),
        [["score", "ports", "waiting", "casters"], ["upnext", "camera"], ["stats", "clips", "queue"]], "three columns");
      r.Dock.goTo("break");
      assert.strictEqual(r.page.window.localStorage.getItem("dock.page.hundred-acres"), "break", "this device opens on it next time");
    } finally { r.close(); }
  });

  await test("a layout saved on another dock waits for the field being typed in; a block this app doesn't have is left out", async () => {
    const r = await rig();
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      await until(() => r.tagInput(0).value === "Player2", "the set");
      const tag = r.tagInput(0);
      tag.focus();
      tag.value = "Play";
      fire(tag, "input");
      const url = `${r.base}/api/dock-layout`;
      const ha = (await (await fetch(url)).json()).layouts["hundred-acres"];
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ series: "hundred-acres", ...ha, keys: ["report", "later-key"],
          pages: [{ id: "desk", name: "Desk", blocks: [{ id: "later-block", col: 1 }, { id: "casters", col: 1 }] }] }) });
      assert.strictEqual(res.status, 200);
      await until(() => r.page.$("#page-keys").textContent === "Desk", "the new page on the bar");
      assert.ok(r.Dock.isShown("score"), "the Scoreboard stays under the typing");
      assert.strictEqual(tag.value, "Play");
      tag.blur();
      await until(() => !r.Dock.isShown("score"), "then it goes");
      assert.deepStrictEqual(r.page.$$("#cols [data-block]").map((n) => n.dataset.block), ["casters"]);
      assert.deepStrictEqual(r.page.$$("#score-keys [data-score-key]").map((n) => n.dataset.scoreKey), ["report"]);
      assert.ok(r.page.$("#score-more #btn-sides"), "a key off the row is under More keys");
    } finally { r.close(); }
  });

  await test("editing pages: a draft on this dock, undone step by step, and every dock's once it's saved", async () => {
    const r = await rig();
    const at = (what) => r.page.$(`[data-edit="${what}"]`);
    const press = (what) => { const el = at(what); el.focus(); fire(el, "click"); };
    const focused = () => r.page.document.activeElement.dataset.edit;
    const columns = () => r.page.$("#cols").elementChildren.map((c) => c.elementChildren.map((n) => n.dataset.box).filter(Boolean).join(" "));
    const pageNames = () => r.page.$$("#page-keys .page-key").map((b) => b.textContent);
    const undo = r.page.$("#btn-edit-undo");
    const url = `${r.base}/api/dock-layout`;
    const inApp = async () => (await (await fetch(url)).json()).layouts["hundred-acres"];
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      r.page.$("#page").clientWidth = 1100;
      r.Dock.goTo("live");
      fire(r.page.$("#btn-edit"), "click");
      assert.deepStrictEqual(columns(), ["score ports waiting casters", "upnext camera", "stats clips queue"]);
      assert.ok(r.page.$("#strip").inert, "the Scoreboard on the page can't be pressed by mistake");
      assert.strictEqual(r.page.$("#score-line").hidden, false, "so the score and Report are above it");
      r.Dock.openBlock("score");
      assert.ok(r.page.$("#block-slot #strip") && !r.page.$("#strip").inert, "and it still works, over the page");
      r.Dock.closeSheet();
      assert.ok(undo.disabled);

      press("down:score");
      assert.strictEqual(columns()[0], "ports score waiting casters");
      assert.strictEqual(focused(), "down:score", "ready to press again");
      press("options:upnext");
      press("true-short:upnext");
      press("3-col:upnext");
      assert.deepStrictEqual(columns().slice(1), ["camera", "upnext stats clips queue"]);
      press("off:camera");
      assert.strictEqual(columns()[1], "");
      assert.strictEqual(r.page.document.activeElement, undo, "the way back from taking a block off");
      fire(undo, "click");
      assert.strictEqual(columns()[1], "camera");

      press("more:2");
      press("add:obs");
      assert.strictEqual(at("add:obs").getAttribute("aria-pressed"), "true");
      r.Dock.closeSheet();
      assert.strictEqual(columns()[1], "camera obs");

      press("key:k-clip");
      press("left:k-clip");
      press("keyoff:k-clip");
      press("key:k-doubles");
      assert.deepStrictEqual(r.page.$$("#score-keys [data-score-key]").map((n) => n.dataset.scoreKey), ["sides", "ports", "detect", "start", "report", "stats", "doubles"]);

      // Dragged between two blocks in the first column, then a drag called off.
      const box = (id) => r.page.$(`[data-box="${id}"]`);
      const grid = r.page.$("#cols");
      const grip = () => box("stats").querySelector(".edit-grip");
      grid.elementChildren.forEach((c, i) => { c.getBoundingClientRect = () => ({ left: i * 300, right: i * 300 + 290 }); });
      ["ports", "score", "casters"].forEach((id, i) => { box(id).getBoundingClientRect = () => ({ top: i * 100, height: 90 }); });
      fire(grip(), "pointerdown", { pointerId: 7, button: 0, clientX: 700, clientY: 10 });
      fire(grid, "pointermove", { pointerId: 7, clientX: 50, clientY: 150 });
      fire(grid, "pointermove", { pointerId: 9, clientX: 50, clientY: 5 }); // another finger
      fire(grid, "pointerup", { pointerId: 7, clientX: 50, clientY: 150 });
      assert.strictEqual(columns()[0], "ports score waiting stats casters");
      fire(grip(), "pointerdown", { pointerId: 7, button: 0, clientX: 50, clientY: 210 });
      fire(grid, "pointermove", { pointerId: 7, clientX: 700, clientY: 5 });
      fire(r.page.document, "keydown", { key: "Escape", target: r.page.document.body });
      assert.strictEqual(columns()[0], "ports score waiting stats casters", "Escape puts it back");

      fire(r.page.$("#btn-pages"), "click");
      press("helper:0");
      assert.deepStrictEqual(r.page.$$("#cols [data-box]").map((n) => n.dataset.box), ["clips", "queue", "cliprule"], "a ready-made page, up at once");
      fire(r.page.$("#block-sheet-undo"), "click");
      const opens = at("follow:report");
      assert.strictEqual(opens.value, "break");
      opens.value = "wrap";
      fire(opens, "change");
      press("pcopy:p-live");
      press("poff:p-break");
      const name = at("name:p-p1");
      name.value = "Desk";
      fire(name, "change");
      press("pup:p-p1");
      assert.deepStrictEqual(pageNames(), ["Desk", "Live", "Bracket", "Prep", "Wrap up"]);
      r.Dock.closeSheet();

      // Nothing has left this dock; another one's save is a question, and the show can still change series.
      const start = await inApp();
      assert.strictEqual(start.rev, 0);
      await fetch(url, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ series: "hundred-acres", ...start, pages: start.pages.slice(0, 1) }) });
      r.series.set("bair");
      await until(() => pageNames().includes("Soon"), "Bair's pages");
      assert.ok(r.page.$("#edit-line").hidden && !r.page.$("#strip").inert);
      r.series.set("hundred-acres");
      await until(() => pageNames()[0] === "Desk", "the draft, where it was left");

      const ask = r.page.$("#edit-ask");
      fire(r.page.$("#btn-edit-save"), "click");
      await until(() => /Another device saved/.test(ask.textContent), "the question");
      assert.strictEqual((await inApp()).pages.length, 1, "theirs stands until it's answered");
      fire(r.button(ask, "Take theirs"), "click");
      assert.deepStrictEqual(pageNames(), ["Live"]);
      fire(r.button(r.page.$("#toast-undo"), "Undo"), "click");
      assert.strictEqual(pageNames()[0], "Desk", "the draft again");
      fire(r.page.$("#btn-edit-save"), "click");
      await until(() => ask.firstChild, "asked again");
      r.series.set("bair");
      await until(() => !ask.firstChild, "not a question about Bair's pages");
      r.series.set("hundred-acres");
      await until(() => pageNames()[0] === "Desk", "back to the draft");
      fire(r.page.$$("#page-keys .page-key")[2], "click");
      assert.match(r.page.$("#edit-text").textContent, /^Editing Bracket\./);
      fire(r.page.$("#btn-edit-save"), "click");
      await until(() => ask.firstChild, "asked when it's saved");
      fire(r.button(ask, "Save mine"), "click");
      await until(() => r.page.$("#edit-line").hidden, "saved");
      const mine = await inApp();
      assert.deepStrictEqual([mine.rev, mine.pages.map((p) => p.name)], [2, ["Desk", "Live", "Bracket", "Prep", "Wrap up"]]);
      assert.deepStrictEqual(mine.pages.map((p) => p.follow), [null, "game", null, null, "report"], "a copy never opens by itself as well as its original");
      assert.deepStrictEqual(mine.pages[1].blocks.find((b) => b.id === "upnext"), { id: "upnext", col: 3, short: true, wide: false, pin: false });

      // Theirs, from Earlier saves: into a draft, like any other change.
      fire(r.page.$("#btn-edit"), "click");
      fire(r.page.$("#btn-pages"), "click");
      await until(() => r.button(r.page.$("#page-history"), "Bring back"), "the earlier save");
      fire(r.button(r.page.$("#page-history"), "Bring back"), "click");
      assert.deepStrictEqual(pageNames(), ["Live"]);
      fire(r.page.$("#btn-edit-cancel"), "click");
      assert.strictEqual(pageNames().length, 5);
      fire(r.page.$("#btn-edit"), "click");
      fire(r.page.$("#btn-edit-save"), "click");
      assert.ok(r.page.$("#edit-line").hidden, "nothing changed, so nothing to save");
      assert.strictEqual((await inApp()).rev, 2);
    } finally { r.close(); }
  });

  await test("any block opens over the page and goes back; every one folds, and stays folded in the next dock", async () => {
    const r = await rig();
    const sheet = r.page.$("#block-sheet");
    const card = (id) => r.page.$(`[data-block="${id}"]`);
    const folds = () => JSON.parse(r.page.window.localStorage.getItem("dock.folds") || "{}");
    try {
      const cards = r.page.$$("[data-block]");
      assert.ok(cards.length > 30, `only ${cards.length} blocks`);
      for (const c of cards) {
        const btn = c.querySelector(".card-head .fold-btn");
        assert.ok(btn && btn.querySelector(".label"), `${c.dataset.block}: its name is the fold key`);
        fire(btn, "click");
        assert.ok(c.classList.contains("folded"), `${c.dataset.block} folds`);
        assert.strictEqual(btn.getAttribute("aria-expanded"), "false");
      }
      assert.strictEqual(Object.keys(folds()).length, cards.length, "each remembered");

      r.status({ portMapping: { method: "character", ports: [{ port: 0, side: 0, slot: 0, name: "Player2" }, { port: 3, side: 1, slot: 0, name: "Player3" }] } });
      await until(() => r.page.$("#sum-ports").textContent === "P1 Player2 · P4 Player3", "what a folded block says");

      fire(r.page.$("#btn-all-blocks"), "click");
      const names = () => r.page.$$("#block-groups .b-name").map((n) => n.textContent);
      assert.ok(names().includes("Hotkeys") && !names().includes("Channel"), "every block but Bair's");
      r.page.$("#block-find").value = "keys hot";
      fire(r.page.$("#block-find"), "input");
      assert.deepStrictEqual(names(), ["Hotkeys"], "the words in any order");
      fire(r.page.$("#block-groups .block-row"), "click");
      assert.ok(r.page.$('#block-slot [data-block="hotkeys"]'));
      assert.ok(!card("hotkeys").classList.contains("folded"), "open to be read");
      assert.strictEqual(r.page.$("#dock").inert, true);
      fire(r.page.document, "keydown", { key: "Escape", target: sheet });
      assert.ok(!sheet.classList.contains("open") && !r.Dock.isShown("hotkeys"));
      assert.strictEqual(r.page.$("#dock").inert, false);
      assert.ok(card("hotkeys").classList.contains("folded") && folds().hotkeys, "and folded where it's kept");

      // One already on the page is shown there, unfolded for good.
      r.Dock.openBlock("upnext");
      assert.ok(!sheet.classList.contains("open") && !card("upnext").classList.contains("folded") && !folds().upnext);
      r.Dock.openBlock("channel");
      assert.ok(!r.Dock.isShown("channel"), "Bair's blocks aren't there with Hundred Acres on");
    } finally { r.close(); }
  });

  await test("Settings: every settings block in its group, under the score and Report; a problem's key goes to the block that settles it", async () => {
    const r = await rig();
    const shown = () => r.page.$$("#cols [data-block]").map((n) => n.dataset.block);
    const settingsKey = r.page.$("#btn-settings");
    const sheet = r.page.$("#block-sheet");
    const fix = () => r.button(r.page.$("#alerts"), "OBS connection");
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      r.status({ currentSet: { canReport: true } });
      await until(() => r.tagInput(0).value === "Player2", "the set");
      fire(settingsKey, "click");
      assert.deepStrictEqual(shown(), ["device"], "This device first");
      assert.strictEqual(r.page.$("#score-line").hidden, false);
      assert.ok(!r.page.$("#page-keys .page-key.on"), "no page is up");

      const inSettings = () => r.page.$$("#settings-groups button").flatMap((b) => { fire(b, "click"); return shown(); }).sort();
      const wanted = (series) => Blocks.BLOCKS.filter((b) => b.settings && (!b.series || b.series === series)).map((b) => b.id).sort();
      assert.deepStrictEqual(inSettings(), wanted("hundred-acres"));

      // The series is changed from in here: Settings stays up, with that series' blocks.
      const isBair = () => r.page.document.body.classList.contains("series-bair");
      r.series.set("bair");
      await until(isBair, "Bair");
      assert.strictEqual(r.page.$("#settings-head").hidden, false);
      assert.deepStrictEqual(inSettings(), wanted("bair"));
      r.series.set("hundred-acres");
      await until(() => !isBair(), "Hundred Acres again");

      r.status({ obsHealth: { monitor: true, connected: false, inputs: [], stream: {}, record: {}, fps: {}, lights: {},
        issues: [{ id: "obs-down", light: "obs", level: "error", text: "Can't reach OBS", fix: { label: "OBS connection", action: "open-block", input: "obsconn" } }] } });
      await until(fix, "the problem");
      fire(fix(), "click");
      assert.deepStrictEqual(shown(), ["obsconn", "scenes"], "from Settings, to its group");
      assert.ok(!sheet.classList.contains("open"));

      fire(settingsKey, "click");
      assert.deepStrictEqual([shown()[0], r.page.$("#settings-head").hidden], ["score", true], "pressed again, back to the page");
      fire(fix(), "click");
      assert.ok(sheet.classList.contains("open") && r.page.$('#block-slot [data-block="obsconn"]'), "from a page, over it");
      r.Dock.closeSheet();

      // Two streams on start.gg and neither known to be ours: trying again can't work, picking one can.
      const mark = r.page.$("#stream-mark");
      r.channel.emit("bracket_ops", { enabled: true, event: { name: "Melee Singles" }, stream: null, streams: [{ id: 1, name: "One" }, { id: 2, name: "Two" }],
        settings: { markOnStream: true, streamName: "" }, lastMark: null, queue: [], sets: [], recent: [] });
      await until(() => mark.textContent === "Not on stream", "the set's stream mark");
      fire(mark, "click");
      assert.ok(r.page.$('#block-slot [data-block="ourstream"]'));
      r.Dock.closeSheet();

      fire(settingsKey, "click");
      assert.deepStrictEqual(shown(), ["obsconn", "scenes"], "the group it was on");
      fire(r.page.$("#btn-edit"), "click");
      assert.ok(r.page.$("#settings-head").hidden && r.page.$('[data-box="score"]'), "Edit pages edits the page, not Settings");
    } finally { r.close(); }
  });

  await test("what to do next: the Scoreboard's line names the key, which is lit; the line carries it when it isn't in the row", async () => {
    const r = await rig();
    const line = r.page.$("#next-step");
    const lit = () => r.page.$$("#score-keys .next").map((b) => b.dataset.scoreKey);
    try {
      await until(() => /Load tonight's event/.test(line.textContent), "nothing loaded");
      fire(r.button(line, "Tonight's event"), "click");
      assert.ok(r.page.$('#block-slot [data-block="event"]'), "a key to a block that isn't on the page");
      r.Dock.closeSheet();

      r.store.loadSet(fresh(LOSERS_FINAL));
      r.status({ currentSet: { canStart: true, canReport: true } });
      await until(() => /Press Start/.test(line.textContent), "Start");
      assert.deepStrictEqual(lit(), ["start"]);
      r.store.setScore(0, 3);
      await until(() => /The set is over/.test(line.textContent), "won by its best-of");
      assert.deepStrictEqual(lit(), ["report"]);
      assert.ok(!line.querySelector("button"), "Report is in the row");
      const onLine = r.page.$("#score-line [data-proxy]");
      await until(() => onLine.classList.contains("next"), "and lit wherever it is");

      const url = `${r.base}/api/dock-layout`;
      const ha = (await (await fetch(url)).json()).layouts["hundred-acres"];
      await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ series: "hundred-acres", ...ha, keys: ["sides"] }) });
      await until(() => r.button(line, "Report"), "Report on the line, now it's under More keys");
      fire(r.button(line, "Report"), "click");
      assert.match(r.page.$("#report-confirm").textContent, /Player2 wins 3–0/);

      const { setId, sides } = r.store.scoreboard();
      r.store.markReported(setId, { [sides[0].entrantId]: 3, [sides[1].entrantId]: 0 });
      await until(() => /^Reported\./.test(line.textContent), "reported");
      // Taken back on start.gg: it's to be reported again.
      const ops = (status) => r.channel.emit("bracket_ops", { enabled: true, event: { name: "Melee Singles" }, stream: null, streams: [], settings: {}, lastMark: null, queue: [], recent: [],
        sets: [{ setId: String(setId), status, slots: [{ name: "Player2" }, { name: "Player3" }] }] });
      ops("live");
      assert.match(line.textContent, /Send it to start\.gg/);

      const steps = r.page.$("#device-steps");
      assert.strictEqual(steps.checked, true);
      steps.checked = false;
      fire(steps, "change");
      assert.strictEqual(line.hidden, true, "off on this device");
      await until(() => !r.page.$$(".next").length, "and no key lit");
      assert.strictEqual(JSON.parse(r.page.window.localStorage.getItem("dock.device")).steps, false);
    } finally { r.close(); }
  });

  await test("Follow opens a page for a game starting or a set reported, never under someone busy; a locked device can't edit pages", async () => {
    const r = await rig();
    const up = () => r.page.$("#page-keys .page-key.on")?.textContent;
    const set = (name, on) => { const box = r.page.$(`#device-${name}`); box.checked = on; fire(box, "change"); };
    const start = () => r.channel.emit("slippi_game_start", { players: {}, isDoubles: false });
    const end = () => r.channel.emit("slippi_game_end", { winner: 1 });
    const report = () => r.channel.emit("set_reported", { setId: 1 });
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      r.store.bump(0, 1);
      r.status({ currentSet: { canReport: true } });
      await until(() => r.scoreText(0) === "1", "the set");
      report();
      assert.strictEqual(up(), "Live", "off until it's asked for");

      set("follow", true);
      report();
      assert.strictEqual(up(), "Break");
      start();
      assert.strictEqual(up(), "Live");
      r.Dock.goTo("break");
      start(); // the ports swapped mid-game
      r.page.socket.receive("disconnect");
      start(); // and the connection back
      assert.strictEqual(up(), "Break", "the same game isn't a new one");
      end();

      const stays = (why) => { start(); end(); assert.strictEqual(up(), "Break", why); };
      fire(r.page.$("#score-line [data-proxy]"), "click");
      assert.ok(r.page.$("#report-confirm .confirm"));
      stays("a question is waiting");
      fire(r.button(r.page.$("#report-confirm"), "Cancel"), "click");
      const tag = r.page.$("#btn-caster-add");
      fire(tag, "click");
      stays("a caster is being typed in");
      r.page.document.activeElement.blur();
      stays("and isn't on stream yet");
      fire(r.page.$("#btn-casters-revert"), "click");
      r.Dock.openBlock("obs");
      stays("a block is open");
      r.Dock.closeSheet();
      fire(r.page.$("#btn-edit"), "click");
      stays("the pages are being edited");
      fire(r.page.$("#btn-edit-cancel"), "click");
      start();
      assert.strictEqual(up(), "Live", "nobody's busy");

      set("locked", true);
      fire(r.page.$("#btn-edit"), "click");
      assert.strictEqual(r.page.$("#edit-line").hidden, true);
      assert.match(r.page.$("#toast").textContent, /This device can't edit pages/);
    } finally { r.close(); }
  });

  await test("What's this? reads a key out in place of pressing it; the page keys and the questions still work", async () => {
    const r = await rig();
    const tip = r.page.$("#tip");
    // The document hears a press before the key does: caught there, the key never does.
    const caught = (target, type = "pointerup") => {
      let stopped = false;
      fire(r.page.document, type, { target, pointerType: "touch", detail: 1, stopPropagation() { stopped = true; } });
      return stopped;
    };
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      await until(() => r.tagInput(0).value === "Player2", "the set");
      const ports = r.page.$("#btn-ports");
      assert.ok(!caught(ports, "click"), "off, nothing is caught");
      fire(r.page.$("#btn-explain"), "click");
      assert.strictEqual(r.page.$("#explain-line").hidden, false);
      assert.ok(["pointerdown", "mousedown", "click", "contextmenu"].every((type) => caught(ports, type)));
      assert.ok(caught(ports));
      assert.match(tip.textContent, /^Swap ports.*wrong player/);
      assert.ok(tip.classList.contains("on"));
      caught(r.page.$("#set-filter"));
      assert.strictEqual(tip.textContent, "Find a player or roundPart of Up next: Sets that can be played now. Tap one to load it");
      caught(r.page.$("#sets-list"));
      assert.strictEqual(tip.textContent, "Up nextSets that can be played now. Tap one to load it");
      assert.ok(!caught(r.page.$("#page-keys .page-key"), "click") && !caught(r.page.$("#report-confirm"), "click"));

      fire(r.page.document, "keydown", { key: "Escape", target: r.page.document.body });
      assert.ok(r.page.$("#explain-line").hidden && !tip.classList.contains("on") && !caught(ports, "click"), "Escape ends it");
    } finally { r.close(); }
  });

  await test("the Soon page is Bair's; its rows act by id, and a push leaves an open form alone", async () => {
    const r = await rig();
    try {
      const onBar = () => r.page.$$("#page-keys .page-key").map((n) => n.textContent);
      const rows = () => r.page.$("#soon-lines-rows").querySelectorAll(".soon-row");
      const names = () => rows().map((n) => n.querySelector(".s-name").textContent);
      const rowOf = (name) => rows().find((n) => n.querySelector(".s-name").textContent === name);
      const press = (name, label) => fire(r.button(rowOf(name), label), "click");

      assert.ok(!onBar().includes("Soon"), "no Soon page with Hundred Acres on");
      r.Dock.goTo("prep");

      r.series.set("bair");
      r.bairSoon.start();
      await until(() => onBar().includes("Soon"), "the Soon page with Bair on");
      for (const text of ["One", "Two", "Three"]) r.bairSoon.saveItem({ list: "lines", text });
      r.Dock.goTo("soon");
      await until(() => rows().length === 3, "the lines");

      const form = () => r.page.$("#soon-lines-rows").querySelector(".soon-form");
      press("Two", "Edit");
      fire(r.button(form(), "Move up"), "click");
      await until(() => r.bairSoon.snapshot().lines.items.map((i) => i.text).join() === "Two,One,Three", "the new order in the app");
      fire(r.button(form(), "Cancel"), "click");
      press("Three", "Skip");
      await until(() => rowOf("Three").classList.contains("skipped"), "Three skipped");
      press("Three", "Show");
      await until(() => rowOf("Three").classList.contains("now"), "a skipped row still shows");

      // A form open and half typed, while another dock reorders and deletes.
      press("One", "Edit");
      const input = form().querySelector("input");
      input.value = "One more";
      fire(input, "input");
      const items = () => r.bairSoon.snapshot().lines.items;
      const id = items().find((i) => i.text === "One").id;
      r.bairSoon.order({ list: "lines", ids: items().map((i) => i.id).reverse() });
      await until(() => names()[0] === "Three", "the other dock's order");
      assert.strictEqual(form().querySelector("input"), input, "the same field, not a new one");
      assert.strictEqual(input.value, "One more");
      assert.ok(items().some((i) => i.text === "One"), "nothing sent before Save");
      r.bairSoon.removeItem({ list: "lines", id });
      await until(() => /Deleted on another dock/.test(texts(form()).join(" ")), "the form says its row is gone");
      fire(r.button(form(), "Save"), "click");
      await until(() => !form() && names().includes("One more"), "Save adds it back");

      // Each series keeps the page this dock had open on it.
      const now = () => r.page.$("#page-keys .page-key.on").textContent;
      r.series.set("hundred-acres");
      await until(() => now() === "Prep", "Hundred Acres, where it was");
      assert.ok(!r.Dock.isShown("soonlines"));
      r.series.set("bair");
      await until(() => now() === "Soon", "and Bair");
    } finally { r.close(); }
  });

  await test("a stream set's games land in Stream sets when it closes; its fixes go through the real history", async () => {
    const r = await rig();
    try {
      r.store.loadSet(fresh(LOSERS_FINAL));
      r.store.recordGame({ winnerSide: 0, characters: [[{ codename: "fox", name: "Fox", skin: 0 }], [{ codename: "marth", name: "Marth", skin: 0 }]],
        replay: { file: path.join(TMP, "Game_1.slp"), players: [[{ port: 0, characterId: 2, costume: 0 }], [{ port: 1, characterId: 9, costume: 0 }]], teamIds: [null, null] } });
      r.store.bump(0, 1); // a game scored by hand
      r.Dock.openBlock("replays");
      // On the scoreboard: listed only once it's reported or closed.
      r.store.clearSet();
      await until(() => r.page.$("#replays-list").querySelectorAll(".replay-set").length === 1, "the closed set in the list");
      const card = r.page.$("#replays-list").querySelector(".replay-set");
      assert.match(card.querySelector(".replay-who").textContent, /Player2 2–0 Player3/);
      const files = card.querySelectorAll(".replay-game .file").map((f) => f.textContent);
      assert.deepStrictEqual(files, ["Game_1.slp", "scored by hand — no replay"]);
      assert.match(card.querySelector(".replay-state").textContent, /Game 2 has no replay file/);
      assert.ok(!r.button(card, "Upload"), "an incomplete set can't be uploaded");
      // Take the hand-scored game out: the set is complete, and Upload appears.
      const remove = card.querySelectorAll(".replay-game")[1].querySelector(".ico-off");
      fire(remove, "click");
      await until(() => r.page.$("#replays-list").querySelectorAll(".replay-game").length === 1, "the game removed");
      const after = r.page.$("#replays-list").querySelector(".replay-set");
      fire(r.button(after, "Upload"), "click");
      await until(() => r.calls.upload.length === 1, "the upload queued");
      assert.strictEqual(r.calls.upload[0], String(LOSERS_FINAL.setId));
      assert.strictEqual(r.replays.sets.get(LOSERS_FINAL.setId).edited, true);
    } finally { r.close(); }
  });

  await test("Hands-off: its switch, the set tapped for the games played, who was who, and a mistaken tap taken off", async () => {
    const r = await rig({ hands: true });
    const { hands, store } = r;
    const ask = r.page.$("#hands-off-ask");
    const line = r.page.$("#hands-line");
    const pick = (root, set) => root.querySelectorAll(".hands-set").find((b) => b.dataset.key.endsWith(`:${set.setId}`));
    try {
      const [a, b] = hands.open();
      for (const s of [a, b]) hands.main(s, ["Fox", "Marth"]);
      const key = r.page.$("#btn-hands-off");
      assert.strictEqual(line.hidden, true, "off: nothing more on the Scoreboard");
      fire(key, "click");
      await until(() => key.getAttribute("aria-pressed") === "true" && r.page.$("#rule-hands-off").checked, "on, in both places");

      await hands.play(["Marth", "Fox"], 1);
      await until(() => ask.querySelectorAll(".hands-set").length >= 2, "both sets that fit");
      fire(r.button(ask, "Another set…"), "click");
      await until(() => ask.querySelector("input"), "the search");
      const input = ask.querySelector("input");
      input.value = b.names[0];
      fire(input, "input");
      await hands.play(["Marth", "Fox"], 0);
      await until(() => r.scoreText(0) === "1" && r.scoreText(1) === "1", "a game meanwhile");
      assert.strictEqual(ask.querySelector("input"), input, "the search is still the one being typed in");
      fire(pick(ask, b), "click");
      await until(() => store.scoreboard().setId === b.setId, "on the set tapped");
      assert.deepStrictEqual(store.scoreboard().games.length, 2);
      await until(() => !ask.children.length && /Named by hand/.test(line.textContent), "the question gone");

      fire(r.button(line, "Wrong set"), "click");
      await until(() => store.scoreboard().setId === null && ask.querySelector(".hands-ask"), "asked again");
      assert.strictEqual(store.scoreboard().games.length, 2, "with its games");
      assert.ok(pick(ask, a) && !pick(ask, b), "and not that one again");

      // A set neither plays these on: the app can't say who was who.
      const c = hands.open()[2];
      hands.main(c, ["Peach", "Peach"]);
      fire(r.button(ask, "Another set…"), "click");
      await until(() => ask.querySelector("input"), "the search");
      ask.querySelector("input").value = c.names[0];
      fire(ask.querySelector("input"), "input");
      fire(pick(ask, c), "click");
      await until(() => /Who played Marth on port 1/.test(ask.textContent), "who was who");
      const two = ask.querySelectorAll(".key-row .key");
      const second = two[1].textContent;
      fire(two[1], "click");
      await until(() => store.scoreboard().setId === c.setId, "named");
      assert.strictEqual(store.scoreboard().sides[0].players[0].tag, second, "port 1 is on the left");
      assert.ok(!line.querySelector(".hands-why"), "a tap needs no reason");

      // One the app names itself says why.
      const own = await rig({ hands: true });
      try {
        const [d] = own.hands.open();
        own.hands.main(d, ["Yoshi", "Pikachu"]);
        assert.ok(own.hands.handsOff.setOn(true).ok);
        await own.hands.start(["Yoshi", "Pikachu"]);
        await until(() => /plays Yoshi/.test(own.page.$("#hands-line .hands-why")?.textContent), "why it's this set");
      } finally { own.close(); }
    } finally { r.close(); }
  });

  await test("Hands-off: a set left unnamed waits in its block, dropped only once it's confirmed; friendlies say so on every page", async () => {
    const r = await rig({ hands: true });
    const { hands } = r;
    const ask = r.page.$("#hands-off-ask");
    const list = r.page.$("#waiting-list");
    try {
      const [a, b] = hands.open();
      for (const s of [a, b]) hands.main(s, ["Fox", "Marth"]);
      assert.ok(hands.handsOff.setOn(true).ok);
      await hands.play(["Fox", "Marth"], 0);
      await hands.play(["Falco", "Ness"], 0);
      await until(() => list.querySelectorAll(".waiting-row").length === 1, "the first pair's game waits");
      assert.match(list.textContent, /1–0/);
      fire(r.button(list, "Drop it"), "click");
      assert.strictEqual(hands.handsOff.snapshot().waiting.length, 1, "asks first");
      fire(r.button(list, "Drop them"), "click");
      await until(() => /^None/.test(list.textContent), "dropped");

      r.Dock.goTo("prep");
      fire(r.button(ask, "Friendlies"), "click");
      await until(() => /1 game not scored/.test(ask.textContent), "said on a page without the Scoreboard");
      await hands.play(["Falco", "Ness"], 0);
      await until(() => /2 games not scored/.test(ask.textContent), "counted");
      fire(r.button(ask, "It's a set"), "click");
      await until(() => /Which set is this/.test(ask.textContent), "back to asking");
      assert.strictEqual(r.store.scoreboard().games.length, 2);
    } finally { r.close(); }
  });

  await test("a layout is saved for every dock; one edited from an older save is refused, and a bad file is kept aside", async () => {
    const r = await rig();
    try {
      const heard = [];
      for (const ns of ["/dock", "/overlay"]) r.nsps[ns].sockets.add({ deliver: (ev) => ev === "dock-layout" && heard.push(ns) });
      const url = `${r.base}/api/dock-layout`;
      const save = async (body) => {
        const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
        return { code: res.status, ...(await res.json()) };
      };
      const start = (await (await fetch(url)).json()).layouts;
      const ha = start["hundred-acres"];
      assert.strictEqual(ha.rev, 0, "the shipped pages");

      // "later-block" is from a newer version of the app: not ours to throw away.
      const live = { ...ha.pages[0], name: " Desk ", blocks: [{ id: "score", col: 1 }, { id: "later-block", col: 2 }] };
      const saved = await save({ series: "hundred-acres", ...ha, pages: [live] });
      assert.strictEqual(saved.code, 200, saved.error);
      assert.deepStrictEqual(heard, ["/dock"]);
      const now = saved.layouts["hundred-acres"];
      assert.deepStrictEqual([now.rev, now.pages[0].name, now.pages[0].blocks.map((b) => b.id)], [1, "Desk", ["score", "later-block"]]);
      assert.deepStrictEqual(saved.layouts.bair, start.bair, "Bair's pages are its own");

      const stale = await save({ series: "hundred-acres", ...ha });
      assert.strictEqual(stale.code, 409);
      assert.deepStrictEqual(stale.layouts["hundred-acres"], now, "with the layout that beat it");
      const twice = await save({ series: "hundred-acres", ...now, pages: [{ ...live, blocks: [live.blocks[0], live.blocks[0]] }] });
      assert.deepStrictEqual([twice.code, twice.error], [400, "Desk has score on it twice"]);
      assert.strictEqual(heard.length, 1, "a refused save tells nobody");

      await save({ series: "hundred-acres", ...now, keys: ["report"] });
      const { layouts, history } = await (await fetch(`${url}?history=1`)).json();
      assert.deepStrictEqual(history["hundred-acres"].map((h) => [h.rev, h.pages]), [[1, now.pages]], "what the save replaced");
      assert.deepStrictEqual(new DockLayout(r.layoutFile).snapshot(), layouts, "the same after a restart");

      const older = JSON.parse(fs.readFileSync(r.layoutFile, "utf8"));
      const from = older.series["hundred-acres"];
      from.known = from.known.filter((id) => id !== "queue");
      fs.writeFileSync(r.layoutFile, JSON.stringify(older));
      assert.deepStrictEqual(new DockLayout(r.layoutFile).snapshot()["hundred-acres"].added, ["queue"], "a block an update brought");

      // A file that can't be read isn't a bad one: OneDrive has it open for a moment, or something worse.
      const read = fs.readFileSync;
      const fails = (code, times) => {
        fs.readFileSync = (f, ...rest) => {
          if (f === r.layoutFile && times-- > 0) throw Object.assign(new Error(code), { code });
          return read(f, ...rest);
        };
      };
      try {
        fails("EBUSY", 2);
        assert.strictEqual(new DockLayout(r.layoutFile).snapshot()["hundred-acres"].rev, 2, "tried again");
        fails("UNKNOWN", 2);
        const unread = new DockLayout(r.layoutFile);
        assert.ok(!unread.save({ series: "hundred-acres", ...ha }).ok, "nothing goes over pages nobody has seen");
        assert.ok(unread.save({ series: "hundred-acres", ...ha }).stale, "and once they're read, a save has to know about them");
      } finally { fs.readFileSync = read; }
      assert.ok(!fs.existsSync(`${r.layoutFile}.bad`));

      fs.writeFileSync(r.layoutFile, "{ half a fi");
      assert.deepStrictEqual(new DockLayout(r.layoutFile).snapshot(), start, "the dock still opens");
      assert.strictEqual(fs.readFileSync(`${r.layoutFile}.bad`, "utf8"), "{ half a fi");
    } finally { r.close(); }
  });

  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(failed === 0 ? "dock: all passed" : `dock: ${failed} failed`);
  // The dock's polls would keep Node alive.
  process.exit(failed === 0 ? 0 : 1);
})();
