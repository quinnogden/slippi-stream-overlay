/**
 * start.gg result reporting.
 *
 * By hand (the dock confirms first), or by auto-report.js after its countdown.
 *
 * Everything comes from the scoreboard store. Each side carries its start.gg
 * entrant id and moves with Switch Sides, and the per-game list is the score,
 * so the old hazards — TSH's swapped columns inverting the entrant slot, a
 * per-game log disagreeing with the scoreboard — no longer have anywhere to
 * live. There is no entrant lookup and no swap read before a report.
 */

const { startggSetGate } = require("./set-gate");

/**
 * Determine whether the current set can be reported, and why not if it can't.
 * Shared with the control-status loop, which surfaces `reason` in the dock.
 *
 * @param {object} deps — { startgg, store }
 * @param {string|number|null} setId
 */
function evaluateReportability({ startgg, store }, setId) {
  const reason = startggSetGate(startgg, setId) ?? store.reportable().reason ?? null;
  return { canReport: reason === null, reason };
}

/**
 * The store's game list as start.gg BracketSetGameDataInput[]. Winners only —
 * no stages or characters (decision #13).
 * @param {{ sides: Array<{ entrantId: string }>, games: Array<{ winnerSide: 0|1 }> }} r — store.reportable()
 */
function gameDataOf(r) {
  if (!r.games.length || r.sides.some((s) => !s.entrantId)) return undefined;
  return r.games.map((g, i) => ({ gameNum: i + 1, winnerId: r.sides[g.winnerSide].entrantId }));
}

function createReportSet(ctx, refreshControlStatus) {
  const { store, startgg } = ctx;

  /**
   * Report the loaded set to start.gg with the scoreboard's result.
   * @param {ScoreboardStore} [own] — a set that isn't on the scoreboard, in a store of its own (lib/hands-off/)
   * @returns {Promise<{ ok: boolean, winnerName?: string, score?: string, error?: string }>}
   */
  async function reportCurrentSet(own = store) {
    const { setId } = own.scoreboard();
    const { canReport, reason } = evaluateReportability({ startgg, store: own }, setId);
    if (!canReport) return { ok: false, error: reason };

    const r = own.reportable();
    const result = await startgg.reportSet(r.setId, r.winnerEntrantId, gameDataOf(r));
    if (!result.ok) return result;

    // Refresh so the panel reflects the reported state on its next tick.
    refreshControlStatus();
    const w = r.sides[r.winnerSide];
    const winnerName = w.teamName || w.players.map((p) => p.tag).filter(Boolean).join(" / ");
    // setId / winnerId / scores: what the bracket shows until start.gg's lists catch up, and
    // sets: start.gg's own answer — the set and the ones it changed (event-service afterAction).
    const scores = Object.fromEntries(r.sides.map((s) => [String(s.entrantId), s.score]));
    own.markReported(r.setId, scores);
    return { ok: true, winnerName, score: r.sides.map((s) => s.score).sort((a, b) => b - a).join("-"),
             setId: String(r.setId), winnerId: String(r.winnerEntrantId), scores, sets: result.sets ?? [] };
  }

  return { reportCurrentSet };
}

module.exports = { createReportSet, evaluateReportability, gameDataOf };
