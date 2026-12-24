/**
 * writeFileAtomic — write a file whole or not at all: to `<file>.tmp`, then
 * renamed over the file, so an app killed mid-write leaves the previous copy
 * rather than half a file that reads as corrupt.
 * readFilePatiently — read one, waiting while it's busy.
 *
 * On Windows the rename, or a read, fails for a moment while something else has
 * the file open — OneDrive syncing it (the repo lives under OneDrive), an
 * antivirus scan, the search indexer. That's retried for up to ~1s, then
 * thrown: before, each caller logged it and that save was lost until the next
 * change.
 */

const fs   = require("fs");
const path = require("path");

const BUSY = new Set(["EPERM", "EACCES", "EBUSY"]);
const RETRY_MS = [25, 50, 100, 200, 300, 400];
const pause = new Int32Array(new SharedArrayBuffer(4));

/** Run `attempt`, again while the file is busy; throws what it throws in the end. */
function whileBusy(attempt) {
  for (let n = 0; ; n++) {
    try {
      return attempt();
    } catch (err) {
      if (!BUSY.has(err.code) || n >= RETRY_MS.length) throw err;
      Atomics.wait(pause, 0, 0, RETRY_MS[n]);
    }
  }
}

/** @returns {string} the file's text */
const readFilePatiently = (file) => whileBusy(() => fs.readFileSync(file, "utf8"));

/**
 * @param {string} file
 * @param {string|Buffer|Uint8Array} data
 * @param {object|string} [opts] — fs.writeFileSync's options (encoding, mode)
 */
function writeFileAtomic(file, data, opts) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, data, opts);
  try {
    whileBusy(() => fs.renameSync(tmp, file));
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch { /* already gone */ }
    throw err;
  }
}

module.exports = { writeFileAtomic, readFilePatiently };
