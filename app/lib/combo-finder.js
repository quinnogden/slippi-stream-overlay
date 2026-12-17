/**
 * combo-finder.js — slp_combo_finder's combo rule, the one rwing's "Find
 * Combos" runs, ported to slippi-js frames.
 *
 * Source: github.com/AlexanderHarrison/slp_combo_finder, src/lib.rs at 921f20f,
 * `combo_start()` (MIT OR Apache-2.0). The broad-state table is slp_parser's.
 * docs/research/combo-detection.md §3 walks through it line by line.
 *
 * A combo is read backward from a death: from the defender's last frame in
 * hitstun, back to the first hit of the run. The run breaks where the defender
 * had a stretch of free frames in a row (tumble, landing lag and a missed tech
 * count as free), or the attacker has spent a budget of frames in hitstun
 * themselves. Then it needs enough damage, enough attacks started, and no
 * chain of grabs without an attack. One number, the strictness, sets all five.
 *
 * Here it decides what the combo score judges (lib/combo-score.js): the moves
 * in the stretch, and whether the stretch is a combo at all. Pure: the caller
 * hands it each player's post frame by frame number.
 */

/** slp_parser's broad state per action state id 0–340, as runs [from, to, state]. */
const BROAD_RUNS = [
  [0, 12, "Dead"], [13, 13, "Air"], [14, 14, "Ground"], [15, 17, "Walk"], [18, 18, "Ground"],
  [19, 23, "DashRun"], [24, 24, "JumpSquat"], [25, 26, "Air"], [27, 28, "AirJump"], [29, 34, "Air"],
  [35, 37, "GenericInactionable"], [38, 38, "Air"], [39, 40, "Crouch"], [41, 41, "Ground"],
  [42, 42, "GenericInactionable"], [43, 43, "SpecialLanding"], [44, 69, "Attack"],
  [70, 74, "GenericInactionable"], [75, 91, "Hitstun"], [92, 177, "GenericInactionable"],
  [178, 179, "Shield"], [180, 180, "GenericInactionable"], [181, 182, "Shield"],
  [183, 211, "GenericInactionable"], [212, 222, "Grab"], [223, 232, "Hitstun"], [233, 234, "Roll"],
  [235, 235, "Spotdodge"], [236, 236, "Airdodge"], [237, 238, "GenericInactionable"],
  [239, 243, "Hitstun"], [244, 244, "Air"], [245, 246, "Ground"], [247, 250, "GenericInactionable"],
  [251, 251, "Air"], [252, 253, "Ledge"], [254, 263, "LedgeAction"], [264, 265, "GenericInactionable"],
  [266, 274, "Hitstun"], [275, 340, "GenericInactionable"],
];
const BROAD = [];
for (const [from, to, state] of BROAD_RUNS) for (let i = from; i <= to; i++) BROAD[i] = state;

/** Above 340 is a character's own state: slp_parser's `BroadState::Special`. */
function broad(post) {
  const id = post?.actionStateId;
  if (id == null) return null;
  return id > 340 ? "Special" : BROAD[id] ?? null;
}

/** slp_parser's `is_actionable()`. */
const ACTIONABLE = new Set(["Air", "Ground", "Walk", "DashRun", "Shield", "Ledge", "AirJump", "Crouch"]);
const CATCH = 212;
const CATCH_DASH = 214;
const FIRST_FRAME = -123;

/** rwing's Coolness grades, read as five even steps of the strictness (unverified in the exe). */
const STRICTNESS = { Solid: 0, Decent: 0.25, Cool: 0.5, Sick: 0.75, Hype: 1 };

/** The five limits one strictness sets (lib.rs 57–61; Rust rounds halves away from zero, as Math.round does for positives). */
function limits(strictness) {
  const s = strictness;
  return {
    defenderFree: Math.round(35 - 10 * s),   // defender free frames in a row that end the run
    attackerHitstun: Math.round(65 - 10 * s), // attacker hitstun frames in all that end it
    grabsInARow: Math.round(6 - 4 * s),       // grabs with no attack between that reject it
    attacks: Math.round(3 + 6 * s),           // attacks and specials started, hit or whiff
    damage: Math.round(20 + 40 * s),          // percent dealt in the run
  };
}

/**
 * The defender's first Dead frame at or before `near`, looking back at most `span` frames.
 * A kill conversion ends on it, or about 130 frames after it for a star KO.
 */
function deathFrame(def, near, span = 200) {
  for (let f = near; f > near - span && f > FIRST_FRAME; f--) {
    if (broad(def(f)) === "Dead" && broad(def(f - 1)) !== "Dead") return f;
  }
  return null;
}

/**
 * The combo that ends in the defender's death on frame `death`.
 *
 * @param {(f: number) => object|null} atk — the attacker's post frame
 * @param {(f: number) => object|null} def — the defender's post frame
 * @param {number} death — the defender's first Dead frame
 * @param {number} strictness — 0 (Solid) … 1 (Hype)
 * @returns {{ok: boolean, why: string|null, first: number|null, last: number|null,
 *            damage: number, attacks: number}}
 *   `ok` is slp_combo_finder's answer; the rest says what it saw, for the logs.
 */
function findCombo(atk, def, death, strictness) {
  const L = limits(strictness);
  const out = { ok: false, why: null, first: null, last: null, damage: 0, attacks: 0 };

  // The end: the defender's last frame hit, on the ground or attacking (68–79).
  let last = null;
  for (let f = death - 1; f >= FIRST_FRAME; f--) {
    const b = broad(def(f));
    if (b === "Hitstun" || b === "Ground" || b === "Attack") { last = f; break; }
  }
  if (last == null) return { ...out, why: "never hit" };
  out.last = last;

  // The start: back until the defender was free long enough, or the attacker was hit enough (81–113).
  let free = L.defenderFree;
  let hitstun = L.attackerHitstun;
  let first = null;
  for (let f = last - 1; f >= FIRST_FRAME; f--) {
    const a = broad(atk(f));
    const d = broad(def(f));
    if (d === "Hitstun") first = f;
    if (d === "Attack" || d === "GenericInactionable" || d === "Special" || ACTIONABLE.has(d)) free--;
    else free = L.defenderFree;
    if (a === "Hitstun") hitstun--;
    if (hitstun === 0 || free === 0) break;
  }
  if (first == null) return { ...out, why: "no hit in the run" };
  out.first = first;

  // Damage: the percent just before death less the percent just before the first hit (120–121).
  out.damage = (def(death - 1)?.percent ?? 0) - (def(first - 1)?.percent ?? 0);
  if (out.damage < L.damage) return { ...out, why: `${Math.round(out.damage)}% in the run, needs ${L.damage}` };

  // Grab chains and attacks started (124–151).
  let grabs = L.grabsInARow;
  for (let f = first; f < last; f++) {
    const p = atk(f);
    const b = broad(p);
    if ((p?.actionStateId === CATCH || p?.actionStateId === CATCH_DASH) && p.actionStateCounter === 0) grabs--;
    if (b === "Attack" || b === "Special") {
      grabs = L.grabsInARow;
      if (p.actionStateCounter === 1) out.attacks++;
    }
    if (grabs === 0) return { ...out, why: `${L.grabsInARow} grabs in a row` };
  }
  if (out.attacks < L.attacks) return { ...out, why: `${out.attacks} attacks started, needs ${L.attacks}` };

  return { ...out, ok: true };
}

module.exports = { findCombo, deathFrame, limits, broad, STRICTNESS };
