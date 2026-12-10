/**
 * mirror-plan.js — the mirror's rules, with no process, file or OBS in them
 * (docs/MIRROR.md decisions 11–17; lib/console/mirror.js runs them).
 *
 *   - NAMES: the OBS scene and sources app/scripts/game-obs.js makes.
 *   - portArgs(): how the port (the fork's melee_source.exe) is started.
 *   - parseLine(): the port's stdout, one event a line.
 *   - judge(): whether the port is showing the live game, from its frames
 *     against the console's.
 *   - picture(): what "Game" shows: the port, the capture card or the still card.
 */
"use strict";

const path = require("path");

/** The OBS names. Everything starts "Game", the only names game-obs.js touches. */
const NAMES = {
  /** The scene every other scene shows where the game goes. */
  scene: "Game",
  /** A window capture of the port, over the game's picture area. */
  port: "Game · Port",
  /** The still card (/o/game-still), over the same area. */
  still: "Game · Still",
};

/** Timings, in ms unless named in frames. */
const TIMING = {
  /** The port is shown from this frame of a game (the Launcher's auto-switcher's). */
  showFrom: -60,
  /** …until this long after it reaches GAME! (none after an LRAS). */
  holdAfterEnd: 700,
  /** Caught up: within this many frames of the console. */
  caughtUp: 2,
  /** Fallen behind: further than this, and it's taken off until it catches up again. */
  fallenBehind: 30,
  /** The comm file is written once the console has passed this frame: its code list is on disk by then. */
  cueFrom: -100,
  /** A first boot compiles graphics pipelines (15–30s): this long with no line is a hang. */
  boot: 90000,
  /** Waiting: a heartbeat a second; this long without one is a freeze. */
  waiting: 5000,
  /** A comm file named and no [MIRROR_LOADED] this long after (Auto Stream's rule). */
  loaded: 5000,
  /** Loaded, and no frame yet this long after. */
  firstFrame: 20000,
  /** Playing, no line this long while the console has frames it hasn't shown. */
  frozen: 3000,
  /** Finished, and still running this long after: killed (not a crash). */
  exit: 10000,
  /** A comm file names a new replay at most this often. */
  cueGap: 1000,
};

/** Restarts after a crash or a freeze, in order; the last repeats. */
const BACKOFF = [1000, 5000, 15000, 60000];

/** LRAS: the game was quit, so there's no GAME! to hold on. */
const END_LRAS = 7;

/**
 * The port's command line.
 * @param {{ exe: string, iso: string, window?: string, volume?: number, music?: number, fps?: number, shaderCache?: string }} cfg
 *   music: the music's own volume, 0–100; unset, the port's settings.ini decides (on by default)
 * @param {string} dir the port's own folder (settings, saves, logs, its re-recordings)
 * @param {string} comm the comm file
 */
function portArgs(cfg, dir, comm) {
  const a = [
    "--iso", cfg.iso,
    "--mirror", comm,
    "--cout",
    "--fps", String(cfg.fps || 60),
    "--window", cfg.window || "1460x1200",
    "--settings-path", path.join(dir, "settings.ini"),
    "--user-dir", path.join(dir, "User"),
    "--card-dir", path.join(dir, "cards"),
    "--replay-dir", path.join(dir, "rerecorded"),
    "--log-file", path.join(dir, "port.log"),
    "--shader-cache", cfg.shaderCache || path.join(dir, "shadercache"),
  ];
  if (cfg.volume != null) a.push("--volume", String(cfg.volume));
  if (cfg.music != null) a.push("--music", String(cfg.music));
  return a;
}

/** One stdout line → { type: "waiting" | "loaded" | "frame" | "end", id?, frame? }, or null for any other line. */
function parseLine(line) {
  const s = String(line).trim();
  let m;
  if (s === "[MIRROR_WAITING]") return { type: "waiting" };
  if ((m = /^\[MIRROR_LOADED\]\s*(.*)$/.exec(s))) return { type: "loaded", id: m[1] };
  if ((m = /^\[CURRENT_FRAME\]\s+(-?\d+)/.exec(s))) return { type: "frame", frame: Number(m[1]) };
  if ((m = /^\[GAME_END_FRAME\]\s+(-?\d+)/.exec(s))) return { type: "end", frame: Number(m[1]) };
  return null;
}

/**
 * Whether the port is showing the live game, with hysteresis: it goes live
 * once it's at frame −60 or later and caught up; it stays live until it falls
 * well behind, and from GAME! for 700ms (none after an LRAS).
 *
 * @param {{ live: boolean, frame: number|null, endAt: number|null }} port
 * @param {{ frame: number|null, end: number|null }} game the console's game, or null
 * @returns {boolean}
 */
function judge(port, game, now) {
  if (port.frame == null) return false;
  if (port.endAt != null) {
    if (!port.live) return false;
    const hold = game?.end === END_LRAS ? 0 : TIMING.holdAfterEnd;
    return now - port.endAt < hold;
  }
  if (port.frame < TIMING.showFrom) return false;
  // The console's frame is null only between its file appearing and its first frame.
  const behind = game?.frame == null ? 0 : game.frame - port.frame;
  if (port.live) return behind <= TIMING.fallenBehind;
  return behind <= TIMING.caughtUp;
}

/**
 * What "Game" shows. The cut (decision 9) beats everything; then the port when
 * it's live; then the capture card, unless the on-air Wii isn't on it.
 * @returns {"port"|"capture"|"still"}
 */
function picture({ cut, portLive, capture }) {
  if (!cut && portLive) return "port";
  return capture ? "capture" : "still";
}

/**
 * Whose sound is on (the owner's rule, 2026-12-10): the port's whenever the
 * port is on air, so the sound always matches the game drawn. The capture
 * card's only while it's on air and the port has no game (character select,
 * results), or under the cut. From the moment the port is sent a game until
 * it shows, neither: the capture card's sound would run ahead of the port's
 * picture. The still card has no sound.
 * @param {{ picture: "port"|"capture"|"still", busy: boolean, cut: boolean }} now
 *   busy: the port has been sent the on-air game and hasn't finished it
 * @returns {"port"|"capture"|null}
 */
function sound({ picture, busy, cut }) {
  if (picture === "port") return "port";
  if (picture === "capture" && (cut || !busy)) return "capture";
  return null;
}

module.exports = { NAMES, TIMING, BACKOFF, END_LRAS, portArgs, parseLine, judge, picture, sound };
