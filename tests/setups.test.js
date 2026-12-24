/**
 * More than one Wii at once (app/lib/setups/): four setups, each with a set of its own.
 *
 * What goes wrong here goes wrong on a stream or in a live bracket, and looks
 * fine from the desk:
 *
 *   - **A game on the wrong scoreboard.** Four games can end in the same second;
 *     each belongs to its own Wii's set, and so does its report.
 *   - **A page holding halves of two setups.** The overlays draw whichever is on
 *     air and the dock whichever tab is open. A patch that mixed them would put
 *     one Wii's names over another's score, and nothing would correct it.
 *   - **A Wii in the background costing what the one on stream does.** Only the
 *     one on stream looks up players, reads replays for the popup and finds clips.
 *   - **Sides that don't share what's the stream's.** One event, one set of
 *     casters, one best-of rule: changed anywhere, they change everywhere.
 *   - **Adding or removing a Wii in the middle of an event** disturbing the others.
 *   - **Main alone** being anything but the app as it was.
 *
 * The setups are the real ones (create-setup.js, as index.js builds them), on a
 * captured bracket; the games are sent as each Wii's own game source sends them.
 */

const assert = require("assert");
const fs     = require("fs");
const os     = require("os");
const path   = require("path");

const { Setups, MAIN } = require("../app/lib/setups/setups");
const { beginSetup, finishSetup, addSide, stopSide, clipsWhile } = require("../app/lib/setups/create-setup");
const { ScoreboardStore } = require("../app/lib/scoreboard/store");
const { createOverlayChannel } = require("../app/lib/overlay/channel");
const { EventService } = require("../app/lib/event/event-service");
const { createBracketOps } = require("../app/lib/event/bracket-ops");
const { createBracketFeed } = require("../app/lib/event/bracket-feed");
const { createReplays } = require("../app/lib/replays");
const { createStatsParts } = require("../app/lib/set-stats");
const { SetHistoryStore } = require("../app/lib/stats/set-history");
const { createControlStatus } = require("../app/lib/server/control-status");
const { PlayerDb, serialize } = require("../app/lib/players/player-db");
const { CHAR_MAP } = require("../app/lib/char_map");
const { createMirror } = require("../overlays/shared/overlay-client");
const { fakeStartgg, loadCapture, rewind, startBracket } = require("./helpers/fake-startgg");
const sandbox = require("./helpers/overlay-sandbox");

let failed = 0;
const say = console.log;
// The setups say what they do; only the results are wanted here.
console.log = console.warn = console.error = () => {};
async function test(name, fn) {
  try {
    await fn();
    say(`  ok   ${name}`);
  } catch (err) {
    failed++;
    say(`  FAIL ${name}\n       ${err.stack.split("\n").slice(0, 4).join("\n       ")}`);
  }
}

const tick = () => new Promise((r) => setImmediate(r));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const wire = (v) => JSON.parse(JSON.stringify(v));

const CONFIG = {
  BRIDGE_PORT: 5999,
  BRACKETS: { shortLink: "100-acres", events: {
    singles: { match: ["melee", "singles"], fallbackSlug: "melee-singles-flex-bo5" },
    doubles: { match: ["melee", "doubles"], fallbackSlug: "melee-doubles" },
  } },
};
const root = fs.mkdtempSync(path.join(os.tmpdir(), "setups-"));
let n = 0;

const idOf = (display) => Number(Object.keys(CHAR_MAP).find((k) => CHAR_MAP[k].display === display));
const raw = (port, display) => ({ playerIndex: port, characterId: idOf(display), characterColor: 0 });
const PORTS = [raw(0, "Fox"), raw(1, "Marth")];

/** The app as index.js builds it, with Main alone; `side(id)` adds a Wii. */
async function rig({ dataDir = path.join(root, `data-${++n}`), capture = rewind(loadCapture("hundred-acres-50"), 0.4)} = {}) {
  const main_ = path.join(dataDir, "slp-main");
  fs.mkdirSync(main_, { recursive: true });
  for (const ev of capture.tournament.events) for (const ph of ev.phases) for (const pg of ph.phaseGroups.nodes) pg.state = 2;
  const startgg = Object.assign(fakeStartgg(capture), { getSetContext: async () => ({ ok: false, error: "not captured" }) });
  const setups = new Setups({ file: path.join(dataDir, "setups.json"), log: () => {} });
  const store = new ScoreboardStore();
  setups.add(beginSetup({ id: MAIN, name: "Main", store, dataDir }));
  const net = sandbox.fakeIo();
  const read = []; // the replays read for the popup's stats
  const channel = createOverlayChannel({ io: net.io, setups });
  const players = path.join(dataDir, "players.json");
  fs.writeFileSync(players, serialize([], "\r\n"));
  const shared = {
    config: { ...CONFIG, SLP_FOLDER: main_ }, dataDir, setups, channel, startgg,
    playerDb: new PlayerDb(players, { debounceMs: 60000 }),
    lucky: null, histories: new SetHistoryStore(startgg, null, { log: () => {} }),
    statsParts: createStatsParts({ read: async (file) => { read.push(path.basename(file)); return { ok: false, error: "no file" }; }, portraits: { packs: () => [], portraitsOf: () => null, stagePicsOf: () => null }, artPacks: {} }),
    refresh: () => {},
  };
  shared.event = new EventService({ ...shared, store }, { log: () => {}, pollMs: 1e8 });
  const feed = createBracketFeed({ event: shared.event, store, setups, playerDb: shared.playerDb });
  finishSetup(setups.main, shared);
  shared.replays = createReplays(setups.main.ctx, { file: path.join(dataDir, "stream-sets.json"), uploads: { enabled: false } });
  shared.bracketOps = createBracketOps(setups.main.ctx, { file: null, log: () => {} });
  const r = await shared.event.switchEvent("singles");
  assert.ok(r.ok, r.error);
  feed.start();
  shared.bracketOps.start();
  setups.main.start();

  const side = (id) => {
    const folder = path.join(dataDir, `slp-${id}`);
    fs.mkdirSync(folder, { recursive: true });
    return addSide({ id, name: id, folder }, shared);
  };
  /** A page on a namespace: the real copy of the state, and the events it was sent. */
  const page = (namespace) => {
    const client = { events: [], patches: [], resyncs: 0 };
    const socket = {
      handlers: {},
      on(event, fn) { this.handlers[event] = fn; },
      emit(event, payload) { this.deliver(event, payload); },
      deliver(event, payload) {
        const msg = wire(payload ?? null);
        if (event === "state:full") return client.mirror.full(msg);
        if (event === "state:patch") { client.patches.push(msg); return client.mirror.patch(msg); }
        client.events.push([event, msg]);
      },
    };
    client.mirror = createMirror({ requestResync: () => { client.resyncs++; socket.handlers["state:resync"](); } });
    client.shows = (setup) => {
      const { rev: _a, ...have } = client.mirror.state;
      const { rev: _b, ...want } = wire(setup.store.snapshot());
      for (const k of new Set([...Object.keys(have), ...Object.keys(want)])) assert.deepStrictEqual(have[k], want[k], `the page shows ${setup.name}: ${k}`);
    };
    net.nsps[namespace].sockets.add(socket);
    net.nsps[namespace].handlers.connection(socket);
    return client;
  };
  const open = shared.event.openSets().filter((s) => s.status === "playable" || s.status === "live").map((s) => String(s.setId));
  const done = () => { shared.event.stop(); for (const s of setups.all()) if (s.id !== MAIN) { setups.setOnAir(MAIN); setups.remove(s.id); stopSide(s); } };
  return { ...shared, shared, setups, store, side, page, open, done, dataDir, read };
}

/** A game from start to finish, as the Wii's own source sends it. */
function play(setup, winner, { file = `Game_${++n}.slp` } = {}) {
  setup.source.emit("game-start", PORTS, 31);
  setup.source.emit("game-end", { winnerPlayerIndex: winner, isHandwarmer: false,
    replay: { file: path.join(setup.folder ?? root, file), startMs: n, lastFrame: 9000, stageId: 31 } });
}
const load = (setup, setId) => setup.ctx.event.loadSet(setId);
const score = (setup) => setup.store.scoreboard().sides.map((s) => s.score);

(async () => {
  say("setups");

  await test("games ending together each go on their own Wii's set, and each report names its own winner", async () => {
    const r = await rig();
    const four = [r.setups.main, r.side("side"), r.side("side2"), r.side("side3")];
    assert.ok(r.open.length >= 4, "the wound-back bracket has four open sets");
    for (const [i, s] of four.entries()) assert.ok((await load(s, r.open[i])).ok);
    assert.deepStrictEqual(four.map((s) => s.store.scoreboard().setId), r.open.slice(0, 4), "each load went to its own scoreboard");
    // Port 1 wins on Main and side2, port 2 on side and side3.
    for (let g = 0; g < 2; g++) for (const [i, s] of four.entries()) play(s, i % 2);
    assert.deepStrictEqual(four.map(score), [[2, 0], [0, 2], [2, 0], [0, 2]]);
    for (const s of four) assert.ok((await s.report()).ok);
    const sent = r.startgg.calls.filter((c) => c.method === "reportSet").map((c) => c.args);
    assert.deepStrictEqual(sent.map(([id, w]) => [id, w]), four.map((s, i) => [r.open[i], s.store.scoreboard().sides[i % 2].entrantId]));
    // Each kept with its own Wii's files.
    for (const [i, s] of four.entries()) {
      const files = r.replays.sets.get(r.open[i]).games.map((g) => path.dirname(g.replay.file));
      assert.deepStrictEqual([...new Set(files)], [s.folder ?? root]);
    }
    r.done();
  });

  await test("the tournament, casters and best-of rules are one, wherever they're changed; the set isn't", async () => {
    const r = await rig();
    const side = r.side("side"), side2 = r.side("side2");
    const heard = { main: [], side2: [] };
    r.store.on("change", ({ keys }) => heard.main.push(...keys));
    side2.store.on("change", ({ keys }) => heard.side2.push(...keys));
    side.store.setCasters([{ tag: "One" }, { tag: "Two" }]);
    assert.deepStrictEqual(r.store.casters().map((c) => c.tag), ["One", "Two"]);
    assert.deepStrictEqual(side2.store.casters().map((c) => c.tag), ["One", "Two"]);
    assert.deepStrictEqual([heard.main, heard.side2], [["casters"], ["casters"]], "both said so, once");
    r.store.setSetRules({ autoReport: true });
    assert.strictEqual(side.store.setRules().autoReport, true);
    assert.ok(heard.side2.includes("scoreboard"), "a rule changes the best-of label on every scoreboard");
    await load(side, r.open[0]);
    assert.strictEqual(r.store.scoreboard().setId, null, "a set on a side stays there");
    r.done();
  });

  await test("overlays show the Wii on air and the dock the open tab, never halves of two", async () => {
    const r = await rig();
    const { main } = r.setups;
    const side = r.side("side");
    await load(main, r.open[0]);
    await load(side, r.open[1]);
    const ov = r.page("/overlay"), dock = r.page("/dock");
    ov.shows(main); dock.shows(main);
    play(side, 0);
    await tick();
    ov.shows(main); dock.shows(main);
    assert.ok(!ov.events.some(([e]) => e === "game:start"), "a game off air doesn't reach the overlays");

    // The tab alone, with a change to Main still waiting to go out in the same tick.
    main.store.bump(0, 1);
    r.setups.setOpen("side");
    const before = dock.patches.length;
    await tick();
    ov.shows(main); dock.shows(side);
    assert.strictEqual(dock.patches.length, before + 1, "in one patch");

    side.source.emit("game-start", PORTS, 31);
    ov.patches.length = 0;
    r.setups.setOnAir("side");
    await tick();
    ov.shows(side);
    assert.strictEqual(ov.patches.length, 1, "in one patch, the bracket's set on stream with it");
    assert.ok(ov.events.some(([e]) => e === "game:start"), "the game on there included");
    side.source.emit("game-end", { winnerPlayerIndex: 1, isHandwarmer: false });
    main.store.bump(1, 1);
    await tick();
    ov.shows(side); dock.shows(side);

    side.source.emit("game-start", PORTS, 31);
    ov.events.length = 0;
    r.setups.setOnAir(MAIN);
    await tick();
    ov.shows(main);
    assert.ok(ov.events.some(([e]) => e === "game:end"), "the side's game is over as far as the overlays know");
    main.store.bump(0, 1);
    await tick();
    ov.shows(main);
    assert.strictEqual(ov.resyncs + dock.resyncs, 0, "no page ever lost its place");
    const late = r.page("/dock");
    late.shows(side);
    side.store.bump(0, 1);
    await tick();
    late.shows(side); dock.shows(side);
    r.done();
  });

  await test("a Wii in the background has its games and score followed, and nothing looked up until it's on stream", async () => {
    const r = await rig();
    const { main } = r.setups;
    const side = r.side("side");
    // The player cards start.gg was asked for, by the players on this scoreboard.
    const asked = (s) => {
      const ids = s.store.scoreboard().sides.map((x) => String(x.players[0].playerId));
      return r.startgg.calls.filter((c) => c.method === "backgroundQuery" && /recentStandings/.test(JSON.stringify(c.args)) && ids.every((id) => JSON.stringify(c.args).includes(id))).length;
    };
    await load(main, r.open[0]);
    await load(side, r.open[1]);
    r.store.setStatsConfig({ auto: true });
    play(main, 0, { file: "main.slp" });
    play(side, 0, { file: "side.slp" });
    await wait(20);
    assert.deepStrictEqual([score(main), score(side)], [[1, 0], [1, 0]]);
    assert.deepStrictEqual([r.read, asked(main), asked(side)], [["main.slp"], 1, 0], "only Main's");
    assert.ok(main.store.statsShot().pendingAt && !side.store.statsShot().pendingAt, "no show starts in the background");
    assert.deepStrictEqual([side.store.setStats().available, side.playerStats.snapshot().players], [false, {}]);

    r.setups.setOnAir("side");
    await wait(20);
    assert.deepStrictEqual([r.read, asked(side)], [["main.slp", "side.slp"], 1], "its games are read once it's on");
    assert.strictEqual(main.store.statsShot().pendingAt, null, "the show Main was about to have is off");
    assert.deepStrictEqual(main.playerStats.snapshot().players, {});
    play(main, 0, { file: "main-2.slp" });
    await side.report(); await main.report();
    await wait(20);
    assert.deepStrictEqual([score(main), r.read.includes("main-2.slp"), asked(main)], [[2, 0], false, 1]);
    r.done();
  });

  await test("combos are found only on stream, and never one from before it came on", () => {
    let on = false, done = [];
    const seen = new Set();
    const d = clipsWhile(() => on, { isEnabled: () => true, reset: () => seen.clear(), scan: () => done.filter((k) => !seen.has(k) && seen.add(k)) });
    // One tick, as game-source.js runs it.
    const look = () => (d.isEnabled() ? d.scan({}) : null);
    d.reset(); done = ["early"];
    assert.strictEqual(look(), null, "in the background: not even looked for");
    on = true;
    assert.deepStrictEqual(look(), [], "from before it came on");
    done = ["early", "now"];
    assert.deepStrictEqual(look(), ["now"]);
    on = false; look(); d.reset(); done = ["next game"]; on = true;
    assert.deepStrictEqual(look(), ["next game"], "a game that started as it came on is all its own");
  });

  await test("a game that ends while its set loads waits for that load, not for another Wii's", async () => {
    const letGo = [];
    const r = await rig();
    const { main } = r.setups;
    const side = r.side("side");
    const real = r.startgg.getSet;
    r.startgg.getSet = async (id) => { await new Promise((ok) => letGo.push([String(id), ok])); return real(id); };
    const a = load(main, r.open[0]), b = load(side, r.open[1]);
    await tick();
    play(main, 0);
    play(side, 1);
    assert.deepStrictEqual([score(main), score(side)], [[0, 0], [0, 0]], "both held");
    letGo.find(([id]) => id === r.open[1])[1]();
    await b;
    assert.deepStrictEqual([score(main), score(side)], [[0, 0], [0, 1]], "the side's landed; Main's is still out");
    assert.strictEqual(main.store.scoreboard().setId, null);
    letGo.find(([id]) => id === r.open[0])[1]();
    await a;
    assert.deepStrictEqual([main.store.scoreboard().setId, score(main)], [r.open[0], [1, 0]]);
    r.done();
  });

  await test("when the bracket starts, the set on every scoreboard follows its new id", async () => {
    const capture = loadCapture(fs.readdirSync(path.join(__dirname, "fixtures", "startgg")).map((f) => f.replace(/\.json$/, ""))
      .find((name) => Object.values(loadCapture(name).phaseGroupSets).flat().some((s) => String(s.id).startsWith("preview"))));
    const r = await rig({ capture });
    const both = [r.setups.main, r.side("side")];
    for (const [i, s] of both.entries()) await load(s, r.open[i]);
    const before = both.map((s) => s.store.scoreboard());
    assert.ok(before.every((sb) => sb.setId.startsWith("preview")));
    for (const s of both) play(s, 0);
    startBracket(capture);
    await r.event.refresh();
    for (const [i, s] of both.entries()) {
      const sb = s.store.scoreboard();
      assert.ok(/^\d+$/.test(sb.setId), `${s.name} is on a real set now`);
      assert.deepStrictEqual([sb.identifier, sb.sides.map((x) => x.entrantId), sb.games.length], [before[i].identifier, before[i].sides.map((x) => x.entrantId), 1]);
    }
    r.done();
  });

  await test("a set on another Wii keeps its score in the bracket, and is only reported there", async () => {
    const r = await rig();
    const side = r.side("side");
    await load(r.setups.main, r.open[0]);
    await load(side, r.open[1]);
    play(side, 0);
    const card = r.store.bracket().sets[r.open[1]];
    const winner = side.store.scoreboard().sides[0].entrantId;
    assert.strictEqual(card.slots.find((s) => String(s.entrantId) === String(winner)).score, 1);
    const rows = r.store.bracket().upNext;
    assert.deepStrictEqual(rows.filter((x) => x.status === "onstream").map((x) => x.setId), [r.open[0]], "only the one on air is on stream");
    const refused = await r.bracketOps.act({ action: "report", setId: r.open[1], scores: {} });
    assert.match(refused.error, /side's scoreboard/);
    const row = r.bracketOps.snapshot().sets.find((s) => s.setId === r.open[1]);
    assert.deepStrictEqual([row.onAir, row.on], [false, { id: "side", name: "side" }]);
    // Its replays: not corrected in Stream sets while it's up, and kept when it goes.
    assert.match(r.replays.editGame(r.open[1], 0, {}).error, /still on the scoreboard/);
    await load(side, r.open[2]);
    assert.strictEqual(r.replays.sets.get(r.open[1])?.games.length, 1, "kept as it closed");
    r.done();
  });

  await test("the dock's status is the open tab's, and OBS is judged by the game on air", async () => {
    const r = await rig();
    const { main } = r.setups;
    const side = r.side("side");
    await load(side, r.open[1]);
    const ctx = { ...main.ctx, obs: { getStatus: () => ({}) }, clipperSettings: { get: () => ({}) } };
    const status = createControlStatus(ctx, main.portInfo);
    r.setups.setOpen("side");
    side.source.emit("game-start", PORTS, 31);
    const s = await status.refresh();
    assert.deepStrictEqual([s.currentSet.setId, s.slippiDetail.detail], [r.open[1], side.folder]);
    assert.strictEqual(s.portMapping.method != null, true, "its ports");
    r.done();
  });

  await test("taking a Wii off leaves the others alone, and nothing of it runs on", async () => {
    const r = await rig();
    const { main } = r.setups;
    const side = r.side("side");
    const listeners = r.event.listenerCount("change");
    const side2 = r.side("side2");
    await load(side2, r.open[2]);
    play(side2, 0);
    r.setups.setOnAir("side2");
    assert.strictEqual(r.setups.remove("side2").ok, false, "not the one on air");
    assert.strictEqual(r.setups.remove(MAIN).ok, false);
    r.setups.setOnAir(MAIN);
    r.setups.setOpen("side2");
    const dock = r.page("/dock");
    const tabs = [];
    r.setups.on("open", (id) => tabs.push(id));
    const gone = r.setups.remove("side2");
    assert.ok(gone.ok);
    stopSide(gone.setup);
    await tick();
    dock.shows(main);
    assert.deepStrictEqual(r.setups.all().map((s) => s.id), [MAIN, "side"]);
    assert.deepStrictEqual(tabs, [MAIN], "its open tab is Main's now");
    assert.strictEqual(r.event.listenerCount("change"), listeners, "it stopped listening to the bracket");
    r.store.setCasters([{ tag: "Later" }]);
    await load(side, r.open[1]);
    play(side, 1);
    assert.deepStrictEqual(score(side), [0, 1]);
    // Its set was kept for when it's put back.
    const again = r.side("side2");
    assert.deepStrictEqual([again.store.scoreboard().setId, score(again), again.store.casters().map((c) => c.tag)], [r.open[2], [1, 0], ["Later"]]);
    r.done();
  });

  await test("a restart brings each Wii back with its own set, on air and open as they were", async () => {
    const r = await rig();
    const { main } = r.setups;
    const side = r.side("side");
    await load(main, r.open[0]);
    await load(side, r.open[1]);
    play(side, 1);
    r.setups.setOnAir("side");
    r.setups.setOpen("side");
    for (const s of r.setups.all()) s.persist.saveNow();
    const saved = new Setups({ file: path.join(r.dataDir, "setups.json"), log: () => {} }).read();
    assert.deepStrictEqual(saved, { sides: [{ id: "side", name: "side", folder: side.folder }], onAir: "side", open: "side" });
    const again = await rig({ dataDir: r.dataDir });
    const back = addSide(saved.sides[0], again.shared);
    assert.deepStrictEqual([again.store.scoreboard().setId, back.store.scoreboard().setId, score(back)], [r.open[0], r.open[1], [0, 1]]);
    r.done(); again.done();
  });

  await test("Main alone keeps the files it always had, and adds none", async () => {
    const r = await rig();
    await load(r.setups.main, r.open[0]);
    r.setups.main.persist.saveNow();
    r.setups.main.handsOff.setOn(true);
    r.setups.save();
    const names = fs.readdirSync(r.dataDir);
    assert.ok(names.includes("live-state.json") && names.includes("hands-off.json"));
    assert.deepStrictEqual(names.filter((f) => /setups|-main|-side/.test(f) && !f.startsWith("slp-")), []);
    r.done();
  });

  await wait(20);
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* a write still landing */ }
  say(failed ? `\n${failed} failed.` : "\nAll passed.");
  process.exit(failed ? 1 : 0);
})();
