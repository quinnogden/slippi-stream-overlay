/**
 * series.js — which tournament series is on: Hundred Acres or Bair Necessities.
 *
 * The two are separate overlay families (docs/BAIR.md): Hundred Acres is the
 * theme-pack pages (/o/scoreboard, /o/side-panel, … in whichever pack
 * overlays/theme.css names), Bair its own CRT pages (/o/bair/…). Picking a
 * series is the Setup tab's Theme dropdown: "Bair Necessities" is one more
 * entry beside the packs (POST /api/theme). With Hundred Acres on, nothing of
 * Bair's runs: the app leaves the Bair scenes in OBS alone (the cameras, the
 * channel change, the Den's replay playlist), the strip's Bair rows are gone
 * and the Bair hotkeys do nothing. With Bair on, the dock hides the controls
 * only the Hundred Acres pages read (the stats popup's layouts and looks).
 * OBS isn't switched: both sets of scenes can live in one collection.
 *
 * Saved in app/data/series.json (gitignored, so it's this machine's), atomic.
 * No file, or one that can't be read, is Hundred Acres.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const SERIES = ["hundred-acres", "bair"];
const DEFAULT = "hundred-acres";

function createSeries({ file, log = console }) {
  let current = DEFAULT;
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8"))?.series;
    if (SERIES.includes(saved)) current = saved;
  } catch (err) {
    if (err.code !== "ENOENT") log.warn(`[series] couldn't read ${path.basename(file)} (${err.message}): Hundred Acres`);
  }
  const listeners = [];

  function save() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ series: current }, null, 2));
      fs.renameSync(tmp, file);
      return null;
    } catch (err) {
      return err.message;
    }
  }

  return {
    get: () => current,
    isBair: () => current === "bair",
    /** @returns {{ ok: boolean, series?: string, changed?: boolean, error?: string }} */
    set(id) {
      if (!SERIES.includes(id)) return { ok: false, error: `No series "${id}" (${SERIES.join(", ")})` };
      if (id === current) return { ok: true, series: id, changed: false };
      current = id;
      const err = save();
      // Changed for this session either way: only the save failed.
      if (err) log.warn(`[series] couldn't save ${path.basename(file)}: ${err}`);
      for (const fn of listeners) {
        try { fn(current); } catch (e) { log.error("[series] a listener threw:", e); }
      }
      return { ok: true, series: id, changed: true, ...(err ? { warning: `Not saved: ${err}` } : {}) };
    },
    onChange(fn) { listeners.push(fn); },
  };
}

module.exports = { createSeries, SERIES, DEFAULT };
