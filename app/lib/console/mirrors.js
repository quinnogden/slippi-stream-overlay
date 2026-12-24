/**
 * mirrors.js — which Wiis have a mirror window open on this PC, by nickname.
 *
 * The Slippi Launcher opens one playback Dolphin per Wii and ends its window
 * title with the Wii's nickname ("… | HLE | side"), so the titles say whose are
 * open. Read with Windows' own tasklist: nothing is asked of Dolphin, the
 * Launcher or OBS. Only while there's more than one Wii (lib/setups/manage.js).
 */

const { execFile } = require("child_process");

const EVERY_MS = 5000;

/** The nicknames in tasklist's CSV, lower case. */
function nicksOf(csv) {
  return csv.split(/\r?\n/).filter((l) => l.startsWith('"Slippi Dolphin'))
    .map((l) => l.slice(l.lastIndexOf('","') + 3, l.lastIndexOf('"')))
    .filter((title) => title.includes("|"))
    .map((title) => title.split("|").at(-1).trim().toLowerCase());
}

/** @returns {Promise<string[]|null>} null: it couldn't be read, so nothing is known */
function readMirrors() {
  return new Promise((resolve) => {
    execFile("tasklist", ["/v", "/fo", "csv", "/fi", "imagename eq Slippi Dolphin.exe"], { windowsHide: true, timeout: 8000 },
      (err, out) => resolve(err ? null : nicksOf(String(out))));
  });
}

/**
 * @param {{ wanted: () => boolean, onChange: () => void, read?: () => Promise<string[]|null>, everyMs?: number }} o
 */
function createMirrors({ wanted, onChange, read = readMirrors, everyMs = EVERY_MS }) {
  let open = null;
  let looking = null;

  /** Look again now. Two at once share the one look. */
  const look = () => (looking ??= lookNow().finally(() => { looking = null; }));
  async function lookNow() {
    const now = wanted() ? await read().catch(() => null) : null;
    if (JSON.stringify(now) === JSON.stringify(open)) return;
    open = now;
    onChange();
  }

  return {
    /** Whether that Wii's mirror is open; null when it isn't known. */
    isOpen: (nick) => (open ? open.includes(String(nick).toLowerCase()) : null),
    look,
    start() { look(); setInterval(look, everyMs).unref(); },
  };
}

module.exports = { createMirrors, nicksOf };
