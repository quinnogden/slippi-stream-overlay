/**
 * gameplay-cams.js — which layout's cameras the Bair gameplay scene draws.
 *
 * /o/bair/gameplay has a singles layout (one split camera screen) and a
 * doubles one (a screen per team), and the bottom team's hole overlaps the
 * singles screen's, so the page alone can't cover the layout that's off: a
 * camera under it would show through the other layout's hole. The OBS
 * script (app/scripts/bair-obs.js) puts each layout's cameras in a nested
 * scene of their own inside "Bair Gameplay"; this turns on the one the set
 * on the scoreboard needs and turns the other off, so only one draws.
 *
 * A change follows the page's own (overlays/bair/geometry.js LAYOUT_SWAP):
 * the page peels the old tapes, then crossfades the panel. The incoming
 * cameras come on as the fade starts and the outgoing go off as it ends,
 * so neither layout's holes are ever empty. On every OBS connect it says
 * the layout at once. No "Bair Gameplay" scene (a Hundred Acres setup) is
 * the normal case and says nothing. With Hundred Acres on (lib/series.js) it
 * asks OBS nothing at all; switching to Bair says the layout.
 */
"use strict";

const path = require("path");
const { LAYOUT_SWAP } = require(path.join(__dirname, "..", "..", "..", "overlays", "bair", "geometry.js"));

const { CHANNELS, GAMEPLAY_CAMS: CAMS } = require("./scenes");

const SCENE = CHANNELS.find((c) => c.id === "gameplay").scene;

function createGameplayCams({ store, obs, series = null, timers = { setTimeout, clearTimeout }, log = console }) {
  let shown = null;        // the layout last asked of OBS
  let pending = [];
  let lastError = null;

  const layoutOf = () => (store.scoreboard().isDoubles ? "doubles" : "singles");

  async function apply(enabled) {
    if (series && !series.isBair()) return;
    const r = await obs.setSceneItemsEnabled(SCENE, enabled);
    if (r.ok || /not connected|no (source|scene)|not found/i.test(r.error ?? "")) { lastError = null; return; }
    if (r.error !== lastError) log.warn(`[bair] couldn't switch the gameplay cameras: ${r.error}`);
    lastError = r.error;
  }

  function cancel() {
    for (const t of pending) timers.clearTimeout(t);
    pending = [];
  }

  /** Say the layout now, with no crossfade to follow: a connect, or the start. */
  function sync() {
    cancel();
    shown = layoutOf();
    return apply({ [CAMS.singles]: shown === "singles", [CAMS.doubles]: shown === "doubles" });
  }

  function onChange({ keys }) {
    if (!keys.includes("scoreboard") || shown === null) return;
    const want = layoutOf();
    if (want === shown) return;
    const from = shown;
    shown = want;
    cancel();
    pending.push(timers.setTimeout(() => apply({ [CAMS[want]]: true }), LAYOUT_SWAP.peelMs));
    pending.push(timers.setTimeout(() => apply({ [CAMS[from]]: false }), LAYOUT_SWAP.peelMs + LAYOUT_SWAP.fadeMs));
  }

  return {
    start() {
      store.on("change", onChange);
      obs.onConnected(sync);
      sync();
    },
    sync,
  };
}

module.exports = { createGameplayCams, SCENE, CAMS };
