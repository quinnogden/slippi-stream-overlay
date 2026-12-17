/**
 * obs-scene.js — the scene on OBS's program, for the Stream Deck
 * (streamdeck/, docs/STREAM-DECK.md): the deck goes to that scene's page.
 *
 * Sent as `obs_scene` { program, breakScene } (the dock's `obs-scene`,
 * sticky): `program` the program scene's name, null while OBS isn't connected;
 * `breakScene` the Clips tab's Break scene (Hundred Acres' replay page),
 * "ReplayScene" when none is picked. Only sent when it changes.
 *
 * Listens through obs-client.js, the only module that talks to OBS, whose
 * connection is open while Watch OBS or the clipper is on.
 */
"use strict";

const DEFAULT_BREAK = "ReplayScene";

function createObsScene({ obs, io, breakScene = () => "" }) {
  let program = null;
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
      obs.onObsEvent("CurrentProgramSceneChanged", ({ sceneName }) => set(sceneName));
      obs.onObsEvent("ConnectionClosed", () => set(null));
      // A connect, or another scene collection loaded: ask what's on air.
      obs.onConnected(() => {
        obs.scenes().then((r) => { if (r && r.ok) set(r.program); }).catch(() => {});
      });
      publish();
    },
    /** The break scene picked on the Clips tab, or anything else that may have changed. */
    publish,
    snapshot,
  };
}

module.exports = { createObsScene, DEFAULT_BREAK };
