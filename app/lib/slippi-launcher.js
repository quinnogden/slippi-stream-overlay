/**
 * slippi-launcher.js — where Slippi Launcher writes replays on this PC, read
 * from its own settings file, for the dock's SLP_FOLDER and preflight.
 *
 * Only the folder fields are read; the file also holds the Launcher's account,
 * which never leaves this function.
 *
 * The stream watches a console mirror's folder. With "nickname folders" on,
 * each console writes into a subfolder named after its nickname, which the
 * Launcher doesn't store, so every subfolder is offered, the one with the
 * newest replay first. Netplay's own folder (rootSlpPath, by default
 * Documents\Slippi) comes last.
 *
 * The console addresses it mirrors are read too, for the dock's
 * Wii network: a Launcher still pointed at a Wii's old address is the usual
 * "it won't connect".
 */

const fs   = require("fs");
const path = require("path");
const os   = require("os");

const MAX_FILE_BYTES = 1024 * 1024;

/**
 * @param {{ appData?: string, documents?: string }} [where] — for tests
 * @returns {{ ok: boolean, error?: string, folders: Array<{ path: string, label: string, nick: string|null, newestMs: number|null }> }}
 */
function launcherFolders(where = {}) {
  const documents = where.documents ?? path.join(os.homedir(), "Documents");
  const { config, error } = readSettings(where);
  if (error) return { ok: false, error, folders: [] };

  const found = [];
  const add = (p, label, nick = null) => { // nick: the Wii whose own folder it is
    if (typeof p !== "string" || !path.isAbsolute(p) || !isDirectory(p)) return;
    if (found.some((f) => samePath(f.path, p))) return;
    found.push({ path: p, label, nick, newestMs: newestSlp(p) });
  };

  const connections = Array.isArray(config.connections) ? config.connections.slice(0, 32) : [];
  for (const [i, c] of connections.entries()) {
    const base = c?.folderPath;
    if (typeof base !== "string" || !isDirectory(base)) continue;
    const name = typeof c.consoleNick === "string" && c.consoleNick.trim() ? c.consoleNick.trim() : `Console ${i + 1}`;
    if (c.useNicknameFolders) {
      const subs = subfolders(base).map((p) => ({ p, t: newestSlp(p) })).sort((a, b) => (b.t ?? 0) - (a.t ?? 0));
      for (const { p } of subs) add(p, `${name}'s mirror (${path.basename(p)})`, path.basename(p));
    }
    add(base, `${name}'s mirror`);
  }
  add(config.settings?.rootSlpPath || path.join(documents, "Slippi"), "Netplay replays");
  return { ok: true, folders: found };
}

/**
 * The consoles the Launcher's mirror connects to, by address.
 * @param {{ appData?: string }} [where] — for tests
 * @returns {{ ok: boolean, error?: string, consoles: Array<{ ip: string, port: number }> }}
 */
function launcherConsoles(where = {}) {
  const { config, error } = readSettings(where);
  if (error) return { ok: false, error, consoles: [] };
  const consoles = (Array.isArray(config.connections) ? config.connections.slice(0, 32) : [])
    .filter((c) => typeof c?.ipAddress === "string" && /^\d{1,3}(\.\d{1,3}){3}$/.test(c.ipAddress))
    .map((c) => ({ ip: c.ipAddress, port: Number.isInteger(c.port) ? c.port : 51441 }));
  return { ok: true, consoles };
}

/** @returns {{ config?: object, error?: string }} */
function readSettings(where) {
  const appData = where.appData ?? process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming");
  const file = path.join(appData, "Slippi Launcher", "Settings");
  try {
    if (fs.statSync(file).size > MAX_FILE_BYTES) return { error: "Slippi Launcher's settings file is unexpectedly large" };
    return { config: JSON.parse(fs.readFileSync(file, "utf8")) };
  } catch (err) {
    return { error: err.code === "ENOENT" ? "Slippi Launcher isn't set up on this PC" : `Couldn't read Slippi Launcher's settings: ${err.message}` };
  }
}

function isDirectory(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function samePath(a, b) {
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
}

function subfolders(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(dir, d.name));
  } catch {
    return [];
  }
}

/** The newest .slp's time directly in dir, or null. */
function newestSlp(dir) {
  let newest = null;
  try {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!d.isFile() || !d.name.toLowerCase().endsWith(".slp")) continue;
      const t = fs.statSync(path.join(dir, d.name)).mtimeMs;
      if (newest == null || t > newest) newest = t;
    }
  } catch { /* unreadable: no replays to show */ }
  return newest;
}

module.exports = { launcherFolders, launcherConsoles };
