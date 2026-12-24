/**
 * The Start Set button's gating doesn't poll start.gg.
 *
 * evaluateStartability() is called from the 2s control-status tick. start.gg
 * allows 80 requests per 60 seconds across the whole app, so a lookup on
 * every tick would burn 30 of them a minute on a value that changes twice per
 * set — and the first thing to break would be *reporting*, mid-stream, with no
 * error anywhere near the cause. That is squarely this suite's charter.
 *
 * The module's cache is keyed by set id, so each case here uses its own id
 * rather than needing a reset hook.
 *
 * And the score during the set (live-score.js), against a start.gg that behaves as
 * the real one did on the private test bracket: a wrong one has to come off again, and
 * taking one off must never wipe a result.
 */

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { evaluateStartability, createStartSet } = require("../app/lib/server/start-set");
const { createLiveScore } = require("../app/lib/server/live-score");
const { ScoreboardStore } = require("../app/lib/scoreboard/store");
const { Setups } = require("../app/lib/setups/setups");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "live-score-"));
let n = 0;

/** start.gg's sets as the test bracket had them: { state, games, result }. Every call is kept, and can be held or refused. */
function liveGg() {
  const gg = { enabled: true, calls: [], sets: {}, gate: null, refuse: {} };
  const of = (id) => (gg.sets[id] ??= { state: 1, games: [] });
  const call = (name, fn) => async (id, ...a) => {
    gg.calls.push([name, id, ...a]);
    if (gg.gate) await gg.gate(name);
    return gg.refuse[name] ?? fn(of(String(id)), ...a);
  };
  gg.sendScore = call("score", (s, games) => {
    if (s.state === 3) return { ok: false, error: "Cannot report completed set via API." };
    Object.assign(s, { state: 2, games: games.map((g) => g.winnerId) });
    return { ok: true, state: 2 };
  });
  gg.reportSet = call("report", (s, winner, games) => { Object.assign(s, { state: 3, winner, games: games.map((g) => g.winnerId) }); return { ok: true, sets: [] }; });
  gg.resetSet = call("reset", (s) => { Object.assign(s, { state: 1, games: [], winner: null }); return { ok: true, state: 1 }; });
  gg.startSet = call("start", (s) => (s.state === 2 ? { ok: false, error: "Set is already started" } : (s.state = 2, { ok: true, state: 2 })));
  gg.getSetResult = call("read", (s) => ({ ok: true, state: s.state, winnerId: s.winner ?? null,
    scores: Object.fromEntries(["a", "b"].map((e) => [e, s.games.length ? s.games.filter((g) => g === e).length : null])) }));
  gg.getSetState = async (id) => ({ ok: true, state: of(id).state });
  /** The changes asked for, in words. */
  gg.said = () => gg.calls.filter(([c]) => c !== "read").map(([c, id, x]) => `${c} ${id}${c === "score" ? ` ${x.map((g) => g.winnerId).join("")}` : ""}`);
  return gg;
}

/** Wiis with a scoreboard each, and the live score on all of them. */
function liveRig({ wiis = ["main"], on = true, file = path.join(dir, `live-${++n}.json`), gg = liveGg() } = {}) {
  const setups = new Setups({ log: () => {} });
  const notes = [], done = new Set(), pressed = [];
  const add = (id) => setups.add({ id, name: id, store: new ScoreboardStore(), waiting: [],
    handsOff: { keeps() { return setups.get(id).waiting; } },
    autoReport: { isOn: () => rig.on, note: (t) => notes.push([id, t]) } });
  const event = { findSet: (id) => ({ set: { state: done.has(id) ? "done" : "live", name: "Winners Round 1", identifier: "A" } }), afterAction: (...a) => pressed.push(a) };
  const rig = { on, gg, file, setups, notes, done, pressed };
  for (const id of wiis) add(id);
  const live = createLiveScore({ setups, startgg: gg, event }, { file, settleMs: 5, graceMs: 25, retryMs: 10, log: () => {} });
  live.start();
  const main = setups.main.store;
  const load = (setId, store = main) => store.loadSet({ setId, sides: ["a", "b"].map((e) => ({ entrantId: e, name: e, players: [{ playerId: e, tag: e }] })) });
  const win = (side, store = main) => store.recordGame({ winnerSide: side, characters: null, replay: null });
  main.setSetRules({ singles: { topN: 0, defaultLabel: "Bo5", topLabel: "Bo5" } });
  return Object.assign(rig, { live, main, load, win, wait: (ms = 60) => new Promise((r) => setTimeout(r, ms)) });
}

let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err.message}`);
  }
}

/** A startgg stub that counts how many times the set state was fetched. */
function stubGg(state, { enabled = true } = {}) {
  const gg = {
    enabled,
    calls: 0,
    async getSetState() {
      gg.calls++;
      return state == null ? { ok: false, error: "nope" } : { ok: true, state };
    },
  };
  return gg;
}

const ctxFor = (startgg) => ({ startgg });

(async () => {
  console.log("start-set");

  await test("a not-started set becomes startable, with exactly one lookup", async () => {
    const gg  = stubGg(1);
    const ctx = ctxFor(gg);

    // The 2s tick, thirty times over — one minute of the panel being open.
    for (let i = 0; i < 30; i++) {
      const r = evaluateStartability(ctx, "set-a");
      assert.strictEqual(r.canStart, false, "must not claim startable before the answer lands");
    }
    assert.strictEqual(gg.calls, 1, `polled start.gg ${gg.calls} times in one minute`);

    await new Promise((r) => setImmediate(r));

    const after = evaluateStartability(ctx, "set-a");
    assert.strictEqual(after.canStart, true, after.reason);
    assert.strictEqual(gg.calls, 1, "answering from cache must not re-query");
  });

  await test("a called set (state 6) is startable too", async () => {
    const ctx = ctxFor(stubGg(6));
    evaluateStartability(ctx, "set-called");
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(evaluateStartability(ctx, "set-called").canStart, true);
  });

  await test("an already-running or finished set is refused, and says which", async () => {
    for (const [state, id, wording] of [[2, "set-live", /in progress/i], [3, "set-done", /finished/i]]) {
      const ctx = ctxFor(stubGg(state));
      evaluateStartability(ctx, id);
      await new Promise((r) => setImmediate(r));
      const r = evaluateStartability(ctx, id);
      assert.strictEqual(r.canStart, false, `state ${state} must not be startable`);
      assert.ok(wording.test(r.reason), `state ${state} reason was "${r.reason}"`);
    }
  });

  await test("a lookup failure refuses rather than defaulting to startable", async () => {
    const ctx = ctxFor(stubGg(null));
    evaluateStartability(ctx, "set-broken");
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(evaluateStartability(ctx, "set-broken").canStart, false);
  });

  await test("a failed lookup is asked again after a while — not on every tick, and not never", async () => {
    // Reloading the same set doesn't clear it (same id), so without a retry one
    // timeout would leave Start off for the rest of the set.
    let calls = 0;
    const gg = {
      enabled: true,
      async getSetState() {
        calls++;
        return calls === 1 ? { ok: false, error: "Network error contacting start.gg: ETIMEDOUT" } : { ok: true, state: 1 };
      },
    };
    const ctx = ctxFor(gg);
    evaluateStartability(ctx, "set-blip");
    await new Promise((r) => setImmediate(r));
    for (let i = 0; i < 5; i++) assert.match(evaluateStartability(ctx, "set-blip").reason, /ETIMEDOUT/);
    assert.strictEqual(calls, 1, "re-asked on the next tick — that spends the rate limit");

    const realNow = Date.now;
    Date.now = () => realNow() + 16000;
    try {
      evaluateStartability(ctx, "set-blip");
      await new Promise((r) => setImmediate(r));
      assert.strictEqual(evaluateStartability(ctx, "set-blip").canStart, true);
      assert.strictEqual(calls, 2);
    } finally {
      Date.now = realNow;
    }
  });

  // Each of these must short-circuit before the network — no token, no set and a
  // preview id all mean there is nothing to start.
  await test("no token / no set / preview never touch start.gg", async () => {
    const cases = [
      [ctxFor(stubGg(1, { enabled: false })), "set-x"],
      [ctxFor(stubGg(1)), null],
      [ctxFor(stubGg(1)), "preview_12345_1"],
    ];
    for (const [ctx, setId] of cases) {
      const r = evaluateStartability(ctx, setId);
      assert.strictEqual(r.canStart, false, `${setId} should not be startable`);
      assert.ok(r.reason, "a refusal must say why — the panel shows it");
      assert.strictEqual(ctx.startgg.calls, 0, `queried start.gg for ${setId}`);
    }
  });

  await test("a set that was started a moment before is started, not a failure; any other refusal still is", async () => {
    for (const [error, ok] of [["start.gg wouldn't start the set: Set is already started", true], ["start.gg wouldn't start the set: Not allowed", false]]) {
      const store = { scoreboard: () => ({ setId: `set-${ok}` }) };
      const ctx = { store, startgg: { enabled: true, getSetState: async () => ({ ok: true, state: 1 }), startSet: async () => ({ ok: false, error }) } };
      evaluateStartability(ctx, `set-${ok}`);
      await new Promise((r) => setImmediate(r));
      assert.strictEqual((await createStartSet(ctx, () => {}).startCurrentSet()).ok, ok);
    }
  });

  // ── The score during the set ─────────────────────────────────────────────

  await test("each game's score goes to start.gg, but not the one that wins the set, and a game taken back is taken back there", async () => {
    const r = liveRig();
    r.load("10");
    await r.wait();
    assert.deepStrictEqual(r.gg.said(), [], "nothing before a game");
    r.win(0); await r.wait();
    r.main.switchSides(); await r.wait();
    r.win(0); await r.wait(); // b's: they're on the left now
    r.win(1); await r.wait();
    assert.deepStrictEqual(r.gg.said(), ["score 10 a", "score 10 ab", "score 10 aba"]);
    r.main.bump(1, -1); await r.wait();
    assert.strictEqual(r.gg.said().at(-1), "score 10 ab");
    r.win(1); r.win(1); await r.wait();
    assert.strictEqual(r.gg.said().length, 4, "3-1 is the report's");
    assert.strictEqual(r.gg.sets[10].state, 2, "and the set was never ended");
  });

  await test("only with Auto-report or hands-off sets on, and only for a real start.gg set", async () => {
    const r = liveRig({ on: false });
    r.load("11"); r.win(0); await r.wait();
    r.on = true;
    r.load("preview_1_1_1"); r.win(0); await r.wait();
    r.main.loadSet(null); r.win(0); await r.wait();
    r.gg.enabled = false;
    r.load("12"); r.win(0); await r.wait();
    assert.deepStrictEqual(r.gg.calls, []);
  });

  await test("one request at a time, and then only the latest score", async () => {
    const r = liveRig();
    let open;
    r.gg.gate = () => new Promise((ok) => { open = ok; });
    r.load("13"); r.win(0); await r.wait();
    r.win(1); await r.wait(20); r.win(0); await r.wait(20);
    assert.deepStrictEqual(r.gg.said(), ["score 13 a"]);
    r.gg.gate = null; open(); await r.wait();
    assert.deepStrictEqual(r.gg.said(), ["score 13 a", "score 13 aba"]);
  });

  await test("0-0 on the scoreboard takes the score off, and the set is still being played", async () => {
    const r = liveRig();
    r.load("14"); r.win(0); await r.wait();
    r.main.clearScore(); await r.wait();
    assert.deepStrictEqual(r.gg.said(), ["score 14 a", "reset 14", "start 14"]);
    r.win(1); await r.wait();
    assert.deepStrictEqual(r.gg.sets[14], { state: 2, games: ["b"], winner: null });
  });

  await test("a set that was the wrong one has its score taken off; one that's waiting, on another Wii or put back keeps it", async () => {
    const r = liveRig({ wiis: ["main", "side"] });
    const side = r.setups.get("side");
    r.load("15"); r.win(0); await r.wait();
    r.load("16"); r.win(1); await r.wait(100);
    assert.deepStrictEqual(r.gg.said(), ["score 15 a", "score 16 b", "reset 15"], "loaded over: it wasn't that set");
    side.waiting.push("16");
    r.main.loadSet(null); await r.wait(100);
    assert.strictEqual(r.gg.said().length, 3, "waiting for its report");
    r.load("16", side.store); r.win(1, side.store); side.waiting.length = 0; await r.wait(100);
    assert.strictEqual(r.gg.said().length, 3, "moved to the other Wii, with the same score");
    const undo = side.store.loadSet(null); await r.wait(10);
    assert.ok(side.store.undo(undo).ok);
    await r.wait(100);
    assert.strictEqual(r.gg.said().length, 3, "taken off the scoreboard by mistake");
    side.store.loadSet(null); await r.wait(100);
    assert.strictEqual(r.gg.said().at(-1), "reset 16");
  });

  await test("a reset never wipes somebody else's result or score", async () => {
    const r = liveRig();
    r.load("17"); r.win(0); await r.wait();
    Object.assign(r.gg.sets[17], { state: 3, winner: "a" }); // a TO ended it on that very score, and our list hasn't heard
    r.main.loadSet(null); await r.wait(100);
    r.load("18"); r.win(0); await r.wait();
    r.gg.sets[18].games = ["b", "a"]; // a TO's own score
    r.main.loadSet(null); await r.wait(100);
    r.load("19"); r.win(0); await r.wait();
    r.done.add("19"); // reported in Run the bracket
    r.main.loadSet(null); await r.wait(100);
    assert.deepStrictEqual(r.gg.said(), ["score 17 a", "score 18 a", "score 19 a"]);
    assert.deepStrictEqual(r.live.up(), {}, "and none is looked at again");
  });

  await test("a report has the set to itself: no score after it, and a reset that's out is waited for", async () => {
    const r = liveRig();
    const report = (id) => r.live.reporting(id, (waited) => r.gg.reportSet(id, "a", [{ winnerId: "a" }, { winnerId: "a" }]).then((x) => ({ ...x, waited })));
    r.load("20"); r.win(0); await r.wait();
    let landed;
    r.gg.gate = (name) => (name === "report" ? new Promise((ok) => { landed = ok; }) : null);
    r.win(1); // its score is about to go
    const first = report("20"); await r.wait();
    assert.deepStrictEqual(r.gg.said(), ["score 20 a", "report 20"], "never held up by a score, and none goes out beside it");
    r.main.markReported("20", { a: 2, b: 0 });
    landed();
    assert.strictEqual((await first).waited, false);
    assert.deepStrictEqual(r.live.up(), {}, "the score is the report's now");
    r.gg.gate = null;
    r.main.markReported("20", { a: 2, b: 0 }); r.main.loadSet(null); await r.wait(100);
    assert.deepStrictEqual(r.gg.said(), ["score 20 a", "report 20"], "and what was reported stays");

    r.load("21"); r.win(0); await r.wait();
    let open;
    r.gg.gate = (name) => (name === "reset" ? new Promise((ok) => { open = ok; }) : null);
    r.main.clearScore(); await r.wait();
    const sent = report("21"); await r.wait(20);
    assert.strictEqual(r.gg.said().at(-1), "reset 21", "the report waits");
    open();
    assert.strictEqual((await sent).waited, true);
    await r.wait();
    assert.strictEqual(r.gg.sets[21].state, 3);
    assert.deepStrictEqual(r.gg.said().slice(-2), ["reset 21", "report 21"]);
  });

  await test("a failed score is tried three times and no more; one that got no answer still comes off", async () => {
    const r = liveRig();
    r.gg.refuse.score = { ok: false, error: "no" };
    r.load("22"); r.win(0); await r.wait(150);
    assert.strictEqual(r.gg.calls.length, 3);
    r.gg.refuse.score = null;
    r.win(1); await r.wait();
    assert.strictEqual(r.gg.said().at(-1), "score 22 ab", "the next game sends it all");
    // It landed, and the answer was lost.
    r.gg.refuse.score = { ok: false, noAnswer: true, error: "timeout" };
    r.win(0); r.gg.sets[22].games = ["a", "b", "a"]; await r.wait(150);
    r.gg.refuse.reset = { ok: false, error: "no" };
    r.main.loadSet(null); await r.wait(200);
    assert.strictEqual(r.gg.said().filter((x) => x === "reset 22").length, 3);
    assert.match(r.notes[0][1], /Couldn't take the score off Winners Round 1 \(A\) on start\.gg: reset that set there/);
    assert.strictEqual(r.notes.length, 1);
  });

  await test("what's up is remembered through a restart, and comes off then", async () => {
    const a = liveRig();
    a.load("23"); a.win(0); await a.wait();
    a.live.stop();
    const b = liveRig({ file: a.file, gg: a.gg });
    await b.wait(100);
    assert.deepStrictEqual(b.gg.said(), ["score 23 a", "reset 23"]);
  });

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed === 0 ? "start-set: all passed" : `start-set: ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
