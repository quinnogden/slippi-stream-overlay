/**
 * Combo clipper glue: highlight → the clip feed (Source Record's buffer in
 * OBS) → the clip library → panel + overlay. Saving by hand (the hotkey, the
 * Clips tab's Save clip) goes the same way, with no combo.
 *
 * combo-detector.js decides whether a combo qualifies; everything time-based
 * lives here so the detector stays pure and testable against a saved .slp.
 */

const path = require("path");

/** How many recent clips the panel can show after being reopened mid-set. */
const RECENT_CLIPS_MAX = 10;

/**
 * @param {object} ctx
 * @param {() => Promise<any>} refreshControlStatus — push the new clip list to the panel
 */
function createClipRecorder(ctx, refreshControlStatus, library = null) {
  const { obs, clipperSettings, store, portMap, io, state } = ctx;

  /**
   * Who threw the combo, in the operator's terms rather than a port number:
   * the tag on the scoreboard side the port is mapped to right now.
   * teamNum (1 = left) is the payload's field name, kept for the panel + overlay.
   */
  function describeAttacker(playerIndex) {
    if (playerIndex == null) return { name: "", teamNum: null };
    const side = portMap.sideOf(playerIndex) ?? state.currentGameState?.players?.[playerIndex]?.side ?? null;
    if (side == null) return { name: "", teamNum: null };
    const player = store.scoreboard().sides[side]?.players[portMap.slotOf(playerIndex)];
    return { name: player?.tag || "", teamNum: side + 1 };
  }

  /**
   * A combo cleared the bar — bank a clip.
   *
   * Deliberately fire-and-forget: this runs off a game event during a live match,
   * so nothing here may throw into the poll loop or delay scoring.
   * @param {object} h — highlight from combo-detector.js
   */
  function onHighlight(h) {
    const s = clipperSettings.get();
    if (!s.enabled) return;

    const { name, teamNum } = describeAttacker(h.playerIndex);
    const who = name || (h.playerIndex == null ? "?" : `port ${h.playerIndex + 1}`);
    // The score's terms are the operator's only feedback on the grade they
    // picked: why this one cleared the bar (H hits, D damage, K kill, E early).
    const t = h.terms ?? {};
    const terms = h.score != null
      ? ` — ${h.score} (${h.grade}): H ${t.H} D ${t.D} K ${t.K} E ${t.E}${t.edgeguard ? ", edgeguard" : ""}`
      : h.rule === "limits" ? ` — old limits${t.edgeguard ? ", edgeguard" : ""}` : "";
    console.log(`[clipper] Combo by ${who}: ${h.moveCount} moves, ${h.damage}%, ` +
                `${h.durationSec}s${h.didKill ? ", kill" : ""}${terms}`);

    if (s.maxClipsPerGame > 0 && state.clipsThisGame >= s.maxClipsPerGame) {
      console.log(`[clipper] Skipped — already saved ${state.clipsThisGame} clip(s) this game (max ${s.maxClipsPerGame})`);
      return;
    }

    // One exchange can produce several qualifying conversions back to back; the
    // buffer would save near-identical clips of the same moment.
    const sinceLast = Date.now() - state.lastClipAtMs;
    if (state.lastClipAtMs && sinceLast < s.cooldownSec * 1000) {
      console.log(`[clipper] Skipped — ${Math.round(sinceLast / 1000)}s since the last clip (cooldown ${s.cooldownSec}s)`);
      return;
    }
    state.lastClipAtMs = Date.now();
    state.clipsThisGame++;

    // The buffer holds the last N seconds, so the combo is already in it. Waiting
    // is about the OTHER end: saving the instant the kill registers cuts off the
    // death animation and the reaction.
    setTimeout(() => {
      obs.saveClip()
        .then((r) => recordClip(h, { name, teamNum }, r))
        .catch((e) => console.warn(`[clipper] Save failed: ${e.message}`));
    }, s.saveDelayMs);
  }

  /** Log the outcome of a save, add it to the library, push it to the panel and the overlay. */
  function recordClip(h, attacker, result) {
    const clip = {
      ts: Date.now(),
      playerName: attacker.name,
      teamNum: attacker.teamNum,
      moveCount: h?.moveCount ?? null,
      damage: h?.damage ?? null,
      didKill: h?.didKill ?? null,
      score: h?.score ?? null,
      grade: h?.grade ?? null,
      path: result.ok ? (result.path ?? null) : null,
      file: result.ok && result.path ? path.basename(result.path) : null,
      ok: result.ok,
      error: result.ok ? null : result.error,
    };

    state.recentClips = [clip, ...state.recentClips].slice(0, RECENT_CLIPS_MAX);

    if (result.ok) {
      console.log(`[clipper] Saved clip${clip.file ? `: ${clip.file}` : " (OBS reported no path)"}`);
      // The broadcast's toast is a combo's: a clip saved by hand has no one to name.
      if (h && clipperSettings.get().notifySidePanel) io.emit("slippi_clip_saved", clip);
      if (clip.path && library) library.add({ path: clip.path, by: h ? "clipper" : "hand", combo: h && attacker.teamNum ? attacker.teamNum - 1 : null });
    } else {
      // Never silent: an operator who thinks clips are being banked and finds an
      // empty folder at the break is the worst outcome here. This goes to the
      // operator's panel, never to the broadcast overlay.
      console.warn(`[clipper] ${result.error}`);
      io.emit("slippi_clip_error", clip);
    }

    refreshControlStatus();
    return clip;
  }

  /** Save a clip now, by hand (the hotkey, the Clips tab): the feed's whole buffer (15s), whatever happened. */
  async function saveNow() {
    const r = await obs.saveClip();
    return recordClip(null, { name: "Saved by hand", teamNum: null }, r);
  }

  return { onHighlight, recordClip, saveNow };
}

module.exports = { createClipRecorder };
