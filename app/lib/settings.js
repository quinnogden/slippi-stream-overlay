/**
 * settings.js — the keys and folders the dock's Setup tab saves, in the
 * gitignored data/settings.json, over config.js and config.local.js.
 *
 *   applySaved(config, file)  config.js calls it once, so everything that
 *                             requires config (the app, preflight) sees the
 *                             dock's values
 *   Settings                  the Setup tab's card: what each value is and
 *                             where it came from, saving one, and the
 *                             LuckyStats login and the upload switch kept beside
 *
 * A saved value wins; clearing it on the card (null) falls back to
 * config.local.js, then config.js. Secrets never go back to the dock — only
 * whether one is set, where from, and its last four characters.
 *
 * Written atomically (temp + rename). An unreadable file is reported and left
 * alone, never overwritten: it may hold the only copy of a key.
 */

const fs   = require("fs");
const path = require("path");

const FIELDS = {
  SLP_FOLDER:            { kind: "folder", mustExist: true },
  REPLAY_ARCHIVE_FOLDER: { kind: "folder", mustExist: false },
  STARTGG_TOKEN:         { kind: "secret" },
  LUCKYSTATS_KEY:        { kind: "secret" },
  LUCKYSTATS_UPLOAD_KEY: { kind: "secret", pattern: /^l7u_[0-9a-f]{64}$/, hint: "an upload key starts l7u_ and has 64 hex characters" },
};

// config's values before the saved ones went over them, per config object —
// what a cleared field falls back to.
const bases = new WeakMap();

function readFile(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return { ok: true, data: {} };
    return { ok: false, error: `Couldn't read ${file}: ${err.message}` };
  }
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("not an object");
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: `${file} isn't valid JSON (${err.message}) — fix or delete it; nothing will overwrite it` };
  }
}

/** Put the saved values over config. Called by config.js. */
function applySaved(config, file) {
  bases.set(config, Object.fromEntries(Object.keys(FIELDS).map((k) => [k, config[k]])));
  const read = readFile(file);
  if (!read.ok) {
    console.warn(`[settings] ${read.error}`);
    return;
  }
  for (const key of Object.keys(FIELDS)) {
    if (Object.prototype.hasOwnProperty.call(read.data.values ?? {}, key)) config[key] = read.data.values[key];
  }
}

class Settings {
  /**
   * @param {string} file — data/settings.json
   * @param {object} config — the shared config object, kept current on save
   */
  constructor(file, config) {
    this._file = file;
    this._config = config;
    this._base = bases.get(config) ?? Object.fromEntries(Object.keys(FIELDS).map((k) => [k, config[k]]));
    const read = readFile(file);
    this._broken = read.ok ? null : read.error;
    this._data = read.ok ? read.data : {};
    this._listeners = [];
  }

  /** Run fn(changedKeys) after every save. */
  onChange(fn) { this._listeners.push(fn); }

  /** The card: every field, where it comes from; secrets as set/unset only. */
  snapshot() {
    const saved = this._data.values ?? {};
    const fields = {};
    for (const [key, spec] of Object.entries(FIELDS)) {
      const fromDock = Object.prototype.hasOwnProperty.call(saved, key);
      const value = this._config[key];
      const source = fromDock ? "dock" : value ? "config" : "none";
      fields[key] = spec.kind === "secret"
        ? { kind: spec.kind, set: !!value, source, last4: value ? String(value).slice(-4) : null }
        : { kind: spec.kind, value: value || null, source, exists: value ? isDirectory(value) : false };
    }
    return { fields, error: this._broken, uploadsPaused: !!this._data.uploadsPaused };
  }

  /**
   * Save some fields. A value of null drops the dock's value (config.local.js
   * applies again). Every field is checked before any is written.
   * @param {Object<string, string|null>} patch
   */
  save(patch) {
    if (this._broken) return { ok: false, error: this._broken };
    const values = { ...(this._data.values ?? {}) };
    const changed = [];
    for (const [key, raw] of Object.entries(patch ?? {})) {
      const spec = FIELDS[key];
      if (!spec) return { ok: false, error: `Unknown setting ${key}` };
      if (raw === null) {
        if (key in values) { delete values[key]; changed.push(key); }
        continue;
      }
      const value = String(raw).trim();
      if (!value) return { ok: false, error: `${key} is empty — clear it instead to use config.local.js's` };
      if (spec.kind === "folder") {
        if (!path.isAbsolute(value)) return { ok: false, error: `${key} has to be a full path (C:\\…)` };
        if (spec.mustExist && !isDirectory(value)) return { ok: false, error: `${value} isn't a folder on this PC` };
      }
      if (spec.pattern && !spec.pattern.test(value)) return { ok: false, error: `That isn't right for ${key}: ${spec.hint}` };
      if (values[key] !== value) { values[key] = value; changed.push(key); }
    }
    if (!changed.length) return { ok: true, changed };
    const written = this._write({ ...this._data, values });
    if (!written.ok) return written;
    for (const key of changed) this._config[key] = key in values ? values[key] : this._base[key];
    this._notify(changed);
    return { ok: true, changed };
  }

  /** The LuckyStats login: { key, scope, connectedAt } or null. */
  account() { return this._data.luckystatsAccount ?? null; }

  setAccount(account) {
    const written = this._write({ ...this._data, luckystatsAccount: account ?? undefined });
    if (written.ok) this._notify(["account"]);
    return written;
  }

  /** The Replays tab's switch: sets are still kept while paused, just not sent. */
  setUploadsPaused(paused) {
    const written = this._write({ ...this._data, uploadsPaused: !!paused });
    if (written.ok) this._notify(["uploadsPaused"]);
    return written;
  }

  _write(data) {
    if (this._broken) return { ok: false, error: this._broken };
    const tmp = `${this._file}.tmp`;
    try {
      fs.mkdirSync(path.dirname(this._file), { recursive: true });
      fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
      fs.renameSync(tmp, this._file);
    } catch (err) {
      try { fs.unlinkSync(tmp); } catch { /* already gone */ }
      return { ok: false, error: `Couldn't save ${this._file}: ${err.message}` };
    }
    this._data = JSON.parse(JSON.stringify(data));
    return { ok: true };
  }

  _notify(changed) {
    for (const fn of this._listeners) {
      try { fn(changed); } catch (err) { console.warn(`[settings] Applying ${changed.join(", ")} failed: ${err.message}`); }
    }
  }
}

function isDirectory(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

module.exports = { applySaved, Settings, FIELDS };
