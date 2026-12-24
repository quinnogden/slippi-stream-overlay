/**
 * The dock's layout: which pages it has, which blocks are on each, and the
 * scoreboard's key row. One for each series, shared by every device.
 *
 * `app/data/dock-layout.json` (gitignored with the rest of data/). A series
 * nobody has changed isn't in it, so it gets the shipped pages
 * (public/dock/blocks.js), including the ones a later version ships.
 *
 * Each series counts its own saves (`rev`), and a save says which one it
 * started from: two devices editing at once can't overwrite each other
 * without being told, and one editing Bair never blocks one editing Hundred
 * Acres. The layouts a save replaced are kept, newest first.
 *
 * A file that can't be used is moved aside to `dock-layout.json.bad`, never
 * overwritten, and the dock opens on the shipped pages. One that can't be read
 * (something else has it open) stays where it is: nothing is saved over it
 * until it has been.
 */

const fs = require("fs");
const { writeFileAtomic, readFilePatiently } = require("./atomic-file");
const { BLOCKS, SERIES, shipped, layoutError, cleanLayout } = require("../public/dock/blocks");

const FILE_VERSION = 1;
const KEEP = 20;

class DockLayout {
  /** @param {string} file — e.g. <app>/data/dock-layout.json */
  constructor(file) {
    this.file = file;
    this._unread = null; // why the file couldn't be read, while it hasn't been
    this._saved = this._read();
  }

  /**
   * Every series' layout now; rev 0 is the shipped one. `added` is the blocks
   * the app has gained since the series was last saved: they're on no page.
   */
  snapshot() {
    return Object.fromEntries(SERIES.map((s) => [s, this._current(s)]));
  }

  /** The layouts a series' saves replaced, newest first: [{ rev, at, keys, pages }]. */
  history(series) {
    return this._saved[series]?.history ?? [];
  }

  /**
   * @param {{ series: string, rev: number, keys: string[], pages: object[] }} save — `rev` is the one it was edited from
   * @returns {{ ok: true } | { ok: false, error: string, stale?: boolean, invalid?: boolean }}
   */
  save({ series, rev, keys, pages }) {
    if (!SERIES.includes(series)) return { ok: false, invalid: true, error: `No series "${series}" (${SERIES.join(", ")})` };
    const error = layoutError({ keys, pages });
    if (error) return { ok: false, invalid: true, error };
    if (this._unread) this._saved = this._read();
    if (this._unread) return { ok: false, error: `the pages saved before can't be read (${this._unread}), so nothing was saved over them. Try again` };
    const current = this._current(series);
    if (rev !== current.rev) return { ok: false, stale: true, error: "Another device saved the layout while you were editing" };

    const replaced = this._saved[series];
    const next = {
      rev: current.rev + 1,
      at: Date.now(),
      ...cleanLayout({ keys, pages }),
      known: BLOCKS.map((b) => b.id),
      history: replaced ? [{ rev: replaced.rev, at: replaced.at, keys: replaced.keys, pages: replaced.pages }, ...replaced.history].slice(0, KEEP) : [],
    };
    const all = { ...this._saved, [series]: next };
    try {
      writeFileAtomic(this.file, JSON.stringify({ version: FILE_VERSION, series: all }, null, 2));
    } catch (err) {
      console.warn(`[dock] Couldn't save ${this.file}: ${err.message}`);
      return { ok: false, error: `Couldn't save the dock's layout: ${err.message}` };
    }
    this._saved = all;
    return { ok: true };
  }

  _current(series) {
    const saved = this._saved[series];
    if (!saved) return { rev: 0, added: [], ...shipped(series) };
    const added = BLOCKS.map((b) => b.id).filter((id) => !saved.known.includes(id));
    return { rev: saved.rev, added, keys: saved.keys, pages: saved.pages };
  }

  _read() {
    this._unread = null;
    let text;
    try {
      text = readFilePatiently(this.file);
    } catch (err) {
      if (err.code === "ENOENT") return {};
      this._unread = err.message;
      console.warn(`[dock] Couldn't read ${this.file} (${err.message}): the dock has its shipped pages`);
      return {};
    }
    try {
      const { version, series } = JSON.parse(text);
      if (version !== FILE_VERSION) throw new Error(`version ${version}, not ${FILE_VERSION}`);
      for (const [name, saved] of Object.entries(series)) {
        const error = layoutError(saved);
        if (error) throw new Error(`${name}: ${error}`);
        if (!Number.isInteger(saved.rev) || !Array.isArray(saved.known) || !Array.isArray(saved.history)) throw new Error(`${name}: no rev, known blocks or history`);
      }
      return series;
    } catch (err) {
      console.warn(`[dock] Couldn't use ${this.file} (${err.message}): moved aside to dock-layout.json.bad, the dock has its shipped pages`);
      try { fs.renameSync(this.file, `${this.file}.bad`); } catch { /* left where it is */ }
      return {};
    }
  }
}

module.exports = { DockLayout };
