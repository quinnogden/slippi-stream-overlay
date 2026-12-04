/**
 * obs-items.js — turn one item of a Bair scene on and others off, in that
 * order: the one wanted first, so a frame never shows neither, and each of
 * the others on its own, so one that isn't in the scene (the room camera
 * before the OBS script was run with --cam-room) doesn't stop the rest.
 *
 * Only the wanted item's answer counts: an item that should be off and isn't
 * there is off already.
 */
"use strict";

async function showOnly(obs, scene, on, off) {
  if (on) {
    const r = await obs.setSceneItemsEnabled(scene, { [on]: true });
    if (!r.ok) return r;
  }
  for (const name of off) if (name !== on) await obs.setSceneItemsEnabled(scene, { [name]: false });
  return { ok: true };
}

/** OBS's refusal of `source` in `scene`, as the dock says it. */
function explain(error, source, scene) {
  if (/not connected/i.test(error ?? "")) return "OBS isn't connected";
  if (/no (source|scene)|not found/i.test(error ?? "")) return `No "${source}" in OBS's "${scene}" scene`;
  return error || "OBS didn't answer";
}

module.exports = { showOnly, explain };
