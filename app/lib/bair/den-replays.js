/**
 * den-replays.js — the Den's replay TV (URSA): the clips the replay buffer
 * saves, looping with no sound, as the wall's background.
 *
 * "Bair Den · Replays" is a VLC video source the OBS script makes, muted,
 * in the wall's URSA hole. Each clip OBS saves (ReplayBufferSaved: the
 * clipper's, or one saved by hand) joins the end of its playlist, the last
 * MAX of them kept, and the playlist loops. It has nothing to do with
 * obs-scripts/auto_replays.py, whose break-scene playlist is cleared once
 * the break has been shown: this one is never cleared, and showing the Den
 * dumps nothing. No such source (a Hundred Acres setup, or no VLC plugin)
 * is the normal case and says nothing.
 */
"use strict";

const fs = require("fs");
const { DEN_REPLAYS } = require("./scenes");

const MAX = 20;

/** The playlist with `file` at the end: once, the newest MAX, and only files still on disk. */
function nextPlaylist(playlist, file, exists = fs.existsSync) {
  const kept = (Array.isArray(playlist) ? playlist : [])
    .filter((e) => e && typeof e.value === "string" && e.value !== file && exists(e.value));
  return [...kept, { value: file, hidden: false, selected: false }].slice(-MAX);
}

/** `series` (lib/series.js): with Hundred Acres on, a saved clip leaves the Den's playlist alone. */
function createDenReplays({ obs, series = null, log = console }) {
  let chain = Promise.resolve();

  async function add(file) {
    if (series && !series.isBair()) return;
    const cur = await obs.inputSettings(DEN_REPLAYS);
    if (!cur.ok) return;   // no Den, or not connected
    const playlist = nextPlaylist(cur.settings.playlist, file);
    const r = await obs.setInputSettings(DEN_REPLAYS, { playlist, loop: true, shuffle: false });
    if (!r.ok) log.warn(`[bair] couldn't add the clip to the Den's replay TV: ${r.error}`);
  }

  return {
    start() {
      obs.onObsEvent("ReplayBufferSaved", ({ savedReplayPath }) => {
        if (!savedReplayPath) return;
        // One at a time: two saves close together would each read the old list.
        chain = chain.then(() => add(savedReplayPath)).catch((e) => log.warn(`[bair] ${e.message}`));
      });
    },
  };
}

module.exports = { createDenReplays, nextPlaylist, MAX };
