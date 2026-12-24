/**
 * Hands-off sets: which bracket set the app would say is being played
 * (lib/hands-off/), on a captured bracket wound back to mid-event.
 *
 * A set named wrong is reported wrong, to the live bracket, with nobody at the
 * desk. So what's pinned is when it must NOT be sure: a player nobody knows the
 * character of, the same character twice, two sets that fit, a friendly, a set
 * the app itself put on stream. And that watching changes nothing.
 */

const assert = require("assert");
const fs     = require("fs");
const os     = require("os");
const path   = require("path");

const { EventService } = require("../app/lib/event/event-service");
const { createBracketOps } = require("../app/lib/event/bracket-ops");
const { ScoreboardStore } = require("../app/lib/scoreboard/store");
const { PlayerDb, serialize } = require("../app/lib/players/player-db");
const { PortMap } = require("../app/lib/ports/port-map");
const { createState } = require("../app/lib/state");
const { createModes } = require("../app/lib/modes");
const { createHandsOff } = require("../app/lib/hands-off");
const { openSets, nameSet, samePair } = require("../app/lib/hands-off/match");
const { gamesOf, mark, summarise } = require("../app/scripts/hands-off-report");
const { CHAR_MAP } = require("../app/lib/char_map");
const { fakeStartgg, loadCapture, rewind } = require("./helpers/fake-startgg");

const log = console.log.bind(console);
console.log = () => {};   // the modes' own logging; failures still print
console.warn = () => {};

let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    log(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err.stack.split("\n").slice(0, 3).join("\n       ")}`);
  }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hands-off-"));
let n = 0;

const CONFIG = { BRACKETS: { shortLink: "100-acres", events: {
  singles: { match: ["melee", "singles"], fallbackSlug: "melee-singles-flex-bo5" },
  doubles: { match: ["melee", "doubles"], fallbackSlug: "melee-doubles" },
} } };

const OTHERS = ["Peach", "Samus", "Yoshi", "Luigi", "Ness", "Bowser", "Pichu", "Kirby", "Roy", "Zelda", "Link", "Mewtwo"];
const idOf = (display) => Number(Object.keys(CHAR_MAP).find((k) => CHAR_MAP[k].display === display));
const raw = (port, display, skin = 0) => ({ playerIndex: port, characterId: idOf(display), characterColor: skin });

/**
 * The bracket at its middle, watched. `sets` are the open ones; `main(set, i, name)`
 * says what a set's player plays. Everybody starts on a character of their own.
 */
async function rig({ kind = "singles", from = "hundred-acres-50", frac = 0.4 } = {}) {
  const capture = rewind(loadCapture(from), frac);
  for (const ev of capture.tournament.events) for (const ph of ev.phases) for (const pg of ph.phaseGroups.nodes) pg.state = 2;
  capture.tournament.streams = [{ id: 77, streamName: "rvamelee", streamSource: "TWITCH", enabled: true }];
  const startgg = fakeStartgg(capture);
  const store = new ScoreboardStore();
  const file = path.join(dir, `players-${++n}.json`);
  fs.writeFileSync(file, serialize([], "\r\n"));
  const ctx = { config: CONFIG, startgg, store, state: createState(), portMap: new PortMap(), io: { emit() {} },
    playerDb: new PlayerDb(file, { debounceMs: 60000 }) };
  ctx.event = new EventService(ctx, { log: () => {} });
  const ops = createBracketOps(ctx, { file: null, log: () => {} });
  const trialFile = path.join(dir, `trial-${n}.jsonl`);
  ctx.handsOff = createHandsOff(ctx, { trialFile, log: () => {} });
  const modes = createModes(ctx);
  const r = await ctx.event.switchEvent(kind);
  assert.ok(r.ok, r.error);
  ops.start();
  ctx.handsOff.start({ marked: ops.markedByHand });

  const mainOf = (p) => ctx.playerDb.preferredMain(ctx.playerDb.find(p));
  const open = () => openSets(ctx.event.groups(), { mainOf, marked: ops.markedByHand });
  const main = (set, i, name, skin = 0) => {
    const { playerId, tag } = set.players[i];
    ctx.playerDb.upsert({ playerId, tag });
    ctx.playerDb.setMain(ctx.playerDb.find({ playerId, tag }), name && { name, skin });
  };
  let next = 0;
  for (const s of open()) for (const i of [0, 1]) main(s, i, OTHERS[next++ % OTHERS.length]);

  const guess = (...ports) => nameSet(ports.map(([port, name, skin = 0]) => ({ port, name, skin })), open());
  const lines = () => fs.readFileSync(trialFile, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const play = (ports, winner, extra = {}) => {
    modes.onGameStart(ports);
    modes.onGameEnd({ winnerPlayerIndex: winner, isHandwarmer: false, ...extra });
  };
  return { ...ctx, ops, modes, open, main, guess, lines, play, capture };
}

(async () => {
  log("hands-off");

  await test("the one open set that fits is named, with each player on their own port", async () => {
    const { open, main, guess } = await rig();
    const [set, other] = open();
    assert.ok(set && other, "the wound-back bracket has two open sets");
    main(set, 0, "Fox");
    main(set, 1, "Marth");
    const a = guess([0, "Fox"], [1, "Marth"]);
    assert.deepStrictEqual([a.verdict, a.set.setId, a.flip], ["named", set.setId, false]);
    const b = guess([0, "Marth"], [3, "Fox"]);
    assert.deepStrictEqual([b.verdict, b.set.setId, b.flip], ["named", set.setId, true]);
    assert.strictEqual(guess([0, "Fox"], [1, "Falco"]).verdict, "none", "one player's character isn't enough");
  });

  await test("two sets that fit are never guessed between", async () => {
    const { open, main, guess } = await rig();
    const [s1, s2] = open();
    main(s1, 0, "Fox"); main(s1, 1, "Marth");
    main(s2, 0, "Marth"); main(s2, 1, "Fox");
    const r = guess([0, "Fox"], [1, "Marth"]);
    assert.strictEqual(r.verdict, "unsure");
    assert.strictEqual(r.set, null);
    assert.deepStrictEqual(r.options.map((o) => [o.setId, o.flip]), [[s1.setId, false], [s2.setId, true]]);
  });

  await test("a player with no character fits anything, so the only set that fits is asked about", async () => {
    const { open, main, guess, playerDb } = await rig();
    const [set] = open();
    main(set, 0, "Fox");
    const { playerId, tag } = set.players[1];
    const rec = playerDb.find({ playerId, tag });
    delete rec.mains; delete rec.learnedMains; delete rec.mainSetByHand;
    assert.strictEqual(open().find((s) => s.setId === set.setId).players[1].main, null, "nobody knows what they play");
    const r = guess([0, "Fox"], [1, "Falco"]);
    assert.deepStrictEqual([r.verdict, r.options.map((o) => o.setId)], ["unsure", [set.setId]]);
    assert.strictEqual(r.options[0].flip, false, "the known player still says who is where");
  });

  await test("the same character twice: the costumes settle the ports, or it asks", async () => {
    const { open, main, guess } = await rig();
    const [set] = open();
    main(set, 0, "Fox", 1);
    main(set, 1, "Fox", 2);
    const r = guess([0, "Fox", 2], [1, "Fox", 1]);
    assert.deepStrictEqual([r.verdict, r.flip], ["named", true]);
    const same = guess([0, "Fox", 3], [1, "Fox", 3]);
    assert.deepStrictEqual([same.verdict, same.options[0].flip], ["unsure", null]);
  });

  await test("Zelda and Sheik are one character", async () => {
    const { open, main, guess } = await rig();
    const [set] = open();
    for (const s of open()) for (const i of [0, 1]) if (s.players[i].main?.name === "Zelda") main(s, i, "Falco");
    main(set, 0, "Sheik");
    main(set, 1, "Marth");
    assert.strictEqual(guess([0, "Zelda"], [1, "Marth"]).set?.setId, set.setId);
    assert.ok(samePair([{ port: 0, name: "Zelda" }, { port: 1, name: "Marth" }], [{ port: 0, name: "Sheik" }, { port: 1, name: "Marth" }]));
  });

  await test("a TO's stream mark settles two that fit; the mark a load makes doesn't", async () => {
    const { open, main, guess, ops, event } = await rig();
    const [s1, s2] = open();
    for (const s of [s1, s2]) { main(s, 0, "Fox"); main(s, 1, "Marth"); }
    await ops.markLoaded(s1.setId);
    assert.ok(event.groups().some((g) => g.graph?.sets[s1.setId]?.streamId != null), "the load's mark shows in the bracket");
    assert.strictEqual(guess([0, "Fox"], [1, "Marth"]).verdict, "unsure", "the app's own mark isn't evidence");
    const r = await ops.act({ action: "stream", setId: s2.setId });
    assert.ok(r.ok, r.error);
    assert.strictEqual(guess([0, "Fox"], [1, "Marth"]).set?.setId, s2.setId);
  });

  await test("only sets that could be reported are candidates: no finished, waiting, preview or doubles ones", async () => {
    const { open, event } = await rig();
    const sets = event.groups().flatMap((g) => Object.values(g.graph.sets));
    const ids = new Set(open().map((s) => s.setId));
    assert.ok(sets.some((s) => s.state === "done") && sets.some((s) => s.slots.some((x) => !x.entrantId)), "the capture has both kinds");
    for (const s of sets) assert.strictEqual(ids.has(s.id), s.state !== "done" && s.slots.every((x) => x.entrantId), `set ${s.identifier}`);

    const graph = { entrants: { 1: { id: "1", players: [{ tag: "A" }] }, 2: { id: "2", players: [{ tag: "B" }] } },
      sets: { p: { id: "preview_1_1_0", preview: true, state: "pending", slots: [{ entrantId: "1" }, { entrantId: "2" }] } } };
    assert.deepStrictEqual(openSets([{ id: "g", graph }], { mainOf: () => null }), []);

    const d = await rig({ kind: "doubles" });
    assert.deepStrictEqual(d.open(), [], "a team is two players");
  });

  await test("watching writes what it would have said, and changes nothing on the scoreboard or start.gg", async () => {
    const { open, main, play, lines, store, startgg } = await rig();
    const [set] = open();
    main(set, 0, "Fox"); main(set, 1, "Marth");
    const plain = new ScoreboardStore();
    const bare = createModes({ store: plain, portMap: new PortMap(), state: createState(), io: { emit() {} }, event: null });
    const before = startgg.calls.length;
    play([raw(0, "Marth"), raw(1, "Fox")], 1);
    bare.onGameStart([raw(0, "Marth"), raw(1, "Fox")]);
    bare.onGameEnd({ winnerPlayerIndex: 1, isHandwarmer: false });
    const [start, end] = lines();
    assert.deepStrictEqual([start.t, start.verdict, start.setId, start.flip], ["start", "named", set.setId, true]);
    assert.strictEqual(end.winnerPort, 1);
    const strip = (sb) => JSON.parse(JSON.stringify(sb, (k, v) => (k === "id" || k === "at" ? undefined : v)));
    assert.deepStrictEqual(strip(store.scoreboard()), strip(plain.scoreboard()), "the scoreboard is what it'd be without it");
    assert.strictEqual(startgg.calls.length, before, "nothing asked of start.gg");
  });

  await test("a broken watcher can't stop a game being scored", async () => {
    const { play, store, event } = await rig();
    event.groups = () => { throw new Error("boom"); };
    play([raw(0, "Fox"), raw(1, "Marth")], 1);
    assert.deepStrictEqual(store.scoreboard().sides.map((s) => s.score), [0, 1]);
  });

  await test("after a report the same two are playing friendlies, unless the bracket has them meet again", async () => {
    // The grand final won from the losers side is the one case: its reset is on.
    for (const reset of [false, true]) {
      const { open, main, play, lines, event, store } = await rig(reset ? { from: "hundred-acres-49", frac: 0.97 } : {});
      const set = open().find((s) => s.isGrandFinal === reset);
      main(set, 0, "Fox"); main(set, 1, "Marth");
      assert.ok((await event.loadSet(set.setId)).ok);
      const node = event.findSet(set.setId).set;
      const winner = reset ? node.slots.find((x) => x.fromLosers).entrantId : set.entrantIds[0];
      const ports = [raw(0, "Marth"), raw(1, "Fox")];
      play(ports, winner === set.entrantIds[0] ? 1 : 0);
      store.markReported(set.setId, { [winner]: 1 });
      event.afterAction(set.setId, { state: 3, winnerId: winner });
      event.stop();
      // Somebody else's set now fits these two as well: it's still not theirs.
      const other = open().find((s) => !s.entrantIds.some((e) => set.entrantIds.includes(e)));
      if (other) { main(other, 0, "Fox"); main(other, 1, "Marth"); }
      play(ports, 1);
      const starts = lines().filter((l) => l.t === "start");
      assert.deepStrictEqual(starts.map((l) => l.verdict), ["named", reset ? "named" : "friendly"]);
      if (!reset) continue;
      const next = event.findSet(starts[1].setId).set;
      assert.strictEqual(next.side, "GFR");
      assert.strictEqual(next.slots[starts[1].flip ? 1 : 0].entrantId, set.entrantIds[1], "the Marth on port 1 is the same player");
    }
  });

  // ── The report the operator reads ─────────────────────────────────────────
  await test("the night's report counts a wrong set, wrong ports and a friendly that fooled it as what they are", async () => {
    const start = (over) => ({ t: "start", event: "e", at: 0, ports: [{ port: 0, name: "Fox" }, { port: 1, name: "Marth" }], verdict: "named",
      setId: "1", flip: false, options: [{ setId: "1", names: ["A", "B"], entrantIds: ["a", "b"] }], ...over });
    const end = (over) => ({ t: "end", handwarmer: false, winnerPort: 0, reportedBefore: false,
      board: { setId: "1", names: ["A", "B"], byPort: { 0: "a", 1: "b" } }, ...over });
    const one = (s, e) => mark(gamesOf([start(s), end(e)])[0]);
    assert.strictEqual(one(), "right");
    assert.strictEqual(one({ flip: true }), "sides");
    assert.strictEqual(one({}, { board: { setId: "2", names: ["C", "D"], byPort: {} } }), "wrong");
    assert.strictEqual(one({ verdict: "unsure", setId: null }), "unsure");
    assert.strictEqual(one({ verdict: "none", setId: null, options: [] }), "missed");
    assert.strictEqual(one({}, { reportedBefore: true }), "friendly-fooled");
    assert.strictEqual(one({ verdict: "friendly", setId: null, options: [] }, { reportedBefore: true }), "friendly-caught");
    assert.deepStrictEqual(gamesOf([start(), end({ handwarmer: true })]), [], "a handwarmer counts for nothing");
    const s = summarise(gamesOf([start(), end(), start({ verdict: "none", setId: null, options: [] }), end()]));
    assert.deepStrictEqual([s.sets, s.right, s.missed], [1, 1, 0], "a set is judged on its first game");
  });

  fs.rmSync(dir, { recursive: true, force: true });
  if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
  log("\nall passed");
  process.exit(0);
})();
