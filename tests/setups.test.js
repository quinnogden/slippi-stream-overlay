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
 *   - **One set on two Wiis.** Each names its own from the characters, so two could
 *     take the same set, or a player be in two at once.
 *   - **A press meant for another tab.** The tab can change under a hand (a phone, the
 *     Stream Deck): a + for one Wii's score must not land on another's, nor a name
 *     half typed for one go on the other's player.
 *   - **A Wii that drops out** holding on to its set, or taking what was waiting on it along.
 *   - **Adding or removing a Wii in the middle of an event** disturbing the others.
 *   - **A score on start.gg that's the wrong set's**: Wrong set has to take it off there too.
 *   - **A friendlies setup** scoring, naming or reporting anything, holding on to a set, or going on
 *     stream under blank names and 0–0.
 *   - **Our own player** left dead with a game on, two of them on one Wii, one running on for a Wii
 *     that's gone back to its mirror, or a restart of the app cutting the game that's on stream.
 *   - **Main alone** being anything but the app as it was.
 *
 * The setups are the real ones (create-setup.js, as index.js builds them), on a
 * captured bracket; the games are sent as each Wii's own game source sends them.
 */

const assert = require("assert");
const fs     = require("fs");
const path   = require("path");

const { Setups, MAIN } = require("../app/lib/setups/setups");
const { addSide, stopSide, clipsWhile } = require("../app/lib/setups/create-setup");
const { createManage } = require("../app/lib/setups/manage");
const { createSeries } = require("../app/lib/series");
const { createLiveScore } = require("../app/lib/server/live-score");
const { nicksOf } = require("../app/lib/console/mirrors");
const { createPlayers, argsFor, EXE } = require("../app/lib/console/players");
const { EventEmitter } = require("events");
const { createControlStatus } = require("../app/lib/server/control-status");
const { loadCapture, startBracket } = require("./helpers/fake-startgg");
const sandbox = require("./helpers/overlay-sandbox");
const { root, PORTS, rig, play, routes, linked, dock, until, plays, starts, ends, onIt, load, score, tick, wait, cleanUp } = require("./helpers/setups-rig");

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

(async () => {
  say("setups");

  /** Three Wiis with hands-off on, at Flex. */
  const night = async (more = {}) => {
    const r = await rig(more);
    const wiis = [r.setups.main, r.side("side"), r.side("side2")];
    r.store.setSetRules({ singles: { defaultLabel: "Flex", topLabel: "Bo5", topN: 0 } });
    for (const s of wiis) assert.ok(s.handsOff.setOn(true).ok);
    return { r, main: wiis[0], side: wiis[1], side2: wiis[2] };
  };
  const game = async (s, winner, ...names) => { await starts(s, ...names); ends(s, winner); await s.handsOff.settled(); };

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
    // A page that connects with changes still waiting to go out, as the Wii on stream changes too.
    for (let i = 0; i < 3; i++) side.store.bump(0, 1);
    const joined = r.page("/overlay");
    r.setups.setOnAir("main");
    await tick();
    joined.shows(main); ov.shows(main);
    for (let i = 0; i < 3; i++) side.store.bump(0, -1);
    r.setups.setOnAir("side");
    await tick();
    joined.shows(side);
    ov.patches.splice(1);
    assert.strictEqual(ov.patches.length, 1, "in one patch, the bracket's set on stream with it");
    assert.ok(ov.events.some(([e]) => e === "game:start"), "the game on there included");
    side.source.emit("game-end", { winnerPlayerIndex: 1, isHandwarmer: false });
    main.store.bump(1, 1);
    await tick();
    ov.shows(side); dock.shows(side);

    // The camera is the overlays' alone, and never comes apart from the Wii it's of.
    ov.patches.length = 0;
    r.setups.setOnAir("side", [], false);
    side.store.bump(0, 1);
    await tick();
    assert.deepStrictEqual([ov.patches.length, ov.mirror.state.camera, dock.mirror.state.camera, r.page("/overlay").mirror.state.camera], [1, false, undefined, false]);
    r.setups.setOnAir("side", ["main"]);
    assert.strictEqual(r.setups.camera, false, "several at once leave it");
    r.setups.setOnAir(MAIN);
    side.store.bump(0, 1);
    await tick();
    assert.deepStrictEqual([ov.patches.at(-1).ops.some((o) => o.path === "camera" && o.value === true), ov.mirror.state.camera], [true, true]);
    ov.shows(main);
    r.setups.setOnAir("side");
    await tick();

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

  await test("a set is never named on two Wiis, nor a player put in two", async () => {
    const r = await rig();
    const [a, b] = r.open;
    const { main } = r.setups;
    const side = r.side("side");
    plays(r, { [a]: ["Fox", "Marth"], [b]: ["Fox", "Marth"] });
    for (const s of [main, side]) assert.ok(s.handsOff.setOn(true).ok);
    // Loaded by hand on Main: only the other is left for the side.
    await load(main, a);
    await starts(side, "Fox", "Marth");
    assert.strictEqual(onIt(side), b);
    ends(side, 0);
    // And the one on the side isn't offered on Main, nor taken by a tap.
    main.store.clearSet();
    await starts(main, "Fox", "Marth");
    assert.strictEqual(onIt(main), a, "the one that's left");
    main.store.clearSet();
    const no = await main.handsOff.name({ setId: b });
    assert.deepStrictEqual([no.ok, /is on side/.test(no.error)], [false, true], no.error);
    r.done();
  });

  await test("a set waiting to be reported from another Wii, or with one of its players in it, isn't offered here", async () => {
    const r = await rig();
    const [a, b] = r.open;
    const { main } = r.setups;
    const side = r.side("side");
    plays(r, { [a]: ["Fox", "Marth"], [b]: ["Fox", "Marth"] });
    main.handsOff.setOn(true);
    const { claims } = side.handsOff;
    side.handsOff.claims = () => ({ set: null, sending: [a] });
    await starts(main, "Fox", "Marth");
    assert.strictEqual(onIt(main), b, "won over there, its report still to go");
    main.store.clearSet();
    // A round robin: a player of the side's set is in another open one too.
    const players = r.event.findSet(a).set.slots.map((x) => x.entrantId);
    side.handsOff.claims = () => ({ set: { setId: "another", entrantIds: players, maybe: false }, sending: [] });
    await starts(main, "Fox", "Marth");
    assert.strictEqual(onIt(main), b);
    side.handsOff.claims = claims;
    r.done();
  });

  await test("a set that fits the games on two Wiis is named on neither, until somebody says", async () => {
    const r = await rig();
    const [a] = r.open;
    const { main } = r.setups;
    const side = r.side("side");
    plays(r, { [a]: ["Fox", "Marth"] });
    for (const s of [main, side]) s.handsOff.setOn(true);
    await starts(main, "Fox", "Marth");
    assert.strictEqual(onIt(main), a, "the only set that fits");
    await starts(side, "Fox", "Marth");
    assert.deepStrictEqual([onIt(main), onIt(side)], [null, null], "taken back on Main too");
    for (const s of [main, side]) {
      const q = s.handsOff.snapshot().question;
      assert.deepStrictEqual([q?.kind, q?.options.map((o) => o.setId)], ["which", [a]], s.name);
      assert.match(q.why, /too$/);
    }
    ends(main, 0); ends(side, 1);
    await main.handsOff.settled(); await side.handsOff.settled();
    assert.deepStrictEqual([onIt(main), onIt(side), score(main), score(side)], [null, null, [1, 0], [0, 1]], "scored, with no names");
    const yes = await side.handsOff.name({ setId: a });
    assert.ok(yes.ok, yes.error);
    assert.deepStrictEqual([onIt(main), onIt(side), score(side)], [null, a, [0, 1]]);
    assert.deepStrictEqual(main.handsOff.snapshot().question.options, [], "gone from the other's list");
    r.done();
  });

  await test("a game counted before the second Wii started keeps its name, but isn't reported by itself", async () => {
    const r = await rig();
    const [a] = r.open;
    const { main } = r.setups;
    const side = r.side("side");
    plays(r, { [a]: ["Fox", "Marth"] });
    for (const s of [main, side]) s.handsOff.setOn(true);
    await starts(main, "Fox", "Marth");
    ends(main, 0);
    await starts(side, "Fox", "Marth");
    assert.deepStrictEqual([onIt(main), onIt(side)], [a, null]);
    assert.match(main.handsOff.holds(main.store.scoreboard()) ?? "", /fit this set too/);
    r.done();
  });

  await test("a press lands on the tab it was drawn for, or nowhere", async () => {
    const r = await rig();
    const { main } = r.setups;
    const side = r.side("side");
    const [a, b, c] = r.open;
    await load(main, a); await load(side, b);
    const web = await routes(r);
    const plus = { side: 0, delta: 1 };
    assert.strictEqual((await web.press("/api/score", plus, { tab: "main" })).status, 200);
    assert.deepStrictEqual([score(main), score(side)], [[1, 0], [0, 0]]);
    r.setups.setOpen("side"); // from a phone
    const late = await web.press("/api/score", plus, { tab: "main" });
    assert.deepStrictEqual([late.status, late.ok], [409, false]);
    assert.match(late.error, /on side now/);
    assert.deepStrictEqual([score(main), score(side)], [[1, 0], [0, 0]], "nothing moved");
    await web.press("/api/score", plus, { tab: "side" });
    assert.deepStrictEqual([score(main), score(side)], [[1, 0], [1, 0]]);
    // What doesn't act on a set goes through whichever tab it came from.
    assert.strictEqual((await web.press("/api/set-stats/config", { layout: r.store.statsConfig().layout }, { tab: "main" })).status, 200);
    // An answer to Main's question, with the side's tab open.
    await web.press("/api/swap-sides", {}, { wii: "main" });
    assert.deepStrictEqual([score(main), score(side)], [[0, 1], [1, 0]]);
    assert.strictEqual((await web.press("/api/swap-sides", {}, { wii: "side3" })).status, 409);

    // A set on another Wii's scoreboard can't be loaded here, nor come back with an Undo.
    const taken = await web.press("/api/load-set", { setId: a }, { tab: "side" });
    assert.deepStrictEqual([taken.status, onIt(side)], [409, b]);
    const { undo } = await web.press("/api/clear-set", {}, { tab: "side" });
    await load(main, b);
    assert.strictEqual((await web.press("/api/undo", { id: undo }, { tab: "side" })).status, 409);
    assert.strictEqual(onIt(side), null);
    // Loaded off air, it isn't put on our start.gg stream; the popup has nothing to show.
    const before = r.startgg.calls.length;
    assert.ok((await web.press("/api/load-set", { setId: c }, { tab: "side" })).ok);
    await wait(20);
    assert.ok(!r.startgg.calls.slice(before).some((x) => x.method === "assignStream"));
    assert.strictEqual((await web.press("/api/set-stats/show", { action: "show" }, { tab: "side" })).status, 409);
    web.close(); r.done();
  });

  await test("what a Wii in the background asks reaches the dock whichever tab is open, and leaves with its tab", async () => {
    const r = await rig();
    const dock = r.page("/dock"), ov = r.page("/overlay");
    await tick();
    assert.ok(!dock.events.some(([e]) => e === "asks"), "never with Main alone");
    const side = r.side("side");
    plays(r, { [r.open[0]]: ["Fox", "Marth"], [r.open[1]]: ["Fox", "Marth"] });
    side.handsOff.setOn(true);
    await starts(side, "Fox", "Marth");
    await tick();
    const last = () => dock.events.filter(([e]) => e === "asks").at(-1)[1];
    assert.deepStrictEqual(last().map((x) => [x.id, x.handsOff.question?.kind]), [["side", "which"]]);
    assert.ok(!dock.events.some(([e, p]) => e === "hands-off" && p.question), "the open tab's own card isn't touched");
    r.setups.setOpen("side");
    await tick(); await tick();
    assert.deepStrictEqual(last().map((x) => x.id), ["main"]);
    assert.ok(!ov.events.some(([e]) => e === "asks"));
    r.done();
  });

  await test("the dock shows one Wii's set at a time and says so, and what was half typed for one never goes on the other", async () => {
    const r = await rig();
    const { main } = r.setups;
    await load(main, r.open[0]);
    const d = await dock(r);
    await until(() => d.D.scoreboard && d.D.wiis, "the dock");
    assert.ok(d.$("#wii-tabs").hidden && d.$("#off-air").hidden, "none of it with Main alone");
    const side = r.side("side");
    await load(side, r.open[1]);
    side.store.bump(1, 1);
    await until(() => d.$("#wii-tabs").querySelectorAll(".wii-tab").length === 2, "a tab each");
    const tabs = () => d.$("#wii-tabs").querySelectorAll(".wii-tab");
    await until(() => tabs()[1].textContent.includes("0–1"), "the side's score on its tab");
    assert.ok(tabs()[1].textContent.includes("Mirror open") && tabs()[0].textContent.includes("On air"));
    assert.ok(d.$("#off-air").hidden && tabs()[0].classList.contains("lit"));

    // In Up next, a set on the other Wii says where it is, and can't be tapped.
    const rows = () => d.$("#sets-list").querySelectorAll(".set-row");
    d.D.openBlock("upnext");
    await until(() => rows().some((x) => x.textContent.includes("On side")), "Up next naming the Wii");
    assert.ok(rows().find((x) => x.textContent.includes("On side")).disabled);

    // Half a name typed on Main's scoreboard, a question open, and the tab goes over to the side.
    const tag = d.$("#side-0").querySelector(".tag");
    tag.value = "Nobo"; sandbox.fire(tag, "input");
    sandbox.fire(d.$("#btn-clear-set"), "click");
    assert.ok(d.$("#clear-confirm").querySelector(".confirm"));
    sandbox.fire(tabs()[1], "click");
    await until(() => d.D.tab === "side" && d.D.scoreboard.setId === r.open[1], "the side's set");
    sandbox.fire(tag, "change");
    await wait(30);
    const name = (s) => s.store.scoreboard().sides[0].players[0].tag;
    assert.ok(name(side) !== "Nobo" && name(main) !== "Nobo");
    assert.strictEqual(d.$("#side-0").querySelector(".tag").value, name(side));
    assert.ok(!d.$("#clear-confirm").querySelector(".confirm"), "Main's question went with Main");
    await until(() => !d.$("#off-air").hidden, "off air said");
    assert.ok(d.$("#strip").classList.contains("off-air") && !d.$("#score-off").hidden);

    // Its keys change the side; a phone turning the tab back stops the next press.
    sandbox.fire(d.$("#side-0").querySelectorAll(".score-box .key")[1], "click");
    await until(() => score(side)[0] === 1, "the side's point");
    assert.deepStrictEqual(score(main), [0, 0]);
    r.setups.setOpen(MAIN);
    sandbox.fire(d.$("#side-0").querySelectorAll(".score-box .key")[1], "click"); // before the dock has heard
    await until(() => /on Main now/.test(d.$("#toast").textContent), "told to press again");
    assert.deepStrictEqual([score(side), score(main)], [[1, 1], [0, 0]]);
    // An Undo is for the Wii it was pressed on.
    await until(() => d.D.tab === MAIN, "Main again");
    main.store.bump(0, 1);
    await until(() => !d.$("#btn-clear-score").disabled, "Main's point shown");
    sandbox.fire(d.$("#btn-clear-score"), "click");
    await until(() => score(main)[0] === 0 && d.key(d.$("#toast-undo"), "Undo"), "cleared");
    r.setups.setOpen("side");
    await until(() => d.D.tab === "side", "the side");
    d.click(d.$("#toast-undo"), "Undo");
    await until(() => score(main)[0] === 1, "Main's point back");
    assert.deepStrictEqual(score(side), [1, 1]);
    d.close(); r.done();
  });

  await test("another Wii's question, countdown and unreported set are answered from any tab, on that Wii", async () => {
    const r = await rig();
    const { main } = r.setups;
    const side = r.side("side");
    const [a, b, c] = r.open;
    plays(r, { [a]: ["Fox", "Marth"], [b]: ["Fox", "Marth"] });
    const d = await dock(r);
    const asks = () => d.$("#wii-asks");
    await load(main, c);
    side.handsOff.setOn(true);
    await starts(side, "Fox", "Marth");
    await until(() => asks().textContent.startsWith("side: Which set is this?"), "the side's question, by name");
    assert.ok(!d.$("#hands-off-ask").textContent, "not as Main's");
    d.click(asks(), "Another set");
    await until(() => asks().querySelector("input"), "the search");
    d.click(asks(), "Back");
    sandbox.fire(asks().querySelectorAll(".hands-set")[1], "click");
    await until(() => [a, b].includes(onIt(side)), "the set that was tapped");
    assert.strictEqual(onIt(main), c);
    await until(() => !asks().textContent, "answered");

    ends(side, 0);
    await starts(side, "Fox", "Marth");
    ends(side, 0);
    await until(() => /^side: reporting .* wins 2–0 to start\.gg in \ds/.test(asks().textContent), "its countdown");
    d.click(asks(), "Cancel");
    // Cancelled, it's won and nobody has reported it: said after a moment, with the key.
    await until(() => /^side: .* beat .* 2–0 isn't reported yet/.test(asks().textContent), "the set that wasn't reported", 5000);
    const sent = () => r.startgg.calls.filter((x) => x.method === "reportSet").length;
    assert.strictEqual(sent(), 0);
    // The set on it changed since the line was drawn: refused.
    assert.strictEqual((await d.press("/api/report", { setId: a === onIt(side) ? b : a }, { wii: "side" })).status, 409);
    d.click(asks(), "Report it");
    await until(() => sent() === 1, "one report");
    await until(() => !asks().textContent, "nothing left to say");
    assert.strictEqual(main.store.scoreboard().reported ?? null, null);
    d.close(); r.done();
  });

  /** A Wii's row in the dock's Wiis, its switch pressed, and one of its three keys. */
  const wiiList = (d) => {
    const row = (nick) => d.$("#wii-list").querySelectorAll(".wii-row").find((x) => x.querySelector(".wii-name").textContent === nick);
    const box = (nick) => row(nick)?.querySelector("input");
    return { row, box, text: () => d.$("#wii-list").textContent,
      use: (nick, on) => { const b = box(nick); b.checked = on; sandbox.fire(b, "change"); },
      way: (nick, label) => d.click(row(nick).querySelector(".wii-ways"), label),
      ways: (nick) => row(nick).querySelectorAll(".wii-ways .key").filter((b) => b.classList.contains("lit")).map((b) => b.textContent) };
  };

  await test("the dock lists the Wiis on the network, and one switch uses each: the first is Main, the next has its own tab, and off lets it go", async () => {
    const r = await rig();
    const wiiLink = linked(r, ["back", "slp-main", "side"]);
    const d = await dock(r, { wiiLink });
    const w = wiiList(d);
    await until(() => w.row("side"), "the Wiis that were heard");
    assert.ok(["back", "slp-main", "side"].every((n) => !w.box(n).checked));
    // The first turned on is Main, whatever it's called: its games go where Main reads.
    w.use("back", true);
    await until(() => w.box("back").checked && !w.box("back").disabled, "in use");
    assert.deepStrictEqual([path.basename(r.shared.config.SLP_FOLDER), r.setups.all().length], ["back", 1]);
    w.use("side", true);
    await until(() => r.setups.get("side") && w.box("side").checked, "a setup of its own");
    assert.deepStrictEqual(wiiLink.snapshot().wiis.map((x) => [x.nick, x.setup, x.state]), [["back", "main", "connected"], ["side", "side", "connected"]]);
    await until(() => !d.$("#wii-tabs").hidden, "its tab");
    // On stream it stays; with a set on its scoreboard it's asked about.
    r.setups.setOnAir("side");
    w.use("side", false);
    await until(() => /is on stream/.test(d.$("#toast").textContent) && w.box("side").checked, "refused, and still on");
    r.setups.setOnAir("main");
    await load(r.setups.get("side"), r.open[0]);
    w.use("side", false);
    await until(() => /on Side's scoreboard/.test(w.text()), "it asks");
    assert.ok(r.setups.get("side"));
    d.click(w.row("side").querySelector(".confirm"), "Turn it off");
    await until(() => !r.setups.get("side") && !w.box("side")?.checked, "gone");
    await until(() => d.$("#wii-tabs").hidden, "and no tabs");
    assert.strictEqual(wiiLink.clients.get("side").state, "off", "let go");
    // Main off is only let go; the next one turned on is Main.
    w.use("back", false);
    await until(() => w.row("back") && !w.box("back").checked, "Main's Wii let go");
    await until(() => /No Wii is Main/.test(d.$("#wii-link-notes").textContent), "and that the next one will be");
    w.use("slp-main", true);
    await until(() => path.basename(r.shared.config.SLP_FOLDER) === "slp-main", "another Wii is Main");
    d.close(); r.done(); wiiLink.stop();
  });

  await test("a dock left open across an update reloads itself, once nothing on it is half typed", async () => {
    const r = await rig();
    const d = await dock(r);
    await until(() => d.D.wiis, "the Wiis");
    const say = (id) => { for (const s of r.net.nsps["/dock"].sockets) s.deliver ? s.deliver("build", id) : s.emit("build", id); };
    const { location } = d.page.window;
    say("one"); say("one");
    assert.strictEqual(location.reloads, 0, "the app started again, the same");
    const field = d.$("#wii-add-ip");
    field.focus();
    say("two");
    assert.strictEqual(location.reloads, 0, "not from under someone typing");
    assert.match(d.$("#alerts").textContent, /app was updated/);
    d.page.window.document.activeElement = null;
    r.shared.channel.emit("control_status", {});
    assert.strictEqual(location.reloads, 1);
    d.close(); r.done();
  });

  await test("a friendlies setup's games are left alone, and those played meanwhile stay out", async () => {
    const r = await rig();
    const side = r.side("side");
    await load(side, r.open[0]);
    const heard = [];
    side.source.on("game-start", () => heard.push("start"));
    side.source.on("game-end", (e) => heard.push(e.replay.file));
    const SHORT = fs.readFileSync(path.join(__dirname, "fixtures", "slp", "short-game.slp"));
    side.setTracking(false);
    fs.writeFileSync(path.join(side.folder, "Game_a.slp"), SHORT);
    await wait(1100);
    assert.deepStrictEqual(heard, []);
    side.setTracking(true);
    await wait(700);
    assert.deepStrictEqual(heard, [], "not caught up on either");
    fs.writeFileSync(path.join(side.folder, "Game_b.slp"), SHORT);
    for (let i = 0; i < 40 && heard.length < 2; i++) await wait(100);
    assert.deepStrictEqual(heard, ["start", path.join(side.folder, "Game_b.slp")]);
    r.done();
  });

  await test("a Wii made a friendlies setup, on stream and in a game, lets its set go and shows only that it's friendlies", async () => {
    const { r, main, side } = await night();
    const [a, b] = r.open;
    plays(r, { [a]: ["Fox", "Marth"], [b]: ["Falco", "Jigglypuff"] });
    const manage = createManage(r.shared, { log: () => {} });
    const ov = r.page("/overlay");
    const board = await sandbox.loadOverlay({ page: "scoreboard", nsps: r.net.nsps });
    const hidden = () => [...board.$$(".player")].map((c) => c.classList.contains("away"));
    r.setups.setOnAir("side");
    await game(side, 0, "Fox", "Marth");
    await starts(side, "Fox", "Marth");
    assert.strictEqual(onIt(side), a);
    await until(() => board.$(".round").textContent === side.store.scoreboard().round, "its set on the scoreboard");
    assert.deepStrictEqual(hidden(), [false, false]);

    const ask = manage.update({ id: "side", tracking: false });
    assert.deepStrictEqual([ask.ok, ask.confirm, side.tracking, onIt(side)], [false, true, true, a], "it says what comes off first");
    // A set asked for just before lands after it, and stays off.
    const late = load(side, b);
    assert.ok(manage.update({ id: "side", tracking: false, sure: true }).ok);
    assert.match((await late).error, /friendlies setup/);
    assert.match((await load(side, b)).error, /friendlies setup/);
    const sb = side.store.scoreboard();
    assert.deepStrictEqual([sb.setId, sb.round, sb.bestOfLabel, sb.friendlies, sb.games.length, sb.sides.map((s) => s.players[0]?.character ?? null)], [null, "Friendlies", "", true, 0, [null, null]]);
    await tick();
    ov.shows(side);
    await until(() => hidden().join() === "true,true" && board.$(".round").textContent === "Friendlies", "no blank names, no 0–0");
    assert.deepStrictEqual([side.handsOff.snapshot().state, side.handsOff.snapshot().waiting.length, side.handsOff.claims().set], ["down", 0, null]);

    // Its two sit down at another Wii: the set is free.
    await starts(main, "Fox", "Marth");
    assert.strictEqual(onIt(main), a);

    // Back again: hands-off goes on as it was.
    assert.ok(manage.update({ id: "side", tracking: true }).ok);
    assert.strictEqual("friendlies" in side.store.scoreboard(), false);
    await starts(side, "Falco", "Jigglypuff");
    assert.strictEqual(onIt(side), b);
    await until(() => hidden().join() === "false,false", "the names back");
    board.close?.();
    r.done();
  });

  await test("a set just won when its Wii is made a friendlies setup is still reported, without asking, and once", async () => {
    const { r, side } = await night();
    const [a] = r.open;
    plays(r, { [a]: ["Fox", "Marth"] });
    const manage = createManage(r.shared, { log: () => {} });
    const sent = () => r.startgg.calls.filter((c) => c.method === "reportSet").map((c) => c.args[0]);
    for (let i = 0; i < 2; i++) await game(side, 0, "Fox", "Marth");
    assert.ok(manage.update({ id: "side", tracking: false }).ok);
    assert.deepStrictEqual([onIt(side), side.handsOff.snapshot().waiting.map((w) => [w.setId, w.ready]), sent()], [null, [[a, true]], []]);
    side.handsOff.tick();
    await until(() => sent().length, "its report");
    side.handsOff.tick();
    await until(() => !side.handsOff.snapshot().waiting.length, "off the list");
    await wait(30);
    assert.deepStrictEqual(sent(), [a]);
    r.done();
  });

  await test("Hands-off and Friendlies are switched for each Wii from the dock, Main alone too", async () => {
    const r = await rig();
    const { main } = r.setups;
    const wiiLink = linked(r, []);
    wiiLink.setEnabled(false); // the Slippi Launcher has the Wiis: the tabs are the list
    const d = await dock(r, { wiiLink });
    const key = () => d.$("#btn-friendlies"), line = () => d.$("#friendlies-line");
    await until(() => !key().classList.contains("gone"), "the key");
    sandbox.fire(key(), "click");
    await until(() => !main.tracking && !line().hidden, "Main by itself, and a line that says so");
    sandbox.fire(d.$("#btn-sets-again"), "click");
    await until(() => main.tracking && line().hidden, "back");

    const side = r.side("side");
    d.manage.publish();
    d.manage.publish();
    const w = wiiList(d);
    await until(() => w.row("slp-side"), "its row");
    assert.deepStrictEqual(w.ways("slp-side"), ["By hand"]);
    w.way("slp-side", "Hands-off");
    await until(() => side.handsOff.snapshot().on, "hands-off on that Wii");
    assert.strictEqual(main.handsOff.snapshot().on, false, "and only there");
    d.manage.publish();
    await until(() => w.ways("slp-side").join() === "Hands-off", "drawn");
    await load(side, r.open[0]);
    await until(() => d.D.wiis.setups[1].set, "its set known");
    w.way("slp-side", "Friendlies");
    await until(() => /on side's scoreboard, not reported/.test(w.row("slp-side").textContent), "it asks");
    assert.ok(side.tracking);
    d.click(w.row("slp-side").querySelector(".confirm"), "Friendlies");
    await until(() => !side.tracking, "a friendlies setup");
    await until(() => d.$("#wii-tabs").textContent.includes("Friendlies"), "its tab says so");
    assert.deepStrictEqual([main.tracking, onIt(side)], [true, null]);
    // Straight from Friendlies to By hand: one press.
    await until(() => w.ways("slp-side").join() === "Friendlies", "drawn");
    w.way("slp-side", "By hand");
    await until(() => side.tracking && !side.handsOff.snapshot().on, "both changed");
    d.close(); r.done();
  });

  await test("Start tournament is one press for every Wii, offered while hands-off waits for it, and off again for another tournament", async () => {
    const r = await rig({ begun: false });
    const side = r.side("side");
    const { main } = r.setups;
    plays(r, { [r.open[0]]: ["Fox", "Marth"], [r.open[1]]: ["Falco", "Jigglypuff"] });
    const d = await dock(r);
    const line = () => d.$("#begin-ask");
    await until(() => d.D.wiis, "the Wiis");
    assert.strictEqual(line().textContent, "", "nothing waits for it with hands-off off");
    for (const s of [main, side]) s.handsOff.setOn(true);
    d.manage.publish();
    await until(() => /bracket is running/.test(line().textContent), "the key, and why now");
    await starts(main, "Fox", "Marth");
    await starts(side, "Falco", "Jigglypuff");
    assert.deepStrictEqual([onIt(main), onIt(side)], [null, null]);
    d.click(line(), "Start tournament");
    await until(() => onIt(main) && onIt(side), "both named");
    assert.deepStrictEqual([onIt(main), onIt(side)], [r.open[0], r.open[1]]);
    await until(() => !line().textContent && d.$("#rule-begun").checked, "the line goes");

    const t = r.store.tournament();
    r.store.setTournament({ ...t, eventSlug: `${t.slug}/event/melee-doubles` });
    assert.ok(r.setups.begun, "doubles the same night goes on");
    r.store.setTournament({ ...t, slug: "tournament/next-week", eventSlug: "tournament/next-week/event/melee-singles" });
    assert.ok(!r.setups.begun);
    r.store.setTournament(t);
    const box = d.$("#rule-begun");
    box.checked = false;
    sandbox.fire(box, "change");
    await until(() => !r.setups.begun, "a press by mistake is taken back");
    d.close(); r.done();
  });

  await test("with the app's own link on, the dock says which Wii isn't connected", async () => {
    const r = await rig();
    const wiiLink = linked(r, ["slp-main", "side"]);
    const d = await dock(r, { wiiLink });
    const w = wiiList(d);
    const led = () => d.$("#led-wii");
    await until(() => w.row("side"), "the Wiis");
    for (const nick of ["slp-main", "side"]) { w.use(nick, true); await until(() => w.box(nick).checked && !w.box(nick).disabled, nick); }
    wiiLink.clients.get("slp-main").drop("unreachable");
    await until(() => led().classList.contains("down") && led().title.includes("No answer: the Wii is off"), "the light, red: Main is on stream");
    wiiLink.clients.get("slp-main").open();
    wiiLink.clients.get("side").drop("busy");
    await until(() => /Another program has Side's Wii/.test(d.$("#alerts").textContent), "what to do about it");
    await until(() => led().classList.contains("warn"), "amber: Side isn't on stream");
    assert.match(d.$("#wii-tabs").textContent, /Not connected/);
    wiiLink.clients.get("side").open();
    await until(() => led().classList.contains("up") && !/Not connected/.test(d.$("#wii-tabs").textContent) && !d.$("#alerts").textContent, "all well");
    d.close(); r.done(); wiiLink.stop();
  });

  await test("a Wii is added, changed and taken off by its nickname, with the others left alone", async () => {
    const r = await rig();
    const folder = (name) => { const f = path.join(r.dataDir, "spectate", name); fs.mkdirSync(f, { recursive: true }); return f; };
    const series = createSeries({ file: path.join(r.dataDir, "series.json") });
    Object.assign(r.shared, { series });
    const heard = [{ nick: "Side2", heard: true }];
    const manage = createManage(r.shared, { log: () => {}, wiiNetwork: { wiis: () => heard }, mirrors: { isOpen: (nick) => nick === "side" } });
    manage.start(r.setups.read());
    const refused = (o, why) => { const x = manage.add(o); assert.strictEqual(x.ok, false, String(why)); assert.match(x.error, why); };

    refused({ folder: path.join(r.dataDir, "nowhere") }, /isn't there yet/);
    refused({ folder: r.config.SLP_FOLDER }, /Main already reads/);
    assert.strictEqual(manage.add({ folder: folder("side2"), station: 4 }).id, "side2", "the id is the nickname");
    const other = path.join(r.dataDir, "spectate2", "side2");
    fs.mkdirSync(other, { recursive: true });
    refused({ folder: other }, /called side2 too/);
    refused({ folder: folder("side"), station: 4 }, /is station 4/);
    refused({ folder: folder("side"), name: "main" }, /already a main/i);
    assert.strictEqual(manage.add({ folder: folder("side") }).id, "side");
    assert.strictEqual(manage.add({ folder: folder("quinn") }).id, "side3", "any other takes the next place");
    refused({ folder: folder("more") }, /all four/);
    // The app's own link writes a Wii's games to the setup with its nickname, in any case.
    assert.deepStrictEqual(["MAIN", "Side2", "nobody", null].map((n) => manage.setupOf(n)?.id ?? null), [path.basename(r.config.SLP_FOLDER) === "main" ? "main" : null, "side2", null, null]);
    assert.deepStrictEqual(manage.setupOf(path.basename(r.config.SLP_FOLDER)), { id: "main", name: "Main", folder: r.config.SLP_FOLDER });
    assert.match(manage.mainFolderError(folder("side")), /is that Wii/);
    assert.strictEqual(manage.mainFolderError(folder("old")), null);

    const row = (id) => manage.view().setups.find((s) => s.id === id);
    assert.deepStrictEqual([row("side").mirror, row("side2").mirror, row("side2").unconnected, row("side").unconnected], [true, false, true, false]);
    assert.ok(manage.update({ id: "side2", tracking: false, station: null, name: "Back room" }).ok);
    const saved = new Setups({ file: path.join(r.dataDir, "setups.json"), log: () => {} }).read();
    assert.deepStrictEqual(saved.sides.map((s) => [s.id, s.name, s.station, s.tracking]), [["side2", "Back room", null, false], ["side", "Side", null, true], ["side3", "Quinn", null, true]]);

    await load(r.setups.main, r.open[0]);
    await load(r.setups.get("side"), r.open[1]);
    const ask = manage.remove({ id: "side" });
    assert.deepStrictEqual([ask.ok, ask.confirm, !!r.setups.get("side")], [false, true, true], "it says what's on its scoreboard first");
    r.setups.setOnAir("side");
    assert.match(manage.remove({ id: "side", sure: true }).error, /on stream/);
    r.setups.setOnAir("main");
    r.setups.setOpen("side");
    assert.ok(manage.remove({ id: "side", sure: true }).ok);
    assert.deepStrictEqual([r.setups.get("side"), r.setups.open.id, onIt(r.setups.main)], [null, "main", r.open[0]]);
    assert.ok(fs.existsSync(folder("side")));
    assert.strictEqual(manage.add({ folder: folder("side") }).ok, true);
    assert.strictEqual(onIt(r.setups.get("side")), null, "it starts empty");

    // Bair is one Wii: the others wait, still saved, with their sets.
    await load(r.setups.get("side3"), r.open[2]);
    series.set("bair");
    assert.deepStrictEqual([r.setups.all().map((s) => s.id), r.setups.onAir.id], [["main"], "main"]);
    assert.match(manage.update({ id: "main", tracking: false }).error, /Bair/);
    assert.strictEqual(new Setups({ file: path.join(r.dataDir, "setups.json"), log: () => {} }).read().sides.length, 3);
    refused({ folder: folder("more") }, /Bair/);
    series.set("hundred-acres");
    assert.deepStrictEqual(r.setups.all().map((s) => s.id), ["main", "side2", "side3", "side"]);
    assert.strictEqual(onIt(r.setups.get("side3")), r.open[2]);
    assert.deepStrictEqual([r.setups.get("side2").tracking, r.setups.get("side2").store.scoreboard().round], [false, "Friendlies"], "still a friendlies setup");
    r.done();
  });

  await test("a mirror window is known by the last part of its title, whole", () => {
    const line = (nick) => `"Slippi Dolphin.exe","1","Console","1","1 K","Running","PC\\me","0:00:01","Faster Melee - Slippi (3.7.0) - Playback | JIT64 SC | HLE | ${nick}"`;
    assert.deepStrictEqual(nicksOf(["\"Image Name\",\"Window Title\"", line("side2"), line("Main"), '"Slippi Dolphin.exe","2","N/A"'].join("\r\n")), ["side2", "main"]);
  });

  await test("a restart brings each Wii back with its own set, on air and open as they were", async () => {
    const r = await rig();
    const { main } = r.setups;
    const side = r.side("side");
    await load(main, r.open[0]);
    await load(side, r.open[1]);
    play(side, 1);
    r.setups.setOnAir("side", ["main"]);
    r.setups.setOnAir("side", ["main"], false);
    r.setups.setOpen("side");
    for (const s of r.setups.all()) s.persist.saveNow();
    const saved = new Setups({ file: path.join(r.dataDir, "setups.json"), log: () => {} }).read();
    assert.deepStrictEqual(saved, { main: { station: null, tracking: true }, sides: [{ id: "side", name: "side", folder: side.folder, station: null, tracking: true }], onAir: "side", beside: ["main"], camera: false, open: "side", playing: "tournament/hundred-acres-50-celebration-200-pot-bonus" });
    const again = await rig({ dataDir: r.dataDir, begun: false });
    assert.ok(again.setups.begun, "and the tournament still started");
    createManage(again.shared, { log: () => {}, mirrors: { isOpen: () => null }, wiiNetwork: { wiis: () => [] } }).start(again.setups.read());
    const back = again.setups.get("side");
    assert.deepStrictEqual([again.setups.onStream.map((s) => s.id), again.setups.open.id], [["side", "main"], "side"]);
    assert.strictEqual(again.setups.camera, false);
    assert.deepStrictEqual([again.store.scoreboard().setId, back.store.scoreboard().setId, score(back)], [r.open[0], r.open[1], [0, 1]]);
    r.done(); again.done();
  });

  // ── A night's faults ─────────────────────────────────────────────────────
  await test("the next game starting while a report is on its way: reported once, its files with it, off the waiting list", async () => {
    const { r, side } = await night();
    const [a, b] = r.open;
    plays(r, { [a]: ["Fox", "Marth"], [b]: ["Falco", "Jigglypuff"] });
    const real = r.startgg.reportSet, done = [];
    let go, sent = 0;
    r.startgg.reportSet = async (...x) => { sent++; await new Promise((ok) => { go = ok; }); return real(...x); };
    const { onSetReported } = r.replays;
    r.shared.replays.onSetReported = (sb) => { done.push([sb.setId, sb.games.length]); return onSetReported?.(sb); };
    for (let i = 0; i < 2; i++) await game(side, 0, "Fox", "Marth");
    side.autoReport.now();
    await until(() => go, "the report to be on its way");
    await starts(side, "Falco", "Jigglypuff");
    assert.deepStrictEqual([onIt(side), side.handsOff.snapshot().waiting.length], [b, 1]);
    side.handsOff.tick();
    await wait(30);
    assert.strictEqual(sent, 1, "not sent from the waiting list too");
    go();
    await until(() => done.length, "the report to land");
    assert.deepStrictEqual([done, side.handsOff.snapshot().waiting.length, side.store.scoreboard().reported], [[[a, 2]], 0, null]);
    r.done();
  });

  await test("the score goes to start.gg during a set the app named, Wrong set takes it off there, and a report that had to wait checks the score again", async () => {
    const { r, side } = await night();
    const [a, b] = r.open;
    plays(r, { [a]: ["Fox", "Marth"], [b]: ["Falco", "Jigglypuff"] });
    const said = [], there = {};
    let gate = null;
    Object.assign(r.startgg, {
      sendScore: async (id, games) => { said.push(`score ${id} ${games.length}`); there[id] = games.map((g) => g.winnerId); return { ok: true, state: 2 }; },
      getSetResult: async (id) => ({ ok: true, state: 2, winnerId: null, scores: Object.fromEntries((there[id] ?? []).map((e) => [e, there[id].filter((x) => x === e).length])) }),
      resetSet: async (id) => { said.push(`reset ${id}`); await gate; return { ok: true, state: 1 }; },
      reportSet: async (id) => { said.push(`report ${id}`); return { ok: true, sets: [] }; },
      startSet: async () => ({ ok: true, state: 2 }),
    });
    r.shared.liveScore = createLiveScore(r.shared, { settleMs: 5, graceMs: 20, log: () => {} });
    await game(side, 0, "Fox", "Marth");
    await until(() => said.length, "the score");
    assert.deepStrictEqual([onIt(side), said], [a, [`score ${a} 1`]]);
    assert.ok((await side.handsOff.wrongSet(a)).ok);
    await until(() => said.length > 1, "it to come off");
    assert.deepStrictEqual([onIt(side), score(side), said.at(-1)], [null, [1, 0], `reset ${a}`], "with the game still here");

    await load(r.setups.main, b);
    r.store.bump(0, 1);
    await until(() => said.length > 2, "Main's");
    let go;
    gate = new Promise((ok) => { go = ok; });
    r.store.clearScore();
    await until(() => said.at(-1) === `reset ${b}`, "0-0");
    r.store.bump(0, 1);
    const sent = r.setups.main.report();
    r.store.bump(1, 1); r.store.bump(1, 1); // the winner changed while it waited
    go();
    assert.deepStrictEqual(await sent, { ok: false, error: "The scoreboard changed" });
    assert.ok((await r.setups.main.report()).ok);
    assert.deepStrictEqual(said.filter((x) => x.startsWith("report")), [`report ${b}`]);
    r.shared.liveScore.stop();
    r.done();
  });

  await test("a Wii that dies in the middle of a game, or whose set was reported elsewhere, lets its players go", async () => {
    const { r, main, side } = await night();
    const [a] = r.open;
    plays(r, { [a]: ["Fox", "Marth"] });
    await starts(side, "Fox", "Marth");
    side.source.quietMs = () => 10 * 60000; // its last frame was ten minutes ago
    await starts(main, "Fox", "Marth");
    assert.strictEqual(onIt(main), a);
    r.done();

    const n = await night();
    plays(n.r, { [a]: ["Fox", "Marth"] });
    await game(n.side, 0, "Fox", "Marth");
    assert.strictEqual(onIt(n.side), a);
    n.r.event.findSet(a).set.state = "done";
    assert.ok(!n.side.handsOff.claims().set, "its players are free");
    n.r.done();
  });

  await test("a set carried on at another Wii is short of its first games there, so it waits for Report", async () => {
    const { r, main, side } = await night();
    const [a] = r.open;
    plays(r, { [a]: ["Fox", "Marth"] });
    await game(side, 0, "Fox", "Marth");
    side.store.clearSet();
    for (let i = 0; i < 2; i++) await game(main, 1, "Fox", "Marth");
    assert.deepStrictEqual([onIt(main), score(main)], [a, [0, 2]]);
    assert.match(main.handsOff.holds(main.store.scoreboard()), /on a scoreboard before/);
    r.done();
  });

  await test("a Wii taken off leaves what was waiting on it with Main", async () => {
    const { r, main, side } = await night();
    const [a, b] = r.open;
    plays(r, { [a]: ["Fox", "Marth"], [b]: ["Fox", "Marth"] });
    const manage = createManage(r.shared, { log: () => {}, mirrors: { isOpen: () => true }, wiiNetwork: { wiis: () => [] } });
    manage.start(r.setups.read());
    for (let i = 0; i < 2; i++) await game(side, 0, "Fox", "Marth");
    await starts(side, "Falco", "Peach");
    assert.ok(manage.remove({ id: "side", sure: true }).ok);
    assert.deepStrictEqual(main.handsOff.snapshot().waiting.map((w) => w.options.length), [2]);
    r.done();
  });

  /** Our own players over a rig's Wiis, with processes that only exist here. */
  const withPlayers = (r, o = {}) => {
    const folder = path.join(root, "player"), iso = path.join(root, "melee.iso");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, EXE), "");
    fs.writeFileSync(iso, "");
    const procs = o.procs ?? new Map();
    const t = { now: 1e9 };
    const spawned = [];
    const p = createPlayers({
      setups: r.setups, player: { folder, iso }, dir: path.join(r.dataDir, "wii-player"), log: () => {}, now: () => t.now, lookMs: 5, waits: [1, 1, 1], againMs: 1,
      nickOf: (s) => s.id, folderOf: (s) => s.folder ?? "/slp/main",
      run: (exe, args) => {
        const child = Object.assign(new EventEmitter(), { pid: 1000 + procs.size, nick: args[args.indexOf("--wii") + 1], args });
        procs.set(child.pid, child);
        spawned.push(child.nick);
        return child;
      },
      alive: (pid) => procs.has(pid) && !procs.get(pid).gone, check: async (pid) => !procs.get(pid).other,
      end: (pid) => { const c = procs.get(pid); c.gone = c.ended = true; setImmediate(() => c.emit("exit", null)); }, ...o,
    });
    const up = () => [...procs.values()].filter((c) => !c.gone).map((c) => c.nick);
    const ends = (nick, code, after) => { t.now += after; const c = [...procs.values()].findLast((x) => x.nick === nick && !x.gone); c.gone = true; c.emit("exit", code); };
    return { p, procs, spawned, up, ends, t };
  };

  await test("our own player runs for the Wiis that use it, starts again after each game, and stops with the choice", async () => {
    const r = await rig();
    const side = r.side("side");
    const x = withPlayers(r);
    await x.p.start();
    assert.deepStrictEqual([x.spawned, x.p.of(side)], [[], { on: false, up: false, why: null }], "nobody chose one");
    side.player = r.setups.main.player = true;
    r.setups.emit("changed");
    r.setups.emit("changed");
    assert.deepStrictEqual(x.up(), ["main", "side"], "one each, however often it's looked at");
    assert.strictEqual(x.p.overAt(side), null);
    x.ends("side", 0, 300_000);
    assert.deepStrictEqual([x.p.overAt(side), x.p.overAt(r.setups.main)], [x.t.now, null], "its last picture is held from here");
    await until(() => x.up().length === 2, "the next game's");
    assert.deepStrictEqual(x.p.of(side), { on: true, up: true, why: null });
    // Its folder changes: the one following the old one is no use.
    side.folder = "/slp/other";
    r.setups.emit("changed");
    assert.strictEqual([...x.procs.values()].findLast((c) => c.nick === "side").args.includes("/slp/other"), true);
    assert.deepStrictEqual(x.up().sort(), ["main", "side"]);
    side.player = false;
    r.setups.emit("changed");
    await tick();
    assert.deepStrictEqual(x.up(), ["main"]);
    x.p.stop();
    r.done();
  });

  await test("a player that can't stay up says why, is tried less often, and is well again once one stays", async () => {
    const r = await rig();
    const { main } = r.setups;
    main.player = true;
    const x = withPlayers(r);
    await x.p.start();
    for (let i = 0; i < 3; i++) {
      assert.strictEqual(x.p.of(main).why, null, `end ${i}: not said yet`);
      await until(() => x.up().length === 1, "another try");
      x.ends("main", 2, 100);
    }
    assert.match(x.p.of(main).why, /disc image/);
    await until(() => x.up().length === 1, "still tried");
    x.ends("main", 4, 120_000); // a long game, then the graphics card
    assert.strictEqual(x.p.of(main).why, null);
    await until(() => x.up().length === 1, "straight on");
    x.p.stop();
    // Nothing to run at all: said at once, and nothing is started.
    const gone = withPlayers(r, { player: { folder: path.join(root, "nowhere"), iso: "x" } });
    await gone.p.start();
    assert.match(gone.p.of(main).why, /isn't where WII_PLAYER says/);
    assert.deepStrictEqual(gone.spawned, []);
    r.done();
  });

  await test("a restart of the app keeps the player that has a game on, and never takes another program for it", async () => {
    const r = await rig();
    const side = r.side("side");
    r.setups.main.player = side.player = true;
    const x = withPlayers(r);
    await x.p.start();
    x.p.stop(); // the app goes; they play on
    side.player = false; // turned back while it was away
    const y = withPlayers(r, { procs: x.procs });
    await y.p.start();
    await tick();
    assert.deepStrictEqual([y.spawned, y.up()], [[], ["main"]], "Main's is the same one; side's is ended");
    [...x.procs.values()][0].gone = true; // its game ends: nobody is told
    await until(() => y.spawned.join() === "main", "the next one");
    y.p.stop();
    // Windows gave its number to something else.
    [...x.procs.values()].at(-1).other = true;
    const z = withPlayers(r, { procs: x.procs });
    await z.p.start();
    assert.deepStrictEqual([z.spawned, [...x.procs.values()].at(-2).ended ?? false], [["main"], false]);
    z.p.stop();
    r.done();
  });

  await test("with Bair on our own player draws Main alone, once Bair's scenes in OBS have a source for it", async () => {
    const r = await rig();
    const side = r.side("side");
    r.setups.main.player = side.player = true;
    const series = createSeries({ file: path.join(r.dataDir, "series.json") });
    Object.assign(r.shared, { series });
    const x = withPlayers(r);
    await x.p.start();
    let ready = null;
    // on-air.js knows nothing of Bair's scenes: its "no source" mustn't be asked.
    const manage = createManage(r.shared, { log: () => {}, players: x.p, onAir: { ownReady: () => false, snapshot: () => ({}) }, bairGame: { ready: () => ready } });
    manage.start({ sides: [] });
    assert.deepStrictEqual(x.up(), ["main", "side"]);
    series.set("bair");
    await until(() => x.up().join() === "main", "Main's goes on, the side's ends");
    // In a game: nothing to ask, the capture card is over it until there's a picture.
    r.setups.main.state.currentGameState = {};
    assert.deepStrictEqual(manage.update({ id: "main", player: false }).ok, true);
    await until(() => !x.up().length, "back to the mirror");
    ready = false;
    assert.match(manage.update({ id: "main", player: true }).error, /bair-obs\.js/);
    ready = true;
    assert.deepStrictEqual(manage.update({ id: "main", player: true }), { ok: true });
    await until(() => x.up().join() === "main", "drawn again");
    x.p.stop();
    r.done();
  });

  await test("the player is told which Wii, which folder, and to end with the app when no game is on", () => {
    const a = argsFor({ nick: "side", folder: "D:/slp/side", own: "D:/data/side", player: { folder: "D:/player", iso: "D:/m.iso" } });
    const of = (flag) => a[a.indexOf(flag) + 1];
    assert.ok(a.includes("--hidden"));
    assert.deepStrictEqual([of("--wii"), of("--follow"), of("--iso"), of("--volume"), of("--owner")], ["side", "D:/slp/side", "D:/m.iso", "25", String(process.pid)]);
  });

  await test("a Wii in use is drawn by our own player, and the Slippi Launcher takes them all back, asking when the picture on stream would go black", async () => {
    const r = await rig();
    const x = withPlayers(r);
    await x.p.start();
    const wiiLink = linked(r, ["slp-main", "side", "spare"]);
    const none = new Set(["side2"]); // OBS has no source for a third Wii yet
    const d = await dock(r, { wiiLink, players: x.p, onAir: { ownReady: (s) => !none.has(s.id), snapshot: () => ({}) } });
    const w = wiiList(d);
    await until(() => w.row("spare"), "the Wiis");
    for (const nick of ["slp-main", "side"]) { w.use(nick, true); await until(() => w.box(nick).checked && !w.box(nick).disabled, nick); }
    await until(() => x.up().sort().join() === "main,side", "a player each");
    none.add(r.setups.all().length === 2 ? "side2" : "");
    w.use("spare", true);
    await until(() => /has no picture yet: OBS has no source/.test(d.$("#toast").textContent), "used, and what it's missing");
    assert.strictEqual(r.setups.all().length, 3);
    // Main is on stream and its mirror isn't open: asked first.
    const launcher = d.$("#wii-launcher");
    const press = (on) => { launcher.checked = on; sandbox.fire(launcher, "change"); };
    press(true);
    await until(() => /mirror isn't open/.test(d.$("#wii-launcher-ask").textContent), "the question");
    assert.ok(wiiLink.enabled() && x.up().length === 2);
    d.click(d.$("#wii-launcher-ask"), "Change it");
    await until(() => !wiiLink.enabled() && !x.up().length, "every Wii let go, and no player");
    assert.ok(["slp-main", "side", "spare"].every((n) => wiiLink.clients.get(n).state === "off"));
    await until(() => w.row("side") && launcher.checked, "still listed, by their tabs");
    press(false);
    await until(() => wiiLink.enabled() && x.up().length === 2, "and back, connected and drawn");
    await until(() => wiiLink.snapshot().wiis.every((v) => v.state === "connected"), "all three");
    r.setups.main.player = false; // so the lines below are about Side alone
    r.setups.emit("changed");
    await until(() => x.up().join() === "side", "Main's player gone");

    // One that can't run is said on every page, with a key that tries again.
    for (let i = 0; i < 3; i++) { await until(() => x.up().length === 1, "a try"); x.ends("side", 2, 100); }
    await until(() => { d.manage.publish(); return /Side's player can't run/.test(d.page.window.document.body.textContent); }, "the line under the header");
    const before = x.spawned.length;
    assert.ok((await d.press("/api/setups/player/restart", { id: "side" })).ok);
    assert.ok(x.spawned.length > before);
    assert.strictEqual((await d.press("/api/setups/player/restart", { id: "main" })).ok, false, "Main isn't using one");
    d.close();
    x.p.stop();
    r.done();
  });

  await test("Main alone keeps the files it always had, and adds none", async () => {
    const r = await rig({ begun: false });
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
  cleanUp();
  say(failed ? `\n${failed} failed.` : "\nAll passed.");
  process.exit(failed ? 1 : 0);
})();
