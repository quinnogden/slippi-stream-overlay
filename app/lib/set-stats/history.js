/**
 * history.js — what the two players brought into this set, as the stats
 * popup's callouts and summary sentences. Pure.
 *
 *   historyOf(scoreboard, pair, lucky)  → { rivalry, plus } for set-view.js's ctx
 *   historyCallouts(ctx, "game" | "set") → callouts, accolades.js's shape
 *   historyStories(ctx, "game" | "set")  → stories.js's story objects
 *
 * The rivalry is start.gg's head-to-head (lib/stats), the same record the
 * side panel shows, **without the set on the scoreboard**: once it's reported
 * start.gg counts it, and a streak "extended to 7" would then read 8.
 *
 * The ratings are luckystats.gg's advanced ratings (normalize.js plusOf: 100
 * the average player). Nobody watching knows what "OPK+ 165" means, so
 * they're only ever told as a sentence in plain words — "gets 65% more kills
 * out of each opening than the average player" — and every one names
 * LuckyStats.gg, which its data was given on condition of. That's also why
 * they're stories and not callouts: a callout's card has no room for both.
 */

const { pick, rotate, segments, fill } = require("./accolades");
const { setIsWon } = require("../scoreboard/set-text");
const { rivalry } = require("../stats/normalize");

const DAY = 86400;

/**
 * The set's history, oriented to the scoreboard's columns: each side's own
 * numbers at its index. Either part is null when it isn't this pair's.
 *
 * @param {object} sb — store.scoreboard()
 * @param {{ players: string[], sets: object[] }|null} pair — lib/stats pairHistory()
 * @param {object|null} lucky — the stats snapshot's `lucky`
 */
function historyOf(sb, pair, lucky) {
  const pids = sb.sides.map((s) => String(s.players[0]?.playerId ?? ""));
  if (!pids[0] || !pids[1] || pids[0] === pids[1]) return { rivalry: null, plus: [null, null] };
  const ours = (list) => Array.isArray(list) && pids.every((p) => list.map(String).includes(p));

  let r = null;
  if (pair && ours(pair.players)) {
    const before = rivalry(pair.sets.filter((s) => String(s.id) !== String(sb.setId)), pids[0], pids[1]);
    r = {
      wins: pids.map((p) => before.wins[p]),
      total: before.total,
      streak: before.streak ? { side: pids.indexOf(before.streak.player), n: before.streak.n } : null,
      longest: pids.map((p) => before.longest[p]),
      events: before.events,
      lastAt: before.lastAt,
    };
  }
  const plus = lucky?.state === "done" && ours(lucky.players)
    ? pids.map((p) => lucky.ratings?.[p]?.plus ?? null)
    : [null, null];
  return { rivalry: r, plus };
}

// ── The rivalry, as callouts ──────────────────────────────────────────────────
// Each: tag ≤ 20, short ≤ 34, long ≤ 140 (tests/set-stats.test.js). {who} the
// player it's for, {opp} the other, {n} its number.

const RIVAL = {
  run: { w: 8,
    tag: ["Owns the Matchup", "On a Run", "Streak Lives On", "Rivalry on Lock"],
    short: ["{n} straight sets over {opp}", "{n} sets in a row over {opp}"],
    long: ["{who} has now beaten {opp} {n} sets in a row.",
      "That's {n} straight sets for {who} over {opp}, and counting.",
      "{who}'s run over {opp} goes on: {n} sets in a row."] },
  best: { w: 9,
    tag: ["Rivalry Record", "Longest Run Yet", "New Rivalry High"],
    short: ["{n} straight: the rivalry's best", "Longest run in the rivalry: {n}"],
    long: ["{n} straight sets over {opp}: the longest run either of them has had in this rivalry.",
      "{who} makes it {n} in a row over {opp}, a new high for this rivalry."] },
  snap: { w: 9,
    tag: ["Streak Snapped", "Streak Breaker", "Not This Time"],
    short: ["Ended {opp}'s {n}-set run", "Snapped a {n}-set streak"],
    long: ["{who} snapped {opp}'s run of {n} straight sets.",
      "{opp} had won the last {n} sets between them. Not this one: {who} takes it.",
      "{n} sets in a row for {opp}, until now. {who} breaks the streak."] },
  first: { w: 10,
    tag: ["First Win", "Breakthrough", "Finally!"],
    short: ["First ever win over {opp}", "First win in {n} tries"],
    long: ["{who} beats {opp} for the first time, at the {nth} try.",
      "After {o} losses to {opp}, {who} finally gets one: a first ever set win."] },
  lead: { w: 7,
    tag: ["Series Lead", "Takes the Lead", "Ahead All-Time"],
    short: ["Now leads the series {n}", "Ahead of {opp} all-time: {n}"],
    long: ["{who} now leads {opp} {n} all-time.",
      "With this set {who} goes ahead in the head-to-head with {opp}: {n}."] },
  even: { w: 5,
    tag: ["All Square", "Series Level", "Back to Even"],
    short: ["Series level at {n}", "Evens it with {opp} at {n}"],
    long: ["{who} pulls level with {opp} in the head-to-head: {n} all-time.",
      "All square: {who} and {opp} are now {n} in sets."] },
  brink: { w: 8,
    tag: ["Streak on the Line", "One Game Away", "Run in Danger"],
    short: ["A game from ending the run", "One win ends a {n}-set run"],
    long: ["One more game and {who} ends {opp}'s run of {n} straight sets.",
      "{opp} has won the last {n} sets between them; {who} is a game from stopping it."] },
};

/** "1st", "2nd", "11th". */
function ordinal(n) {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th";
  return `${n}${s}`;
}

function historyCallouts(ctx, mode) {
  const r = ctx.history?.rivalry;
  if (!r || !r.total) return [];
  const { names, score, seed } = ctx;
  const step = mode === "set" ? 0 : ctx.last?.n ?? 0;
  const salt = mode === "set" ? ":set" : "";
  const out = [];
  const add = (id, side, n, vars = {}, bonus = 0) => {
    const W = RIVAL[id];
    const key = `riv-${id}:${side}${salt}`;
    const v = { who: names[side], opp: names[1 - side], n, ...vars };
    const tags = rotate(W.tag, seed, `${key}:t`, step);
    out.push({
      id: `riv-${id}-${side}`, kind: "accolade", family: "rivalry",
      tag: tags[0], tagAlts: tags.slice(1), big: String(n), unit: "",
      text: fill(pick(W.short, seed, `${key}:s`, step), v),
      long: segments(pick(W.long, seed, `${key}:l`, step), v),
      note: null, who: names[side], side, score: W.w + bonus,
    });
  };

  if (ctx.over) {
    const w = score[0] > score[1] ? 0 : 1;
    const l = 1 - w;
    const s = r.streak;
    if (r.wins[w] === 0 && r.total >= 2) add("first", w, r.total + 1, { nth: ordinal(r.total + 1), o: r.total });
    if (s?.side === l && s.n >= 3) add("snap", w, s.n, {}, Math.min(2, (s.n - 3) / 3));
    if (s?.side === w && s.n + 1 >= 3) {
      if (s.n + 1 > Math.max(...r.longest)) add("best", w, s.n + 1);
      else add("run", w, s.n + 1, {}, Math.min(2, (s.n - 2) / 3));
    }
    if (r.total >= 4) {
      const [a, b] = [r.wins[w] + 1, r.wins[l]];
      if (a === b + 1 && r.wins[w] <= r.wins[l]) add("lead", w, `${a}–${b}`);
      else if (a === b) add("even", w, `${a}–${b}`);
    }
  } else if (r.streak?.n >= 3) {
    // The player behind in the rivalry is a game from winning this set.
    const s = 1 - r.streak.side;
    const next = score.slice();
    next[s]++;
    if (setIsWon(ctx.format, next)) add("brink", s, r.streak.n);
  }
  return out;
}

// ── Summary sentences ─────────────────────────────────────────────────────────

const story = (id, score, tpls, vars) => ({ id, score, tpls, vars });

/** A whole number of months, or years past two, since `at` (seconds). */
function since(at, now) {
  const days = (now - at) / DAY;
  if (days >= 730) return `${Math.floor(days / 365)} years`;
  const m = Math.max(1, Math.round(days / 30.4));
  return `${m} ${m === 1 ? "month" : "months"}`;
}

/**
 * The ratings in plain words. Each takes the percentage above average ({*p})
 * and the player's name ({X}), and reads on its own.
 */
const SKILL = {
  neu: { noun: "the stronger neutral",
    beat: "{Y} won more of the neutral than {X}, whom LuckyStats.gg has winning it {*p}% more often than the average player.",
    kept: ["No surprise {X} won more of the neutral: LuckyStats.gg has {X} winning it {*p}% more often than the average player.",
      "{X} won the neutral game, as LuckyStats.gg would expect: {X} wins it {*p}% more often than the average player."] },
  opk: { noun: "the deadlier punish",
    beat: "{Y} needed fewer openings per kill than {X}, who LuckyStats.gg says gets {*p}% more out of an opening than the average player.",
    kept: ["No surprise {X} needed fewer openings per kill: LuckyStats.gg has {X} getting {*p}% more kills per opening than the average player.",
      "{X} made every opening count, as usual: LuckyStats.gg says {X} gets {*p}% more kills per opening than the average player."] },
  def: { noun: "the sturdier defence",
    beat: "{Y} needed fewer openings per stock than {X} did, against a player LuckyStats.gg rates {*p}% harder to kill than average.",
    kept: ["{X} was the harder to kill, as LuckyStats.gg would expect: it rates {X} {*p}% harder to kill than the average player.",
      "{X} was hard to kill, as usual: LuckyStats.gg says it takes {*p}% more openings than against the average player."] },
};
/** A rating worth telling: this far above average, in points. */
const STANDOUT = 115;

/** A side's best rating of the three, if it stands out: { k, p }. */
function standout(plus) {
  if (!plus) return null;
  const k = ["neu", "opk", "def"].sort((a, b) => plus[b] - plus[a])[0];
  return plus[k] >= STANDOUT ? { k, p: plus[k] - 100 } : null;
}

/** Who led a rating's stat in this reading: 0, 1 or null. "def" is the other side's openings per kill. */
function ledBy(ctx, k, mode) {
  const at = mode === "set" ? "s" : "g";
  if (k === "neu") return ctx.rows.neutral?.lead?.[at] ?? null;
  const opk = ctx.rows.opk?.lead?.[at];
  if (opk == null) return null;
  return k === "opk" ? opk : 1 - opk;
}

function historyStories(ctx, mode) {
  const { names, score, history } = ctx;
  const out = [];
  const r = history?.rivalry;
  const now = ctx.now ?? Date.now() / 1000;

  // The rivalry: how long since they last played (told once, after game 1), and the record now.
  if (r && r.total && r.lastAt && mode === "game" && ctx.games.length === 1 && now - r.lastAt >= 365 * DAY) {
    out.push(story("rival-gap", 6, [
      "{A} and {B} hadn't played a set in {*t}.",
      "First set between {A} and {B} in {*t}.",
    ], { A: names[0], B: names[1], t: since(r.lastAt, now) }));
  }
  if (r && r.total && ctx.over) {
    const w = score[0] > score[1] ? 0 : 1;
    const [a, b] = [r.wins[w] + 1, r.wins[1 - w]];
    const vars = { W: names[w], L: names[1 - w], rec: a >= b ? `${a}–${b}` : `${b}–${a}`, ev: r.events + 1 };
    out.push(story("rival-record", 4, a > b
      ? ["That makes it {*rec} to {W} in all their sets.", "{W} leads the head-to-head {*rec} after this one."]
      : a === b ? ["The head-to-head is level at {*rec}."]
        : ["{L} still leads the head-to-head {*rec}.", "Even so, {L} leads their sets {*rec} all-time."], vars));
  }

  // The ratings: told against what happened in this game or set.
  const plus = history?.plus ?? [null, null];
  const best = plus.map(standout);
  for (const s of [0, 1]) {
    const b = best[s];
    if (!b) continue;
    const led = ledBy(ctx, b.k, mode);
    if (led == null) continue;
    const vars = { X: names[s], Y: names[1 - s], p: b.p };
    if (led === s) out.push(story(`plus-kept-${s}`, 5, SKILL[b.k].kept, vars));
    else out.push(story(`plus-beat-${s}`, 6, [SKILL[b.k].beat], vars));
  }
  // Two different strengths, each the better at their own: told once, on the set.
  const [b0, b1] = best;
  if (mode === "set" && b0 && b1 && b0.k !== b1.k && plus[0][b0.k] > plus[1][b0.k] && plus[1][b1.k] > plus[0][b1.k]) {
    out.push(story("plus-styles", 4, [
      "On LuckyStats.gg's ratings, {A} has {a} and {B} {b}.",
    ], { A: names[0], B: names[1], a: SKILL[b0.k].noun, b: SKILL[b1.k].noun }));
  }
  // The set won by the player LuckyStats.gg rates well behind, stock for stock.
  if (ctx.over && plus[0] && plus[1]) {
    const w = score[0] > score[1] ? 0 : 1;
    const ratio = plus[1 - w].ovr / plus[w].ovr;
    if (ratio >= 1.3) {
      out.push(story("plus-upset", 7, [
        "{W} beat {L} anyway: LuckyStats.gg has {L} taking {*r}× as many stocks per stock lost as the average player.",
      ], { W: names[w], L: names[1 - w], r: (plus[1 - w].ovr / 100).toFixed(1) }));
    }
  }
  return out;
}

/** Every wording, for the tests' length budgets. */
function allHistoryWordings() {
  const rival = Object.entries(RIVAL).map(([id, W]) => ({ id, tags: W.tag, short: W.short, long: W.long }));
  const skill = Object.entries(SKILL).map(([id, S]) => ({ id, long: [S.beat, ...S.kept] }));
  return { rival, skill };
}

module.exports = { historyOf, historyCallouts, historyStories, allHistoryWordings, STANDOUT };
