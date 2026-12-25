/**
 * auto-report.js — reports the set to start.gg by itself once a Slippi game
 * wins it by its best-of (set-text.js setIsWon), with the dock's
 * Auto-report on.
 *
 * A short countdown first, in the dock with Cancel and Report now: a game
 * scored to the wrong side (ports the wrong way round) would otherwise reach
 * the live bracket before anyone saw it. Only a game read from a replay starts
 * it; after a ± the operator presses Report. Anything that changes the result
 * during the countdown — a game taken off, another set loaded, a best-of
 * picked that this score doesn't win, Auto-report turned off — calls it off,
 * and a set is auto-reported once: games played on it after that (a friendly
 * before the next set is loaded) report nothing, until it's loaded again.
 *
 * The report itself is create-setup.js's report() (lib/setups/), the Scoreboard's own, so mains
 * are learned and the set's replays go to LuckyStats exactly as by hand.
 *
 * Hands-off sets (lib/hands-off/) turn all of this on for every set while
 * they're on, and with nobody watching the countdown it's stricter: each game
 * has to be a Slippi game, nothing may be in doubt (`handsOff.holds`), and
 * start.gg is asked first — a result it already has is never reported over.
 *
 * The same switch starts the set: the first Slippi game recorded on a set
 * start.gg still has waiting (created or called) marks it in progress, as the
 * Scoreboard's Start does. A recorded game is never a handwarmer (those record
 * nothing), and by then the set has long been put on our stream (bracket-ops
 * marks each set loaded). No countdown: Start only moves a waiting set on.
 */

const { setIsWon } = require("../scoreboard/set-text");
const { evaluateReportability } = require("./report-set");
const { evaluateStartability, CHECKING } = require("./start-set");

const COUNTDOWN_MS = 5000;
const COMPLETED = 3;

/**
 * @param {{ store, startgg, reportCurrentSet: () => Promise<object>, startCurrentSet: () => Promise<object>,
 *   emit: Function, countdownMs?: number, handsOff?: object }} deps
 */
function createAutoReport({ store, startgg, reportCurrentSet, startCurrentSet, emit, countdownMs = COUNTDOWN_MS, handsOff = null }) {
  let pending = null;            // { key, setId, winner, score, at, timer }
  let last = null;               // { ok, text, at }: the last outcome, for the dock's toast
  let calledOff = null;          // the result (keyOf) the operator pressed Cancel on; hands-off sets keep theirs through a restart
  const isOff = (sb) => [calledOff, handsOff?.calledOff?.()].includes(keyOf(sb));
  const sending = new Set();     // the sets whose report is on its way to start.gg
  const startTried = new Set();  // set ids a game has tried to start: once a set
  const alone = () => !!handsOff?.isOn();
  const on = () => store.setRules().autoReport || alone();

  const scoreOf = (sb) => sb.sides.map((s) => s.score);
  // The result, by who won each game: Switch Sides moves the sides, not this.
  const keyOf = (sb) => `${sb.setId}|${sb.games.map((g) => sb.sides[g.winnerSide]?.entrantId ?? "").join(",")}`;
  const wonNow = (sb) => !sb.crew && !!sb.setId && setIsWon(sb.bestOfLabel, scoreOf(sb));

  function publish() {
    emit("auto_report", {
      pending: pending && { setId: pending.setId, winner: pending.winner, score: pending.score, ms: Math.max(0, pending.at - Date.now()) },
      last,
    });
  }

  // Run from a timer or a store listener, where a rejection would end the app.
  const failed = (what) => (err) => console.error(`[auto-report] The automatic ${what} failed: ${err?.stack ?? err}`);

  function outcome(ok, text) {
    last = { ok, text, at: Date.now() };
    console.log(`[auto-report] ${text}`);
  }

  function arm(sb) {
    if (!on() || !wonNow(sb) || sb.reported) return;
    const key = keyOf(sb);
    if (pending?.key === key) return;
    const hold = alone() ? handsOff.holds(sb) : null;
    if (hold) {
      outcome(false, `Not reported by itself: ${hold}`);
      return publish();
    }
    const [a, b] = scoreOf(sb);
    const w = sb.sides[a > b ? 0 : 1];
    const winner = w.teamName || w.players.map((p) => p.tag).filter(Boolean).join(" / ") || "the winner";
    const score = `${Math.max(a, b)}–${Math.min(a, b)}`;
    const { canReport, reason } = evaluateReportability({ startgg, store }, sb.setId);
    if (!canReport) {
      outcome(false, `${winner} won ${score} (${sb.bestOfLabel}) — not reported: ${reason}`);
      return publish();
    }
    clearTimeout(pending?.timer);
    const timer = setTimeout(() => fire().catch(failed("report")), countdownMs);
    pending = { key, setId: sb.setId, winner, score, at: Date.now() + countdownMs, timer };
    console.log(`[auto-report] ${winner} wins ${score} (${sb.bestOfLabel}) — reporting to start.gg in ${countdownMs / 1000}s (Cancel in the dock)`);
    publish();
  }

  async function start(sb) {
    const setId = String(sb.setId);
    if (!on() || sb.crew || !sb.setId || startTried.has(setId)) return;
    const { canStart, reason } = evaluateStartability({ startgg, store }, sb.setId);
    // Loaded moments before its first game ended: start.gg hasn't answered
    // yet (its lookup times out in 10s, so this ends).
    if (reason === CHECKING) {
      setTimeout(() => {
        const now = store.scoreboard();
        if (String(now.setId) === setId) start(now).catch(failed("start"));
      }, 2000).unref?.();
      return;
    }
    startTried.add(setId);
    if (!canStart) return console.log(`[auto-report] set not started after its first game: ${reason}`);
    const r = await startCurrentSet();
    console.log(r.ok ? "[auto-report] set started on start.gg after its first game" : `[auto-report] couldn't start the set: ${r.error}`);
  }

  async function fire() {
    const p = pending;
    if (!p) return { ok: false, error: "Nothing is counting down" };
    clearTimeout(p.timer);
    pending = null;
    publish();
    return whileSending(p.setId, () => send(p));
  }

  async function whileSending(setId, fn) {
    sending.add(String(setId));
    try { return await fn(); } finally { sending.delete(String(setId)); }
  }

  async function send(p) {
    if (alone()) {
      const res = await startgg.getSetResult(p.setId);
      const sb = store.scoreboard();
      if (keyOf(sb) !== p.key || sb.reported) return { ok: false, error: "The scoreboard changed" };
      if (res.ok && res.state === COMPLETED) {
        outcome(true, `start.gg already has a result for ${p.winner}'s set, so nothing was reported`);
        handsOff.onElsewhere(p.setId);
        publish();
        return { ok: true, elsewhere: true };
      }
      if (!res.ok) return missed(p, res.error);
    }
    const r = await reportCurrentSet();
    if (!r.ok) return missed(p, r.error);
    outcome(true, `Reported: ${r.winnerName} ${r.score}`);
    publish();
    return r;
  }

  function missed(p, error) {
    outcome(false, `Auto-report failed: ${error} — ${alone() ? "trying again in a minute" : "press Report on the scoreboard"}`);
    if (alone()) handsOff.onFailed(p.setId, error);
    publish();
    return { ok: false, error };
  }

  /** Calls the countdown off. Returns whether one was running. */
  function cancel(why) {
    if (!pending) return false;
    clearTimeout(pending.timer);
    console.log(`[auto-report] ${pending.winner} ${pending.score} not reported: ${why}`);
    pending = null;
    publish();
    return true;
  }

  // Loading a set is a fresh go at it (a TO's reset replayed, say): it can be started again,
  // and reported (the store's `reported` starts over with it).
  store.on("set-loaded", ({ setId }) => startTried.delete(String(setId)));

  store.on("change", ({ keys, recorded }) => {
    if (!keys.includes("scoreboard")) return; // a rules change touches the scoreboard too
    const sb = store.scoreboard();
    if (pending && (keyOf(sb) !== pending.key || !wonNow(sb))) {
      // start.gg renumbered it (event-service.js): the same games, so it counts down again under its new id.
      const renumbered = sb.setId && sb.setId !== pending.setId && wonNow(sb) && keyOf({ ...sb, setId: pending.setId }) === pending.key;
      cancel(renumbered ? "its set has a new number" : "the result changed");
      if (renumbered) arm(sb);
    }
    else if (pending && !on()) cancel("Auto-report turned off");
    if (recorded) {
      start(sb).catch(failed("start"));
      arm(sb);
    }
  });

  return {
    /** Whether sets are started, scored and reported by themselves here: the switch, or hands-off sets. */
    isOn: on,
    /** Something the operator has to put right on start.gg, said where Auto-report's outcomes are. */
    note(text) {
      outcome(false, text);
      publish();
    },
    /** Called off by the operator (the dock's Cancel): this result isn't reported by itself any more. */
    cancel(why) {
      const key = pending?.key;
      const was = cancel(why);
      if (was) {
        calledOff = key;
        handsOff?.callOff?.(key);
      }
      return was;
    },
    /** The set on the scoreboard was named after some of its games were played: they count like any others. */
    consider() {
      const sb = store.scoreboard();
      if (!sb.games.length) return;
      start(sb).catch(failed("start"));
      arm(sb);
    },
    /** Whether the set on the scoreboard is won, and would be reported by itself with nobody here. */
    willReport: (sb) => alone() && wonNow(sb) && !sb.isPreview && !sb.reported && !isOff(sb) && !handsOff.holds(sb),
    /** Whether this set's report is on its way, though the next set may be on the scoreboard by now. */
    sending: (setId) => sending.has(String(setId)),
    /** A report that failed, sent again. */
    retry() {
      const sb = store.scoreboard();
      if (!pending && alone() && wonNow(sb) && !sb.reported && !isOff(sb) && !handsOff.holds(sb)) arm(sb);
    },
    /** Report now, without waiting out the countdown. */
    now: fire,
    /** The Scoreboard's Report, pressed by hand: it replaces any countdown, and the set is done. */
    byHand() {
      cancel("reported by hand");
      return whileSending(store.scoreboard().setId, reportCurrentSet);
    },
  };
}

module.exports = { createAutoReport, COUNTDOWN_MS };
