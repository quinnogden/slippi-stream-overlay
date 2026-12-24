/**
 * auto-channel.js — the Channel's Auto switch: Player TV to Gameplay when a game
 * starts, and back when it's over.
 *
 * It only ever leaves those two. With any other channel on air, the Den
 * included, a game start does nothing; the camera coming to rest on the Player
 * TV while a game is live is what sends it on to Gameplay. So with Auto on the
 * Player TV can't be held during a game: turn Auto off for that. A game that
 * ends with another channel on air is forgotten, so going to Gameplay
 * afterwards stays there.
 *
 * What a game is, and when it has left the screen, is game-switch.js's. The
 * change itself is channels.js's, as if its key was pressed, and never while
 * the camera is moving: it waits for it to come to rest. A change that didn't
 * get there isn't tried again until something new happens.
 *
 * Saved in app/data/bair-auto.json, on until it's turned off. Sent to the dock
 * as `bair_auto` (sticky).
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { writeFileAtomic } = require("../atomic-file");
const { OFF } = require("./scenes");

function createAutoChannel({ channels, gameSwitch, io, file, series = null, log = console }) {
  const bair = () => !series || series.isBair();
  let auto = true;
  try {
    auto = JSON.parse(fs.readFileSync(file, "utf8"))?.on !== false;
  } catch (err) {
    if (err.code !== "ENOENT") log.warn(`[bair] couldn't read ${path.basename(file)} (${err.message}): Auto is on`);
  }
  let goBack = false;   // a game has just left the screen
  let sent = false;     // asked for Gameplay, and the camera hasn't been anywhere else since

  const snapshot = () => ({ on: auto });
  const publish = () => io.emit("bair_auto", snapshot());

  function go(id, why) {
    const r = channels.change(id);
    log.log(`[bair] Auto: ${why}${r.ok ? "" : ` — ${r.error}`}`);
  }

  function look() {
    const s = channels.snapshot();
    if (!bair() || !s.ready || s.moving) return;
    const back = goBack;
    goBack = false;
    if (s.onAir !== "playerTv") sent = false;
    if (!auto) return;
    if (s.onAir === "playerTv" && gameSwitch.live() && !sent) {
      sent = true;
      go("gameplay", "a game is on, to Gameplay");
    } else if (s.onAir === "gameplay" && back) {
      go("playerTv", "the game is over, to the Player TV");
    }
  }
  // Not inside channels.js's own publish: a change started there would reach its other listeners before this one.
  const lookSoon = () => queueMicrotask(() => {
    try { look(); } catch (err) { log.error("[bair] Auto:", err); }
  });

  return {
    start() {
      gameSwitch.onChange(({ live, over }) => {
        if (live) { goBack = false; sent = false; }
        if (over) goBack = true;
        lookSoon();
      });
      channels.onChange(lookSoon);
      publish();
    },
    /** @returns {{ ok: boolean, on?: boolean, warning?: string, error?: string }} */
    set(on) {
      if (typeof on !== "boolean") return { ok: false, error: "on (boolean) required" };
      if (!bair()) return { ok: false, error: OFF };
      auto = on;
      sent = false;
      let warning;
      try { writeFileAtomic(file, JSON.stringify({ on }, null, 2)); } catch (err) {
        warning = `Not saved: ${err.message}`;
        log.warn(`[bair] couldn't save ${path.basename(file)}: ${err.message}`);
      }
      publish();
      lookSoon();
      return { ok: true, on, ...(warning ? { warning } : {}) };
    },
    snapshot,
  };
}

module.exports = { createAutoChannel };
