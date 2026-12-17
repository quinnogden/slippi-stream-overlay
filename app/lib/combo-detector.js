/**
 * combo-detector.js — live highlight detection over a game's conversions.
 *
 * Pure logic: no I/O, no timers, no socket. It is handed a SlippiGame that is
 * still being written and answers "which conversions just finished and are worth
 * clipping". Rate limiting, delays and the OBS call all live in clip-recorder.js, so
 * this module has no notion of wall-clock time and stays trivially testable
 * against a saved .slp.
 *
 * What's worth clipping is one of two rule sets (lib/combo-score.js), the
 * Clips tab's `clipRule`: the combo score, one number per finished kill judged
 * against the bar of the operator's grade (Solid … Hype), or the old limits
 * (min moves, min damage, kill, window, max length). Both judge the combo after
 * the same clauses (chain grabs, jab strings, multishines, pauses, edgeguards).
 * app/scripts/clip-score.js ranks a replay folder with the same `scoreInGame()`,
 * so a folder's ranking and the live clipper can't disagree.
 *
 * How slippi-js models a conversion (verified against @slippi/slippi-js 6.5, unchanged in 9.1):
 *
 *   - A conversion object is pushed into stats.conversions the frame it STARTS,
 *     with `endFrame: null`, and is then MUTATED IN PLACE as it develops. So a
 *     conversion appearing in the array means nothing on its own — only
 *     `endFrame != null` means it's finished and safe to judge. A kill's
 *     endFrame is the victim's first dead frame, so the death is in the file.
 *   - `conversion.playerIndex` is the player who GOT HIT, not the one doing the
 *     hitting. The attacker is `lastHitBy`. Getting this backwards would name
 *     the victim in the clip toast.
 *   - Conversions are computed for SINGLES ONLY
 *     (getSinglesPlayerPermutationsFromSettings bails unless players.length === 2),
 *     so stats.conversions is permanently empty in doubles, which has 4.
 *     Nothing here can change that — it's upstream.
 */

const { scoreInGame, limitsInGame, GRADES, DEFAULT_BAR } = require("./combo-score");
const { LEDGE_X } = require("./set-stats/fun-stats");

const FRAMES_PER_SECOND = 60;

/** The score a grade needs; an unknown name falls back to the default grade's. */
function barOf(grade) {
  return GRADES.find((g) => g.name === grade)?.bar ?? DEFAULT_BAR;
}

class ComboDetector {
  /**
   * @param {() => object} getSettings — returns the live clipper settings.
   *   Read fresh on every scan so the dock can retune mid-game.
   */
  constructor(getSettings) {
    this._getSettings = getSettings;
    this._seen = new Set();
  }

  /** Master toggle — game-source.js skips the scan entirely when false. */
  isEnabled() {
    return Boolean(this._getSettings()?.enabled);
  }

  /** Called when a new .slp file is picked up. Conversion keys are per-game. */
  reset() {
    this._seen.clear();
  }

  /**
   * Find conversions that finished since the last scan and clear the bar.
   *
   * Safe to call on every poll tick: a conversion is only ever considered once
   * (keyed victim:startFrame) and an unfinished one is left unmarked so it gets
   * judged properly on a later tick.
   *
   * @param {import("@slippi/slippi-js").SlippiGame} game
   * @returns {Array<{playerIndex: number|null, victimIndex: number, startFrame: number,
   *                  endFrame: number, moveCount: number, damage: number,
   *                  didKill: boolean, durationSec: number, score: number,
   *                  grade: string|null, terms: object}>}
   */
  scan(game) {
    const s = this._getSettings();
    if (!s?.enabled) return [];

    const conversions = game?.getStats()?.conversions;
    if (!Array.isArray(conversions) || conversions.length === 0) return [];

    const hits = [];
    for (const c of conversions) {
      // Still in progress — no key recorded, so it gets another look next tick.
      if (c?.endFrame == null) continue;

      const key = `${c.playerIndex}:${c.startFrame}`;
      if (this._seen.has(key)) continue;
      this._seen.add(key);

      // Only kills score (and the limits need one unless told otherwise);
      // skipping the rest keeps a tick cheap.
      const limits = s.clipRule === "limits";
      if (c.didKill !== true && !(limits && !s.requireKill)) continue;
      const highlight = limits ? this._limits(game, c, s) : this._evaluate(game, c, s);
      if (highlight) hits.push(highlight);
    }
    return hits;
  }

  /** Score one finished kill against the grade's bar. */
  _evaluate(game, c, s) {
    const r = scoreInGame(game, c, LEDGE_X);
    if (r.why || r.score < barOf(s.clipGrade)) return null;

    const start = r.comboStart ?? c.startFrame;
    const moveCount = r.counted;
    return {
      // The attacker. `lastHitBy` is set when the conversion starts; the last
      // move's owner is the fallback for the odd trade case where it's null.
      playerIndex: c.lastHitBy ?? c.moves?.[c.moves.length - 1]?.playerIndex ?? null,
      victimIndex: c.playerIndex,
      startFrame: start,
      endFrame: c.endFrame,
      // The combo's figures, not the whole conversion's: the panel and the
      // toast describe what's in the clip.
      moveCount,
      damage: r.comboDamage,
      didKill: true,
      durationSec: Math.round(((c.endFrame - start) / FRAMES_PER_SECOND) * 10) / 10,
      score: r.score,
      grade: r.grade,
      // The operator's only feedback while judging the grade: why it scored that.
      terms: { H: r.H, D: r.D, K: r.K, E: r.E, hits: r.hits, edgeguard: r.edgeguard },
    };
  }

  /** Judge one finished conversion against the old limits. */
  _limits(game, c, s) {
    const r = limitsInGame(game, c, s, LEDGE_X);
    if (!r.ok) return null;
    const start = r.comboStart ?? c.startFrame;
    return {
      playerIndex: c.lastHitBy ?? c.moves?.[c.moves.length - 1]?.playerIndex ?? null,
      victimIndex: c.playerIndex,
      startFrame: start,
      endFrame: c.endFrame,
      moveCount: r.hits,
      damage: r.damage,
      didKill: c.didKill === true,
      durationSec: r.durationSec,
      score: null,
      grade: null,
      rule: "limits",
      terms: { hits: r.hits, edgeguard: r.edgeguard },
    };
  }
}

module.exports = { ComboDetector, barOf };
