/**
 * picture-watch.js — whether the game and the cameras in OBS still have a
 * picture: a capture gone black, or a camera frozen on its last frame.
 *
 * Neither shows anywhere in OBS (no error, no event), and the operator is
 * looking at the bracket. So every LOOK_MS each input the build scripts were
 * given (index.js reads their names) and that some scene is showing gets a
 * small screenshot, and this keeps how long it has been black, or bit for bit
 * the same. A live camera is never the same twice (its noise alone), nor is a
 * game (its clock). lib/obs-health.js judges it; the dock's Restart is
 * obs-client.js restartInput().
 *
 * The same round looks at the Bair scene on air for its overlay page being
 * switched off (the eye in OBS's source list, one stray click): the game
 * would be on air with no TV round it.
 *
 * A Wii that isn't on stream (`slow`) is looked at every SLOW rounds: each look is
 * work for OBS, and all its picture has to be is ready for when it's wanted.
 *
 * Runs only with Watch OBS on, and one round at a time, so a slow OBS is asked
 * less often rather than more.
 */
"use strict";

const { isBairScene } = require("./bair/scenes");

const LOOK_MS = 5000;
const SLOW = 6;         // rounds
const DARK_LEVEL = 2;   // of 255: a lit room or any stage is far above it

/** A Bair scene's own page, as app/scripts/bair-obs.js names them. */
const BAIR_PAGE = /^Bair · .+ page$/;

/**
 * @param {{ obs, inputs: (collection: string|null) => Array<{ name: string, role: "game"|"camera", wii?: string, slow?: boolean }>,
 *           program?: () => string|null, enabled?: () => boolean, now?: () => number }} opts
 */
function createPictureWatch({ obs, inputs, program = () => null, enabled = () => true, now = Date.now }) {
  const seen = new Map();   // name → { role, print, darkSince, stillSince }
  let collection = null;
  let hidden = null;        // { scene, source }: the scene on air's page, switched off
  let looking = false;
  let round = 0;

  async function look() {
    if (looking || !enabled()) return;
    looking = true;
    try {
      const list = inputs(collection);
      for (const name of [...seen.keys()]) if (!list.some((i) => i.name === name)) seen.delete(name);
      const all = round++ % SLOW === 0;
      for (const { name, role, wii, slow } of list) {
        if (slow && !all) continue;
        const r = await obs.lookAt(name);
        // Not shown anywhere, or no answer: nothing is known about it.
        if (!r.ok || !r.showing) { seen.delete(name); continue; }
        const was = seen.get(name);
        const t = now();
        const same = was && r.print !== null && was.print === r.print;
        seen.set(name, {
          role, wii,
          print: r.print,
          darkSince: r.level < DARK_LEVEL ? was?.darkSince ?? t : null,
          stillSince: same ? was.stillSince ?? t : null,
        });
      }
      const scene = program();
      const r = isBairScene(scene) ? await obs.sceneItems(scene) : null;
      const off = r?.ok ? r.items.find((i) => BAIR_PAGE.test(i.source) && !i.enabled) : null;
      hidden = off ? { scene, source: off.source } : null;
    } finally {
      looking = false;
    }
  }

  return {
    start() {
      obs.onConnected(() => {
        seen.clear();
        hidden = null;
        obs.collection().then((r) => { collection = r.ok ? r.name : null; });
      });
      obs.onObsEvent("ConnectionClosed", () => { seen.clear(); hidden = null; });
      setInterval(() => { look().catch((e) => console.warn(`[obs] Couldn't check the cameras: ${e.message}`)); }, LOOK_MS).unref?.();
    },
    look,
    /** [{ name, role, wii?, darkSince, stillSince }], each time null while the picture is fine. */
    snapshot: () => [...seen].map(([name, { role, wii, darkSince, stillSince }]) => ({ name, role, ...(wii ? { wii } : {}), darkSince, stillSince })),
    hiddenPage: () => hidden,
  };
}

module.exports = { createPictureWatch, LOOK_MS, SLOW, DARK_LEVEL };
