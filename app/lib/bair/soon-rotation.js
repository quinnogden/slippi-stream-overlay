/**
 * soon-rotation.js — which row of a list is up, and when the next one is due:
 * SHINEY's main screen and its lower third each run one (lib/bair/soon.js).
 *
 * A row is `{ id, seconds?, skip? }`. Auto-scroll on, each unskipped row gets
 * its own seconds (or the list's) in turn. `show()` puts any row up at once,
 * a skipped one too, for its full time, and the rotation carries on from
 * there. Auto-scroll off, the row up stays.
 *
 * `at` is null with nothing to show: an empty list, or every row skipped once
 * the one that was up has had its turn. The page has its own card for that.
 */
"use strict";

function createRotation({ timers = { setTimeout, clearTimeout }, now = Date.now, onChange = () => {} } = {}) {
  let rows = [];
  let auto = true;
  let seconds = 10;
  let at = null;
  let since = 0;        // when the row up started its turn
  let timer = null;
  let running = false;

  const open = (r) => !r.skip;

  /** The first unskipped row after `id` in `list`, round to `id` itself; null when every one is skipped. */
  function after(id, list = rows) {
    const from = list.findIndex((r) => r.id === id);
    return [...list.slice(from + 1), ...list.slice(0, from + 1)].find(open)?.id ?? null;
  }

  function put(id) {
    const changed = id !== at;
    at = id;
    since = now();
    return changed;
  }

  function schedule() {
    if (timer) timers.clearTimeout(timer);
    timer = null;
    if (!running || !auto || at === null || after(at) === at) return;
    const ms = (rows.find((r) => r.id === at).seconds ?? seconds) * 1000;
    timer = timers.setTimeout(() => {
      timer = null;
      put(after(at));
      schedule();
      onChange();
    }, Math.max(0, since + ms - now()));
  }

  return {
    get at() { return at; },

    /** The rows, the switch and the list's seconds as they are now. The row up keeps its place and what's left of its turn. */
    update(next) {
      const was = rows;
      if (next.auto && !auto) since = now();   // back on: a full turn for what's up
      ({ rows, auto, seconds } = next);
      if (at !== null && !rows.some((r) => r.id === at)) {
        // Deleted while up: the next row that was after it and is still here.
        const left = was.map((r) => rows.find((x) => x.id === r.id) ?? { id: r.id, skip: true });
        put(after(at, left) ?? after(null));
      } else if (at === null) {
        put(after(null));
      }
      schedule();
    },

    show(id) {
      put(id);
      schedule();
    },

    /** Run the clock, on `held` when it's still a row (what was up when the app stopped). */
    start(held = null) {
      running = true;
      put(rows.some((r) => r.id === held) ? held : at ?? after(null));
      schedule();
    },

    stop() {
      running = false;
      schedule();
    },
  };
}

module.exports = { createRotation };
