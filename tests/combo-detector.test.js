/**
 * The combo clipper: what it judges a finished kill by, and the contracts around it.
 *
 * Every way the clipper can be wrong is silent: too loose and it banks dull
 * clips all night, too tight and it saves nothing while OBS, the app and the
 * dock all look healthy. The manual reproduction step is "run a tournament",
 * which is what this suite exists to avoid.
 *
 * ComboDetector is pure and takes a settings thunk, so this needs no sandbox:
 * the games below are slippi-js's shape (conversions, settings and post
 * frames), built frame by frame so slp_combo_finder's rule runs on them.
 */

const assert = require("assert");
const { ComboDetector, barOf } = require("../app/lib/combo-detector");

let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err.message}`);
  }
}

console.log("combo-detector");

const FPS = 60;
const SHEIK = 19, FOX = 2, MARTH = 9, PEACH = 12;
const FD = 32, FD_LEDGE = 85.57;
const HITSTUN = 75, GROUND = 14, ATTACK = 44, DEAD = 0, CATCH = 212;

/**
 * A game with one kill: Sheik (port 0) hits Fox (port 1) with `hits`
 * ([secondsBeforeDeath, moveId, damage]), and Fox dies `DEATH`. Fox is in
 * hitstun from each hit until `free` says otherwise ([fromSec, toSec] before
 * the death: on the ground, actionable).
 */
const DEATH = 20000;
function game({ hits, free = [], kill = true, grabsAt = [] }) {
  const at = (sec) => Math.round(DEATH - sec * FPS);
  const moves = hits.map(([sec, moveId, damage]) => ({ playerIndex: 0, moveId, damage, frame: at(sec), hitCount: 1 }));
  const firstHit = moves[0].frame;
  const freeFrames = free.map(([a, b]) => [at(a), at(b)]);
  const frames = {};
  let percent = 0;
  for (let f = firstHit - 200; f <= DEATH + 5; f++) {
    for (const m of moves) if (m.frame === f) percent += m.damage;
    const isFree = f < firstHit || freeFrames.some(([a, b]) => f >= a && f < b);
    const def = { actionStateId: f >= DEATH && kill ? DEAD : isFree ? GROUND : HITSTUN, percent, isAirborne: false, positionX: 0, positionY: 0 };
    const swing = moves.some((m) => m.frame === f);
    const grab = grabsAt.some((sec) => at(sec) === f);
    const atk = { actionStateId: swing ? ATTACK : grab ? CATCH : GROUND, actionStateCounter: swing ? 1 : 0 };
    frames[f] = { players: { 0: { post: atk }, 1: { post: def } } };
  }
  const conv = {
    playerIndex: 1, lastHitBy: 0,
    startFrame: firstHit, endFrame: DEATH,
    startPercent: 0, currentPercent: percent, didKill: kill, moves,
  };
  return {
    conv,
    getStats: () => ({ conversions: [conv] }),
    getSettings: () => ({ stageId: FD, players: [{ playerIndex: 0, characterId: SHEIK }, { playerIndex: 1, characterId: FOX }] }),
    getFrames: () => frames,
  };
}

/** Run one game through a fresh detector at a grade and return its highlight. */
function judge(g, over = {}) {
  return new ComboDetector(() => ({ enabled: true, clipGrade: "Decent", ...over })).scan(g)[0] ?? null;
}

// ftilt, uair, nair, bair, fair: five varied hits and 52% in under three seconds.
const VARIED = () => game({ hits: [[2.8, 7, 9], [2.2, 16, 10], [1.6, 13, 8], [1, 15, 12], [0.3, 14, 13]] });

test("a varied five-hit kill clips, and says what's in the clip", () => {
  const h = judge(VARIED());
  assert.ok(h, "five varied hits to a kill must clear Decent");
  assert.strictEqual(h.moveCount, 5);
  assert.strictEqual(h.damage, 52);
  assert.strictEqual(h.startFrame, DEATH - 168, "the clip starts on the combo's first hit");
  assert.strictEqual(h.playerIndex, 0, "the attacker, not the player who got hit");
  assert.ok(h.score >= barOf("Decent") && h.grade, `scored ${h.score}`);
});

test("the grade is the bar: a combo under it isn't clipped", () => {
  // nair, bair, fair: three hits, 33%, dead.
  const weak = () => game({ hits: [[1.6, 13, 8], [1, 15, 12], [0.3, 14, 13]] });
  const h = judge(weak(), { clipGrade: "Solid" });
  assert.ok(h, "three real hits to a kill clears Solid");
  const over = ["Solid", "Decent", "Cool", "Sick", "Hype"].find((g) => barOf(g) > h.score);
  assert.ok(over, `${h.score} clears every grade; pick a weaker combo`);
  assert.strictEqual(judge(weak(), { clipGrade: over }), null);
  assert.strictEqual(barOf("nonsense"), barOf("Solid"), "an unknown grade is the default, Solid");
});

test("a punish with a long gap is judged on its last string alone", () => {
  // Three hits, Fox on the ground and free for 2 s, then two hits to the kill:
  // slp_combo_finder's run breaks at the free stretch, so it's a 2-hit kill.
  const g = game({ hits: [[5, 7, 9], [4.6, 16, 10], [4.2, 13, 8], [1, 15, 12], [0.3, 14, 13]], free: [[4, 1.1]] });
  assert.strictEqual(judge(g), null);
});

test("a kill without a combo (under 20% in the run) never clips", () => {
  assert.strictEqual(judge(game({ hits: [[1.2, 7, 5], [0.8, 16, 5], [0.3, 13, 5]] }), { clipGrade: "Solid" }), null);
});

test("a non-kill is passed over once and never judged again", () => {
  const g = game({ hits: [[2.8, 7, 9], [2.2, 16, 10], [1.6, 13, 8], [1, 15, 12], [0.3, 14, 13]], kill: false });
  const d = new ComboDetector(() => ({ enabled: true, clipGrade: "Solid" }));
  assert.deepStrictEqual(d.scan(g), []);
  g.conv.didKill = true;
  assert.deepStrictEqual(d.scan(g), [], "keyed as seen on its first look");
});

test("an unfinished conversion is left unjudged, and judged once it ends", () => {
  const g = VARIED();
  g.conv.endFrame = null;
  const d = new ComboDetector(() => ({ enabled: true, clipGrade: "Decent" }));
  assert.deepStrictEqual(d.scan(g), [], "endFrame == null means still in progress");
  // slippi-js mutates the same object rather than replacing it.
  g.conv.endFrame = DEATH;
  assert.strictEqual(d.scan(g).length, 1);
});

test("a finished conversion is only ever judged once, until reset()", () => {
  const d = new ComboDetector(() => ({ enabled: true, clipGrade: "Decent" }));
  const g = VARIED();
  assert.strictEqual(d.scan(g).length, 1);
  assert.deepStrictEqual(d.scan(g), [], "a second tick must not re-clip it");
  d.reset();
  assert.strictEqual(d.scan(g).length, 1, "reset() re-arms for the next game");
});

test("the master toggle short-circuits", () => {
  assert.deepStrictEqual(new ComboDetector(() => ({ enabled: false, clipGrade: "Solid" })).scan(VARIED()), []);
});

// ── slp_combo_finder's rule (lib/combo-finder.js) ───────────────────────────

const { findCombo, limits } = require("../app/lib/combo-finder");

test("finder: Solid's limits are slp_combo_finder's at strictness 0", () => {
  assert.deepStrictEqual(limits(0), { defenderFree: 35, attackerHitstun: 65, grabsInARow: 6, attacks: 3, damage: 20 });
});

test("finder: six grabs with no attack between isn't a combo", () => {
  const g = game({ hits: [[3, 7, 9], [2.5, 16, 10], [0.3, 13, 8]], grabsAt: [2.4, 2.2, 2, 1.8, 1.6, 1.4] });
  const post = (i) => (f) => g.getFrames()[f]?.players[i].post ?? null;
  const r = findCombo(post(0), post(1), DEATH, 0);
  assert.strictEqual(r.ok, false);
  assert.match(r.why, /grabs in a row/);
});

// ── The combo score (lib/combo-score.js) ────────────────────────────────────
// What the live clipper and the offline ranking script judge by. Each
// case is one of the three failures the score exists to fix
// (docs/research/combo-detection.md §8); a weight change that brings one back
// fails here rather than on a night of clips.

const { scoreConversion, DEFAULT_BAR } = require("../app/lib/combo-score");

/** Moves as [moveId, damage, secondsBeforeEnd, offstage?]; a kill at `killPct`. */
function punish(moves, { killPct = 120, kill = true } = {}) {
  const endFrame = 20000;
  const offAt = new Map();
  const conv = {
    playerIndex: 1, lastHitBy: 0,
    startFrame: endFrame - 30 * FPS, endFrame,
    startPercent: 0, currentPercent: killPct, didKill: kill,
    moves: moves.map(([moveId, damage, sec, off]) => {
      const frame = Math.round(endFrame - sec * FPS);
      if (off) offAt.set(frame, true);
      return { playerIndex: 0, moveId, damage, frame, hitCount: 1 };
    }),
  };
  const victimPost = (f) => offAt.get(f)
    ? { isAirborne: true, positionX: FD_LEDGE + 20, positionY: 5 }
    : { isAirborne: false, positionX: 0, positionY: 0 };
  return { conv, victimPost };
}

const score = ({ conv, victimPost }, attackerChar = SHEIK, victimChar = FOX) =>
  scoreConversion(conv, { attackerChar, victimChar, victimPost, ledgeX: FD_LEDGE });

test("score: a throw-and-pummel chain fails the bar where the same length of varied hits passes", () => {
  // pummel, dthrow ×4, then a fair to kill: 6 moves, 50%, the old limits passed it.
  const chain = punish([[52, 3, 8], [56, 7, 7], [56, 7, 6], [56, 7, 5], [56, 7, 4], [14, 13, 1]]);
  const varied = punish([[7, 9, 6], [16, 10, 5], [13, 8, 4], [15, 12, 3], [17, 12, 2], [14, 13, 1]]);
  assert.ok(score(chain).score < DEFAULT_BAR, `chain scored ${score(chain).score}`);
  assert.ok(score(varied).score >= DEFAULT_BAR, `varied scored ${score(varied).score}`);
});

test("score: under three real hits never clips, however early the kill; a three-hit edgeguard does", () => {
  // back throw, then bair and fair offstage, dead at 60%: the operator rated these bad.
  const short = punish([[55, 8, 3], [15, 13, 2, true], [14, 14, 1, true]], { killPct: 60 });
  assert.strictEqual(score(short).hits, 2, "the throw isn't a hit");
  assert.strictEqual(score(short).score, 0);
  const edgeguard = punish([[13, 10, 3], [15, 13, 2, true], [17, 14, 1, true]], { killPct: 70 });
  const s = score(edgeguard);
  assert.ok(s.score >= DEFAULT_BAR, `edgeguard scored ${s.score}`);
});

test("score: a hit long before the death, or outside the 15 s window, earns little", () => {
  const late = punish([[13, 10, 8, true]], { killPct: 120 });
  assert.strictEqual(score(late).K, 1, "hit, then dead 8 s later, is not a full kill");
  const old = punish([[11, 18, 25], [13, 10, 1]]);
  assert.strictEqual(score(old).counted, 1, "a move 25 s back is outside the clip");
  // An unbroken string (a hit every 1.2 s) from 16.6 s back: only the last 15 s count.
  const string = [];
  for (let sec = 16.6, i = 0; sec >= 1; sec = Math.round((sec - 1.2) * 10) / 10, i++) string.push([13 + (i % 5), 8, sec]);
  assert.strictEqual(string.length, 14);
  assert.strictEqual(score(punish(string)).counted, 12, "the two hits over 15 s back are cut");
});

test("score: a combo never reaches further back than the clip feed's buffer", () => {
  // The buffer is what a clip holds (lib/clips/feed.js). A combo judged further
  // back than that clips without its opening hits (operator's call 2026-12-17:
  // cap combos at 15 s rather than lengthen the buffer).
  const { WINDOW_SEC } = require("../app/lib/combo-score");
  const { SECONDS } = require("../app/lib/clips/feed");
  assert.strictEqual(WINDOW_SEC, 15);
  assert.ok(WINDOW_SEC <= SECONDS, `combo window ${WINDOW_SEC}s, buffer ${SECONDS}s`);
});

test("score: an edgeguard needs four real hits", () => {
  // Fox already offstage: bair, fair, dair, dead at 60%.
  const s = score(punish([[15, 13, 3, true], [14, 14, 2, true], [17, 14, 1, true]], { killPct: 60 }));
  assert.strictEqual(s.edgeguard, true);
  assert.strictEqual(s.score, 0, s.why);
});

test("score: a chain grab's regrabs count nothing; a jab string and back-to-back shines count once", () => {
  // dthrow ×3 with no hit between (chain grab), then uair, fair: one throw's worth and damage.
  const chain = score(punish([[56, 7, 4], [56, 7, 3.5], [56, 7, 3], [16, 10, 2], [14, 13, 1]]));
  const once = score(punish([[56, 7, 3], [16, 10, 2], [14, 13, 1]]));
  assert.strictEqual(chain.H, once.H, "the regrabs add no worth");
  assert.strictEqual(chain.comboDamage, once.comboDamage, "nor damage");
  // jab, jab, jab, knee: two real hits.
  assert.strictEqual(score(punish([[2, 3, 2.5], [3, 3, 2.3], [4, 3, 2.1], [14, 18, 1]])).hits, 2);
  // Fox: shine, shine, shine, usmash: two real hits, and it never clips.
  const shines = score(punish([[21, 5, 2.5], [21, 5, 2.3], [21, 5, 2.1], [11, 18, 1]]), FOX, SHEIK);
  assert.strictEqual(shines.hits, 2);
  assert.strictEqual(shines.score, 0, shines.why);
});

test("old limits: judged after the same clauses", () => {
  const { judgeLimits } = require("../app/lib/combo-score");
  const OLD = { minMoves: 4, minDamage: 30, requireKill: true, comboWindowSec: 0, maxComboDurationSec: 0 };
  const limits = ({ conv, victimPost }, over = {}) =>
    judgeLimits(conv, { ...OLD, ...over }, { attackerChar: SHEIK, victimChar: FOX, victimPost, ledgeX: FD_LEDGE });
  // pummel, dthrow ×4, fair: six moves and 50%, which the old limits used to clip.
  const chain = limits(punish([[52, 3, 3], [56, 7, 2.6], [56, 7, 2.2], [56, 7, 1.8], [56, 7, 1.4], [14, 13, 1]]));
  assert.strictEqual(chain.ok, false, "a chain grab is one throw and a fair");
  assert.strictEqual(chain.hits, 1);
  const varied = limits(punish([[7, 9, 2.5], [16, 10, 2], [13, 8, 1.5], [14, 13, 1]]));
  assert.ok(varied.ok, varied.why);
  assert.strictEqual(varied.damage, 40);
  assert.strictEqual(limits(punish([[16, 10, 2], [14, 13, 1]]), { minMoves: 1 }).ok, false, "3 real hits at least, whatever minMoves says");
  assert.strictEqual(limits(punish([[7, 9, 2.5], [16, 10, 2], [13, 8, 1.5], [14, 13, 1]], { kill: false })).why, "no kill");
});

test("old limits: the toggle swaps the rule set, and a non-kill can clip with requireKill off", () => {
  const OLD = { enabled: true, clipRule: "limits", minMoves: 4, minDamage: 30, requireKill: false, comboWindowSec: 0, maxComboDurationSec: 0 };
  const g = game({ hits: [[2.8, 7, 9], [2.2, 16, 10], [1.6, 13, 8], [1, 15, 12], [0.3, 14, 13]], kill: false });
  const h = new ComboDetector(() => OLD).scan(g)[0];
  assert.ok(h, "five varied hits and 52% pass the old limits without a kill");
  assert.strictEqual(h.rule, "limits");
  assert.strictEqual(h.didKill, false);
  assert.strictEqual(judge(VARIED(), { ...OLD, minMoves: 6 }), null, "five hits are under a limit of six");
});

test("score: a pause of over 1.5 s between two hits ends the combo", () => {
  const s = score(punish([[7, 9, 6], [16, 10, 5.5], [13, 8, 3.5], [15, 12, 3], [14, 13, 2.5]]));
  assert.strictEqual(s.counted, 3, "only the string after the 2 s pause counts");
});

test("score: the same damage is worth more on a light character than a heavy one", () => {
  const p = punish([[7, 9, 3], [16, 10, 2], [14, 13, 1]], { killPct: 130 });
  assert.ok(score(p, SHEIK, MARTH).D > score(p, SHEIK, PEACH).D);
});

console.log(failed ? `\n${failed} failure(s)` : "\nall passed");
process.exit(failed ? 1 : 0);
