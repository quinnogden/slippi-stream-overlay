/**
 * PlayerDb — the local player database, in TSH's own `local_players.json` format.
 *
 * The file stays TSH-shaped on purpose: an array of records keyed by
 * "prefix gamerTag", with Melee mains under `mains.ssbm` as
 * `[displayName, skin, variant]`. Each machine has its own copy, so the path is
 * configuration, the file is edited in place, and it can always be handed back
 * to TSH.
 *
 * Rules that keep it handable-back:
 *   - **Unknown fields round-trip.** A record is kept as the object it was read
 *     as and only the fields this app owns are written into it.
 *   - The app's own additions go in keys TSH ignores: `startggPlayerId`,
 *     `learnedMains` (most recent first, `[displayName, skin]`) and `played`,
 *     which counts the sets a player has been seen in: { chars: { Marth:
 *     { sets, skins: { "0": sets } } }, tags: { BS: sets }, ids: [start.gg set
 *     ids already counted] }, and `lucky`, the characters LuckyStats has them
 *     on, main first, which only the matching reads. A character pinned in the dock is TSH's own `mains.ssbm`, first entry, plus
 *     `mainSetByHand`: it stays first until it's unpinned.
 *   - A fresh TSH ships the file as `{}` rather than `[]`; both read as empty.
 *   - TSH has written `mains` as the string "{}" and `prefix`/`name` as null;
 *     readers tolerate all of it rather than "fixing" records they don't touch.
 *
 * Writes are atomic (temp file + rename) and debounced, so a burst of upserts
 * from a set load is one write. They are **byte-identical to TSH's own** for
 * unchanged records — json.dumps(indent=2) escapes non-ASCII as \uXXXX, and
 * Python on Windows writes CRLF — so a save only diffs where something changed
 * (checked against the real 208-player file).
 */

const fs   = require("fs");
const os   = require("os");
const { writeFileAtomic } = require("../atomic-file");
const { matches } = require("../../public/dock/blocks");

const GAME = "ssbm";
const LEARNED_KEEP = 5;
const MAIN_KEYS = ["mains", "learnedMains", "played", "mainSetByHand"];

// What a listed character is worth in sets, for knownOf(): the first of a list
// when nobody has been counted yet, any other, and the pin on top.
const LISTED_FIRST = 3;
const LISTED = 1;
const PINNED = 2;
const LUCKY = [2, .7]; // LuckyStats' main, and its second

const SAVE_DEBOUNCE_MS = 500;

const keyOf = (prefix, tag) => `${(prefix ?? "").trim()} ${(tag ?? "").trim()}`.trim().toLowerCase();
/** A stored `[displayName, skin]` entry as { name, skin }, or null. */
const pickMain = (e) => (Array.isArray(e) && e[0] ? { name: String(e[0]), skin: Number(e[1]) || 0 } : null);
const isObject = (x) => !!x && typeof x === "object" && !Array.isArray(x);
/** The key with the highest count. */
const topOf = (counts) => Object.entries(counts ?? {}).sort((a, b) => b[1] - a[1])[0]?.[0];

class PlayerDb {
  /**
   * @param {string} file — path to local_players.json
   * @param {{ debounceMs?: number }} [opts]
   */
  constructor(file, opts = {}) {
    this._file = file;
    this._debounceMs = opts.debounceMs ?? SAVE_DEBOUNCE_MS;
    this._records = [];
    this._timer = null;
    this._eol = os.EOL;
    this.load();
  }

  get file() { return this._file; }
  get size() { return this._records.length; }

  /** (Re)read the file. A missing or unreadable file is an empty DB, logged. */
  load() {
    let raw;
    try {
      const text = fs.readFileSync(this._file, "utf8");
      // Keep the file's line endings; a fresh TSH's "{}" stub has none to copy.
      if (text.includes("\n")) this._eol = text.includes("\r\n") ? "\r\n" : "\n";
      raw = JSON.parse(text);
    } catch (err) {
      if (err.code !== "ENOENT") console.warn(`[players] Couldn't read ${this._file}: ${err.message}`);
      this._records = [];
      return;
    }
    this._records = Array.isArray(raw) ? raw.filter((r) => r && typeof r === "object") : [];
    this._foldPins();
  }

  /**
   * A `pinnedMain` (the dock's pin, which used to beat learned mains) becomes
   * the record's first `mains.ssbm` entry, below what Slippi learns — so the
   * operator's correction still stands until Slippi has seen them play.
   */
  _foldPins() {
    let changed = false;
    for (const rec of this._records) {
      if (!("pinnedMain" in rec)) continue;
      const pin = pickMain(rec.pinnedMain);
      delete rec.pinnedMain;
      if (pin) this._putMain(rec, pin);
      changed = true;
    }
    if (changed) this._scheduleSave();
  }

  // ── Lookup ──────────────────────────────────────────────────────────────────

  /**
   * The record for a start.gg player, by id first (survives a tag change), then
   * by tag (with or without prefix).
   * @param {{ playerId?: string|null, tag?: string, prefix?: string }} who
   * @returns {object|null} the live record — read only; write through the methods
   */
  find({ playerId, tag, prefix } = {}) {
    if (playerId != null) {
      const byId = this._records.find((r) => String(r.startggPlayerId ?? "") === String(playerId));
      if (byId) return byId;
    }
    if (!tag) return null;
    const full = keyOf(prefix, tag);
    const bare = keyOf("", tag);
    return this._records.find((r) => keyOf(r.prefix, r.gamerTag) === full)
      ?? this._records.find((r) => keyOf("", r.gamerTag) === bare)
      ?? null;
  }

  /**
   * Records whose prefix and tag match `text` as every search in the dock does
   * (each word, any order, accents aside), tags starting with it first.
   * @returns {object[]} live records — read only
   */
  search(text) {
    const q = String(text ?? "").trim().toLowerCase();
    if (!q) return [];
    const starts = (r) => String(r.gamerTag ?? "").toLowerCase().startsWith(q);
    const found = this._records.filter((r) => matches(`${r.prefix ?? ""} | ${r.gamerTag ?? ""}`, q));
    return [...found.filter(starts), ...found.filter((r) => !starts(r))];
  }

  /**
   * Every record with a tag, A–Z by tag — the dock's suggestions for an empty
   * name field.
   * @returns {object[]} live records — read only
   */
  byTag() {
    return this._records
      .filter((r) => String(r.gamerTag ?? "").trim())
      .sort((a, b) => String(a.gamerTag).localeCompare(String(b.gamerTag), undefined, { sensitivity: "base" }));
  }

  /**
   * Every distinct prefix and pronoun in the file, most used first (ties
   * alphabetical) — the dock's suggestions for those fields. Case-folded for
   * counting; each is shown as its most common spelling.
   * @returns {{ prefixes: string[], pronouns: string[] }}
   */
  values() {
    const tally = (key) => {
      const seen = new Map(); // folded → { count, spellings: Map }
      for (const r of this._records) {
        const v = typeof r[key] === "string" ? r[key].trim() : "";
        if (!v) continue;
        const k = v.toLowerCase();
        const e = seen.get(k) ?? { count: 0, spellings: new Map() };
        e.count++;
        e.spellings.set(v, (e.spellings.get(v) ?? 0) + 1);
        seen.set(k, e);
      }
      return [...seen.values()]
        .map((e) => ({ count: e.count, text: [...e.spellings].sort((a, b) => b[1] - a[1])[0][0] }))
        .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text))
        .map((e) => e.text);
    };
    return { prefixes: tally("prefix"), pronouns: tally("pronoun") };
  }

  /**
   * A record's handle for the dock: its position in the file. Stable for the
   * life of the process — records are only ever appended, and the file is
   * read once — and the dock sends the tag back with it, so a stale handle is
   * refused rather than editing someone else.
   */
  refOf(rec) { return this._records.indexOf(rec); }

  /** The record for a handle from refOf(), or null. */
  at(ref) { return Number.isInteger(ref) ? this._records[ref] ?? null : null; }

  /** The fields the app shows, from a record. */
  describe(rec) {
    if (!rec) return null;
    return {
      ref: this.refOf(rec),
      tag: rec.gamerTag ?? "",
      prefix: rec.prefix ?? "",
      pronoun: rec.pronoun ?? "",
      twitter: rec.twitter ?? "",
      startggPlayerId: rec.startggPlayerId ?? null,
      main: this.preferredMain(rec),
      characters: this.charactersOf(rec),
    };
  }

  /**
   * Every character a player is known on, the one their sets open on first:
   * the pin, then the most sets, then the latest played, then TSH's list.
   * `sets` is 0 for one that's only listed.
   * @returns {Array<{ name: string, skin: number, sets: number, pinned: boolean }>}
   */
  charactersOf(rec) {
    const listed = this._tshMains(rec).map(pickMain).filter(Boolean);
    const learned = (Array.isArray(rec?.learnedMains) ? rec.learnedMains : []).map(pickMain).filter(Boolean);
    const pin = rec?.mainSetByHand ? listed[0] : null;
    const all = new Map();
    for (const c of [pin, ...learned, ...listed]) if (c && !all.has(c.name)) all.set(c.name, { ...c, sets: 0, pinned: c === pin });
    for (const [name, e] of Object.entries(this._played(rec).chars)) {
      const c = all.get(name) ?? { name, skin: Number(topOf(e?.skins)) || 0, pinned: false };
      all.set(name, { ...c, sets: Number(e?.sets) || 0 });
    }
    return [...all.values()].sort((a, b) => b.pinned - a.pinned || b.sets - a.sets);
  }

  /**
   * The character to prefill for a player on set load: the pin, else the one
   * they've played the most sets on, else the first listed.
   * @returns {{ name: string, skin: number } | null}
   */
  preferredMain(rec) {
    const c = this.charactersOf(rec)[0];
    return c ? { name: c.name, skin: c.skin } : null;
  }

  /**
   * What lib/hands-off/evidence.js weighs: each character in sets (a listed
   * one counts as a few, and so does what LuckyStats says), the sets per
   * costume of it, and the sets per name tag.
   * @returns {{ characters: Array<{ name: string, weight: number, sets: number, skins: object }>, tags: object }}
   */
  knownOf(rec) {
    const played = this._played(rec);
    const list = this.charactersOf(rec);
    const counted = list.some((c) => c.sets);
    const characters = list.map((c, i) => ({
      name: c.name,
      weight: (c.sets || (i === 0 && !counted ? LISTED_FIRST : LISTED)) + (c.pinned ? PINNED : 0),
      sets: c.sets,
      // The first costume is what a list says when nobody picked one.
      skins: played.chars[c.name]?.skins ?? (c.skin ? { [c.skin]: 1 } : {}),
    }));
    (Array.isArray(rec?.lucky) ? rec.lucky : []).slice(0, LUCKY.length).forEach((name, i) => {
      const c = characters.find((x) => x.name === name);
      if (c) c.weight += LUCKY[i];
      else if (name) characters.push({ name, weight: LUCKY[i], sets: 0, skins: {} });
    });
    return { characters, tags: played.tags };
  }

  /** How many sets anybody has played under a name tag. */
  tagSets(tag) {
    return tag ? this._records.reduce((n, r) => n + (Number(this._played(r).tags[tag]) || 0), 0) : 0;
  }

  /** A record's counts, readable whatever is in the file. */
  _played(rec) {
    const p = rec?.played;
    return { chars: isObject(p?.chars) ? p.chars : {}, tags: isObject(p?.tags) ? p.tags : {}, ids: Array.isArray(p?.ids) ? p.ids : [] };
  }

  _tshMains(rec) {
    const m = rec?.mains;
    return m && typeof m === "object" && Array.isArray(m[GAME]) ? m[GAME] : [];
  }

  // ── Writes ──────────────────────────────────────────────────────────────────

  /**
   * Make sure a start.gg player has a record and it carries their start.gg id.
   * Fills only what is missing, so a hand-edited pronoun or twitter is never
   * overwritten by start.gg.
   * @param {{ playerId?: string|null, tag: string, prefix?: string }} p
   * @returns {object|null} the record
   */
  upsert(p) {
    if (!p?.tag) return null;
    let rec = this.find(p);
    let changed = false;
    if (!rec) {
      rec = { prefix: p.prefix ?? "", gamerTag: p.tag, name: "", mains: { [GAME]: [] } };
      this._records.push(rec);
      changed = true;
    }
    if (p.playerId != null && String(rec.startggPlayerId ?? "") !== String(p.playerId)) {
      rec.startggPlayerId = String(p.playerId);
      changed = true;
    }
    if (p.prefix && !rec.prefix) { rec.prefix = p.prefix; changed = true; }
    if (changed) this._scheduleSave();
    return rec;
  }

  /**
   * Set the fields the dock edits. Only listed keys are touched.
   * @param {object} rec — from find()/upsert()
   * @param {{ prefix?: string, pronoun?: string, twitter?: string }} fields
   */
  update(rec, fields) {
    if (!rec) return;
    for (const k of ["prefix", "pronoun", "twitter"]) {
      if (fields[k] !== undefined) rec[k] = String(fields[k] ?? "");
    }
    this._scheduleSave();
  }

  /**
   * Pin a character: a player's sets open on it, whatever they play, until
   * it's unpinned. It's the first of TSH's mains list; the counts are left alone.
   * @param {{ name: string, skin: number }} main
   */
  setMain(rec, main) {
    if (!rec || !main?.name) return;
    this._putMain(rec, main);
    rec.mainSetByHand = true;
    this._scheduleSave();
  }

  /** Back to the character they've played the most. */
  unpin(rec) {
    if (!rec?.mainSetByHand) return;
    delete rec.mainSetByHand;
    this._scheduleSave();
  }

  /** A character they play too, at the end of TSH's mains list. One they're already known on is left as it is. */
  addCharacter(rec, main) {
    if (!rec || !main?.name || this.charactersOf(rec).some((c) => c.name === main.name)) return;
    this._putMain(rec, main, { last: true });
    this._scheduleSave();
  }

  /** What LuckyStats has them on, main first. @param {string[]} names — display names */
  setLucky(rec, names) {
    if (!rec || JSON.stringify(rec.lucky ?? []) === JSON.stringify(names)) return;
    if (names.length) rec.lucky = names;
    else delete rec.lucky;
    this._scheduleSave();
  }

  /** Take a character off a player: the lists, the counts and the pin on it. Playing it again brings it back. */
  removeCharacter(rec, name) {
    if (!rec) return;
    const others = (e) => e?.[0] !== name;
    if (pickMain(this._tshMains(rec)[0])?.name === name) delete rec.mainSetByHand;
    if (this._tshMains(rec).length) rec.mains[GAME] = rec.mains[GAME].filter(others);
    if (Array.isArray(rec.learnedMains)) rec.learnedMains = rec.learnedMains.filter(others);
    delete this._played(rec).chars[name];
    this._scheduleSave();
  }

  /** A record's characters as they are, for putMains() (a set reported by mistake taught them something). */
  mainsOf(rec) {
    return JSON.stringify(Object.fromEntries(MAIN_KEYS.filter((k) => rec?.[k] !== undefined).map((k) => [k, rec[k]])));
  }

  /** …and put back. @param {string} saved — mainsOf()'s */
  putMains(rec, saved) {
    if (!rec) return;
    const was = JSON.parse(saved);
    for (const k of MAIN_KEYS) {
      if (was[k] === undefined) delete rec[k];
      else rec[k] = was[k];
    }
    this._scheduleSave();
  }

  /** TSH's entry is [name, skin, variant]; one per character, the new skin wins. A malformed `mains` is replaced. */
  _putMain(rec, main, { last = false } = {}) {
    const mains = isObject(rec.mains) ? rec.mains : (rec.mains = {});
    const entry = [main.name, Number(main.skin) || 0, ""];
    const rest = (Array.isArray(mains[GAME]) ? mains[GAME] : []).filter((e) => !Array.isArray(e) || e[0] !== main.name);
    mains[GAME] = last ? [...rest, entry] : [entry, ...rest];
  }

  /**
   * One set a player played, counted: each character once, with the costume
   * they ended on, and their name tag. Called once per set with the set's
   * final port mapping, by lib/players/mains-learning.js. A pin stands. A
   * start.gg set is only ever counted once, whatever is restarted or loaded again.
   * @param {object} rec
   * @param {{ chars: Array<{ name: string, skin: number }>, tag?: string|null, setId?: string|null }} set — chars least played first
   * @returns {boolean} whether it was counted
   */
  learnSet(rec, { chars, tag = null, setId = null }) {
    const seen = (chars ?? []).filter((c) => c?.name);
    if (!rec || !seen.length) return false;
    const played = this._played(rec);
    if (setId && played.ids.includes(String(setId))) return false;
    if (setId) played.ids.push(String(setId));
    rec.played = played;
    const add = (counts, key) => { counts[key] = (Number(counts[key]) || 0) + 1; };
    for (const c of seen) {
      const skin = Number(c.skin) || 0;
      const was = played.chars[c.name];
      const e = (played.chars[c.name] = { sets: Number(was?.sets) || 0, skins: isObject(was?.skins) ? was.skins : {} });
      e.sets++;
      add(e.skins, skin);
      const list = Array.isArray(rec.learnedMains) ? rec.learnedMains : [];
      rec.learnedMains = [[c.name, skin], ...list.filter((x) => x?.[0] !== c.name)].slice(0, LEARNED_KEEP);
    }
    if (tag) add(played.tags, tag);
    this._scheduleSave();
    return true;
  }

  _scheduleSave() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.saveNow(), this._debounceMs);
    this._timer.unref?.();
  }

  /**
   * Write a pending debounced save now, if there is one — on shutdown. Never
   * rewrites a file nothing changed: it's TSH's file too, and a no-op rewrite
   * would only churn it.
   */
  flush() {
    if (this._timer) this.saveNow();
  }

  /** Write now (atomic). */
  saveNow() {
    clearTimeout(this._timer);
    this._timer = null;
    try {
      writeFileAtomic(this._file, serialize(this._records, this._eol));
    } catch (err) {
      console.warn(`[players] Couldn't save ${this._file}: ${err.message}`);
    }
  }
}

/**
 * JSON exactly as TSH's json.dumps(obj, indent=2) writes it: the same
 * separators and indentation as JSON.stringify, plus ensure_ascii's \uXXXX
 * escapes — one per UTF-16 unit, which is also how Python escapes astral
 * characters (as a surrogate pair).
 */
function serialize(value, eol = "\n") {
  const json = JSON.stringify(value, null, 2)
    .replace(/[\u0080-￿]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  return eol === "\n" ? json : json.replace(/\n/g, eol);
}

module.exports = { PlayerDb, serialize };
