/**
 * obs-scene.js — the scene on OBS's program, for the Stream Deck
 * (streamdeck/, docs/STREAM-DECK.md): the deck goes to that scene's page.
 *
 * Sent as `obs_scene` { program, breakScene } (the dock's `obs-scene`,
 * sticky): `program` the program scene's name, null while OBS isn't connected;
 * `breakScene` the dock's break scene (Hundred Acres' replay page),
 * "ReplayScene" when none is picked. Only sent when it changes.
 *
 * `changing()` says a transition is running, whoever started it: OBS tells the
 * new scene only at its end, and a cut asked for before that starts it over
 * (seen 2026-12-24: the Move, a second long, asked for every half second, never
 * ended). An end OBS never tells counts as one after LOST_MS.
 *
 * Listens through obs-client.js, the only module that talks to OBS, whose
 * connection is open while Watch OBS or the clipper is on.
 */
"use strict";

const DEFAULT_BREAK = "ReplayScene";
const LOST_MS = 10000;

function createObsScene({ obs, io, breakScene = () => "", now = Date.now }) {
  let program = null;
  let began = null; // the transition running now
  let sent = null;

  const snapshot = () => ({ program, breakScene: (breakScene() || "").trim() || DEFAULT_BREAK });
  function publish() {
    const s = snapshot();
    const json = JSON.stringify(s);
    if (json === sent) return;
    sent = json;
    io.emit("obs_scene", s);
  }
  const set = (name) => { program = typeof name === "string" && name ? name : null; publish(); };

  return {
    start() {
      obs.onObsEvent("CurrentProgramSceneChanged", ({ sceneName }) => { began = null; set(sceneName); });
      obs.onObsEvent("SceneTransitionStarted", () => { began = now(); });
      obs.onObsEvent("SceneTransitionEnded", () => { began = null; });
      obs.onObsEvent("ConnectionClosed", () => { began = null; set(null); });
      // A connect, or another scene collection loaded: ask what's on air.
      obs.onConnected(() => {
        obs.scenes().then((r) => { if (r && r.ok) set(r.program); }).catch(() => {});
      });
      publish();
    },
    /** The break scene picked in the dock, or anything else that may have changed. */
    publish,
    snapshot,
    changing: () => began !== null && now() - began < LOST_MS,
  };
}

module.exports = { createObsScene, DEFAULT_BREAK };
