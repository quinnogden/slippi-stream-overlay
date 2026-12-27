/**
 * late-frames.js — how late a Wii's frames reach the app, from when each one
 * arrives (wii-link.js). Pure: the caller says what time it is.
 *
 * A Wii makes 59.94 frames a second. When the network holds some up, the ones
 * that waited come all at once after it, and the stream is where it was. A pause
 * in the game looks the same until it ends, and then everything is later for good:
 * that's how the two are told apart.
 */
"use strict";

const FRAME_MS = 1000 / 59.94;
/** Later than this is noticed: what Main's picture has in hand (three frames). */
const LATE_MS = 50;
/** Later than this shows on any Wii's picture: what a side's has in hand (six frames, on-air.js). */
const LONG_MS = 100;
/** This many of a game's long ones are kept with their times. */
const KEEP = 8;
/** Still late this long after frames came again: the game was paused. */
const SETTLE_MS = 1000;
/** The Wii's clock against this PC's, at most, for each frame. */
const DRIFT_MS = 0.02;

function createLateFrames() {
  let base, spell, count, worst, first, last, seen, long;
  const reset = () => { base = null; spell = null; count = 0; worst = 0; first = null; last = null; seen = 0; long = []; };
  reset();
  return {
    /** Frame number `frame` arrived at `t` (ms). True when a late spell has just been counted. */
    frame(frame, t) {
      const due = t - frame * FRAME_MS;
      if (base === null || due < base) base = due;
      else base += Math.min(DRIFT_MS, due - base);
      const late = due - base;
      if (!spell) {
        if (late > LATE_MS) spell = { at: t, late };
        return false;
      }
      spell.late = Math.max(spell.late, late);
      if (late < LATE_MS / 2) {
        count++;
        worst = Math.max(worst, spell.late);
        first ??= spell.at;
        last = spell.at;
        if (spell.late > LONG_MS) {
          seen++;
          if (long.length < KEEP) long.push({ at: spell.at, late: Math.round(spell.late) });
        }
        spell = null;
        return true;
      }
      if (t - spell.at > SETTLE_MS) {
        base = due;
        spell = null;
      }
      return false;
    },
    /** This game's so far: how many times, the worst (ms), when the first and the last were, how many were
     *  long enough to show (`seen`), and the first few of those. */
    read: () => ({ count, worst: Math.round(worst), first, last, seen, long: [...long] }),
    reset,
  };
}

module.exports = { createLateFrames, FRAME_MS, LATE_MS };
