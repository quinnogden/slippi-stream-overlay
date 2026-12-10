/**
 * casters-cam.js — whether TOSHIBAIR, the commentary TV ("Bair Commentary", CH 6),
 * shows the casters' camera or the room's.
 *
 * The OBS script (app/scripts/bair-obs.js) puts the room camera (scenes.js
 * ROOM_CAM) over the casters' camera in the glass's hole, off; this turns it
 * on and off. The casters' camera stays on under it. The operator asks from
 * the dock's TV row (POST /api/bair/casters-tv) or with Ctrl+Alt+R while
 * TOSHIBAIR is on air.
 *
 * A change is the TV changing channel, as on the player TV
 * (overlays/bair/geometry.js TV_FLIP): the page takes the glass to black,
 * OBS switches under it `switchAtMs` in, and the next picture comes up; the
 * casters' names peel off while the room is up. The page hears of it on
 * `bair_casters` (sticky); `seq` tells it a change from the replay, and
 * `error` is why the room isn't showing, for the dock. On every OBS connect it
 * says the camera at once. With Hundred Acres on (lib/series.js) it asks OBS
 * nothing and refuses a change.
 */
"use strict";

const path = require("path");
const { TV_FLIP } = require(path.join(__dirname, "..", "..", "..", "overlays", "bair", "geometry.js"));

const { CHANNELS, ROOM_CAM, OFF } = require("./scenes");
const { showOnly, explain } = require("./obs-items");

const SCENE = CHANNELS.find((c) => c.id === "casters").scene;

function createCastersCam({ obs, io, series = null, timers = { setTimeout, clearTimeout }, log = console }) {
  let room = false;
  let seq = 0;
  let pending = null;
  let error = null;
  let lastWarn = null;

  const on = () => !series || series.isBair();

  async function apply() {
    if (!on()) return;
    const want = room;
    const r = room ? await showOnly(obs, SCENE, ROOM_CAM, []) : await showOnly(obs, SCENE, null, [ROOM_CAM]);
    if (want !== room) return;
    const next = room && !r.ok ? explain(r.error, ROOM_CAM, SCENE) : null;
    if (next && r.error !== lastWarn) log.warn(`[bair] couldn't put the room on TOSHIBAIR: ${r.error}`);
    lastWarn = next ? r.error : null;
    if (next !== error) { error = next; publish(); }
  }

  const snapshot = () => ({ room, seq, error });
  const publish = () => io.emit("bair_casters", snapshot());

  function sync() {
    if (pending) { timers.clearTimeout(pending); pending = null; }
    return apply();
  }

  /** The room on TOSHIBAIR's glass, or the casters again: the page flips, and OBS switches under its black. */
  function setRoom(want) {
    if (!on()) return { ok: false, error: OFF };
    want = !!want;
    if (want === room) return { ok: true, already: true, room };
    room = want;
    if (!room) error = null;
    seq++;
    publish();
    if (pending) timers.clearTimeout(pending);
    pending = timers.setTimeout(() => { pending = null; apply(); }, TV_FLIP.switchAtMs);
    return { ok: true, room };
  }

  return {
    start() {
      obs.onConnected(sync);
      publish();
      sync();
    },
    setRoom,
    toggleRoom: () => setRoom(!room),
    snapshot,
    sync,
  };
}

module.exports = { createCastersCam, SCENE };
