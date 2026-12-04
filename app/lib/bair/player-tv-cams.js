/**
 * player-tv-cams.js — what the Bair player TV's glass shows: both cameras,
 * split down the middle, one player's on the whole glass, or the room.
 *
 * The OBS script (app/scripts/bair-obs.js) puts each view's cameras in a
 * nested scene of its own inside "Bair Player TV" (scenes.js PLAYER_TV_CAMS),
 * and the room camera (scenes.js ROOM_CAM) over them on the whole glass; this
 * turns on the one asked for and the others off. The room covers the
 * cameras, so they stay as they were under it, and leaving the room goes back
 * to them. The operator asks from the dock's TV row, the hotkeys or
 * POST /api/bair/tv; Ctrl+Alt+R (toggleRoom) puts the room up and takes it
 * down again.
 *
 * A change is the TV changing channel (overlays/bair/geometry.js TV_FLIP):
 * the page takes the glass to black and static, OBS switches under the black
 * `switchAtMs` in, and the next view comes up. The page hears of it on
 * `bair_tv` (sticky, so a page loaded later draws the view at once); `seq`
 * tells it a change from the replay. The stats channel isn't a view: the page
 * draws it over whatever is on while the stats popup is up. `error` is why
 * the room isn't showing (no room camera in OBS, OBS away), for the dock.
 *
 * A new set puts both cameras back (under the room, if it's up): one player
 * alone was about the last set. On every OBS connect it says the view at
 * once. No "Bair Player TV" scene (a Hundred Acres setup) is the normal case
 * and says nothing. With Hundred Acres on (lib/series.js) it asks OBS nothing
 * and refuses a change.
 */
"use strict";

const path = require("path");
const { TV_FLIP } = require(path.join(__dirname, "..", "..", "..", "overlays", "bair", "geometry.js"));

const { CHANNELS, PLAYER_TV_CAMS: CAMS, ROOM_CAM, OFF } = require("./scenes");
const { showOnly, explain } = require("./obs-items");

const SCENE = CHANNELS.find((c) => c.id === "playerTv").scene;
const VIEWS = [...Object.keys(CAMS), "room"];

function createPlayerTvCams({ store, obs, io, series = null, timers = { setTimeout, clearTimeout }, log = console }) {
  let cams = "both";   // the cameras on the glass, under the room when it's up
  let room = false;
  let seq = 0;
  let pending = null;
  let error = null;    // why the room isn't showing
  let lastWarn = null;

  const view = () => (room ? "room" : cams);
  const on = () => !series || series.isBair();

  async function apply() {
    if (!on()) return;
    const want = room;
    const r = room
      ? await showOnly(obs, SCENE, ROOM_CAM, [])
      : await showOnly(obs, SCENE, CAMS[cams], [...Object.values(CAMS), ROOM_CAM]);
    if (want !== room) return;   // a newer change is on its way
    const quiet = !room && /not connected|no (source|scene)|not found/i.test(r.error ?? "");
    const next = r.ok || quiet ? null : room ? explain(r.error, ROOM_CAM, SCENE) : r.error;
    if (next && r.error !== lastWarn) log.warn(`[bair] couldn't switch the player TV to ${room ? "the room" : `${cams} camera${cams === "both" ? "s" : ""}`}: ${r.error}`);
    lastWarn = next ? r.error : null;
    if (room && r.ok) await showOnly(obs, SCENE, CAMS[cams], Object.values(CAMS));   // the cameras under it, for when it comes down
    if (next !== error) { error = next; publish(); }
  }

  const snapshot = () => ({ view: view(), seq, error });
  const publish = () => io.emit("bair_tv", snapshot());

  /** Say the view now, with no flip to wait for: a connect, or the start. */
  function sync() {
    if (pending) { timers.clearTimeout(pending); pending = null; }
    return apply();
  }

  /** Change the view: the page flips, and OBS switches under its black. */
  function setView(want) {
    if (!on()) return { ok: false, error: OFF };
    if (!VIEWS.includes(want)) return { ok: false, error: `No view "${want}" (${VIEWS.join(", ")})` };
    if (want === view()) return { ok: true, already: true, view: want };
    if (want === "room") room = true;
    else { room = false; cams = want; }
    if (!room) error = null;
    seq++;
    publish();
    if (pending) timers.clearTimeout(pending);
    pending = timers.setTimeout(() => { pending = null; apply(); }, TV_FLIP.switchAtMs);
    return { ok: true, view: want };
  }

  return {
    start() {
      store.on("set-loaded", () => {
        if (cams === "both") return;
        if (!room) { setView("both"); return; }
        cams = "both";   // under the room: no flip, nothing on the glass changes
        apply();
      });
      obs.onConnected(sync);
      publish();
      sync();
    },
    setView,
    /** The room up, or down again to the cameras it covered. */
    toggleRoom: () => setView(room ? cams : "room"),
    snapshot,
    sync,
  };
}

module.exports = { createPlayerTvCams, SCENE, CAMS, VIEWS };
