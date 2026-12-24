/**
 * set-text.js — the scoreboard's derived set text: the best-of label and the
 * grand-finals [L] marks.
 *
 * Pure. The store calls these when a set loads; the operator can override
 * either on the dock's Scoreboard, and an override always wins.
 *
 * The series runs **flex**: a Bo3 that becomes a Bo5 if it reaches 1-1, so it
 * is shown as "Flex" for the whole set rather than flipping mid-set. Top 6 is
 * always Bo5 (by default: the switch point and both formats are settings, and
 * doubles has its own: Bo3, Bo5 from grand finals). "Top 6" is decided by start.gg's `lPlacement` — the placement the
 * set's loser is guaranteed — so it holds whether top 8 is its own phase or part
 * of one bracket, and works on unstarted (preview) sets too. Double-elim
 * placements run 1, 2, 3, 4, 5, 7, 9…, so top 6 is winners semis and losers
 * quarters on; losers top 8 (7th) is still Flex.
 */

const DEFAULTS = Object.freeze({
  topN: 6,            // sets whose loser places this or better are "top N"; 0 = never
  topLabel: "Bo5",
  defaultLabel: "Flex",
});
/** Doubles runs Bo3 and goes to Bo5 only for grand finals (and the reset). */
const DOUBLES_DEFAULTS = Object.freeze({ topN: 2, topLabel: "Bo5", defaultLabel: "Bo3" });

/**
 * The rule is the operator's to change (the dock's Best-of rules), one for
 * singles and one for doubles: where the switch is moves with the bracket, and
 * the two run different formats. config.SET_TEXT gives the starting values
 * (a flat { topN, topLabel, defaultLabel } is the singles rule); what the dock
 * saved wins after that. `autoReport`: a Slippi game that wins the set by its
 * format reports it (lib/server/auto-report.js).
 */
const FORMATS = Object.freeze(["Flex", "Bo3", "Bo5"]);
/** Where the switch can sit: lPlacement ≤ N (double-elim placements run 1, 2, 3, 4, 5, 7, 9, 13, 17…). 0 = never; 2 = grand finals. */
const SWITCH_POINTS = Object.freeze([0, 2, 3, 4, 6, 8, 12, 16]);
const KINDS = Object.freeze(["singles", "doubles"]);
const RULE_KEYS = ["topN", "topLabel", "defaultLabel"];

/** One kind's rule → a valid one (unknown values fall back to that kind's defaults). */
function normalizeRule(r = {}, d) {
  return {
    topN: SWITCH_POINTS.includes(Number(r.topN)) ? Number(r.topN) : d.topN,
    topLabel: FORMATS.includes(r.topLabel) ? r.topLabel : d.topLabel,
    defaultLabel: FORMATS.includes(r.defaultLabel) ? r.defaultLabel : d.defaultLabel,
  };
}

/** A rules object from before the split was one flat rule: it was the singles rule. */
function grouped(r) {
  if (!r || typeof r !== "object") return {};
  if (r.singles || !RULE_KEYS.some((k) => r[k] !== undefined)) return r;
  return { ...r, singles: Object.fromEntries(RULE_KEYS.map((k) => [k, r[k]])) };
}

/** Any rules object → a valid { singles, doubles, autoReport }. */
function normalizeSetRules(r = {}) {
  const g = grouped(r);
  return {
    singles: normalizeRule(g.singles, DEFAULTS),
    doubles: normalizeRule(g.doubles, DOUBLES_DEFAULTS),
    autoReport: g.autoReport === true,
  };
}

/** `given` (a partial change, or a save) laid over `current`, kind by kind. */
function mergeSetRules(current, given) {
  const g = grouped(given);
  const defined = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined));
  return normalizeSetRules({
    singles: { ...current.singles, ...defined(g.singles) },
    doubles: { ...current.doubles, ...defined(g.doubles) },
    autoReport: typeof g.autoReport === "boolean" ? g.autoReport : current.autoReport,
  });
}

/** A rules change from the dock, { singles?, doubles?, autoReport? }: the error for the first bad field, or null. */
function setRulesError(body) {
  if (!body || typeof body !== "object") return "a rules object is required";
  if (body.autoReport !== undefined && typeof body.autoReport !== "boolean") return "autoReport must be true or false";
  for (const kind of KINDS) {
    const r = body[kind];
    if (r === undefined) continue;
    if (!r || typeof r !== "object") return `${kind} must be a rule object`;
    if (r.topN !== undefined && !SWITCH_POINTS.includes(Number(r.topN))) return `${kind}.topN must be one of ${SWITCH_POINTS.join(", ")}`;
    for (const k of ["topLabel", "defaultLabel"]) {
      if (r[k] !== undefined && !FORMATS.includes(r[k])) return `${kind}.${k} must be one of ${FORMATS.join(", ")}`;
    }
  }
  return null;
}

const games = (score) => [Number(score?.[0]) || 0, Number(score?.[1]) || 0];

/**
 * How many games win a set with this best-of label, as it stands at `score`.
 *   BoN   ceil(N/2): 2 in a Bo3, 3 in a Bo5.
 *   Flex  2 while one side has none (the Bo3 swept), else 3 (it reached 1–1
 *         and became a Bo5).
 * Anything else (None, a hand-typed label) has no rule: null.
 * @param {string} label
 * @param {[number, number]} score
 */
function firstTo(label, score) {
  const l = String(label ?? "").trim();
  if (/^flex$/i.test(l)) return Math.min(...games(score)) === 0 ? 2 : 3;
  const m = /^bo\s*(\d+)$/i.exec(l);
  return m ? Math.ceil(Number(m[1]) / 2) : null;
}

/** Whether a set with this best-of label has been won at `score`; with no rule, never. */
function setIsWon(label, score) {
  const wins = firstTo(label, score);
  return wins != null && Math.max(...games(score)) >= wins;
}

/** The override that shows no best-of at all: the overlays hide the label. */
const NO_BEST_OF = "None";

/**
 * @param {{ lPlacement?: number|null }} set
 * @param {{ topN?: number, topLabel?: string, defaultLabel?: string, override?: string|null }} [opts]
 * @returns {string} "" for the NO_BEST_OF override
 */
function bestOfLabel(set, opts = {}) {
  if (opts.override === NO_BEST_OF) return "";
  if (opts.override) return opts.override;
  const o = { ...DEFAULTS, ...stripUndefined(opts) };
  const lp = set?.lPlacement;
  return lp != null && o.topN > 0 && lp <= o.topN ? o.topLabel : o.defaultLabel;
}

/**
 * Which sides carry [L]. In grand finals, the player who came up through
 * losers; in the reset both players have a loss, so both.
 *
 * @param {{ isGrandFinal?: boolean, isReset?: boolean, sides?: Array<{ fromLosers?: boolean }> }} set
 * @param {Array<boolean|null>} [override] — per side; null/undefined = no override
 * @returns {[boolean, boolean]}
 */
function losersMarks(set, override = []) {
  let marks = [false, false];
  if (set?.isReset) marks = [true, true];
  else if (set?.isGrandFinal) marks = [0, 1].map((i) => !!set.sides?.[i]?.fromLosers);
  return marks.map((m, i) => (override[i] == null ? m : !!override[i]));
}

function stripUndefined(o) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
}

module.exports = { bestOfLabel, losersMarks, firstTo, setIsWon, normalizeSetRules, mergeSetRules, setRulesError, DEFAULTS, NO_BEST_OF };
