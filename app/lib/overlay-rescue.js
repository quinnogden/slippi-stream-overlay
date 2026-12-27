/**
 * overlay-rescue.js — presses Refresh for an overlay that didn't load.
 *
 * A browser source whose page failed to load (OBS opened before the app, a
 * page that lost the app mid-load) never tries again by itself. The dock has
 * always flagged one with a Refresh key; this presses it, so on the day it's
 * usually fixed before anyone reads it. A few tries, spaced out: a source
 * that still won't load has something else wrong, and the flag stays up.
 *
 * OBS refuses while it opens, closes or changes scene collection ("not
 * ready"). Nothing was refreshed, so that isn't one of the tries: it's asked
 * again a few seconds later, until OBS takes it.
 */
"use strict";

const AGAIN_MS = 60000;
const SOON_MS = 4000;
const TRIES = 3;

function createOverlayRescue({ obs, now = Date.now, log = console }) {
  const tried = new Map();   // source → { n, at }, until it loads
  return {
    /** The problems as last judged (lib/obs-health.js). */
    look(issues) {
      const broken = issues.filter((i) => i.fix?.action === "refresh-source").map((i) => i.fix.input);
      for (const name of [...tried.keys()]) if (!broken.includes(name)) tried.delete(name);
      for (const name of broken) {
        const t = tried.get(name) ?? { n: 0, at: -Infinity };
        if (t.n >= TRIES || now() - t.at < AGAIN_MS) continue;
        const mine = { n: t.n + 1, at: now() };
        tried.set(name, mine);
        obs.refreshBrowserSource(name).then((r) => {
          if (r.notReady) {
            if (tried.get(name) === mine) tried.set(name, { n: t.n, at: now() - AGAIN_MS + SOON_MS });
            return;
          }
          log.log(`[obs] The overlay "${name}" didn't load: refreshed it (${mine.n} of ${TRIES})`);
          if (!r.ok) log.warn(`[obs] Couldn't refresh "${name}": ${r.error}`);
        });
      }
    },
  };
}

module.exports = { createOverlayRescue };
