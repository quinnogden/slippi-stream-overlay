/**
 * Hands-off sets: which bracket set the app would say is being played
 * (lib/hands-off/), on a captured bracket wound back to mid-event.
 *
 * A set named wrong is reported wrong, to the live bracket, with nobody at the
 * desk. So what's pinned is when it must NOT be sure: a player nobody knows the
 * character of, the same character twice, two sets that fit, a friendly, a set
 * the app itself put on stream. And that watching changes nothing. Nor may a set
 * be reported when a game of it went unseen: at Flex that turns a 1-1 into a 2-0.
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
const { createAutoReport } = require("../app/lib/server/auto-report");
const { createReportSet } = require("../app/lib/server/report-set");
const { createMainsLearning } = require("../app/lib/players/mains-learning");
const { Setups } = require("../app/lib/setups/setups");
const { openSets, nameSet, sidesOf, samePair, samePeople, stillThere } = require("../app/lib/hands-off/match");
const { NAME, REPORT } = require("../app/lib/hands-off/evidence");
const { gamesOf, mark, summarise, byOldRule } = require("../app/scripts/hands-off-report");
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
async function rig({ kind = "singles", from = "hundred-acres-50", frac = 0.4, startgg: change = {}, on = false, saved = null, store: before = null, folder = null, begun = true, following = null, statsParts = null } = {}) {
  const capture = rewind(loadCapture(from), frac);
  for (const ev of capture.tournament.events) for (const ph of ev.phases) for (const pg of ph.phaseGroups.nodes) pg.state = 2;
  capture.tournament.streams = [{ id: 77, streamName: "rvamelee", streamSource: "TWITCH", enabled: true }];
  const startgg = Object.assign(fakeStartgg(capture), change);
  const store = new ScoreboardStore();
  if (before) store.restore(JSON.parse(JSON.stringify(before.toJSON()))); // a restart
  const told = [];
  const clock = { t: Date.now() }; // a real time: whose set before was over is told by start.gg's
  const file = path.join(dir, `players-${++n}.json`);
  fs.writeFileSync(file, serialize([], "\r\n"));
  const ctx = { config: CONFIG, startgg, store, statsParts, state: createState(), portMap: new PortMap(), io: { emit: (e, p) => { if (e === "hands_off") told.push(p); } },
    playerDb: new PlayerDb(file, { debounceMs: 60000 }) };
  if (!begun) {
    ctx.id = "main";
    ctx.setups = new Setups({ log: () => {} });
    ctx.setups.add({ id: "main", name: "Main", store });
  }
  ctx.event = new EventService(ctx, { log: () => {} });
  const ops = createBracketOps(ctx, { file: null, log: () => {} });
  const trialFile = path.join(dir, `trial-${n}.jsonl`);
  const handsFile = saved ?? path.join(dir, `hands-off-${n}.json`);
  ctx.handsOff = createHandsOff(ctx, { trialFile, file: handsFile, log: () => {}, now: () => clock.t });
  const modes = createModes(ctx);
  const r = await ctx.event.switchEvent(kind);
  assert.ok(r.ok, r.error);
  ops.start();
  // Report as index.js wires it: start.gg, then the mains, the replays, the bracket.
  const learning = createMainsLearning({ store, playerDb: ctx.playerDb, log: () => {} });
  const { reportCurrentSet } = createReportSet(ctx, () => {});
  const uploaded = [], keptSets = [], cancelled = [];
  let kept = () => {};
  const report = async (own = store) => {
    const res = await reportCurrentSet(own);
    if (!res.ok) return res;
    learning.commit(own.scoreboard(), "reported");
    uploaded.push(own.scoreboard());
    kept();
    ctx.event.afterAction(res.setId, { state: 3, winnerId: res.winnerId, scores: res.scores });
    ctx.event.stop();
    ctx.handsOff.onReported(own.scoreboard());
    return res;
  };
  const auto = createAutoReport({ store, startgg, reportCurrentSet: report, startCurrentSet: async () => ({ ok: true }), emit() {}, countdownMs: 20, handsOff: ctx.handsOff });
  const replays = { keep: (sb) => keptSets.push(sb), uploads: { enabled: true, cancel: async (id) => { cancelled.push(id); return { ok: true }; } },
    sets: { get: (id) => (uploaded.some((s) => s.setId === id) ? { upload: { state: "staged" } } : null), remove() {},
      list: () => uploaded.toReversed().map((s) => ({ ...s, doubles: s.isDoubles })), on: (_, fn) => { kept = fn; } } };
  const source = { folder: () => folder, file: () => null, quietMs: () => source.quiet, quiet: 0, ...following };
  ctx.handsOff.start({ marked: ops.markedByHand, autoReport: auto, replays, report, source, reset: (id) => ops.act({ action: "reset", setId: id }), calling: () => source.calling ?? null, flipPorts: modes.flipPorts });
  if (on) assert.deepStrictEqual(ctx.handsOff.setOn(true), { ok: true });

  const knownOf = (p) => ctx.playerDb.knownOf(ctx.playerDb.find(p));
  const open = () => openSets(ctx.event.groups(), { knownOf, marked: ops.markedByHand });
  /** A regular: eight sets on one character, in one costume; or nobody knows what they play. */
  const plays = (who, name, skin = 0) => {
    const rec = ctx.playerDb.upsert(who);
    rec.played = { chars: name ? { [name]: { sets: 8, skins: { [skin]: 8 } } } : {}, tags: {}, ids: [] };
  };
  const main = (set, i, name, skin = 0) => plays({ playerId: set.players[i].playerId, tag: set.players[i].tag }, name, skin);
  /** What a team's two are known on. */
  const team = (set, i, names) => ctx.event.graph(set.phaseGroupId).entrants[set.entrantIds[i]].players.forEach((p, k) => plays(p, names[k]));
  let next = 0;
  const other = () => OTHERS[next++ % OTHERS.length];
  for (const s of open()) for (const i of [0, 1]) kind === "doubles" ? team(s, i, [other(), other()]) : main(s, i, other());

  const guess = (...ports) => nameSet(ports.map(([port, name, skin = 0]) => ({ port, name, skin })), open());
  const lines = () => fs.readFileSync(trialFile, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const play = (ports, winner, extra = {}) => {
    modes.onGameStart(ports);
    modes.onGameEnd({ winnerPlayerIndex: winner, isHandwarmer: false, ...extra });
  };
  // A game as Slippi sends it, replay and all, with the name found before it ends.
  const start = async (...ports) => { modes.onGameStart(ports); await ctx.handsOff.settled(); };
  const end = async (winner, more = {}) => {
    modes.onGameEnd({ winnerPlayerIndex: winner, isHandwarmer: false, replay: { file: path.join(dir, `Game_${++n}.slp`), startMs: clock.t, lastFrame: 9000, stageId: 31 }, ...more });
    await ctx.handsOff.settled();
  };
  const game = async (ports, winner) => { await start(...ports); await end(winner); };
  const reports = () => startgg.calls.filter((c) => c.method === "reportSet").map(({ args: [id, winner, games] }) => ({ id, winner, games: games.map((g) => g.winnerId) }));
  const settle = async (ms = 60) => { await new Promise((ok) => setTimeout(ok, ms)); ctx.event.stop(); };
  const later = async (ms) => { clock.t += ms; ctx.handsOff.tick(); await settle(); };
  const view = () => ctx.handsOff.snapshot();
  const ctxHolds = () => ctx.handsOff.holds(store.scoreboard());
  return { ...ctx, ops, modes, source, open, main, plays, team, guess, lines, play, capture, clock, told, auto, uploaded, keptSets, cancelled, handsFile,
    start, end, game, reports, settle, later, view, ctxHolds };
}

/** The first two open sets, Fox against Marth and (unless `apart`) the same again. */
function twoAlike({ open, main }) {
  const [a, b] = open();
  for (const s of [a, b]) { main(s, 0, "Fox"); main(s, 1, "Marth"); }
  return [a, b];
}
const FOX1 = raw(0, "Fox"), MARTH2 = raw(1, "Marth"), MARTH1 = raw(0, "Marth"), FOX2 = raw(1, "Fox");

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
    assert.strictEqual(guess([0, "Fox"], [1, "Falco"]).set, null, "one player's character isn't enough");
    assert.match(a.why, /Fox in 8 of 8 sets, usual costume/, "and it says why");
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
    const { open, main, guess } = await rig();
    const [set] = open();
    main(set, 0, "Fox");
    main(set, 1, null);
    assert.deepStrictEqual(open().find((s) => s.setId === set.setId).players[1].known[0].characters, [], "nobody knows what they play");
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

  await test("only sets that could be reported are candidates: no finished, waiting or preview ones", async () => {
    const { open, event } = await rig();
    const sets = event.groups().flatMap((g) => Object.values(g.graph.sets));
    const ids = new Set(open().map((s) => s.setId));
    assert.ok(sets.some((s) => s.state === "done") && sets.some((s) => s.slots.some((x) => !x.entrantId)), "the capture has both kinds");
    for (const s of sets) assert.strictEqual(ids.has(s.id), s.state !== "done" && s.slots.every((x) => x.entrantId), `set ${s.identifier}`);

    const graph = { entrants: { 1: { id: "1", players: [{ tag: "A" }] }, 2: { id: "2", players: [{ tag: "B" }] } },
      sets: { p: { id: "preview_1_1_0", preview: true, state: "pending", slots: [{ entrantId: "1" }, { entrantId: "2" }] } } };
    assert.deepStrictEqual(openSets([{ id: "g", graph }], { knownOf: () => null }), []);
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
    const { groups } = event;
    event.groups = () => { throw new Error("boom"); };
    play([raw(0, "Fox"), raw(1, "Marth")], 1);
    event.groups = groups; // the dock's own list reads it too, a tick later
    assert.deepStrictEqual(store.scoreboard().sides.map((s) => s.score), [0, 1]);
  });

  await test("after a report the same two aren't named as anybody else, unless the bracket has them meet again", async () => {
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
      // Somebody else's set now fits these two as well.
      const other = open().find((s) => !s.entrantIds.some((e) => set.entrantIds.includes(e)));
      if (other) { main(other, 0, "Fox"); main(other, 1, "Marth"); }
      play(ports, 1);
      const starts = lines().filter((l) => l.t === "start");
      assert.deepStrictEqual(starts.map((l) => l.verdict), ["named", reset ? "named" : "unsure"]);
      if (!reset) {
        main(other, 1, "Marth", 3);
        play([raw(0, "Marth", 3), raw(1, "Fox")], 1); // another costume: somebody new
        assert.strictEqual(lines().filter((l) => l.t === "start")[2].setId, other.setId);
        continue;
      }
      const next = event.findSet(starts[1].setId).set;
      assert.strictEqual(next.side, "GFR");
      assert.strictEqual(next.slots[starts[1].flip ? 1 : 0].entrantId, set.entrantIds[1], "the Marth on port 1 is the same player");
    }
  });

  // ── Hands-off, on ─────────────────────────────────────────────────────────
  const tags = (store) => store.scoreboard().sides.map((s) => s.players[0].tag);
  const scores = (store) => store.scoreboard().sides.map((s) => s.score);

  await test("off, it names nothing; on, a set runs by itself: named on the right ports, reported once, learned, uploaded, cleared", async () => {
    const off = await rig();
    const [x] = off.open();
    off.main(x, 0, "Fox"); off.main(x, 1, "Marth");
    await off.game([MARTH1, FOX2], 1);
    assert.strictEqual(off.store.scoreboard().setId, null);

    const r = await rig({ on: true });
    const [set] = r.open();
    r.main(set, 0, "Fox"); r.main(set, 1, "Marth");
    await r.start(MARTH1, FOX2);
    const sb = r.store.scoreboard();
    assert.deepStrictEqual([sb.setId, sb.byApp], [set.setId, true]);
    const foxSide = sb.sides.findIndex((s) => s.entrantId === set.entrantIds[0]);
    assert.strictEqual(r.portMap.sideOf(1), foxSide, "the Fox player's port is on their side");
    assert.strictEqual(sb.sides[foxSide].players[0].character.codename, "fox");
    assert.strictEqual(r.portMap.method, "character");
    await r.end(1);
    await r.game([MARTH1, FOX2], 1);
    await r.settle();
    assert.deepStrictEqual(r.reports(), [{ id: set.setId, winner: set.entrantIds[0], games: [set.entrantIds[0], set.entrantIds[0]] }]);
    assert.strictEqual(r.uploaded.length, 1);
    assert.strictEqual(r.uploaded[0].games.filter((g) => g.replay).length, 2);
    await r.later(30000);
    assert.strictEqual(r.store.scoreboard().setId, set.setId, "it stays up a while");
    await r.later(31000);
    assert.strictEqual(r.store.scoreboard().setId, null, "then the scoreboard is cleared");
    assert.strictEqual(r.reports().length, 1);
  });

  await test("the finished set stays until its stats popup has come down", async () => {
    const r = await rig({ on: true });
    const [set] = r.open();
    r.main(set, 0, "Fox"); r.main(set, 1, "Marth");
    for (let i = 0; i < 2; i++) await r.game([FOX1, MARTH2], 0);
    await r.settle();
    r.store.setStatsShot({ ...r.store.statsShot(), shown: true });
    await r.later(90000);
    assert.strictEqual(r.store.scoreboard().setId, set.setId);
    r.store.setStatsShot({ ...r.store.statsShot(), shown: false });
    await r.later(1000);
    assert.strictEqual(r.store.scoreboard().setId, null);
  });

  await test("a handwarmer on other characters doesn't fix the name", async () => {
    const r = await rig({ on: true });
    const [a, b] = r.open();
    r.main(a, 0, "Fox"); r.main(a, 1, "Marth");
    r.main(b, 0, "Falco"); r.main(b, 1, "Jigglypuff");
    await r.start(raw(0, "Falco"), raw(1, "Jigglypuff"));
    assert.strictEqual(r.store.scoreboard().setId, b.setId);
    await r.end(0, { isHandwarmer: true });
    await r.start(FOX1, MARTH2);
    assert.strictEqual(r.store.scoreboard().setId, a.setId);
    await r.end(0, { isHandwarmer: true });
    await r.start(raw(0, "Donkey Kong"), raw(1, "Donkey Kong"));
    assert.deepStrictEqual(tags(r.store), ["", ""], "nothing fits: the name comes off");
  });

  await test("unsure: scored without names, kept, and a tap puts every game on the right side of the set tapped", async () => {
    const r = await rig({ on: true });
    const [, b] = twoAlike(r);
    await r.game([MARTH1, FOX2], 0);
    assert.deepStrictEqual([r.view().state, r.store.scoreboard().setId, scores(r.store)], ["unsure", null, [1, 0]]);
    assert.strictEqual(r.view().question.options.length, 2);
    await r.start(MARTH1, FOX2);
    const res = await r.handsOff.name({ setId: b.setId });
    assert.ok(res.ok, res.error);
    const sb = r.store.scoreboard();
    assert.deepStrictEqual([sb.setId, sb.byApp], [b.setId, false]);
    const marth = sb.sides.find((s) => s.entrantId === b.entrantIds[1]);
    assert.strictEqual(marth.score, 1, "the Marth player keeps the game they won");
    await r.end(0);
    await r.settle();
    assert.deepStrictEqual(r.reports(), [{ id: b.setId, winner: b.entrantIds[1], games: [b.entrantIds[1], b.entrantIds[1]] }]);
  });

  await test("a set that gets a result elsewhere names the one left, but not when that result could be this very set", async () => {
    for (const same of [false, true]) {
      const r = await rig({ on: true });
      const [a, b] = twoAlike(r);
      await r.game([FOX1, MARTH2], 0);
      await r.start(FOX1, MARTH2);
      const [w, l] = a.entrantIds;
      r.event.afterAction(a.setId, { state: 3, winnerId: w, scores: { [w]: same ? 1 : 2, [l]: 0 } });
      await r.settle();
      assert.strictEqual(r.store.scoreboard().setId, same ? null : b.setId);
      const asked = r.told.map((s) => s.state);
      assert.ok(!asked.slice(asked.indexOf("unsure")).includes("naming"), "the question stays up while it looks again");
    }
    // Won already: the set left on the list may only be the last to finish.
    const r = await rig({ on: true });
    const [a] = twoAlike(r);
    for (let i = 0; i < 2; i++) await r.game([FOX1, MARTH2], 0);
    r.event.afterAction(a.setId, { state: 3, winnerId: a.entrantIds[0], scores: { [a.entrantIds[0]]: 2, [a.entrantIds[1]]: 1 } });
    await r.settle();
    assert.deepStrictEqual([r.store.scoreboard().setId, r.reports()], [null, []]);
  });

  await test("a set start.gg finished since the list was read isn't the one being played", async () => {
    const r = await rig({ on: true });
    const [set] = r.open();
    r.main(set, 0, "Fox"); r.main(set, 1, "Marth");
    const node = Object.values(r.capture.phaseGroupSets).flat().find((s) => String(s.id) === set.setId);
    Object.assign(node, { state: 3, winnerId: Number(set.entrantIds[0]) });
    await r.start(FOX1, MARTH2);
    assert.strictEqual(r.store.scoreboard().setId, null);
  });

  await test("an unsure set that's over waits, and is only reported once it's tapped; its game list is whole after a restart", async () => {
    const r = await rig({ on: true });
    const [a] = twoAlike(r);
    for (let i = 0; i < 2; i++) await r.game([FOX1, MARTH2], 0);
    await r.game([FOX1, MARTH2], 1);
    assert.deepStrictEqual([r.view().state, scores(r.store)], ["unsure", [0, 1]], "it was won: another from them is another set");
    await r.start(raw(0, "Donkey Kong"), raw(1, "Donkey Kong"));
    assert.deepStrictEqual(scores(r.store), [0, 0], "the next pair starts afresh");
    assert.strictEqual(r.view().waiting.length, 2);
    await r.later(120000);
    assert.deepStrictEqual(r.reports(), [], "nothing is reported for it");

    const again = await rig({ on: false, saved: r.handsFile });
    twoAlike(again);
    const w = again.view().waiting.at(-1);
    assert.deepStrictEqual(w.score, [2, 0]);
    const res = await again.handsOff.name({ id: w.id, setId: a.setId });
    assert.ok(res.ok, res.error);
    assert.deepStrictEqual(again.reports(), [{ id: a.setId, winner: a.entrantIds[0], games: Array(2).fill(a.entrantIds[0]) }]);
    assert.strictEqual(again.uploaded.length, 1);
    assert.strictEqual(again.view().waiting.length, 1);
    assert.strictEqual(again.store.scoreboard().setId, null, "without going on the scoreboard");
  });

  await test("the same character twice: naming it asks who was who first", async () => {
    const r = await rig({ on: true });
    const [set] = r.open();
    r.main(set, 0, "Fox"); r.main(set, 1, "Fox");
    await r.game([raw(0, "Fox", 3), raw(1, "Fox", 3)], 0);
    const q = await r.handsOff.name({ setId: set.setId });
    assert.deepStrictEqual([q.ok, q.need], [false, "left"]);
    const who = q.ask.players[1].entrantId;
    assert.ok((await r.handsOff.name({ setId: set.setId, left: who })).ok);
    const winner = r.store.scoreboard().sides.find((s) => s.score === 1);
    assert.strictEqual(winner.entrantId, who, "port 1 was on the left, and won");

    // Named while they play, with the sides switched: each port stays with its player.
    const s = await rig({ on: true });
    const [x] = s.open();
    s.main(x, 0, "Fox"); s.main(x, 1, "Fox");
    await s.start(raw(0, "Fox"), raw(1, "Fox"));
    s.store.switchSides();
    const { ask } = await s.handsOff.name({ setId: x.setId });
    assert.strictEqual(ask.port, 1, "port 2 is on the left now");
    assert.ok((await s.handsOff.name({ setId: x.setId, left: ask.players[0].entrantId })).ok);
    await s.end(1);
    assert.strictEqual(s.store.scoreboard().sides.find((y) => y.score === 1).entrantId, ask.players[0].entrantId);
  });

  await test("the operator's friendlies aren't scored; It's a set brings them back", async () => {
    const r = await rig({ on: true });
    const [set] = r.open();
    r.main(set, 0, "Fox"); r.main(set, 1, "Marth");
    for (let i = 0; i < 2; i++) await r.game([FOX1, MARTH2], 0);
    await r.settle();
    await r.start(FOX1, MARTH2);
    assert.ok(r.handsOff.friendlies().ok);
    await r.end(1);
    await r.game([FOX1, MARTH2], 0);
    assert.deepStrictEqual([r.view().state, r.view().skipped, scores(r.store)], ["friendly", 2, [0, 0]]);
    assert.strictEqual(r.reports().length, 1);
    assert.ok(r.handsOff.itsASet().ok);
    await r.settle(5);
    assert.deepStrictEqual(scores(r.store), [1, 1]);
  });

  await test("the same two playing on after their set are asked about, never named as the set one of them has next", async () => {
    for (const look of [0, 3]) {
      const r = await rig({ on: true });
      const [a, b] = r.open();
      r.main(a, 0, "Fox"); r.main(a, 1, "Marth");
      for (let i = 0; i < 2; i++) await r.game([FOX1, MARTH2], 0);
      await r.settle();
      r.main(b, 0, "Fox"); r.main(b, 1, "Marth", look);
      for (let i = 0; i < 2; i++) await r.game([FOX1, raw(1, "Marth", look)], 0);
      await r.settle();
      assert.deepStrictEqual(r.reports().map((x) => x.id), look ? [a.setId, b.setId] : [a.setId], look ? "a new costume is somebody new" : "nobody got up");
      if (!look) assert.deepStrictEqual([r.view().state, scores(r.store)], ["unsure", [2, 0]]);
    }
  });

  // ── Start tournament ──────────────────────────────────────────────────────
  const JUST_BEFORE = /just before Start tournament/;
  const foxMarth = async (o) => {
    const r = await rig({ on: true, begun: false, ...o });
    const [set] = r.open();
    r.main(set, 0, "Fox"); r.main(set, 1, "Marth");
    const press = async (on = true) => { assert.ok(r.setups.setBegun(on).ok); await r.handsOff.settled(); };
    const won = async () => { for (let i = 0; i < 3 && !r.store.scoreboard().isWon; i++) await r.game([FOX1, MARTH2], 0); await r.settle(); };
    return { ...r, set, press, won };
  };

  await test("before Start tournament no game is scored or named, but a set loaded by hand is", async () => {
    const r = await foxMarth();
    for (let i = 0; i < 3; i++) await r.game([FOX1, MARTH2], 0);
    assert.deepStrictEqual([r.view().state, r.store.scoreboard().setId, scores(r.store), r.view().waiting], ["before", null, [0, 0], []]);
    assert.ok((await r.event.loadSet(r.set.setId)).ok);
    await r.won();
    assert.deepStrictEqual(r.reports().map((x) => x.id), [r.set.setId]);
  });

  await test("Start tournament in the middle of a game: it counts, and the set runs by itself", async () => {
    const r = await foxMarth();
    await r.start(FOX1, MARTH2);
    assert.strictEqual(r.store.scoreboard().setId, null);
    await r.press();
    assert.strictEqual(r.store.scoreboard().setId, r.set.setId);
    await r.end(0);
    assert.deepStrictEqual(scores(r.store).sort(), [0, 1]);
    await r.won();
    assert.deepStrictEqual(r.reports().map((x) => [x.id, x.games.length]), [[r.set.setId, 2]]);
  });

  await test("a game the same two finished just before Start tournament holds their report, and only theirs", async () => {
    const run = async ({ then, before = [FOX1, MARTH2], gap = 60000, live = true }) => {
      const r = await foxMarth();
      if (then === "off") r.handsOff.setOn(false); // scored without names, as with no hands-off
      await r.game(before, 0);
      if (then === "off") r.handsOff.setOn(true);
      r.clock.t += gap;
      if (live) await r.start(FOX1, MARTH2);
      await r.press();
      if (live) await r.end(0);
      await r.won();
      return r;
    };
    for (const o of [{}, { live: false }, { then: "off" }, { then: "off", live: false }]) {
      const r = await run(o);
      assert.deepStrictEqual([r.store.scoreboard().setId, r.store.scoreboard().games.length, r.reports()], [r.set.setId, 2, []], JSON.stringify(o));
      assert.match(r.ctxHolds(), JUST_BEFORE);
    }
    for (const o of [{ gap: 4 * 60000 }, { before: [raw(0, "Donkey Kong"), raw(1, "Donkey Kong")] }]) assert.strictEqual((await run(o)).reports().length, 1, JSON.stringify(o));
  });

  await test("a set loaded by hand after Start tournament is the operator's: a game before it holds nothing", async () => {
    const r = await foxMarth();
    await r.game([FOX1, MARTH2], 0);
    await r.press();
    assert.ok((await r.event.loadSet(r.set.setId)).ok);
    await r.won();
    assert.strictEqual(r.reports().length, 1);
  });

  await test("hands-off turned on in the middle of a game before Start tournament leaves that game alone too", async () => {
    const r = await foxMarth();
    r.handsOff.setOn(false);
    await r.start(FOX1, MARTH2);
    r.handsOff.setOn(true);
    await r.end(0);
    assert.deepStrictEqual([r.view().state, r.store.scoreboard().setId, r.store.scoreboard().games.length], ["before", null, 0]);
  });

  await test("Start tournament taken back: the name comes off, and the live game isn't scored", async () => {
    const r = await foxMarth();
    await r.press();
    await r.start(FOX1, MARTH2);
    assert.strictEqual(r.store.scoreboard().setId, r.set.setId);
    await r.press(false);
    await r.end(0);
    assert.deepStrictEqual([r.view().state, r.store.scoreboard().setId, r.store.scoreboard().games.length], ["before", null, 0]);
  });

  await test("a warmup's name stays up until game 1, or goes up after it, and the warmup never counts", async () => {
    const warmup = { isHandwarmer: true };
    const r = await rig({ on: true });
    const [a, b] = twoAlike(r);
    await r.start(FOX1, MARTH2);
    await r.end(0, warmup);
    assert.deepStrictEqual([r.view().state, r.view().question.options.length], ["unsure", 2], "still asked between the two");
    r.event.afterAction(a.setId, { state: 3, winnerId: a.entrantIds[0], scores: { [a.entrantIds[0]]: 2, [a.entrantIds[1]]: 0 } });
    await r.settle();
    assert.strictEqual(r.store.scoreboard().setId, b.setId, "the other one was reported, so it's this");
    r.clock.t += 60000;
    await r.game([FOX1, MARTH2], 0);
    assert.deepStrictEqual([r.store.scoreboard().setId, r.store.scoreboard().games.length], [b.setId, 1]);

    // Theirs was before Start tournament: the press names them, and holds nothing.
    const s = await foxMarth();
    await s.start(FOX1, MARTH2);
    await s.end(0, warmup);
    await s.press();
    assert.strictEqual(s.store.scoreboard().setId, s.set.setId);
    await s.won();
    assert.strictEqual(s.reports().length, 1);

    // Nobody came back to play it.
    const t = await rig({ on: true });
    twoAlike(t);
    await t.start(FOX1, MARTH2);
    await t.end(0, warmup);
    await t.later(4 * 60000);
    assert.strictEqual(t.view().state, "idle");
  });

  await test("two others start before a named set is won: it asks, and the set is never reported on their games", async () => {
    for (const answer of ["yes", "nobody"]) {
      const r = await rig({ on: true });
      const [a, b] = r.open();
      r.main(a, 0, "Fox"); r.main(a, 1, "Marth");
      r.main(b, 0, "Falco"); r.main(b, 1, "Jigglypuff");
      const closed = [];
      r.store.on("set-closing", (sb) => closed.push(sb.setId));
      await r.game([FOX1, MARTH2], 0);
      const pair = [raw(0, "Falco"), raw(1, "Jigglypuff")];
      await r.game(pair, 0);
      assert.deepStrictEqual([r.view().state, scores(r.store)], ["asking", [1, 0]], "the new game isn't scored onto it");
      assert.ok(r.handsOff.holds(r.store.scoreboard()));
      await r.settle();
      assert.deepStrictEqual(r.reports(), []);
      if (answer === "yes") {
        assert.ok(r.handsOff.still(true).ok);
        await r.settle();
        assert.deepStrictEqual(r.reports().map((x) => x.id), [a.setId]);
        continue;
      }
      // Nobody answers: the pair playing now finishes, and the app carries on with them.
      await r.game(pair, 0);
      await r.settle();
      assert.deepStrictEqual(r.reports().map((x) => [x.id, x.winner]), [[b.setId, b.entrantIds[0]]]);
      const [w] = r.view().waiting;
      assert.deepStrictEqual([w.setId, w.score, w.ready], [a.setId, [1, 0], false], "the first set waits, unreported");
      assert.ok(!closed.includes(a.setId), "and its games aren't kept as that set's");
    }
  });

  await test("a set won and waiting for Report takes no more games: the next pair starts afresh", async () => {
    // The last one's opponent sits down where the other was, on another character.
    for (const [next, wins, waits] of [
      [[FOX1, raw(1, "Falco")], [0, 1, 0, 0], [3, 1]],
      [[raw(2, "Falco"), raw(3, "Jigglypuff")], [0, 0], [2, 0]],
      [[raw(2, "Fox"), raw(3, "Marth")], [0, 0], [2, 0]], // the same characters: not the same set again
    ]) {
      const r = await rig({ on: true });
      const [a] = r.open();
      r.main(a, 0, "Fox"); r.main(a, 1, "Marth");
      for (const [i, w] of wins.entries()) {
        if (i === 1) await r.later(170000); // a game may be missing, so it waits for Report
        await r.game([FOX1, MARTH2], w);
      }
      assert.ok(r.view().hold);
      await r.game(next, next[0].playerIndex);
      assert.deepStrictEqual([r.view().state, r.store.scoreboard().setId === a.setId, scores(r.store)], ["unsure", false, [1, 0]]);
      const [w] = r.view().waiting;
      assert.deepStrictEqual([w.setId, w.score, w.ready], [a.setId, waits, false]);
      await r.settle();
      assert.ok(!r.reports().some((x) => x.id === a.setId));
    }
    // A Flex at 2-0 can still be going on.
    const r = await rig({ on: true });
    const [a] = r.open();
    r.main(a, 0, "Fox"); r.main(a, 1, "Marth");
    await r.game([FOX1, MARTH2], 0);
    await r.later(170000);
    for (const w of [0, 0]) await r.game([FOX1, MARTH2], w);
    assert.deepStrictEqual([r.store.scoreboard().setId, scores(r.store)], [a.setId, [3, 0]]);
  });

  await test("two others play a whole set before anybody answers: the set they're named as says when it's over", async () => {
    const r = await rig({ on: true, frac: 0.6 });
    const placed = (s) => r.event.findSet(s.setId).set.lPlacement;
    const [late, ...rest] = r.open().sort((x, y) => placed(x) - placed(y));
    const [a, b] = rest.slice(-2);
    assert.ok(placed(late) <= 16 && placed(a) > 16, "the capture has open sets either side of top 16");
    r.store.setSetRules({ singles: { defaultLabel: "Flex", topLabel: "Bo5", topN: 16 } });
    r.main(a, 0, "Fox"); r.main(a, 1, "Marth");
    r.main(b, 0, "Falco"); r.main(b, 1, "Jigglypuff");
    // The later set's two have been seen on those characters too, now and then: a Bo5 it could be, and isn't.
    for (const [k, name] of ["Falco", "Jigglypuff"].entries()) {
      r.main(late, k, "Peach");
      r.playerDb.find(late.players[k]).played.chars[name] = { sets: 1, skins: {} };
    }
    await r.game([FOX1, MARTH2], 0);
    const pair = [raw(0, "Falco"), raw(1, "Jigglypuff")];
    await r.game(pair, 0);
    assert.strictEqual(r.view().state, "asking");
    await r.game(pair, 0);
    await r.settle();
    assert.deepStrictEqual(r.reports().map((x) => x.id), [b.setId]);
  });

  await test("a set named by a tap asks too, when two others start on it", async () => {
    const r = await rig({ on: true });
    const [a] = twoAlike(r);
    await r.game([FOX1, MARTH2], 0);
    assert.ok((await r.handsOff.name({ setId: a.setId })).ok);
    await r.game([raw(0, "Donkey Kong"), raw(1, "Ness")], 0);
    assert.deepStrictEqual([r.view().state, scores(r.store)], ["asking", [1, 0]]);
  });

  await test("a set loaded or typed by hand is never renamed, questioned or cleared; games it replaced wait", async () => {
    const r = await rig({ on: true });
    const [a, b] = twoAlike(r);
    await r.game([FOX1, MARTH2], 0);
    assert.ok((await r.event.loadSet(b.setId)).ok);
    assert.strictEqual(r.view().waiting.length, 1, "the nameless game isn't lost");
    await r.game([raw(0, "Falco"), raw(2, "Peach")], 0);
    await r.game([raw(0, "Donkey Kong"), raw(1, "Ness")], 1);
    await r.later(600000);
    const sb = r.store.scoreboard();
    assert.deepStrictEqual([sb.setId, sb.byApp, sb.games.length, r.view().state], [b.setId, false, 2, "yours"]);
    assert.strictEqual(r.view().named, false, "so the dock offers no Wrong set");

    const t = await rig({ on: true });
    const [c] = t.open();
    t.main(c, 0, "Fox"); t.main(c, 1, "Marth");
    t.store.setPlayer(0, 0, { tag: "Guest" });
    await t.game([FOX1, MARTH2], 0);
    assert.deepStrictEqual([t.store.scoreboard().setId, tags(t.store)[0]], [null, "Guest"]);
    assert.ok(a);
  });

  await test("a set loaded by hand while the app is reading one from start.gg wins", async () => {
    let go;
    const held = new Promise((ok) => { go = ok; });
    const r = await rig({ on: true });
    const [a, b] = r.open();
    r.main(a, 0, "Fox"); r.main(a, 1, "Marth");
    const { getSet } = r.startgg;
    r.startgg.getSet = async (id) => { if (id === a.setId) await held; return getSet(id); };
    r.modes.onGameStart([FOX1, MARTH2]);
    assert.ok((await r.event.loadSet(b.setId)).ok);
    go();
    await r.settle();
    assert.deepStrictEqual([r.store.scoreboard().setId, r.store.scoreboard().byApp], [b.setId, false]);
  });

  await test("a result start.gg already has is never reported over", async () => {
    const r = await rig({ on: true });
    const [set] = r.open();
    r.main(set, 0, "Fox"); r.main(set, 1, "Marth");
    await r.game([FOX1, MARTH2], 0);
    r.startgg.getSetResult = async () => ({ ok: true, state: 3, winnerId: set.entrantIds[1], scores: {} });
    await r.game([FOX1, MARTH2], 0);
    await r.settle();
    assert.deepStrictEqual(r.reports(), []);
    assert.strictEqual(r.view().state, "done");
    await r.later(61000);
    assert.strictEqual(r.store.scoreboard().setId, null, "and it's cleared like any finished set");
  });

  await test("a score changed by hand, or a game missed while the app was off, waits for Report", async () => {
    const r = await rig({ on: true });
    const [set] = r.open();
    r.main(set, 0, "Fox"); r.main(set, 1, "Marth");
    await r.start(FOX1, MARTH2);
    r.store.bump(0, 1);
    await r.end(0);
    await r.settle();
    assert.deepStrictEqual(r.reports(), []);

    // Off during game 2: its replay is in Slippi's folder, and in no set.
    const own = fs.mkdtempSync(path.join(dir, "slp-"));
    const file = (name, s) => { const f = path.join(own, name); fs.writeFileSync(f, ""); fs.utimesSync(f, s, s); return f; };
    const s = await rig({ on: true });
    const [x] = s.open();
    s.main(x, 0, "Fox"); s.main(x, 1, "Marth");
    await s.start(FOX1, MARTH2);
    await s.end(0, { replay: { file: file("Game_1.slp", 1000), startMs: 1, lastFrame: 9000, stageId: 31 } });
    file("Game_2.slp", 2000);
    const back = await rig({ saved: s.handsFile, store: s.store });
    back.main(x, 0, "Fox"); back.main(x, 1, "Marth");
    await back.game([FOX1, MARTH2], 0);
    await back.settle();
    assert.ok(back.view().on);
    assert.deepStrictEqual(back.reports(), []);
  });

  // Fox on port 1 beat by Peach on port 3, written into a folder as Slippi would have while the app was off.
  const SHORT = path.join(__dirname, "fixtures", "slp", "short-game.slp");
  const FOX = raw(0, "Fox", 3), PEACH = raw(2, "Peach", 4);
  const IN_FILE = { Fox: 3, Peach: 4, Marth: 0 }; // the costumes they're in there
  /** Game 1 scored, then the app off for `games` more, the first of them `gapS` after game 1. `on2`: game 2 is still on, and the source follows it. */
  async function offFor(games, { gapS = 30, winner = 2, ports = [FOX, PEACH], bo5 = false, on2 = false, ...more } = {}) {
    const own = fs.mkdtempSync(path.join(dir, "slp-"));
    const at = Date.now() / 1000;
    const file = (name, s, from = SHORT) => { const f = path.join(own, name); from ? fs.copyFileSync(from, f) : fs.writeFileSync(f, ""); fs.utimesSync(f, s, s); return f; };
    const s = await rig({ on: true });
    if (bo5) s.store.setSetRules({ singles: { defaultLabel: "Bo5", topLabel: "Bo5", topN: 0 } });
    const [x] = s.open();
    const them = ["Fox", ports[1] === PEACH ? "Peach" : "Marth"];
    them.forEach((c, i) => s.main(x, i, c, IN_FILE[c]));
    await s.start(...ports);
    await s.end(winner, { replay: { file: file("Game_1.slp", at - gapS), startMs: (at - gapS - 180) * 1000, lastFrame: 9000, stageId: 31 } });
    for (const [i, from] of games.entries()) file(`Game_${i + 2}.slp`, at + i, from);
    const back = await rig({ on: false, saved: s.handsFile, store: s.store, ...more,
      following: on2 && { folder: () => own, file: () => path.join(own, "Game_2.slp") } });
    them.forEach((c, i) => back.main(x, i, c, IN_FILE[c]));
    return { back, set: x, own };
  }

  await test("games played while the app was off go on the set they belong to, up to the one that wins it, and it's reported once", async () => {
    const { back, set } = await offFor([SHORT, SHORT, SHORT, SHORT]);
    const { bestOfLabel } = back.store.scoreboard();
    const toWin = bestOfLabel === "Bo5" ? 3 : 2;
    assert.deepStrictEqual(back.store.scoreboard().sides.map((s) => s.score), [0, toWin], "and no friendly after it");
    assert.deepStrictEqual(back.store.scoreboard().games.map((g) => path.basename(g.replay.file)), ["Game_1.slp", "Game_2.slp", "Game_3.slp"].slice(0, toWin));
    await back.later(1000);
    assert.deepStrictEqual(back.reports().map((r) => [r.id, r.winner]), [[set.setId, set.entrantIds[1]]]);

    // Reading one holds everything else up, so they're read one a second.
    const long = await offFor([SHORT, SHORT, SHORT], { bo5: true, winner: 0 });
    const count = () => long.back.store.scoreboard().games.length;
    assert.strictEqual(count(), 2);
    assert.match(long.back.ctxHolds(), /still being read/);
    long.back.handsOff.tick();
    assert.strictEqual(count(), 3);
    long.back.handsOff.tick();
    assert.deepStrictEqual([count(), long.back.ctxHolds()], [4, null]);
  });

  await test("in the app, the replay worker reads the games it missed, and one that's needed sooner is read at once", async () => {
    const { createStatsParts } = require("../app/lib/set-stats");
    const asked = [];
    /** The app's own worker; `slow`: it never answers in time. */
    const parts = (slow = false) => {
      const { readGame } = createStatsParts();
      return { readGame: (file) => { asked.push(path.basename(file)); return slow ? new Promise(() => {}) : readGame(file); } };
    };
    const until = async (what, fn) => { for (let i = 0; i < 400; i++) { if (fn()) return; await new Promise((ok) => setTimeout(ok, 20)); } throw new Error(`timed out waiting for ${what}`); };
    const count = (r) => r.store.scoreboard().games.length;

    const { back, set } = await offFor([SHORT], { statsParts: parts() });
    assert.deepStrictEqual([count(back), /still being read/.test(back.ctxHolds())], [1, true], "nothing waited for it, and no report goes meanwhile");
    await until("the missed game", () => count(back) === 2);
    assert.deepStrictEqual([back.store.scoreboard().sides.map((s) => s.score), back.ctxHolds(), asked], [[0, 2], null, ["Game_2.slp"]]);
    await back.later(1000);
    assert.deepStrictEqual(back.reports().map((r) => [r.id, r.winner]), [[set.setId, set.entrantIds[1]]]);

    // The next game starts before the worker has answered: the score has to be right by then.
    const { back: soon } = await offFor([SHORT], { bo5: true, statsParts: parts(true) });
    assert.strictEqual(count(soon), 1);
    await soon.start(FOX, PEACH);
    assert.strictEqual(count(soon), 2);

    // Before a set's first game, what's in the folder is read when the app starts, not as that game does.
    asked.length = 0;
    const folder = fs.mkdtempSync(path.join(dir, "slp-"));
    const file = path.join(folder, "Game_1.slp"), at = Date.now() / 1000 - 30;
    fs.copyFileSync(SHORT, file);
    fs.utimesSync(file, at, at);
    const r = await rig({ on: true, folder, statsParts: parts() });
    assert.deepStrictEqual(asked, ["Game_1.slp"]);
    const [x] = r.open();
    r.main(x, 0, "Fox", 3); r.main(x, 1, "Peach", 4);
    await new Promise((ok) => setTimeout(ok, 1500));
    await r.game([FOX, PEACH], 0);
    await r.settle();
    assert.match(r.ctxHolds() ?? "", /wasn't counted/);
    assert.strictEqual(asked.length, 1);
  });

  await test("a missed game that may be somebody else's isn't put on, and holds the report", async () => {
    // Too long after the last one; and two others on the ports.
    for (const [o, why] of [[{ gapS: 300 }, "a long gap"], [{ ports: [FOX, MARTH2], winner: 1 }, "other characters"]]) {
      const { back } = await offFor([SHORT], o);
      assert.strictEqual(back.store.scoreboard().games.length, 1, why);
      back.store.bump(1, 1);
      await back.later(1000);
      assert.match(back.view().hold ?? "", /off during a game/, why);
      assert.deepStrictEqual(back.reports(), [], why);
    }
  });

  await test("a game still being written when the app comes back is waited for, then counted", async () => {
    const { back, own } = await offFor([null]);
    assert.strictEqual(back.store.scoreboard().games.length, 1);
    assert.match(back.ctxHolds(), /still being read/);
    fs.writeFileSync(path.join(own, "Game_2.slp"), fs.readFileSync(SHORT));
    back.handsOff.tick();
    assert.deepStrictEqual(back.store.scoreboard().sides.map((s) => s.score), [0, 2]);
    assert.strictEqual(back.ctxHolds(), null);
  });

  await test("a game that's on when the app comes back is followed from its start, and no report is held for it", async () => {
    // Game 2 began half a minute after game 1; the app came back four minutes into it.
    const { back } = await offFor([null], { on2: true });
    const began = back.clock.t + 30000;
    back.source.startMs = () => began;
    back.clock.t += 240000;
    await back.start(FOX, PEACH);
    assert.strictEqual(back.ctxHolds(), null, "no break, and no game missed");
    await back.end(2);
    assert.strictEqual(back.store.scoreboard().games.length, 2);
  });

  await test("a Wii at a start.gg station is named from the set there, and asks when the characters don't fit it", async () => {
    const r = await rig();
    const [a, b] = twoAlike(r);
    const at = (station) => (s) => ({ ...s, station: s.setId === station ? 4 : s.station === 4 ? null : s.station });
    const FM = [{ port: 0, name: "Fox", skin: 0 }, { port: 1, name: "Marth", skin: 0 }];
    const named = nameSet(FM, r.open().map(at(b.setId)), { station: 4 });
    assert.deepStrictEqual([named.verdict, named.set?.setId, named.sure], ["named", b.setId, true]);
    assert.strictEqual(nameSet(FM, r.open().map(at(b.setId))).verdict, "unsure", "another Wii's station says nothing here");
    // Only one set fits, but the TO has somebody else at this station.
    r.main(b, 0, "Falco");
    const no = nameSet(FM, r.open().map(at(b.setId)), { station: 4 });
    assert.strictEqual(no.verdict, "unsure");
    assert.deepStrictEqual(no.options.map((o) => o.setId).sort(), [a.setId, b.setId].sort(), "both to pick from");
  });

  await test("a long break ends games with no name, and the same two after one are judged like anybody", async () => {
    const r = await rig({ on: true });
    const [a, b] = twoAlike(r);
    await r.game([FOX1, MARTH2], 0);
    assert.strictEqual(r.view().state, "unsure");
    await r.later(4 * 60000);
    await r.start(FOX1, MARTH2);
    assert.deepStrictEqual([r.view().waiting.length, r.store.scoreboard().games.length], [1, 0], "the first group waits by itself");
    // Friendlies, the operator said; after a break they may be the other pair.
    const s = await rig({ on: true });
    const [x, y] = twoAlike(s);
    s.main(y, 0, "Falco");
    for (const g of [0, 0, 0]) if (!s.store.scoreboard().isWon) await s.game([FOX1, MARTH2], g);
    await s.settle();
    assert.deepStrictEqual(s.reports().map((q) => q.id), [x.setId]);
    s.main(y, 0, "Fox");
    s.clock.t += 60000;
    await s.start(FOX1, MARTH2);
    assert.ok(s.handsOff.friendlies().ok);
    await s.end(0);
    s.clock.t += 60000;
    await s.game([FOX1, MARTH2], 0);
    assert.deepStrictEqual([s.view().state, s.view().skipped], ["friendly", 2]);
    s.clock.t += 4 * 60000;
    await s.start(FOX1, MARTH2);
    assert.strictEqual(s.store.scoreboard().setId, y.setId);
    assert.ok(a && b);
  });

  await test("a group with no name is matched to a set somebody else reported by when it finished and its score, and nothing is sent", async () => {
    const run = async ({ after = 60, score = null } = {}) => {
      const r = await rig({ on: true });
      const [a, b] = twoAlike(r);
      const T = 1.7e12;
      r.clock.t = T;
      for (const w of [0, 0]) {
        await r.start(FOX1, MARTH2);
        await r.end(w, { replay: { file: path.join(dir, `T_${r.clock.t}.slp`), startMs: r.clock.t, lastFrame: 9000, stageId: 31 } });
        r.clock.t += 153000;
      }
      const end = r.clock.t;
      r.clock.t += 70000;
      r.handsOff.tick();
      assert.strictEqual(r.view().waiting.length, 1);
      const done = (set, at, sc) => {
        const node = Object.values(r.capture.phaseGroupSets).flat().find((q) => String(q.id) === set.setId);
        Object.assign(node, { state: 3, completedAt: Math.round(at / 1000), winnerId: Number(set.entrantIds[0]) });
        node.slots.forEach((slot, i) => { slot.standing = { ...slot.standing, placement: i + 1, stats: { score: { value: sc[i] } } }; });
      };
      done(a, end + after * 1000, score ?? [2, 0]);
      await r.event.refresh();
      r.clock.t += 10 * 60000;
      r.event.emit("change");
      r.event.stop();
      return { r, a, b };
    };
    const { r, a } = await run();
    assert.deepStrictEqual(r.keptSets.map((sb) => [sb.setId, sb.games.length]), [[a.setId, 2]]);
    assert.deepStrictEqual([r.view().waiting.length, r.reports()], [0, []]);
    for (const o of [{ after: 3600 }, { score: [2, 1] }]) {
      const { r: q } = await run(o);
      assert.deepStrictEqual([q.keptSets.length, q.view().waiting.length], [0, 1], JSON.stringify(o));
    }
  });

  await test("a report that fails goes again; once the next pair starts, from the waiting list, with its name", async () => {
    const r = await rig({ on: true });
    const [a, b] = r.open();
    r.main(a, 0, "Fox"); r.main(a, 1, "Marth");
    const { reportSet } = r.startgg;
    let sends = 0;
    r.startgg.reportSet = async () => { sends++; return { ok: false, error: "start.gg is out" }; };
    for (let i = 0; i < 2; i++) await r.game([FOX1, MARTH2], 0);
    await r.settle();
    assert.ok(r.view().retrying);
    r.main(b, 0, "Falco"); r.main(b, 1, "Jigglypuff");
    await r.start(raw(0, "Falco"), raw(1, "Jigglypuff"));
    assert.strictEqual(r.store.scoreboard().setId, b.setId, "the next set isn't held up");
    assert.deepStrictEqual([r.view().waiting[0].setId, r.view().waiting[0].ready], [a.setId, true]);
    for (let i = 0; i < 4; i++) await r.later(1000);
    assert.strictEqual(sends, 2, "once from the scoreboard, once from the list, then not for a minute");
    r.startgg.reportSet = reportSet;
    await r.later(61000);
    assert.deepStrictEqual(r.reports(), [{ id: a.setId, winner: a.entrantIds[0], games: Array(2).fill(a.entrantIds[0]) }]);
    assert.deepStrictEqual([r.view().waiting.length, r.store.scoreboard().setId], [0, b.setId]);
  });

  await test("a tap on a waiting set and the clock never send it twice", async () => {
    const r = await rig({ on: true });
    const [a] = twoAlike(r);
    for (let i = 0; i < 2; i++) await r.game([FOX1, MARTH2], 0);
    await r.start(raw(0, "Donkey Kong"), raw(1, "Donkey Kong"));
    const { getSetResult } = r.startgg;
    r.startgg.getSetResult = async (...x) => { await new Promise((ok) => setTimeout(ok, 40)); return getSetResult.apply(r.startgg, x); };
    const [w] = r.view().waiting;
    const tapped = r.handsOff.name({ id: w.id, setId: a.setId });
    r.handsOff.tick();
    const again = await r.handsOff.name({ id: w.id, setId: a.setId });
    assert.match(again.error, /being reported/);
    assert.ok((await tapped).ok);
    await r.settle(120);
    assert.strictEqual(r.reports().length, 1);
    assert.strictEqual(r.keptSets.length, 0, "and it isn't told start.gg had a result already: its own");
  });

  await test("games that start before the bracket does get their sets once it's up", async () => {
    for (const fits of [1, 2]) {
      const r = await rig({ on: true });
      const [a, b] = twoAlike(r);
      if (fits === 1) r.main(b, 0, "Falco");
      const { groups } = r.event;
      r.event.groups = () => groups.call(r.event).map((g) => ({ ...g, graph: { ...g.graph, sets: Object.fromEntries(Object.entries(g.graph.sets).map(([id, s]) => [`preview_${id}`, { ...s, preview: true }])) } }));
      await r.game([FOX1, MARTH2], 0);
      assert.deepStrictEqual([r.view().question.early, r.view().question.options], [true, []]);
      assert.match((await r.handsOff.name({ setId: a.setId })).error, /hasn't started/);
      r.event.groups = groups;
      r.event.emit("change");
      await r.handsOff.settled();
      if (fits === 1) {
        assert.deepStrictEqual([r.store.scoreboard().setId, scores(r.store)], [a.setId, [1, 0]], "the only one that fits is named, its game kept");
      } else {
        assert.deepStrictEqual([r.view().question.early, r.view().question.options.map((o) => o.setId).sort()], [false, [a.setId, b.setId].sort()]);
        assert.strictEqual(r.store.scoreboard().setId, null);
      }
    }
  });

  await test("Cancel holds a set back for good: not at the next game, not from the waiting list", async () => {
    const r = await rig({ on: true });
    const [set] = r.open();
    r.main(set, 0, "Fox"); r.main(set, 1, "Marth");
    for (let i = 0; i < 2; i++) await r.game([FOX1, MARTH2], 0);
    assert.ok(r.auto.cancel("Cancelled on the dock"));
    await r.start(FOX1, MARTH2);
    await r.later(120000);
    assert.deepStrictEqual([r.reports(), r.view().waiting, r.store.scoreboard().setId], [[], [], set.setId]);
  });

  await test("Wrong set takes it all back: start.gg, the upload, what was learned; and is refused once a later set was played", async () => {
    const r = await rig({ on: true });
    const [set] = r.open();
    r.main(set, 0, "Fox"); r.main(set, 1, "Marth");
    const known = () => JSON.stringify(set.players.map((p) => r.playerDb.knownOf(r.playerDb.find(p))));
    const before = known();
    await r.game([FOX1, MARTH2], 1);
    for (let i = 0; i < 3; i++) await r.game([FOX1, MARTH2], 0);
    await r.settle();
    assert.strictEqual(r.reports().length, 1);
    assert.notStrictEqual(known(), before, "a set more for each of them");
    const next = r.event.findSet(set.setId).set.next.win;
    const node = r.event.findSet(next).set;
    node.state = "live";
    assert.strictEqual((await r.handsOff.wrongSet(set.setId)).ok, false);
    node.state = "pending";
    const res = await r.handsOff.wrongSet(set.setId);
    assert.ok(res.ok, res.error);
    assert.ok(r.startgg.calls.some((c) => c.method === "resetSet"));
    assert.deepStrictEqual(r.cancelled, [set.setId]);
    assert.strictEqual(known(), before);
    assert.deepStrictEqual([r.store.scoreboard().setId, r.view().waiting[0].score.join("–")], [null, r.uploaded[0].sides.map((s) => s.score).join("–")]);
  });

  await test("Wrong set before it's reported: the name comes off, its games stay, and it isn't named that again", async () => {
    for (const other of [false, true]) {
      const r = await rig({ on: true });
      const [a, b] = r.open();
      r.main(a, 0, "Fox"); r.main(a, 1, "Marth");
      await r.start(MARTH1, FOX2);
      if (other) { r.main(b, 0, "Fox"); r.main(b, 1, "Marth"); } // the only one left it could be: still the operator's to say
      assert.ok((await r.handsOff.wrongSet(a.setId)).ok);
      await r.end(1, { isHandwarmer: true });
      await r.game([MARTH1, FOX2], 1);
      await r.start(MARTH1, FOX2);
      assert.deepStrictEqual([r.store.scoreboard().setId, scores(r.store).sort(), r.view().state], [null, [0, 1], "unsure"]);
      const res = await r.handsOff.name({ setId: b.setId, left: b.entrantIds[0] });
      assert.ok(res.ok, res.error);
      assert.deepStrictEqual([r.store.scoreboard().setId, r.store.scoreboard().games.length], [b.setId, 1]);
      assert.ok((await r.handsOff.wrongSet(b.setId)).ok, "a tap on the wrong one comes off the same way");
      assert.deepStrictEqual([r.store.scoreboard().setId, r.store.scoreboard().games.length], [null, 1]);
    }
  });

  await test("loading another set over one the app named: its games wait, and teach nobody", async () => {
    const r = await rig({ on: true });
    const [a, b] = r.open();
    r.main(a, 0, "Fox"); r.main(a, 1, "Marth");
    await r.game([FOX1, MARTH2], 0);
    await r.start(raw(0, "Falco"), MARTH2);
    await r.end(0, { isHandwarmer: true });
    assert.ok((await r.event.loadSet(b.setId)).ok);
    const [w] = r.view().waiting;
    assert.deepStrictEqual([w.setId, w.score, w.ready], [null, [1, 0], false]);
    assert.strictEqual(r.playerDb.find(a.players[0]).learnedMains, undefined);
  });

  await test("the two in a set change ports, on the same two or others: it's still theirs, every game counts for whoever won it, and it's reported", async () => {
    for (const [ports, fox] of [[[MARTH1, FOX2], 1], [[raw(2, "Fox"), raw(3, "Marth")], 2]]) {
      const r = await rig({ on: true });
      const [set] = r.open();
      r.main(set, 0, "Fox"); r.main(set, 1, "Marth");
      r.store.setSetRules({ singles: { topN: 0, topLabel: "Bo5", defaultLabel: "Bo5" } });
      await r.game([FOX1, MARTH2], 0);
      await r.game([FOX1, MARTH2], 1);
      for (let i = 0; i < 2; i++) await r.game(ports, fox);
      await r.settle();
      const [a, b] = set.entrantIds;
      assert.deepStrictEqual(r.reports(), [{ id: set.setId, winner: a, games: [a, b, a, a] }]);
    }
  });

  await test("two on new ports and characters: kept apart until the clues say they're the set's, then counted on their own sides", async () => {
    const r = await rig({ on: true });
    const [set] = r.open();
    const known = (i, chars) => { const p = r.playerDb.upsert({ playerId: set.players[i].playerId, tag: set.players[i].tag }); p.played = { chars, tags: i ? {} : { ZED: 8 }, ids: [] }; };
    known(0, { Fox: { sets: 8, skins: { 0: 8 } }, Falco: { sets: 6, skins: { 0: 6 } } });
    known(1, { Marth: { sets: 8, skins: { 0: 8 } }, Sheik: { sets: 6, skins: { 0: 6 } } });
    r.store.setSetRules({ singles: { topN: 0, topLabel: "Bo5", defaultLabel: "Bo5" } });
    await r.game([FOX1, MARTH2], 0);
    // Another set's two play these, so one game doesn't say.
    const [, other] = r.open();
    r.main(other, 0, "Falco"); r.main(other, 1, "Sheik");
    await r.start(raw(0, "Sheik"), raw(1, "Falco"));
    assert.strictEqual(r.view().state, "asking");
    await r.end(0);
    assert.deepStrictEqual([r.view().state, scores(r.store).sort()], ["asking", [0, 1]]);
    await r.game([raw(0, "Sheik"), { ...raw(1, "Falco"), nametag: "ZED" }], 1);
    assert.deepStrictEqual([r.view().state, r.store.scoreboard().setId], ["named", set.setId]);
    const { sides } = r.store.scoreboard();
    assert.deepStrictEqual(set.entrantIds.map((e) => sides.find((x) => x.entrantId === e).score), [2, 1]);
    assert.strictEqual(r.portMap.sideOf(1), sides.findIndex((x) => x.entrantId === set.entrantIds[0]), "and the next game's ports are right");
  });

  await test("yes, still them, on ports the clues can't settle: the games are kept, and it waits for Report", async () => {
    for (const ended of [true, false]) {
      const r = await rig({ on: true });
      const [set] = r.open();
      r.main(set, 0, "Fox"); r.main(set, 1, "Marth");
      await r.game([FOX1, MARTH2], 0);
      await r.start(raw(2, "Luigi"), raw(3, "Luigi"));
      assert.strictEqual(r.view().state, "asking");
      if (ended) await r.end(2);
      assert.ok(r.handsOff.still(true).ok);
      if (!ended) await r.end(2);
      await r.settle();
      assert.strictEqual(r.store.scoreboard().games.length, 2);
      assert.deepStrictEqual(r.reports(), []);
      assert.match(r.ctxHolds(), /changed ports/);
    }
  });

  await test("yes, still them, in the middle of the game they changed ports for: its winner is the right one", async () => {
    const r = await rig({ on: true });
    const [set] = r.open();
    r.main(set, 0, "Fox"); r.main(set, 1, "Marth");
    await r.game([FOX1, MARTH2], 0);
    for (const s of r.open().slice(1)) { r.main(s, 0, "Fox"); r.main(s, 1, "Marth"); }
    await r.start(MARTH1, FOX2);
    assert.strictEqual(r.view().state, "asking", "half the bracket is on these two");
    assert.ok(r.handsOff.still(true).ok);
    await r.end(1);
    await r.settle();
    assert.deepStrictEqual(r.reports().map((x) => [x.id, x.winner, x.games.length]), [[set.setId, set.entrantIds[0], 2]]);
  });

  await test("another name tag on the same port and character is somebody else", async () => {
    const ports = (tag) => [{ port: 0, name: "Fox", skin: 0, tag }, { port: 1, name: "Marth", skin: 0 }];
    assert.ok(!samePeople(ports("ZED"), ports("NAV!")));
    for (const [a, b] of [["NAV!", "NAV?"], ["ZED", undefined], [undefined, "ZED"]]) assert.ok(samePeople(ports(a), ports(b)), `${a} ${b}`);
    const on = (tag, name) => [{ ...ports(tag)[0], name }, ports()[1]];
    assert.ok(stillThere(on("ZED", "Fox"), on("ZED", "Falco")), "the same tag on another character is the same player");
    assert.ok(!stillThere(on(undefined, "Fox"), on(undefined, "Falco")));
  });

  await test("a set named again without the games it had when two others sat down isn't reported by itself", async () => {
    const r = await rig({ on: true });
    const [set, other] = r.open();
    r.main(set, 0, "Fox"); r.main(set, 1, "Marth"); r.main(other, 0, "Peach"); r.main(other, 1, "Luigi");
    await r.game([FOX1, MARTH2], 1);
    for (let i = 0; i < 2; i++) await r.game([raw(0, "Peach"), raw(1, "Luigi")], 0);
    await r.settle();
    for (let i = 0; i < 2; i++) await r.game([FOX1, MARTH2], 0);
    await r.settle();
    assert.deepStrictEqual([r.reports().map((x) => x.id), r.store.scoreboard().setId], [[other.setId], set.setId]);
    assert.match(r.ctxHolds(), /on a scoreboard before/);
  });

  await test("a set named only after a long break isn't reported without the games before it, which wait with no name", async () => {
    const r = await rig({ on: true });
    const [set, last] = r.open();
    r.main(last, 0, "Peach"); r.main(last, 1, "Luigi");
    await r.game([raw(0, "Peach"), raw(1, "Luigi")], 0); // never finished: the next two are asked about
    r.main(set, 0, "Fox"); r.main(set, 1, "Marth");
    await r.game([FOX1, MARTH2], 1);
    assert.strictEqual(r.view().state, "asking");
    r.clock.t += 4 * 60000;
    for (let i = 0; i < 2; i++) await r.game([FOX1, MARTH2], 0);
    await r.settle();
    assert.deepStrictEqual([r.reports(), r.store.scoreboard().setId], [[], set.setId]);
    assert.match(r.ctxHolds(), /on a scoreboard before/);
  });

  // ── The clues, one at a time ──────────────────────────────────────────────
  /** What a player is known on, { character: [sets, costume] }, and the tags they've played under. */
  const knownOn = (chars, tags = {}) => ({ characters: Object.entries(chars).map(([name, [sets, skin = 0]]) => ({ name, weight: sets, sets, skins: { [skin]: sets } })), tags });
  const openSet = (id, a, b, more = {}) => ({ setId: id, entrantIds: [`${id}a`, `${id}b`], startedAt: null, freeAt: null,
    players: [a, b].map((known) => ({ tag: id, tags: [id], known: [known] })), ...more });
  const FOXES = { Fox: [8] }, MARTHS = { Marth: [8] };
  const pair = (a, b) => [{ port: 0, name: a, skin: 0 }, { port: 1, name: b, skin: 0 }];
  const alike = (more, tags) => [openSet("1", knownOn(FOXES, tags), knownOn(MARTHS), more), openSet("2", knownOn(FOXES), knownOn(MARTHS))];

  await test("a player with two characters is known on either, and one who changes mid-set is still them", async () => {
    const sets = [openSet("1", knownOn({ Pikachu: [8], Marth: [6] }), knownOn({ Sheik: [8] })), openSet("2", knownOn(FOXES), knownOn({ Sheik: [8] }))];
    for (const name of ["Pikachu", "Marth"]) assert.strictEqual(nameSet(pair(name, "Sheik"), sets).set?.setId, "1", name);
    const both = [pair("Pikachu", "Sheik"), pair("Marth", "Sheik")];
    const r = nameSet(both[0], sets, { games: both });
    assert.strictEqual(r.set?.setId, "1");
    assert.ok(r.set.way >= REPORT, "sure enough to report");
    const [pika, marth] = both.map((ports) => nameSet(ports, sets).set.way);
    assert.ok(r.set.way < pika && r.set.way > marth, "the second character is averaged in, not counted on top");
  });

  await test("a name tag tells two alike sets apart, but only one somebody has been seen under", async () => {
    const ports = (tag) => [{ ...pair("Fox", "Marth")[0], tag }, pair("Fox", "Marth")[1]];
    const sets = alike({}, { ZED: 5 });
    const seen = (tag) => (tag === "ZED" ? 5 : 0);
    const r = nameSet(ports("ZED"), sets, { seen });
    assert.strictEqual(r.set?.setId, "1");
    assert.match(r.why, /tag ZED/);
    assert.strictEqual(nameSet(ports("NEW"), sets, { seen }).verdict, "unsure");
  });

  await test("a set whose players were still in another when these games began isn't it", async () => {
    const at = { since: 1e6, until: 1.2e6 };
    assert.strictEqual(nameSet(pair("Fox", "Marth"), alike({ freeAt: 1e6 + 60000 }), at).set?.setId, "2");
    assert.strictEqual(nameSet(pair("Fox", "Marth"), alike({ freeAt: 1e6 + 10000 }), at).verdict, "unsure", "a result comes in a little late");
  });

  await test("a set started on start.gg is likelier, not certain, and not by a start after its first game: that's the app's own", async () => {
    const at = { since: 1e6, until: 1.2e6 };
    const chance = (startedAt) => nameSet(pair("Fox", "Marth"), alike({ startedAt }), at).options.find((o) => o.setId === "1").p;
    assert.ok(chance(1e6 - 60000) > .7 && chance(1e6 - 60000) < NAME);
    for (const t of [null, 1.3e6, 1e6 - 3600000]) assert.ok(chance(t) < .5, String(t));
    // A reset leaves the old start time on it: a wrong name's, taken back.
    const { event, open } = await rig();
    const [set] = open();
    const node = event.graph(set.phaseGroupId).sets[set.setId];
    for (const [state, at] of [["live", 1000], ["pending", null]]) {
      Object.assign(node, { state, startedAt: 1 });
      assert.strictEqual(open().find((s) => s.setId === set.setId).startedAt, at, state);
    }
  });

  await test("named from 95%, reported by itself from 97%: between them it waits for Report", async () => {
    const listed = (sets) => ({ characters: [], tags: {}, ...sets });
    const three = (name) => listed({ characters: [{ name, weight: 3, sets: 0, skins: {} }] });
    assert.strictEqual(nameSet(pair("Fox", "Marth"), [openSet("1", three("Fox"), three("Marth"))]).verdict, "unsure", "just short of a name");

    const r = await rig({ on: true });
    const [set] = r.open();
    ["Fox", "Falco"].forEach((name, i) => {
      const rec = r.playerDb.upsert({ playerId: set.players[i].playerId, tag: set.players[i].tag });
      rec.played = { chars: { [name]: { sets: 8, skins: {} } }, tags: {}, ids: [] }; // the costume is no help
    });
    const [now] = r.guess([0, "Fox"], [1, "Falco"]).options;
    assert.ok(now.way >= NAME && now.way < REPORT, `between the two: ${now.way}`);
    for (let i = 0; i < 3; i++) await r.game([FOX1, raw(1, "Falco")], 0);
    await r.settle();
    assert.deepStrictEqual([r.store.scoreboard().setId, r.reports()], [set.setId, []]);
    assert.match(r.view().hold, /isn't sure enough/);
  });

  // ── Doubles ───────────────────────────────────────────────────────────────
  const RED = 0, BLUE = 1;
  /** Four people, `teams` by port: two on red, two on blue. */
  const four = (chars, teams = [RED, BLUE, RED, BLUE]) => chars.map((c, i) => ({ ...raw(i, c), teamId: teams[i] }));
  const regular = (c) => ({ characters: c ? [{ name: c, weight: 8, sets: 8, skins: {} }] : [], tags: {} });

  await test("doubles: named on each team's pair of characters, one of the four off or not, and never on less", async () => {
    const A = [["Fox", "Marth"], ["Falco", "Sheik"]];
    const setOf = (id, sides) => ({ setId: id, entrantIds: [`${id}a`, `${id}b`], players: sides.map(([x, y]) => ({ tag: "", tags: ["", ""], known: [x, y].map(regular) })) });
    const judge = (chars, ...sets) => {
      const r = nameSet(sidesOf(four(chars).map((p, i) => ({ port: p.playerIndex, name: chars[i], skin: 0, teamId: p.teamId }))), sets.map((s, i) => setOf(String(i), s)));
      return r.verdict === "named" ? `${r.set.setId}${r.flip ? " flipped" : ""}` : r.verdict;
    };
    assert.strictEqual(judge(["Marth", "Zelda", "Fox", "Falco"], A), "0");
    assert.strictEqual(judge(["Falco", "Fox", "Sheik", "Marth"], A), "0 flipped");
    assert.strictEqual(judge(["Fox", "Falco", "Peach", "Sheik"], A), "unsure", "one of them on something they've never been seen on");
    assert.strictEqual(judge(["Fox", "Falco", "Peach", "Samus"], A), "none", "two of them");
    assert.strictEqual(judge(["Fox", "Falco", "Marth", "Sheik"], A, [["Fox", "Marth"], ["Falco", "Peach"]]), "0", "another set that's one off is far less likely");
    assert.strictEqual(judge(["Fox", "Falco", "Marth", "Sheik"], A, A), "unsure", "two sets of the same four characters");
    assert.strictEqual(judge(["Peach", "Falco", "Marth", "Sheik"], [["Peach"], ["Sheik", "Falco"]]), "0", "three of the four known");
    assert.strictEqual(judge(["Fox", "Falco", "Marth", "Sheik"], [["Fox"], ["Sheik", "Falco"]]), "unsure", "and not when one of the three is a Fox: everybody plays Fox");
    assert.strictEqual(judge(["Fox", "Falco", "Marth", "Sheik"], [["Fox"], ["Sheik"]]), "unsure", "only two");
    assert.strictEqual(judge(["Fox", "Fox", "Marth", "Falco"], [["Fox", "Marth"], ["Fox", "Peach"]]), "unsure", "which team is which hangs on one character");
    assert.strictEqual(nameSet([{ port: 0, name: "Fox", skin: 0 }, { port: 1, name: "Marth", skin: 0 }], [setOf("0", A)]).verdict, "none", "two people aren't two teams");
  });

  await test("doubles: a set runs by itself, each name on its own port, reported for the right team, and more from the same four wait for a name", async () => {
    const r = await rig({ kind: "doubles", on: true });
    const [set] = r.open();
    r.team(set, 0, ["Fox", "Marth"]); r.team(set, 1, ["Falco", "Sheik"]);
    const graph = r.event.graph(set.phaseGroupId);
    const [fox, marth] = graph.entrants[set.entrantIds[0]].players.map((p) => p.tag);
    // The set's first team on ports 2 and 4, and its first player on the higher one.
    const game = four(["Sheik", "Marth", "Falco", "Fox"]);
    await r.start(...game);
    const sb = r.store.scoreboard();
    assert.deepStrictEqual([sb.setId, sb.byApp, sb.isDoubles], [set.setId, true, true]);
    assert.strictEqual(r.portMap.sideOf(1), sb.sides.findIndex((s) => s.entrantId === set.entrantIds[0]));
    const at = (port) => { const p = r.store.scoreboard().sides[r.portMap.sideOf(port)].players[r.portMap.slotOf(port)]; return [p.tag, p.character.name]; };
    assert.deepStrictEqual([at(1), at(3)], [[marth, "Marth"], [fox, "Fox"]]);
    assert.ok(sb.sides.every((s) => s.color), "the teams' colours stay");
    await r.end(1);
    await r.settle();
    while (!r.reports().length) { await r.game(game, 3); await r.settle(); }
    assert.deepStrictEqual(r.reports().map((x) => [x.id, x.winner]), [[set.setId, set.entrantIds[0]]]);
    assert.ok(r.uploaded[0].games.every((g) => g.replay.players.flat().length === 4));
    await r.game(game, 0);
    assert.strictEqual(r.view().state, "unsure");
    assert.deepStrictEqual([r.reports().length, r.store.scoreboard().games.length], [1, 1]);
    // What it taught, each partner their own, is taken back with it.
    const sets = () => [fox, marth].map((tag) => r.playerDb.charactersOf(r.playerDb.find({ tag }))[0]).map((c) => `${c.name} ${c.sets}`);
    assert.deepStrictEqual(sets(), ["Fox 9", "Marth 9"]);
    assert.ok((await r.handsOff.wrongSet(set.setId)).ok);
    assert.deepStrictEqual(sets(), ["Fox 8", "Marth 8"]);
  });

  await test("doubles: what a team played earlier tonight counts, not the player list", async () => {
    const r = await rig({ kind: "doubles", on: true });
    const sets = r.open();
    const [a, b] = sets;
    assert.ok(b, "two sets are open");
    // Nobody knows what the first team play. Which of them is on which port never comes out, so the report can't teach it either.
    for (const [s, l, w] of [[a, [null, null], ["Falco", "Sheik"]], [b, ["Peach", "Falco"], ["Ness", "Link"]]]) { r.team(s, 0, l); r.team(s, 1, w); }
    const game = four(["Fox", "Falco", "Yoshi", "Sheik"]);
    await r.game(game, 0);
    assert.strictEqual(r.view().state, "unsure");
    assert.ok((await r.handsOff.name({ setId: a.setId })).ok);
    for (let i = 0; i < 3 && !r.reports().length; i++) { await r.game(game, 0); await r.settle(); }
    assert.strictEqual(r.reports()[0]?.winner, a.entrantIds[0]);
    assert.deepStrictEqual(a.players[0].tags.flatMap((tag) => r.playerDb.knownOf(r.playerDb.find({ tag })).characters), []);
    const next = r.event.groups().flatMap((g) => Object.values(g.graph.sets)).find((s) => s.state !== "done" && s.slots.some((x) => x.entrantId === a.entrantIds[0]));
    assert.ok(next, "the winner has a next set");
    const i = next.slots.findIndex((x) => x.entrantId === a.entrantIds[0]);
    if (!next.slots[1 - i].entrantId) next.slots[1 - i].entrantId = b.entrantIds[0];
    await r.later(61000);
    await r.start(...four(["Fox", "Peach", "Yoshi", "Falco"]));
    assert.strictEqual(r.store.scoreboard().setId, next.id, "Fox and Yoshi again");
  });

  await test("doubles: with no name the games are scored without one, and a tap puts them on the teams and the ports they were", async () => {
    const r = await rig({ kind: "doubles", on: true });
    const [set, other] = r.open();
    for (const s of [set, other]) { r.team(s, 0, ["Fox", "Marth"]); r.team(s, 1, ["Falco", "Sheik"]); }
    await r.game(four(["Marth", "Falco", "Fox", "Sheik"]), 0);
    let sb = r.store.scoreboard();
    assert.deepStrictEqual([sb.setId, sb.isDoubles, sb.sides.map((s) => s.score)], [null, true, [1, 0]]);
    const q = r.view().question;
    assert.deepStrictEqual([q.chars.map((c) => c.map((x) => x.name)), q.options.length], [[["Marth", "Fox"], ["Falco", "Sheik"]], 2]);
    assert.ok(q.options.every((o) => o.names.every((x) => x.includes(" / "))));
    const back = await rig({ kind: "doubles", saved: r.handsFile, store: r.store });
    for (const s of [set, other]) { back.team(s, 0, ["Fox", "Marth"]); back.team(s, 1, ["Falco", "Sheik"]); }
    assert.ok((await back.handsOff.name({ setId: set.setId })).ok);
    sb = back.store.scoreboard();
    assert.deepStrictEqual([sb.setId, sb.sides[0].entrantId, sb.sides.map((s) => s.score)], [set.setId, set.entrantIds[0], [1, 0]]);
    const [fox, marth] = back.event.graph(set.phaseGroupId).entrants[set.entrantIds[0]].players.map((p) => p.tag);
    assert.deepStrictEqual(sb.sides[0].players.map((p) => p.tag), [marth, fox], "the names in the order of the ports the game was played on");
    assert.ok(sb.sides.every((s) => s.color), "and the teams' colours");
  });

  await test("doubles: a nameless set is over by the doubles best-of, and is reported with each name on its own port", async () => {
    const r = await rig({ kind: "doubles", on: true });
    const [set, other] = r.open();
    for (const s of [set, other]) { r.team(s, 0, ["Fox", "Marth"]); r.team(s, 1, ["Falco", "Sheik"]); }
    r.store.setSetRules({ doubles: { topN: 0, topLabel: "Bo5", defaultLabel: "Bo3" } });
    const game = four(["Marth", "Falco", "Fox", "Sheik"]);
    for (const winner of [0, 1, 0]) await r.game(game, winner);
    assert.ok(r.view().question.over, "2-1 wins a Bo3");
    await r.later(61000);
    assert.strictEqual(r.store.scoreboard().games.length, 0, "it waits off the scoreboard");
    assert.ok((await r.handsOff.name({ id: r.view().waiting[0].id, setId: set.setId })).ok);
    assert.deepStrictEqual(r.reports().map((x) => x.winner), [set.entrantIds[0]]);
    const [fox, marth] = r.event.graph(set.phaseGroupId).entrants[set.entrantIds[0]].players.map((p) => p.tag);
    assert.deepStrictEqual(r.uploaded[0].sides[0].players.map((p) => p.tag), [marth, fox]);
  });

  await test("doubles: a winners or losers final won as a Bo3 waits, and goes at three wins or once somebody says it's a Bo3", async () => {
    for (const how of ["plays on", "bo3 by hand"]) {
      const r = await rig({ kind: "doubles", on: true });
      const [set] = r.open();
      r.team(set, 0, ["Fox", "Marth"]); r.team(set, 1, ["Falco", "Sheik"]);
      const game = four(["Fox", "Falco", "Marth", "Sheik"]);
      const node = Object.values(r.event.graph(set.phaseGroupId).sets).find((s) => s.id === set.setId);
      node.lPlacement = 3;
      r.event._startgg.getSet = async () => ({ ok: false, error: "out" }); // or it's read again, with its own place
      await r.start(...game);
      if (how === "bo3 by hand") r.store.setOverrides({ bestOf: "Bo3" });
      await r.end(0);
      await r.game(game, 0);
      await r.settle();
      if (how === "plays on") {
        assert.deepStrictEqual(r.reports(), []);
        assert.match(r.view().hold, /often Bo5/);
        await r.game(game, 1);
        await r.game(game, 0);
        await r.settle();
      }
      assert.deepStrictEqual(r.reports().map((x) => x.games.length), [how === "plays on" ? 4 : 2], how);
    }
  });

  await test("doubles: four others start, or a handwarmer was on other characters: the scoreboard stays on doubles", async () => {
    const r = await rig({ kind: "doubles", on: true });
    const [set] = r.open();
    r.team(set, 0, ["Fox", "Marth"]); r.team(set, 1, ["Falco", "Sheik"]);
    await r.start(...four(["Fox", "Falco", "Marth", "Sheik"]));
    assert.strictEqual(r.store.scoreboard().setId, set.setId);
    await r.end(0, { isHandwarmer: true });
    // Nobody's characters: the name comes off with the game going on.
    await r.start(...four(["Ganondorf", "Ganondorf", "Ice Climbers", "Dr. Mario"]));
    const on = () => { const sb = r.store.scoreboard(); return [sb.setId, sb.isDoubles, sb.sides.map((s) => s.players.map((p) => p.character?.name))]; };
    assert.deepStrictEqual(on(), [null, true, [["Ganondorf", "Ice Climbers"], ["Ganondorf", "Dr. Mario"]]]);
    await r.end(0, { isHandwarmer: true });

    await r.game(four(["Fox", "Falco", "Marth", "Sheik"]), 0);
    await r.game(four(["Ganondorf", "Ganondorf", "Ice Climbers", "Dr. Mario"]), 1);
    assert.strictEqual(r.view().question.kind, "still");
    assert.ok(r.handsOff.still(false).ok);
    await r.handsOff.settled();
    const sb = r.store.scoreboard();
    assert.deepStrictEqual([sb.setId, sb.isDoubles, sb.games.length], [null, true, 1]);
    assert.strictEqual(r.view().waiting.length, 1);
  });

  await test("four people on a singles night, or two on a doubles one, aren't scored on a set the app is running", async () => {
    const r = await rig({ on: true });
    const [set] = r.open();
    const game = four(["Fox", "Falco", "Peach", "Sheik"]);
    await r.game(game, 0);
    let sb = r.store.scoreboard();
    assert.deepStrictEqual([sb.games.length, sb.isDoubles, r.view().down], [0, false, null], "nor does it leave the scoreboard on doubles");
    r.main(set, 0, "Fox"); r.main(set, 1, "Marth");
    await r.game([FOX1, MARTH2], 0);
    await r.game(game, 1);
    sb = r.store.scoreboard();
    assert.deepStrictEqual([sb.setId, sb.games.length], [set.setId, 1]);
    await r.game([FOX1, MARTH2], 0);
    assert.strictEqual(r.store.scoreboard().games.length, 2, "and the set goes on");

    const d = await rig({ kind: "doubles", on: true });
    await d.game([FOX1, MARTH2], 0);
    assert.strictEqual(d.store.scoreboard().games.length, 0);
    // A set loaded by hand is the operator's: scored as it always was.
    const [x] = d.open();
    await d.event.loadSet(x.setId);
    await d.game([FOX1, MARTH2], 0);
    assert.strictEqual(d.store.scoreboard().games.length, 1);
  });

  await test("it only turns on for a singles or doubles event with start.gg connected, and stands down for a crew battle", async () => {
    const d = await rig({ kind: "doubles" });
    d.event._event.type = 9;
    assert.strictEqual(d.handsOff.setOn(true).ok, false);
    const t = await rig();
    t.startgg.enabled = false;
    assert.strictEqual(t.handsOff.setOn(true).ok, false);
    const r = await rig({ on: true });
    r.store.startCrew({ teams: [0, 1].map((i) => ({ name: `Crew ${i}`, members: [{ tag: `P${i}` }] })) });
    assert.strictEqual(r.view().state, "down");
    await r.game([FOX1, MARTH2], 0);
    assert.ok(r.store.isCrew());
  });

  // ── A night's faults ─────────────────────────────────────────────────────
  /** Flex sets with hands-off on, and the first open one Fox against Marth. */
  const night = async (o = {}) => {
    const r = await rig({ on: true, ...o });
    r.store.setSetRules({ singles: { defaultLabel: "Flex", topLabel: "Bo5", topN: 0 } });
    r.clock.t = Date.now();
    const [a, b] = r.open();
    r.main(a, 0, "Fox"); r.main(a, 1, "Marth"); r.main(b, 0, "Falco"); r.main(b, 1, "Jigglypuff");
    return { r, a, b };
  };
  const PAIR = [FOX1, MARTH2], NEXT = [raw(0, "Falco"), raw(1, "Jigglypuff")];

  await test("a set that may be short of a game waits for Report", async () => {
    const shown = async (between, held) => {
      const { r } = await night();
      await r.game(PAIR, 0);
      await between(r);
      await r.game(PAIR, 0);
      await r.settle();
      assert.deepStrictEqual([r.store.scoreboard().isWon, r.reports().length, held.test(r.ctxHolds() ?? "")], [true, held.source === "^$" ? 1 : 0, true], String(held));
    };
    await shown(async (r) => { await r.start(...PAIR); r.clock.t += 150000; }, /never finished/); // the Wii dropped out
    await shown(async (r) => { r.clock.t += 4 * 60000; }, /one may be missing/);
    await shown(async (r) => { await r.start(...PAIR); r.clock.t += 20000; }, /^$/);               // started again
    await shown(async (r) => { r.clock.t += 2 * 60000 + 18000; }, /^$/); // the longest real break
    await shown(async (r) => { r.clock.t += 2 * 60000 + 35000; }, /one may be missing/); // a short game's worth
    const called = (from, to) => async (r) => { const t = r.clock.t; r.clock.t += 100000; r.source.calling = { since: t + from, seenAt: t + to }; };
    await shown(called(5000, 80000), /Nothing was connected/);
    await shown(called(5000, 25000), /^$/);        // the Launcher only reconnected
    await shown(called(-90000, 20000), /^$/);      // and one that dropped as the game before ended

    { // The same before a set's first game.
      const { r } = await night();
      called(0, 90000)(r);
      for (let i = 0; i < 2; i++) await r.game(PAIR, 0);
      await r.settle();
      assert.deepStrictEqual([r.reports(), /Nothing was connected/.test(r.ctxHolds())], [[], true]);
    }

    // The app started in the middle of the set: its first game is only in the folder.
    const folder = fs.mkdtempSync(path.join(dir, "slp-"));
    const file = path.join(folder, "Game_1.slp"), at = Date.now() / 1000 - 30;
    fs.copyFileSync(path.join(__dirname, "fixtures", "slp", "short-game.slp"), file);
    fs.utimesSync(file, at, at);
    for (const ports of [[raw(0, "Fox"), raw(2, "Peach")], [raw(0, "Peach"), raw(2, "Fox")]]) { // on the ports it had, or changed since
      const { r, a } = await night({ folder });
      r.main(a, 1, "Peach");
      for (let i = 0; i < 2; i++) await r.game(ports, ports[0].characterId === FOX1.characterId ? 0 : 2);
      await r.settle();
      assert.deepStrictEqual([r.store.scoreboard().setId, r.reports()], [a.setId, []]);
      assert.match(r.ctxHolds(), /before these wasn't counted/);
    }
    { // While it's asking whether the last set is still on: those two's games are short, not that set.
      const { r, a } = await night({ folder });
      const [b] = r.open().filter((s) => s.setId !== a.setId);
      r.main(a, 1, "Peach"); r.main(b, 0, "Luigi"); r.main(b, 1, "Sheik");
      const { t } = r.clock; r.clock.t = t - 3600000;
      await r.game([raw(1, "Luigi"), raw(3, "Sheik")], 1);
      r.clock.t = t;
      assert.strictEqual(r.store.scoreboard().setId, b.setId);
      for (let i = 0; i < 2; i++) await r.game([raw(0, "Fox"), raw(2, "Peach")], 0);
      await r.settle();
      assert.deepStrictEqual([r.store.scoreboard().setId, r.reports()], [a.setId, []]);
      assert.match(r.ctxHolds(), /before these wasn't counted/);
    }
  });

  await test("Cancel holds through a restart", async () => {
    const { r } = await night();
    for (let i = 0; i < 2; i++) await r.game(PAIR, 0);
    assert.ok(r.auto.cancel("operator"));
    const { r: b } = await night({ saved: r.handsFile, store: r.store });
    await b.later(1000);
    await b.later(61000);
    assert.deepStrictEqual(b.reports(), []);
  });

  await test("with no event loaded, two pairs' games are kept apart until it's back", async () => {
    const { r, a } = await night();
    await r.game(PAIR, 0);
    const { eventInfo, groups } = r.event;
    Object.assign(r.event, { eventInfo: () => null, groups: () => [] });
    for (let i = 0; i < 2; i++) await r.game(NEXT, 0);
    Object.assign(r.event, { eventInfo, groups });
    r.event.emit("change");
    await r.later(61000);
    assert.deepStrictEqual(r.reports(), []);
    assert.deepStrictEqual([r.store.scoreboard().setId, r.store.scoreboard().games.length, r.view().state], [a.setId, 1, "asking"]);
  });

  await test("a set the bracket renumbers is still the app's own, and one waiting is found again", async () => {
    const { r, a } = await night();
    await r.game(PAIR, 0);
    r.store.relinkSet({ setId: "777777" });
    r.event.emit("set-relinked", { from: a.setId, to: "777777" });
    await r.start(...NEXT);
    assert.strictEqual(r.view().state, "asking", "not taken for one the operator put there");

    const { r: q, a: c } = await night();
    const { getSetResult } = q.startgg;
    q.startgg.getSetResult = async () => ({ ok: false, error: "start.gg is out" });
    for (let i = 0; i < 2; i++) await q.game(PAIR, 0);
    await q.settle();
    await q.start(...NEXT);
    const { sets } = q.event.graph(c.phaseGroupId);
    sets[888888] = { ...sets[c.setId], id: "888888" };
    delete sets[c.setId];
    q.startgg.getSetResult = getSetResult;
    await q.later(61000);
    assert.strictEqual(q.view().waiting[0].setId, "888888", "sent by its new number");
  });

  await test("won as the bracket is renumbered, or before it had a number: reported under the new one; a result a TO reset isn't sent again", async () => {
    const renumber = (r, a, to) => {
      const from = r.store.scoreboard().setId;
      const { sets } = r.event.graph(a.phaseGroupId);
      sets[to] = { ...sets[from], id: to };
      delete sets[from];
      Object.values(r.capture.phaseGroupSets).flat().find((q) => String(q.id) === from).id = to;
      r.store.relinkSet({ setId: to });
      r.event.emit("set-relinked", { from, to });
    };
    const { r, a } = await night();
    for (let i = 0; i < 2; i++) await r.game(PAIR, 0);
    renumber(r, a, "777777"); // still counting down
    await r.settle();
    assert.deepStrictEqual(r.reports().map((x) => x.id), ["777777"]);

    const { r: q, a: c } = await night();
    await q.game(PAIR, 0);
    renumber(q, c, "preview_1_1_1");
    await q.game(PAIR, 0);
    await q.settle();
    assert.deepStrictEqual(q.reports(), []);
    renumber(q, c, "777777");
    await q.settle();
    assert.deepStrictEqual(q.reports().map((x) => x.id), ["777777"]);

    const { r: t, a: d } = await night();
    for (let i = 0; i < 2; i++) await t.game(PAIR, 0);
    await t.settle();
    renumber(t, d, "777777");
    await t.settle();
    assert.deepStrictEqual(t.reports().map((x) => x.id), [d.setId]);
  });

  await test("named while start.gg was out, from a list that was behind: a set that was over before its games loses them, on the scoreboard or waiting", async () => {
    for (const when of ["between games", "as it's won", "waiting"]) {
      const { r, a } = await night();
      const play = async () => {
        const startMs = r.clock.t;
        await r.start(...PAIR);
        r.clock.t += 153000;
        await r.end(0, { replay: { file: path.join(dir, `L_${startMs}.slp`), startMs, lastFrame: 9000, stageId: 31 } });
        r.clock.t += 20000;
      };
      const over = (r.clock.t - 10 * 60000) / 1000;
      const { getSetResult } = r.startgg;
      await play();
      assert.strictEqual(r.store.scoreboard().setId, a.setId);
      const back = () => {
        const node = r.event.graph(a.phaseGroupId).sets[a.setId];
        Object.assign(node, { state: "done", completedAt: Math.round(over) });
        r.startgg.getSetResult = async () => ({ ok: true, state: 3, winnerId: a.entrantIds[1], scores: {} });
      };
      if (when === "between games") { back(); r.event.emit("change"); }
      else {
        r.startgg.getSetResult = async () => ({ ok: false, error: "start.gg is out" });
        if (when === "as it's won") back();
        await play();
        await r.settle();
        if (when === "waiting") {
          await r.start(...NEXT);
          assert.strictEqual(r.view().waiting[0].setId, a.setId);
          back();
          await r.later(61000);
        }
      }
      await r.handsOff.settled();
      const sb = r.store.scoreboard();
      assert.notStrictEqual(sb.setId, a.setId, when);
      assert.deepStrictEqual([r.keptSets.length, r.reports()], [0, []], when);
      const games = when === "between games" ? sb.games : when === "waiting" ? r.view().waiting[0] : sb;
      if (when === "between games") assert.strictEqual(games.length, 1);
      if (when === "waiting") assert.deepStrictEqual([games.setId ?? null, games.ready], [null, false]);
      r.startgg.getSetResult = getSetResult;
    }
  });

  await test("start.gg out for hours: the report still goes once it's back", async () => {
    for (const waiting of [true, false]) {
      const { r, a } = await night();
      const { getSetResult } = r.startgg;
      r.startgg.getSetResult = async () => ({ ok: false, error: "start.gg is out" });
      for (let i = 0; i < 2; i++) await r.game(PAIR, 0);
      await r.settle();
      if (waiting) await r.start(...NEXT);
      for (let i = 0; i < 40; i++) { r.clock.t += 301000; r.handsOff.tick(); await new Promise((ok) => setTimeout(ok, waiting ? 1 : 25)); }
      r.startgg.getSetResult = getSetResult;
      await r.later(301000);
      assert.deepStrictEqual(r.reports().map((x) => x.id), [a.setId], waiting ? "waiting" : "on the scoreboard");
    }
  });

  await test("a set in a phase that isn't up yet is named once it is", async () => {
    const { r, a } = await night();
    const set = r.event.graph(a.phaseGroupId).sets[a.setId];
    set.preview = true;
    await r.game(PAIR, 0);
    assert.strictEqual(r.store.scoreboard().setId, null);
    set.preview = false;
    r.event.emit("change");
    await r.settle();
    assert.strictEqual(r.store.scoreboard().setId, a.setId);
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
    assert.deepStrictEqual(gamesOf([start({ on: true }), end()]), [], "nor a night hands-off ran: the scoreboard was its own answer");
    const s = summarise(gamesOf([start(), end(), start({ verdict: "none", setId: null, options: [] }), end()]));
    assert.deepStrictEqual([s.sets, s.right, s.missed], [1, 1, 0], "a set is judged on the first game that named it");
    const late = gamesOf([start({ verdict: "unsure", setId: null, old: { setId: "1", flip: true } }), end(), start({ old: null }), end()]);
    assert.deepStrictEqual([summarise(late).right, summarise(late).asked], [1, 0], "its second, when that's the one");
    assert.deepStrictEqual([summarise(late.map(byOldRule)).right, summarise(late.map(byOldRule)).wrong], [0, 1], "and the rule before it is marked the same way");
  });

  fs.rmSync(dir, { recursive: true, force: true });
  if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
  log("\nall passed");
  process.exit(0);
})();
