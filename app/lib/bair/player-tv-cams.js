/**
 * player-tv-cams.js — which cameras the Bair player TV shows: both, split
 * down the middle, or one player's on the whole glass.
 *
 * The OBS script (app/scripts/bair-obs.js) puts each view's cameras in a
 * nested scene of its own inside "Bair Player TV" (scenes.js PLAYER_TV_CAMS);
 * this turns on the one asked for and the others off. The operator asks from
 * the dock's channel row, the hotkeys or POST /api/bair/tv.
 *
 * A change is the TV changing channel (overlays/bair/geometry.js TV_FLIP):
 * the page takes the glass to black and static, the cameras switch under
 * the black `switchAtMs` in, and the next view comes up. The page hears of
 * it on `bair_tv` (sticky, so a page loaded later draws the view at once);
 * `seq` tells it a change from the replay. The stats channel isn't a view:
 * the page draws it over whatever cameras are on while the stats popup is up.
 *
 * A new set goes back to both cameras: one player alone was about the last
 * set. On every OBS connect it says the view at once. No "Bair Player TV"
 * scene (a Hundred Acres setup) is the normal case and says nothing. With
 * Hundred Acres on (lib/series.js) it asks OBS nothing and refuses a change.
 */
"use strict";

const path = require("path");
const { TV_FLIP } = require(path.join(__dirname, "..", "..", "..", "overlays", "bair", "geometry.js"));

const { CHANNELS, PLAYER_TV_CAMS: CAMS, OFF } = require("./scenes");

const SCENE = CHANNELS.find((c) => c.id === "playerTv").scene;
const VIEWS = Object.keys(CAMS);

function createPlayerTvCams({ store, obs, io, series = null, timers = { setTimeout, clearTimeout }, log = console }) {
  let view = "both";
  let seq = 0;
  let pending = null;
  let lastError = null;

  const enabled = (v) => Object.fromEntries(VIEWS.map((k) => [CAMS[k], k === v]));

  const on = () => !series || series.isBair();

  async function apply(v) {
    if (!on()) return;
    const r = await obs.setSceneItemsEnabled(SCENE, enabled(v));
    if (r.ok || /not connected|no (source|scene)|not found/i.test(r.error ?? "")) { lastError = null; return; }
    if (r.error !== lastError) log.warn(`[bair] couldn't switch the player TV's cameras: ${r.error}`);
    lastError = r.error;
  }

  const snapshot = () => ({ view, seq });
  const publish = () => io.emit("bair_tv", snapshot());

  /** Say the view now, with no flip to wait for: a connect, or the start. */
  function sync() {
    if (pending) { timers.clearTimeout(pending); pending = null; }
    return apply(view);
  }

  /** Change the view: the page flips, and the cameras switch under its black. */
  function setView(want) {
    if (!on()) return { ok: false, error: OFF };
    if (!VIEWS.includes(want)) return { ok: false, error: `No view "${want}" (${VIEWS.join(", ")})` };
    if (want === view) return { ok: true, already: true, view };
    view = want;
    seq++;
    publish();
    if (pending) timers.clearTimeout(pending);
    pending = timers.setTimeout(() => { pending = null; apply(view); }, TV_FLIP.switchAtMs);
    return { ok: true, view };
  }

  return {
    start() {
      store.on("set-loaded", () => { if (view !== "both") setView("both"); });
      obs.onConnected(sync);
      publish();
      sync();
    },
    setView,
    snapshot,
    sync,
  };
}

module.exports = { createPlayerTvCams, SCENE, CAMS, VIEWS };
