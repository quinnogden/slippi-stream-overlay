/**
 * The scoreboard store: what gets reported, and what survives a restart.
 *
 * Two failures this pins are silent on stream and expensive after it:
 *
 *   - **Reporting the wrong entrant.** Each side carries its entrant id and
 *     Switch Sides moves it — so the report after any number of switches must
 *     still name the player who won, and every per-game winner must still be
 *     the right entrant.
 *   - **Losing the set to a restart.** A crash mid-set without the live-state
 *     save blanks names, score and the game list a report is built from.
 *
 * And auto-report (the Best-of card's switch): a Slippi game that wins the set
 * by its best-of reports it, after a countdown, and only then — a Flex set at
 * 2–1 goes on, a ± is the operator's, and a set is reported once.
 *
 * Loads are real set-model payloads from captured brackets, never hand-written
 * set shapes.
 */

const assert = require("assert");
const fs     = require("fs");
const os     = require("os");
const path   = require("path");

const { ScoreboardStore, STATE_VERSION } = require("../app/lib/scoreboard/store");
const { createPersist } = require("../app/lib/scoreboard/persist");
const { gameDataOf, createReportSet } = require("../app/lib/server/report-set");
const { createAutoReport } = require("../app/lib/server/auto-report");
const { evaluateStartability } = require("../app/lib/server/start-set");
const { loadPayload } = require("../app/lib/event/set-model");
const { buildBracket } = require("../app/lib/event/bracket-model");
const { eventFrom } = require("./helpers/fake-startgg");

let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err.stack.split("\n").slice(0, 3).join("\n       ")}`);
  }
}

const graph = (() => {
  const { phaseGroup, sets } = eventFrom("hundred-acres-49", "singles");
  return buildBracket(sets, { phaseGroupId: phaseGroup.id });
})();
const setNamed = (name) => Object.values(graph.sets).find((s) => s.name === name);
const payloadOf = (name) => loadPayload(graph, setNamed(name).id);

/** A loaded, unplayed-looking copy of a real set (score zeroed so games come from the test). */
function freshStore(name = "Losers Final") {
  const store = new ScoreboardStore({ setText: { topN: 8, topLabel: "Bo5", defaultLabel: "Flex" } });
  const p = payloadOf(name);
  store.loadSet({ ...p, sides: p.sides.map((s) => ({ ...s, score: 0 })) });
  return store;
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sb-store-"));

(async () => {
  console.log("scoreboard-store");

  await test("a real set loads with its entrants; a set loaded mid-way keeps its score", async () => {
    const p = payloadOf("Grand Final");
    const store = new ScoreboardStore();
    store.loadSet(p);
    const sb = store.scoreboard();
    assert.strictEqual(sb.sides[0].entrantId, p.sides[0].entrantId);
    assert.deepStrictEqual(sb.sides.map((s) => s.score), p.sides.map((s) => s.score));
    assert.ok(sb.games.every((g) => g.manual), "pre-existing games are manual (order unknown)");
    assert.deepStrictEqual(sb.sides.map((s) => s.losers), [false, true], "GF: [L] on the losers-side player");
    assert.strictEqual(sb.bestOfLabel, "Bo5");
  });

  await test("score is the game list: ± adds and removes that side's games", async () => {
    const store = freshStore();
    store.bump(0, 1); store.bump(1, 1); store.bump(0, 1);
    assert.deepStrictEqual(store.scoreboard().sides.map((s) => s.score), [2, 1]);
    store.bump(0, -1);
    assert.deepStrictEqual(store.scoreboard().games.map((g) => g.winnerSide), [0, 1], "removes that side's latest");
    store.bump(1, -1); store.bump(1, -1);
    assert.deepStrictEqual(store.scoreboard().sides.map((s) => s.score), [1, 0], "never below zero");
    assert.strictEqual(store.scoreboard().isWon, false);
    store.setScore(1, 3);
    assert.deepStrictEqual(store.scoreboard().sides.map((s) => s.score), [1, 3]);
    assert.strictEqual(store.scoreboard().isWon, true, "by its best-of");
  });

  await test("reportable refuses a tie, a preview set, and no set", async () => {
    const store = freshStore();
    assert.match(store.reportable().reason, /tied/);
    store.bump(0, 1);
    assert.ok(store.reportable().ok);
    store.clearSet();
    assert.match(store.reportable().reason, /No start.gg set/);
    const pre = new ScoreboardStore();
    pre.loadSet({ setId: "preview_1_1_1", isPreview: true, sides: [{ entrantId: "1" }, { entrantId: "2" }] });
    pre.bump(0, 1);
    assert.match(pre.reportable().reason, /preview/);
  });

  await test("Switch Sides any number of times: the report names the entrant who won, game by game", async () => {
    const store = freshStore();
    const [left, right] = store.scoreboard().sides.map((s) => s.entrantId);
    store.recordGame({ winnerSide: 0 });                 // left wins G1
    store.switchSides();                                 // left player now on the right
    store.recordGame({ winnerSide: 1 });                 // ...and wins G2 from there
    store.recordGame({ winnerSide: 0 });                 // right player takes G3
    store.switchSides();
    store.recordGame({ winnerSide: 0 });                 // original left wins G4, back on the left
    const r = store.reportable();
    assert.ok(r.ok);
    assert.strictEqual(r.winnerEntrantId, left);
    assert.deepStrictEqual(gameDataOf(r).map((g) => g.winnerId), [left, left, right, left]);
    assert.deepStrictEqual(gameDataOf(r).map((g) => g.gameNum), [1, 2, 3, 4]);
  });

  await test("Switch Sides carries the [L] override and characters with the side", async () => {
    const store = new ScoreboardStore();
    store.loadSet(payloadOf("Grand Final"));
    store.setOverrides({ losers: [true, null] });
    store.recordGame({ winnerSide: 0, characters: [[{ codename: "fox", name: "Fox", skin: 0 }], [{ codename: "marth", name: "Marth", skin: 1 }]] });
    store.switchSides();
    const sb = store.scoreboard();
    assert.deepStrictEqual(sb.sides.map((s) => s.losers), [true, true], "derived [L] moved right; override moved too");
    assert.strictEqual(sb.games.at(-1).winnerSide, 1);
    assert.strictEqual(sb.games.at(-1).characters[1][0].codename, "fox");
  });

  await test("report-set sends the store's result to start.gg", async () => {
    const store = freshStore();
    store.recordGame({ winnerSide: 1 });
    store.recordGame({ winnerSide: 1 });
    const calls = [];
    const startgg = { enabled: true, reportSet: async (...a) => { calls.push(a); return { ok: true }; } };
    const { reportCurrentSet } = createReportSet({ store, startgg }, () => {});
    const res = await reportCurrentSet();
    assert.ok(res.ok, res.error);
    assert.strictEqual(res.score, "2-0", "the winner's first, beside their name");
    const sb = store.scoreboard();
    assert.deepStrictEqual(calls[0].slice(0, 2), [sb.setId, sb.sides[1].entrantId]);
    assert.strictEqual(calls[0][2].length, 2);
  });

  await test("a set put under games already played keeps them, replay and all, and what Slippi has up; quiet says nothing was over", async () => {
    const store = new ScoreboardStore();
    const closed = [], loaded = [];
    store.on("set-closing", (sb) => closed.push(sb.setId));
    store.on("set-loaded", (e) => loaded.push(!!e.keepPorts));
    const game = { winnerSide: 1, characters: [[{ codename: "fox", skin: 2 }], [{ codename: "marth", skin: 0 }]], replay: { file: "a.slp" } };
    store.recordGame(game);
    store.setCharacter(0, 0, { codename: "fox", skin: 2 });
    const p = payloadOf("Losers Final"); // start.gg already has a score for it
    store.loadSet(p, { games: "keep", keepPorts: true, byApp: true });
    let sb = store.scoreboard();
    assert.deepStrictEqual([sb.setId, sb.byApp, sb.sides.map((s) => s.score), sb.games.length], [p.setId, true, [0, 1], 1]);
    assert.strictEqual(sb.games[0].replay.file, "a.slp");
    assert.strictEqual(sb.sides[0].players[0].character.codename, "fox");
    store.addGames([game]);
    assert.strictEqual(store.reportable().winnerEntrantId, sb.sides[1].entrantId);
    closed.length = 0;
    store.loadSet(null, { games: sb.games, quiet: true });
    sb = store.scoreboard();
    assert.deepStrictEqual([closed, sb.setId, sb.byApp, sb.games.length], [[], null, false, 1]);
    assert.deepStrictEqual(loaded, [true, false]);
  });

  await test("every change bumps rev and says which section changed", async () => {
    const store = freshStore();
    const seen = [];
    store.on("change", (c) => seen.push(c));
    const rev = store.rev;
    store.bump(0, 1);
    store.setCasters([{ tag: "Caster" }]);
    store.setBracketView("losers");
    store.setBracketView("losers");                       // no-op
    assert.deepStrictEqual(seen.map((c) => c.keys[0]), ["scoreboard", "casters", "view"]);
    assert.strictEqual(store.rev, rev + 3);
  });

  await test("a listener that throws (a stats bug) costs only itself: the game is recorded and every other listener hears it", async () => {
    const store = freshStore();
    const heard = [];
    const err = console.error;
    console.error = () => {};
    store.on("change", () => { throw new Error("a stats bug"); });
    store.on("change", ({ keys }) => heard.push(keys[0]));    // the overlay channel, the save
    try {
      store.recordGame({ winnerSide: 1, replay: { file: "Game_1.slp" } }); // threw into the game source before
    } finally {
      console.error = err;
    }
    assert.deepStrictEqual(heard, ["scoreboard"]);
    assert.deepStrictEqual(store.scoreboard().sides.map((s) => s.score), [0, 1]);
  });

  await test("persist: a restart restores the set, score, games, casters and view", async () => {
    const file = path.join(tmpDir, "live-state.json");
    const a = freshStore();
    const persist = createPersist(a, file, { debounceMs: 5 });
    persist.start();
    a.recordGame({ winnerSide: 0 });
    a.switchSides();
    a.setCasters([{ tag: "Mic", pronoun: "they/them" }]);
    a.setBracketView("full");
    a.setSetRules({ topN: 8, defaultLabel: "Bo3" }); // the dock's best-of rule beats config.SET_TEXT after a restart
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(fs.existsSync(file) && !fs.existsSync(`${file}.tmp`), "written atomically");

    const b = new ScoreboardStore({ setText: { topN: 8, topLabel: "Bo5", defaultLabel: "Flex" } });
    assert.ok(createPersist(b, file).restore());
    const strip = (s) => ({ ...s, rev: 0 });
    assert.deepStrictEqual(strip(b.snapshot()), strip(a.snapshot()));
    assert.strictEqual(b.reportable().winnerEntrantId, a.reportable().winnerEntrantId);
  });

  await test("persist: a missing, corrupt or other-version save leaves the scoreboard empty", async () => {
    const warn = console.warn;
    console.warn = () => {};
    try {
      const file = path.join(tmpDir, "bad.json");
      const s = new ScoreboardStore();
      assert.strictEqual(createPersist(s, path.join(tmpDir, "none.json")).restore(), false);
      fs.writeFileSync(file, "{ not json");
      assert.strictEqual(createPersist(s, file).restore(), false);
      fs.writeFileSync(file, JSON.stringify({ v: STATE_VERSION + 1, set: { setId: "x" } }));
      assert.strictEqual(createPersist(s, file).restore(), false);
      assert.strictEqual(s.scoreboard().setId, null);
    } finally {
      console.warn = warn;
    }
  });

  await test("doubles by hand: a second player a side; singles drops them", async () => {
    const store = freshStore();
    const entrants = store.scoreboard().sides.map((s) => s.entrantId);
    assert.strictEqual(store.scoreboard().isDoubles, false, "a singles set loads as singles");

    store.setDoubles(true);
    let sb = store.scoreboard();
    assert.ok(sb.isDoubles);
    assert.deepStrictEqual(sb.sides.map((s) => s.players.length), [2, 2]);
    assert.deepStrictEqual(sb.sides.map((s) => s.entrantId), entrants, "the start.gg entrants stay");

    store.setPlayer(0, 1, { tag: "Partner" });
    store.setDoubles(false);
    sb = store.scoreboard();
    assert.ok(!sb.isDoubles);
    assert.deepStrictEqual(sb.sides.map((s) => s.players.length), [1, 1], "no hidden partner is left behind");

    store.setDoubles(true);
    store.clearSet();
    assert.ok(!store.scoreboard().isDoubles, "Clear set goes back to singles");
  });

  await test("unlinking from start.gg: no set id, entrants, seeds or team name; what's shown stays", async () => {
    const store = freshStore();
    store.bump(0, 1);
    const before = store.scoreboard();
    let loaded = 0;
    store.on("set-loaded", () => loaded++);
    assert.strictEqual(store.detachSet(), true);
    const sb = store.scoreboard();
    assert.strictEqual(sb.setId, null);
    assert.deepStrictEqual(sb.sides.map((s) => [s.entrantId, s.seed, s.teamName]), [[null, null, ""], [null, null, ""]]);
    assert.deepStrictEqual(sb.sides.map((s) => s.players[0].tag), before.sides.map((s) => s.players[0].tag));
    assert.deepStrictEqual(sb.sides.map((s) => s.score), [1, 0]);
    assert.strictEqual(sb.round, before.round);
    assert.strictEqual(loaded, 0, "not a new set: the port map keeps the running game");
    assert.match(store.reportable().reason, /No start.gg set/, "and there's nothing to report");
    const rev = store.rev;
    assert.strictEqual(store.detachSet(), false, "a manual set has nothing to unlink");
    assert.strictEqual(store.rev, rev);
  });

  await test("Clear score: 0–0 on the same set, the names and entrants kept", async () => {
    const store = freshStore();
    store.bump(0, 1);
    store.recordGame({ winnerSide: 1, characters: null });
    const before = store.scoreboard();
    store.clearScore();
    const sb = store.scoreboard();
    assert.deepStrictEqual(sb.sides.map((s) => s.score), [0, 0]);
    assert.deepStrictEqual(sb.games, []);
    assert.strictEqual(sb.setId, before.setId);
    assert.deepStrictEqual(sb.sides.map((s) => [s.entrantId, s.players[0].tag]),
      before.sides.map((s) => [s.entrantId, s.players[0].tag]));
    const rev = store.rev;
    store.clearScore();
    assert.strictEqual(store.rev, rev, "already 0–0: no change, no patch");
  });

  await test("undo: a load, a clear or an unlink goes back as it was, until something else has happened to the set", async () => {
    const store = freshStore();
    const seen = () => { const s = store.scoreboard(); return [s.setId, s.games, s.sides.map((x) => [x.entrantId, x.players[0].tag])]; };
    const loads = [];
    store.on("set-loaded", ({ setId }) => loads.push(setId));
    store.recordGame({ winnerSide: 1, characters: null, replay: { file: "Game_1.slp" } });
    const before = seen();

    let id = store.clearSet();
    store.setCharacter(0, 0, { codename: "fox", name: "Fox", skin: 0 }); // Slippi, meanwhile
    assert.ok(store.undo(id).ok);
    assert.deepStrictEqual(seen(), before, "the wrong set loaded over a live one");
    assert.deepStrictEqual(loads, [null, before[0]], "a set back on the scoreboard is a set loaded: the ports are matched again");
    assert.ok(!store.undo(id).ok, "once");

    id = store.clearScore();
    store.setCharacter(0, 0, { codename: "marth", name: "Marth", skin: 0 });
    assert.ok(store.undo(id).ok);
    assert.deepStrictEqual(seen(), before);
    assert.strictEqual(store.scoreboard().sides[0].players[0].character.codename, "marth", "what's being played now stays");
    assert.strictEqual(loads.length, 2, "the same set: its ports stay");

    id = store.clearScore();
    store.setOverrides({ bestOf: "Bo5", losers: [undefined, true] });
    store.setPlayer(1, 0, { pronoun: "they/them" });
    assert.ok(store.undo(id).ok);
    const { overrides, sides } = store.scoreboard();
    assert.deepStrictEqual([seen(), overrides.bestOf, overrides.losers, sides[1].players[0].pronoun], [before, "Bo5", [null, true], "they/them"],
      "and so does what was set by hand since");

    id = store.clearScore();
    store.recordGame({ winnerSide: 0, characters: null });
    assert.ok(!store.undo(id).ok, "a game since: undoing would lose it");
    assert.strictEqual(store.scoreboard().games.length, 1);
  });

  await test("reported: kept with the set, by player, through an Undo, a Switch Sides and a restart; a new id is a new go", async () => {
    const store = freshStore();
    const { setId, sides } = store.scoreboard();
    const [left, right] = sides.map((s) => s.entrantId);
    const reported = () => store.scoreboard().reported;
    store.markReported("another set", { [left]: 0, [right]: 2 });
    assert.strictEqual(reported(), null);

    const undo = store.clearSet(); // pressed while start.gg was still answering
    store.markReported(setId, { [left]: 0, [right]: 2 });
    assert.ok(store.undo(undo).ok);
    assert.deepStrictEqual(reported(), [0, 2]);
    store.switchSides();
    assert.deepStrictEqual(reported(), [2, 0]);
    const again = new ScoreboardStore();
    again.restore(JSON.parse(JSON.stringify(store.toJSON())));
    assert.deepStrictEqual(again.scoreboard().reported, [2, 0]);

    store.relinkSet({ setId: "renumbered" });
    assert.strictEqual(reported(), null, "a TO reset it: it's played, and reported, again");
  });

  // Auto-report against the real report path, with start.gg stubbed. The
  // countdown is shortened; the 2s control-status tick that warms Start's
  // state cache is one evaluateStartability call.
  async function autoRig(name, { state = 1 } = {}) {
    const store = new ScoreboardStore();
    store.setSetRules({ singles: { defaultLabel: "Flex", topN: 6, topLabel: "Bo5" }, autoReport: true });
    const p = payloadOf(name);
    store.loadSet({ ...p, sides: p.sides.map((x) => ({ ...x, score: 0 })) });
    const reports = [], starts = [], events = [];
    const startgg = {
      enabled: true,
      reportSet: async (...a) => { reports.push(a); return { ok: true, sets: [] }; },
      getSetState: async () => ({ ok: true, state }),
    };
    evaluateStartability({ startgg, store }, store.scoreboard().setId);
    await new Promise((r) => setImmediate(r));
    const { reportCurrentSet } = createReportSet({ store, startgg }, () => {});
    const auto = createAutoReport({
      store, startgg, reportCurrentSet, emit: (e, x) => events.push(x), countdownMs: 30,
      startCurrentSet: async () => { starts.push(store.scoreboard().setId); return { ok: true }; },
    });
    const slippi = (side) => store.recordGame({ winnerSide: side, characters: null, replay: null });
    const wait = () => new Promise((r) => setTimeout(r, 60));
    return { store, auto, reports, starts, events, slippi, wait };
  }

  await test("auto-report: a Flex set early in the bracket reports itself at 2–0, naming the winner; game 1 starts it", async () => {
    const { store, reports, starts, events, slippi, wait } = await autoRig("Winners Round 2");
    assert.strictEqual(store.scoreboard().bestOfLabel, "Flex");
    slippi(0);
    assert.strictEqual(starts.length, 1, "the first Slippi game starts the set on start.gg");
    slippi(0);
    assert.ok(events.at(-1).pending, "a countdown, not a report");
    assert.strictEqual(reports.length, 0);
    await wait();
    assert.strictEqual(reports.length, 1);
    const sb = store.scoreboard();
    assert.deepStrictEqual(reports[0].slice(0, 2), [sb.setId, sb.sides[0].entrantId]);
    assert.strictEqual(starts.length, 1);
    slippi(1); slippi(1); slippi(1); // a friendly before the next set is loaded
    await wait();
    assert.strictEqual(reports.length, 1, "a set is auto-reported once");
    assert.ok(store.undo(store.clearSet()).ok);
    slippi(1);
    await wait();
    assert.strictEqual(reports.length, 1, "taken off by mistake and put back, it's still the set that was reported");
  });

  await test("auto-report: Flex at 2–1 goes on; a ± never reports; a game taken off or Cancel calls it off", async () => {
    const { store, auto, reports, slippi, wait } = await autoRig("Winners Round 2");
    slippi(0); slippi(1); slippi(0);
    await wait();
    assert.strictEqual(reports.length, 0, "Flex at 2–1 became a Bo5");
    store.bump(0, 1);
    await wait();
    assert.strictEqual(reports.length, 0, "3–1 by hand: the operator presses Report");
    store.bump(0, -1);
    slippi(0);
    store.bump(0, -1);
    await wait();
    assert.strictEqual(reports.length, 0, "the winning game taken off in the countdown");
    slippi(0);
    assert.ok(auto.cancel("test"));
    await wait();
    assert.strictEqual(reports.length, 0, "cancelled");
    assert.ok(store.undo(store.clearScore()).ok);
    await wait();
    assert.strictEqual(reports.length, 0, "an Undo puts the games back; none was played");
  });

  await test("auto-report: a set renumbered in the countdown is reported under its new id", async () => {
    const { store, reports, slippi, wait } = await autoRig("Winners Round 2");
    slippi(0); slippi(0);
    store.relinkSet({ setId: "777777" });
    await wait();
    assert.deepStrictEqual(reports.map((x) => x[0]), ["777777"]);
  });

  await test("auto-report: a set already in progress isn't started again, and off does nothing", async () => {
    const { store, reports, starts, slippi, wait } = await autoRig("Losers Quarter-Final", { state: 2 });
    store.setSetRules({ autoReport: false });
    slippi(1); slippi(1); slippi(1);
    await wait();
    assert.strictEqual(store.scoreboard().bestOfLabel, "Bo5");
    assert.deepStrictEqual([reports.length, starts.length], [0, 0]);
  });

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(failed === 0 ? "scoreboard-store: all passed" : `scoreboard-store: ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
