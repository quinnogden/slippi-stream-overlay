/**
 * Who gets the point when a game ends.
 *
 * pickWinner() decides which port is credited, and from there which side's
 * score goes up. Every way it can be wrong is silent until it's on stream: the
 * scoreboard ticks up, just for the wrong player. The rage-quit path is the one
 * with a trap in it — in doubles the point must go to the OTHER team, never to
 * the quitter's partner — and the RESOLVED path (how most doubles games end)
 * leans on a last-frame fallback when placements are missing.
 */

const assert = require("assert");
const path   = require("path");
// Resolved from the app's node_modules — tests/ has none of its own.
const { GameEndMethod } = require(require.resolve("@slippi/slippi-js",
  { paths: [path.join(__dirname, "..", "app")] }));
const { pickWinner, winnerByFrame, stocksByPort } = require("../app/lib/game-source");

let failed = 0;
function test(name, fn) {
  try {
    fn();
    say(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err.message}`);
  }
}

const SINGLES = { players: [{ playerIndex: 0 }, { playerIndex: 2 }] };
// Ports 0+3 on team 1 (red), 1+2 on team 0 — deliberately not consecutive.
const DOUBLES = {
  players: [
    { playerIndex: 0, teamId: 1 },
    { playerIndex: 1, teamId: 0 },
    { playerIndex: 2, teamId: 0 },
    { playerIndex: 3, teamId: 1 },
  ],
};
// A last frame as slippi-js gives it: the stock count and percent are on `post`
// (`pre` has none), and in doubles a player who is out has a null entry.
const p = (stocks, percent = 0) => ({ pre: { playerIndex: 0 }, post: { stocksRemaining: stocks, percent } });
const frameOf = (players) => () => ({ players });
const noFrame = () => null;

// The rage-quit path logs a line; keep the test output readable.
console.log = () => {};
const say = (...a) => process.stdout.write(a.join(" ") + "\n");

say("game-winner");

test("GAME! takes the position-0 placement", () => {
  const end = { gameEndMethod: GameEndMethod.GAME, lrasInitiatorIndex: -1,
                placements: [{ playerIndex: 0, position: 1 }, { playerIndex: 2, position: 0 }] };
  assert.strictEqual(pickWinner(end, SINGLES, false, noFrame), 2);
});

test("GAME! with no placements falls back to the last frame", () => {
  const end = { gameEndMethod: GameEndMethod.GAME, lrasInitiatorIndex: -1, placements: [] };
  assert.strictEqual(pickWinner(end, SINGLES, false, frameOf({ 0: p(1), 2: p(0) })), 0);
});

// Melee's placements on a timeout aren't the tournament rule: more stocks,
// then lower percent, and a dead heat is the operator's to settle.
test("a timeout goes to more stocks, then lower percent", () => {
  const end = { gameEndMethod: GameEndMethod.TIME, lrasInitiatorIndex: -1,
                placements: [{ playerIndex: 0, position: 0 }, { playerIndex: 2, position: 1 }] };
  assert.strictEqual(pickWinner(end, SINGLES, false, frameOf({ 0: p(1, 80), 2: p(2, 140) })), 2);
  assert.strictEqual(pickWinner(end, SINGLES, false, frameOf({ 0: p(2, 80), 2: p(2, 40) })), 2);
  assert.strictEqual(pickWinner(end, SINGLES, false, frameOf({ 0: p(2, 40), 2: p(2, 40) })), null);
});

test("a doubles timeout adds up each team's stocks", () => {
  const end = { gameEndMethod: GameEndMethod.TIME, lrasInitiatorIndex: -1, placements: [] };
  const teams = { ...DOUBLES, isTeams: true };
  // Team 1 (ports 0+3): 1 + 2 = 3 stocks; team 0 (1+2): 2, its port 2 out.
  assert.strictEqual(pickWinner(end, teams, false, frameOf({ 0: p(1), 1: p(2), 2: null, 3: p(2) })), 0);
});

test("a double KO on the last stock has no winner, whatever the placements say", () => {
  const end = { gameEndMethod: GameEndMethod.GAME, lrasInitiatorIndex: -1,
                placements: [{ playerIndex: 2, position: 0 }, { playerIndex: 0, position: 1 }] };
  assert.strictEqual(pickWinner(end, SINGLES, false, frameOf({ 0: p(0, 120), 2: p(0, 90) })), null);
});

test("a singles rage quit goes to the other player", () => {
  const end = { gameEndMethod: GameEndMethod.NO_CONTEST, lrasInitiatorIndex: 0, placements: [] };
  assert.strictEqual(pickWinner(end, SINGLES, false, noFrame), 2);
});

test("a doubles rage quit never goes to the quitter's partner", () => {
  const end = { gameEndMethod: GameEndMethod.NO_CONTEST, lrasInitiatorIndex: 0, placements: [] };
  const winner = pickWinner(end, DOUBLES, false, noFrame);
  assert.ok([1, 2].includes(winner), `port ${winner} is on the quitter's team`);
});

test("an LRAS handwarmer is not treated as a rage quit", () => {
  const end = { gameEndMethod: GameEndMethod.NO_CONTEST, lrasInitiatorIndex: 0, placements: [] };
  assert.strictEqual(pickWinner(end, SINGLES, true, () => null), null);
});

test("RESOLVED (doubles elimination) uses placements, then stocks", () => {
  const withPlacements = { gameEndMethod: GameEndMethod.RESOLVED, lrasInitiatorIndex: -1,
                           placements: [{ playerIndex: 3, position: 0 }] };
  assert.strictEqual(pickWinner(withPlacements, DOUBLES, false, noFrame), 3);

  const without = { gameEndMethod: GameEndMethod.RESOLVED, lrasInitiatorIndex: -1, placements: null };
  assert.strictEqual(pickWinner(without, { ...DOUBLES, isTeams: true }, false, frameOf({ 0: null, 1: p(1), 2: null, 3: null })), 1);
});

// The ranking itself, on frames shaped as slippi-js gives them.
test("the last-frame ranking reads post-frame stocks and skips the dead", () => {
  assert.strictEqual(winnerByFrame({ players: { 0: p(0), 3: p(2) } }, SINGLES), 3);
  // Doubles: the dead players' entries are null.
  assert.strictEqual(winnerByFrame({ players: { 0: null, 1: p(1), 2: null, 3: p(0) } }, { ...DOUBLES, isTeams: true }), 1);
  assert.strictEqual(winnerByFrame(null, SINGLES), null);
});

// A crew battle carries what each port had left (game-source's game-end `stocks`).
test("the game end's stocks are read per port, null players (doubles' dead) skipped", () => {
  const frame = { players: { 0: { post: { stocksRemaining: 2 } }, 1: null, 2: { post: { stocksRemaining: 0 } }, 3: { post: {} } } };
  assert.deepStrictEqual(stocksByPort(frame), { 0: 2, 2: 0 });
  assert.deepStrictEqual(stocksByPort(null), {});
});

// Older replays carry null here. `null >= 0` is true in JS, so an unguarded
// check routed these into the rage-quit branch and credited the first player.
test("a missing initiator index is not a rage quit", () => {
  const end = { gameEndMethod: GameEndMethod.RESOLVED, lrasInitiatorIndex: null,
                placements: [{ playerIndex: 2, position: 0 }] };
  assert.strictEqual(pickWinner(end, SINGLES, false, noFrame), 2);
});

// The watcher itself. A game file deleted before its game end (the folder
// cleaned out mid-game) held the watcher on it for good: no later game scored.
async function watcher() {
  const fs = require("fs");
  const os = require("os");
  const { createFolderSource } = require("../app/lib/game-source");
  const full = fs.readFileSync(path.join(__dirname, "fixtures", "slp", "short-game.slp"));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "game-winner-"));
  const name = "a game file deleted mid-game doesn't stop the next one being scored";
  console.warn = () => {};
  try {
    const source = createFolderSource({ SLP_FOLDER: dir });
    const ends = [];
    source.on("game-end", (e) => ends.push(e));
    // Its game start is the moment the watcher holds a.slp.
    const held = new Promise((r, no) => { source.once("game-start", r); setTimeout(() => no(new Error("a.slp's game never started")), 4000).unref(); });
    fs.writeFileSync(path.join(dir, "a.slp"), full.subarray(0, full.length >> 1));
    await held;
    fs.unlinkSync(path.join(dir, "a.slp"));
    fs.writeFileSync(path.join(dir, "b.slp"), full);
    for (const end = Date.now() + 4000; !ends.length && Date.now() < end;) await new Promise((r) => setTimeout(r, 50));
    assert.strictEqual(ends.length, 1, "the next game was never scored");
    assert.strictEqual(path.basename(ends[0].replay.file), "b.slp");
    say(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err.message}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// A link that drops leaves a file cut wherever it was, usually partway through a
// record. It was taken for one still growing: every later game on that Wii went
// unscored, with nothing said.
async function cutFile() {
  const fs = require("fs");
  const os = require("os");
  const { createFolderSource } = require("../app/lib/game-source");
  const full = fs.readFileSync(path.join(__dirname, "fixtures", "slp", "short-game.slp"));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "game-winner-"));
  const name = "a game file cut mid-record doesn't stop the next one being scored";
  const realNow = Date.now;
  let source;
  try {
    source = createFolderSource({ SLP_FOLDER: dir });
    const ends = [];
    source.on("game-end", (e) => ends.push(e));
    const held = new Promise((r, no) => { source.once("game-start", r); setTimeout(() => no(new Error("a.slp's game never started")), 4000).unref(); });
    const cut = Buffer.from(full.subarray(0, (full.length >> 1) + 1));
    cut.writeUInt32BE(0, 11); // what the header says until Slippi closes the file
    fs.writeFileSync(path.join(dir, "a.slp"), cut);
    await held;
    fs.writeFileSync(path.join(dir, "b.slp"), full);
    await new Promise((r) => setTimeout(r, 1200));
    assert.strictEqual(path.basename(source.file()), "a.slp", "let go of while it may still be growing");
    Date.now = () => realNow() + 6000;
    for (const end = realNow() + 4000; !ends.length && realNow() < end;) await new Promise((r) => setTimeout(r, 50));
    assert.strictEqual(ends.length, 1, "the next game was never scored");
    assert.strictEqual(path.basename(ends[0].replay.file), "b.slp");
    say(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err.message}`);
  } finally {
    Date.now = realNow;
    source?.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// The app started again mid-game: that game was ignored, and its point lost. It's
// followed now, but not one that was counted before the app went off, and the combos
// it already had aren't clipped (OBS's buffer holds something else by then).
async function startedMidGame() {
  const fs = require("fs");
  const os = require("os");
  const { createFolderSource } = require("../app/lib/game-source");
  const full = fs.readFileSync(path.join(__dirname, "fixtures", "slp", "short-game.slp"));
  const open = Buffer.from(full);
  open.writeUInt32BE(0, 11); // not closed yet
  const name = "a game that's on when the app starts is scored, and one that's over isn't scored again";
  const dirs = [0, 1, 2].map(() => fs.mkdtempSync(path.join(os.tmpdir(), "game-winner-")));
  const sources = [];
  try {
    const [on, over, old] = dirs;
    fs.writeFileSync(path.join(on, "a.slp"), full); // the game before
    fs.writeFileSync(path.join(on, "b.slp"), open.subarray(0, open.length >> 1));
    fs.writeFileSync(path.join(over, "a.slp"), open); // its end is in it: the last app scored it
    fs.writeFileSync(path.join(old, "a.slp"), open.subarray(0, open.length >> 1));
    const ago = Date.now() / 1000 - 120;
    fs.utimesSync(path.join(old, "a.slp"), ago, ago); // a Wii reset earlier on
    const seen = dirs.map((dir) => {
      const got = { starts: 0, ends: [], clips: [] };
      let scans = 0;
      const source = createFolderSource({ SLP_FOLDER: dir }, { isEnabled: () => true, reset() {}, scan: () => [++scans] });
      source.on("game-start", () => got.starts++);
      source.on("game-end", (e) => got.ends.push(path.basename(e.replay.file)));
      source.on("highlight", (n) => got.clips.push(n));
      sources.push(source);
      return got;
    });
    assert.deepStrictEqual(sources.map((s) => s.file() && path.basename(s.file())), ["b.slp", null, null]);
    for (const end = Date.now() + 4000; !seen[0].starts && Date.now() < end;) await new Promise((r) => setTimeout(r, 50));
    fs.writeFileSync(path.join(on, "b.slp"), open);
    for (const end = Date.now() + 4000; !seen[0].ends.length && Date.now() < end;) await new Promise((r) => setTimeout(r, 50));
    assert.deepStrictEqual(seen.map((s) => [s.starts, s.ends]), [[1, ["b.slp"]], [0, []], [0, []]]);
    assert.ok(!seen[0].clips.includes(1) && seen[0].clips.includes(2), String(seen[0].clips));
    say(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err.message}`);
  } finally {
    for (const s of sources) s.stop();
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
  }
}

watcher().then(cutFile).then(startedMidGame).then(() => {
  say(failed === 0 ? "game-winner: all passed" : `game-winner: ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
});
