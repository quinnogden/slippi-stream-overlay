/**
 * combo-score.js — how clip-worthy a finished conversion is, by either of the
 * clipper's two rule sets, with the clauses both share.
 *
 * The design and the evidence behind every weight are
 * docs/research/combo-detection.md §8. ComboDetector and both scripts
 * (app/scripts/clip-score.js, clip-rate.js) call this file and nothing else,
 * so a folder's ranking and the live clipper can't disagree.
 *
 * THE CLAUSES (both rule sets): what counts as the combo, and what counts in it.
 *   - A pause of over 1.5 s between two hits ends the combo: only the string
 *     after the last such pause is judged.
 *   - Chain grabs don't count: a throw after an earlier throw, with no real hit
 *     between, is worth nothing and its damage isn't counted.
 *   - Pummels and Fox/Falco lasers aren't hits; a throw is half of one.
 *   - A jab string counts as one hit, and so do back-to-back shines.
 *   - Under MIN_HITS real hits never clips; an edgeguard (the first real hit
 *     finds the victim already offstage) needs EDGEGUARD_MIN_HITS.
 *
 * THE SCORE (the default rule set): only kills, and only the moves of the
 * combo slp_combo_finder finds before the death at Solid (lib/combo-finder.js);
 * a death it finds no combo for scores 0. Then
 *
 *   score = H + D + K + E, over the combo's moves (the last 15 s at most:
 *   the clip feed's buffer, so a clip never starts after the combo did)
 *
 *   H  hits: each move's worth × how fresh it is in this conversion
 *   D  damage, as a share of what the victim usually dies at (18 = a whole stock)
 *   K  kill: 3 when the last counted hit was within 2 s of the death, fading to
 *      1 at 5 s ("hit, then SD")
 *   E  early kill: up to 2, for dying well under that usual percent
 *
 * The weights are fitted to the operator's 104 ratings of tournament kills
 * (research §8.8): damage separated good from bad best, and offstage hits not
 * at all, so they no longer score.
 *
 * THE LIMITS (the old rule set, kept behind a toggle): moves, damage, a kill,
 * a closing window and a length cap, counted after the clauses (`judgeLimits`).
 *
 * Pure: no I/O. The caller says where the victim was on a given frame.
 */

const { findCombo, deathFrame, STRICTNESS } = require("./combo-finder");

const FPS = 60;

const WINDOW_SEC = 15;                // = the clip feed's buffer (lib/clips/feed.js SECONDS)
const WINDOW_FRAMES = WINDOW_SEC * FPS;
const MAX_HIT_GAP_FRAMES = 1.5 * FPS; // a longer pause between two hits ends the combo
const KILL_FULL_FRAMES = 2 * FPS;     // last counted hit → death: a full kill up to here…
const KILL_LATE_FRAMES = 5 * FPS;     // …fading to a late one here

const W = {
  damage: 18,         // points for a whole "usual stock" of damage
  kill: 3,
  lateKill: 1,
  early: 2,
};

// Freshness by how often the move id was already used in this conversion.
const NOVELTY = [1, 0.5, 0.25];
const NOVELTY_TAIL = 0.1;
// Aerials fall off more gently: a uair juggle or a fair chain IS the combo.
const NOVELTY_AERIAL = [1, 0.75, 0.5];
const NOVELTY_AERIAL_TAIL = 0.35;

// Melee attack ids (slippi-js moves.json).
const JABS = [2, 5];          // jab 1, 2, 3, rapid jabs
const PUMMEL = 52;
const THROWS = [53, 56];      // fthrow, bthrow, uthrow, dthrow
const AERIALS = [13, 17];     // nair … dair
const NEUTRAL_B = 18;
const DOWN_B = 21;
const SPACIES = new Set([2, 20]); // Fox, Falco (external character ids): laser, shine

/**
 * The victim's median percent at death (external character id → %), measured
 * on 300 of the operator's own games (research §7). `clip-score.js` prints a
 * fresh table from any replay folder. Anyone missing uses REF_DEFAULT.
 */
const KILL_PERCENT = { 0: 130, 2: 121, 9: 111, 12: 146, 19: 117, 20: 114 };
const REF_DEFAULT = 120;

/**
 * One control instead of five numbers; named like rwing's Coolness. Set on
 * the operator's 104 ratings, leaning to let more through: Solid passes 55 of
 * the 59 kills rated good (and 19 of the 45 bad), Cool 34 good and 2 bad,
 * Sick none of the bad (research §8.8).
 */
const GRADES = [
  { name: "Solid", bar: 10.5 },
  { name: "Decent", bar: 12 },
  { name: "Cool", bar: 13 },
  { name: "Sick", bar: 14 },
  { name: "Hype", bar: 16 },
];
const DEFAULT_GRADE = "Solid";
const DEFAULT_BAR = GRADES.find((g) => g.name === DEFAULT_GRADE).bar;

/** How strict slp_combo_finder is about what counts as the combo. */
const FINDER_STRICTNESS = STRICTNESS.Solid;

/** Real hits (worth 1) a combo needs to clip at all, by either rule set. */
const MIN_HITS = 3;
/** …and an edgeguard, whose first real hit found the victim already offstage. */
const EDGEGUARD_MIN_HITS = 4;

/** The highest grade a score reaches, or null under the lowest. */
function gradeOf(score) {
  let hit = null;
  for (const g of GRADES) if (score >= g.bar) hit = g.name;
  return hit;
}

const isThrow = (id) => id >= THROWS[0] && id <= THROWS[1];
const isJab = (id) => id >= JABS[0] && id <= JABS[1];

/** A move's worth before the clauses that look at its neighbours. */
function baseWorth(moveId, attackerChar) {
  if (moveId === PUMMEL) return 0;
  if (isThrow(moveId)) return 0.5;
  if (moveId === NEUTRAL_B && SPACIES.has(attackerChar)) return 0.25;
  return 1;
}

/** One hit carried on from the move before: a jab string, or a shine after a shine. */
function sameString(prev, m, attackerChar) {
  if (!prev) return false;
  if (isJab(prev.moveId) && isJab(m.moveId)) return true;
  return SPACIES.has(attackerChar) && prev.moveId === DOWN_B && m.moveId === DOWN_B;
}

function novelty(moveId, usedBefore) {
  const aerial = moveId >= AERIALS[0] && moveId <= AERIALS[1];
  const table = aerial ? NOVELTY_AERIAL : NOVELTY;
  return table[usedBefore] ?? (aerial ? NOVELTY_AERIAL_TAIL : NOVELTY_TAIL);
}

/** Airborne and past the ledge, or below the stage. A null ledge (not a legal stage) checks below only. */
function isOffstage(post, ledgeX) {
  if (!post || !post.isAirborne) return false;
  const x = post.positionX ?? 0;
  const y = post.positionY ?? 0;
  return y < -10 || (ledgeX != null && Math.abs(x) > ledgeX);
}

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const r2 = (x) => Math.round(x * 100) / 100;

/**
 * The clauses: the moves from frame `from` on, cut at the last long pause, each
 * with what it's worth. Both rule sets judge what this returns.
 *
 * @returns {{moves: object[], worth: number[], counts: boolean[], hits: number,
 *            edgeguard: boolean, needs: number, damage: number, why: string|null}}
 *   `counts[i]` false: move i's damage doesn't count (a chain grab's throw, a
 *   pummel). `damage` is the counted damage, unweighted. `why` is set when the
 *   combo is too short to clip by the clauses alone.
 */
function judgeMoves(all, from, ctx) {
  let moves = all.filter((m) => (m?.frame ?? -Infinity) >= from);
  for (let i = moves.length - 1; i > 0; i--) {
    if (moves[i].frame - moves[i - 1].frame > MAX_HIT_GAP_FRAMES) { moves = moves.slice(i); break; }
  }
  const worth = [];
  const counts = [];
  let hits = 0;
  let damage = 0;
  let edgeguard = null;    // decided by the first real hit
  let thrown = false;      // a throw since the last real hit: the next one is a regrab
  moves.forEach((m, i) => {
    let w = baseWorth(m.moveId, ctx.attackerChar);
    let counted = w > 0;
    if (isThrow(m.moveId)) {
      if (thrown) { w = 0; counted = false; }
      thrown = true;
    }
    if (w === 1 && sameString(moves[i - 1], m, ctx.attackerChar)) w = 0;
    if (w === 1) {
      hits++;
      thrown = false;
      if (edgeguard == null) edgeguard = isOffstage(ctx.victimPost?.(m.frame), ctx.ledgeX);
    }
    worth.push(w);
    counts.push(counted);
    if (counted) damage += m.damage ?? 0;
  });
  const needs = edgeguard ? EDGEGUARD_MIN_HITS : MIN_HITS;
  const why = hits < needs ? `${edgeguard ? "edgeguard" : "punish"} of ${hits} real hit${hits === 1 ? "" : "s"}, needs ${needs}` : null;
  return { moves, worth, counts, hits, edgeguard: edgeguard === true, needs, damage, why };
}

/**
 * Score one finished slippi-js conversion.
 *
 * @param {object} c — a conversion with `endFrame != null`
 * @param {object} ctx
 * @param {number} ctx.attackerChar — external character id of `c.lastHitBy`
 * @param {number} ctx.victimChar   — external character id of `c.playerIndex`
 * @param {(frame: number) => object|null} ctx.victimPost — the victim's post frame
 * @param {number|null} ctx.ledgeX  — the stage's ledge x, null when unknown
 * @param {object} [ctx.killPercent] — overrides KILL_PERCENT
 * @param {object} [ctx.combo]      — findCombo()'s answer for this death; only
 *   its moves count, and one that isn't `ok` scores 0. Left out (the tests'
 *   hand-made punishes), every move in the window counts.
 * @returns {{score: number, grade: string|null, why: string|null, H: number, D: number,
 *            K: number, E: number, counted: number, hits: number, edgeguard: boolean,
 *            comboStart: number|null, comboDamage: number, killPercent: number|null}}
 */
function scoreConversion(c, ctx) {
  // slippi-js stamps a move a frame or two before the victim's hitstun starts.
  const comboFrom = ctx.combo?.first != null ? ctx.combo.first - 3 : -Infinity;
  const j = judgeMoves(Array.isArray(c.moves) ? c.moves : [], Math.max(c.endFrame - WINDOW_FRAMES, comboFrom), ctx);
  const ref = (ctx.killPercent ?? KILL_PERCENT)[ctx.victimChar] ?? REF_DEFAULT;

  const used = new Map();
  let H = 0;
  let dmg = 0;
  j.moves.forEach((m, i) => {
    const n = used.get(m.moveId) ?? 0;
    used.set(m.moveId, n + 1);
    const fresh = novelty(m.moveId, n);
    H += j.worth[i] * fresh;
    if (j.counts[i]) dmg += (m.damage ?? 0) * fresh;
  });
  const lastFrame = j.moves.length ? j.moves[j.moves.length - 1].frame : null;

  const D = (W.damage * dmg) / ref;
  let K = 0;
  let E = 0;
  let killPercent = null;
  if (c.didKill === true) {
    // currentPercent is frozen on the stock-loss frame.
    killPercent = c.currentPercent ?? null;
    const late = lastFrame == null ? KILL_LATE_FRAMES : c.endFrame - lastFrame;
    K = W.lateKill + (W.kill - W.lateKill) * clamp((KILL_LATE_FRAMES - late) / (KILL_LATE_FRAMES - KILL_FULL_FRAMES), 0, 1);
    if (killPercent != null) E = W.early * clamp((ref - killPercent) / (ref / 2), 0, 1);
  }

  let why = null;
  if (c.didKill !== true) why = "no kill";
  else if (ctx.combo && !ctx.combo.ok) why = `not a combo: ${ctx.combo.why}`;
  else why = j.why;
  const score = why ? 0 : r2(H + D + K + E);
  return {
    score,
    grade: gradeOf(score),
    why,
    H: r2(H), D: r2(D), K: r2(K), E: r2(E),
    counted: j.moves.length,
    hits: j.hits,
    // What was judged: the clip starts here, and this much damage was in it.
    comboStart: j.moves.length ? j.moves[0].frame : null,
    comboDamage: Math.round(j.damage),
    edgeguard: j.edgeguard,
    killPercent: killPercent == null ? null : Math.round(killPercent),
  };
}

/**
 * The old rule set, after the clauses: real hits ≥ minMoves, counted damage
 * ≥ minDamage, a kill if requireKill, over the last comboWindowSec seconds
 * (0 = the whole conversion), the judged stretch no longer than
 * maxComboDurationSec (0 = no cap).
 *
 * @param {object} c — a finished conversion
 * @param {object} limits — { minMoves, minDamage, requireKill, comboWindowSec, maxComboDurationSec }
 * @param {object} ctx — as scoreConversion's, without `combo`
 * @returns {{ok: boolean, why: string|null, hits: number, damage: number,
 *            comboStart: number|null, durationSec: number, edgeguard: boolean, counted: number}}
 */
function judgeLimits(c, limits, ctx) {
  const from = limits.comboWindowSec > 0 ? c.endFrame - limits.comboWindowSec * FPS : -Infinity;
  const j = judgeMoves(Array.isArray(c.moves) ? c.moves : [], from, ctx);
  const start = j.moves.length ? j.moves[0].frame : null;
  const durationSec = start == null ? 0 : Math.round(((c.endFrame - start) / FPS) * 10) / 10;
  const minHits = Math.max(limits.minMoves ?? 0, j.needs);
  let why = null;
  if (limits.requireKill && c.didKill !== true) why = "no kill";
  else if (j.hits < minHits) why = `${j.edgeguard ? "edgeguard" : "punish"} of ${j.hits} real hit${j.hits === 1 ? "" : "s"}, needs ${minHits}`;
  else if (j.damage < (limits.minDamage ?? 0)) why = `${Math.round(j.damage)}%, needs ${limits.minDamage}`;
  else if (limits.maxComboDurationSec > 0 && durationSec > limits.maxComboDurationSec) why = `${durationSec}s, over ${limits.maxComboDurationSec}`;
  return {
    ok: why == null, why, hits: j.hits, damage: Math.round(j.damage), comboStart: start,
    durationSec, edgeguard: j.edgeguard, counted: j.moves.length,
  };
}

/** What both rule sets need from a SlippiGame (live or finished). */
function gameContext(game, c, ledgeByStage, killPercent) {
  const settings = game.getSettings();
  const charOf = (idx) => settings?.players?.find((p) => p.playerIndex === idx)?.characterId;
  const frames = game.getFrames();
  const post = (idx) => (f) => frames?.[f]?.players?.[idx]?.post ?? null;
  return {
    post,
    ctx: {
      attackerChar: charOf(c.lastHitBy),
      victimChar: charOf(c.playerIndex),
      victimPost: post(c.playerIndex),
      ledgeX: ledgeByStage?.[settings?.stageId] ?? null,
      killPercent,
    },
  };
}

/**
 * The score, reading the context from a SlippiGame.
 * `ledgeByStage` is LEDGE_X from set-stats/fun-stats.js.
 */
function scoreInGame(game, c, ledgeByStage, killPercent) {
  const { post, ctx } = gameContext(game, c, ledgeByStage, killPercent);
  let combo = { ok: false, why: "no kill", first: null };
  if (c.didKill === true) {
    const death = deathFrame(post(c.playerIndex), c.endFrame);
    combo = death == null
      ? { ok: false, why: "no death frame", first: null }
      : findCombo(post(c.lastHitBy), post(c.playerIndex), death, FINDER_STRICTNESS);
  }
  return scoreConversion(c, { ...ctx, combo });
}

/** The old limits, reading the context from a SlippiGame. */
function limitsInGame(game, c, limits, ledgeByStage) {
  return judgeLimits(c, limits, gameContext(game, c, ledgeByStage).ctx);
}

module.exports = {
  scoreConversion, scoreInGame, judgeLimits, limitsInGame, gradeOf,
  WINDOW_SEC, GRADES, DEFAULT_GRADE, DEFAULT_BAR, MIN_HITS, EDGEGUARD_MIN_HITS, FINDER_STRICTNESS, KILL_PERCENT, REF_DEFAULT,
};
