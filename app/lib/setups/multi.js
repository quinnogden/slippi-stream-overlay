/**
 * multi.js — what /o/multi draws when several Wiis are on stream: each one's
 * names, score, characters and round, the big one first (`multi` on /overlay).
 *
 *   { covered, cells: [{ id, card, scoreboard }] }
 *
 * `card`: no picture of it, so its cell is a score card: its mirror is closed.
 * `covered`: the page hides every picture, because OBS is about to move them.
 * on-air.js covers, moves them, then turns the overlays, so a game is never
 * seen beside another's names.
 *
 * One Wii back on stream by itself leaves the last cells as they were: OBS may
 * still be fading out of that scene.
 */

/** Only what the page draws: a pronoun corrected or a seed read again sends nothing. */
function drawn(sb) {
  return {
    ...(sb.friendlies ? { friendlies: true } : {}), round: sb.round, bestOfLabel: sb.bestOfLabel, isDoubles: sb.isDoubles,
    sides: sb.sides.map((s) => ({
      score: s.score, losers: s.losers, teamName: s.teamName, color: s.color,
      players: s.players.map((p) => ({ tag: p.tag, prefix: p.prefix, character: p.character })),
    })),
  };
}

/**
 * @param {{ setups: import("./setups").Setups, shut: (setup: object) => boolean, emit: (event: string, payload: object) => void }} deps
 *   shut: its mirror is known to be closed
 */
function createMulti({ setups, shut, emit }) {
  let shown = [];       // ids, the big one first
  let covered = false;
  let sent = null;
  let due = false;

  function publish() {
    if (setups.beside.length) shown = setups.onStream.map((s) => s.id);
    const cells = shown.map((id) => setups.get(id)).filter(Boolean)
      .map((s) => ({ id: s.id, card: shut(s), scoreboard: drawn(s.store.scoreboard()) }));
    const v = { covered, cells };
    const json = JSON.stringify(v);
    if (json === sent || (sent === null && !cells.length)) return;
    sent = json;
    emit("multi_state", v);
  }
  /** At the end of this tick: one message, however much changed in it. */
  function soon() {
    if (due) return;
    due = true;
    setImmediate(() => { due = false; publish(); });
  }

  for (const event of ["on-air", "changed"]) setups.on(event, soon);
  setups.onEach("change", (_s, { keys }) => { if (keys.includes("scoreboard")) soon(); });

  return {
    /** Hide the pictures (true, at once), or show them with whatever is on stream by then. */
    cover(on) {
      covered = on;
      if (on) publish();
      else soon();
    },
    soon,
  };
}

module.exports = { createMulti };
