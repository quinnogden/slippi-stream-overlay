/**
 * multi.js — what /o/multi draws when several Wiis are on stream: each one's
 * names, score, characters and round, the big one first (`multi` on /overlay).
 *
 *   { covered, cells: [{ id, card, scoreboard }] }
 *
 * `card`: no picture of it, so its cell is a score card: its mirror is closed, or
 * it's between games (a mirror with no game on is black, and a break can be long).
 * `covered`: the page hides every picture, because OBS is about to move them.
 * on-air.js covers, moves them, then turns the overlays, so a game is never
 * seen beside another's names.
 *
 * One Wii back on stream by itself leaves the last cells as they were: OBS may
 * still be fading out of that scene.
 */

const { HOLD_MS } = require("../console/players");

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

/** A mirror runs up to this far behind its game's file: the card waits for the picture, both ways. */
const LAG_MS = 1500;
/** Our own player's goes by the picture, so black is never seen: on as the player ends, over the last
 *  picture, which OBS holds; off once OBS has one of the next game. With no answer from OBS, or an
 *  end that was missed, by the game after this long. */
const STUCK_MS = 6000;
const ASK_MS = 250;
const LOOK_MS = 100;

/**
 * @param {{ setups: import("./setups").Setups, shut: (setup: object) => boolean, emit: (event: string, payload: object) => void, idle?: (setup: object) => boolean, own?: (setup: object) => { over: number|null, lit: () => Promise<boolean|null> }|null, now?: () => number }} deps
 *   shut: its mirror is known to be closed; idle: it's known to have no game on; own: for our own player's picture, when
 *   its last game's ended, and whether OBS has one now (null: no answer)
 */
function createMulti({ setups, shut, emit, idle = () => false, own = () => null, now = Date.now }) {
  let shown = [];       // ids, the big one first
  let covered = false;
  let sent = null;
  let due = false;
  const breaks = new Map(); // setup → { idle, since, card, over, ask, asking, asked }

  /** Whether it's between games, as its picture has it. One just put on is taken as it is. */
  function between(s) {
    const is = idle(s), t = now();
    const p = own(s);
    const b = breaks.get(s) ?? { idle: is, since: t, card: is, over: p?.over ?? null, ask: true, asking: false, asked: -Infinity };
    if (b.idle !== is) { b.idle = is; b.since = t; }
    if (p) byPicture(b, p, t);
    else if (t - b.since >= LAG_MS) b.card = is;
    breaks.set(s, b);
    return b.card;
  }

  /** `ask`: whether there's a picture isn't known yet, since the last game's ended. */
  function byPicture(b, p, t) {
    const long = t - b.since >= STUCK_MS;
    if (p.over !== b.over || (b.idle && long)) Object.assign(b, { over: p.over, card: true, ask: true });
    // A picture just after a game is still that game's.
    if (!b.ask || b.idle || b.asking || t - b.asked < ASK_MS || (p.over !== null && t - p.over < HOLD_MS)) return;
    Object.assign(b, { asking: true, asked: t });
    p.lit().catch(() => null).then((lit) => {
      b.asking = false;
      if (b.idle || b.over !== p.over || (lit === null && !long)) return;
      b.card = lit === false;
      b.ask = b.card;
      soon();
    });
  }

  function publish() {
    if (setups.beside.length) shown = setups.onStream.map((s) => s.id);
    for (const s of breaks.keys()) if (!shown.includes(s.id)) breaks.delete(s);
    const cells = shown.map((id) => setups.get(id)).filter(Boolean)
      .map((s) => ({ id: s.id, card: between(s) || shut(s), scoreboard: drawn(s.store.scoreboard()) }));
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

  const look = () => { if (setups.beside.length) publish(); };

  return {
    /** Games starting and ending change nothing on a scoreboard by themselves. */
    start() { setInterval(look, LOOK_MS).unref?.(); },
    look,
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
