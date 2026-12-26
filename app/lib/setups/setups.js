/**
 * The setups — every Wii the app runs a set on: Main, and up to three more
 * (docs/superpowers/specs/2026-12-23-side-setup-design.md).
 *
 * A **setup** is one Wii with its own scoreboard, ports, live game and game
 * folder (create-setup.js). **On air** is the one the overlays and the game
 * picture show; the **open tab** is the one the dock is changing. The two can
 * differ, and this file is the only thing that changes either.
 *
 * Up to three others can be on stream beside the one on air, small, in the page
 * that shows several (`beside`, /o/multi). Every other overlay, and the sound,
 * is the big one's: the one on air. Stats and clips are for one on stream by
 * itself (`alone()`).
 *
 * What's shared by the whole stream (one start.gg event, the player DB, OBS,
 * the replays and their uploads) is built once, and follows every scoreboard
 * through each().
 *
 * Main is always here, always first, and never saved: with nothing else added
 * the app is what it was with one Wii.
 *
 * Saved in data/setups.json: the other setups, each one's start.gg station,
 * whether its games are tracked and whether our own player draws them
 * (`player`: lib/console/players.js), which is on air, which tab is open, and the
 * tournament the operator has started (`begun`: from then on hands-off takes
 * every game for a match). Events: `begun` when that's changed,
 * `on-air` (also when only who's beside it has changed) and `open`, each (id, was); `changed` when the list, a name, a
 * station or tracking has.
 *
 * With Bair on, the others are set aside (`aside`): not running, still saved,
 * and back with Hundred Acres (manage.js).
 */

const fs = require("fs");
const path = require("path");
const { SafeEmitter } = require("../safe-emitter");
const { writeFileAtomic } = require("../atomic-file");

const MAIN = "main";
/** The Wiis' nicknames, and the ids of their setups. */
const SIDES = ["side", "side2", "side3"];
const FILE_VERSION = 1;
/** An event's tournament: "tournament/x/event/y" → "tournament/x". */
const tournamentOf = (eventSlug) => String(eventSlug ?? "").split("/event/")[0] || null;

class Setups extends SafeEmitter {
  /** @param {{ file?: string|null, log?: Function }} [opts] */
  constructor({ file = null, log = (m) => console.log(`[setups] ${m}`) } = {}) {
    super("setups");
    this._file = file;
    this._log = log;
    this._list = [];
    this._watchers = [];
    this._onAir = MAIN;
    this._beside = [];
    this._camera = true; // the one on air has the player camera
    this._open = MAIN;
    this._playing = this.read().playing; // the tournament that's been started
    /** Saved settings of setups that aren't running for now. */
    this.aside = [];
  }

  // ── Reads ───────────────────────────────────────────────────────────────────

  all() { return [...this._list]; }
  get(id) { return this._list.find((s) => s.id === id) ?? null; }
  get main() { return this.get(MAIN); }
  /** The setup the overlays show. */
  get onAir() { return this.get(this._onAir) ?? this.main; }
  /** The ones on stream with it, small, in their places. */
  get beside() { return this._beside.map((id) => this.get(id)).filter((s) => s && s !== this.onAir); }
  /** Everything on stream, the big one first. */
  get onStream() { return [this.onAir, ...this.beside]; }
  /** Whether the one on air has the player camera. */
  get camera() { return this._camera; }
  /** Whether viewers see this one, and nothing else. */
  alone(setup) { return this.onAir === setup && !this.beside.length; }

  /** The setup the dock's tab, the hotkeys and the Stream Deck change. */
  get open() { return this.get(this._open) ?? this.main; }

  /** Whether the tournament loaded has been started: another one hasn't, by itself. One for every Wii. */
  get begun() { return !!this._playing && this._playing === tournamentOf(this.main?.store.tournament().eventSlug); }

  /** The setup with this start.gg set on its scoreboard, or null. */
  withSet(setId) {
    if (setId == null) return null;
    return this._list.find((s) => String(s.store.scoreboard().setId ?? "") === String(setId)) ?? null;
  }

  // ── Following every scoreboard ──────────────────────────────────────────────

  /**
   * Run `fn(setup)` for each setup, now and as they're added. What it returns
   * is called when that setup is removed.
   * @param {(setup: object) => (Function|void)} fn
   */
  each(fn) {
    this._watchers.push(fn);
    for (const s of this._list) this._watch(s, fn);
  }

  _watch(setup, fn) {
    try {
      const undo = fn(setup);
      if (typeof undo === "function") setup._undo.push(undo);
    } catch (err) {
      this._log(`Following ${setup.name} failed: ${err?.stack ?? err}`);
    }
  }

  /** `on(event, fn)` on every setup's store: fn(setup, …the event's own arguments). */
  onEach(event, fn) {
    this.each((setup) => {
      const listener = (...args) => fn(setup, ...args);
      setup.store.on(event, listener);
      return () => setup.store.off(event, listener);
    });
  }

  // ── Changes ─────────────────────────────────────────────────────────────────

  /** @param {{ id: string, name: string, store: object }} setup — create-setup.js fills in the rest */
  add(setup) {
    if (this.get(setup.id)) throw new Error(`there's already a setup called ${setup.id}`);
    if (!this._list.length && setup.id !== MAIN) throw new Error("Main comes first");
    Object.defineProperty(setup, "_undo", { value: [], enumerable: false });
    this._list.push(setup);
    for (const fn of this._watchers) this._watch(setup, fn);
    this.emit("changed");
    return setup;
  }

  /** Take one off. Not Main, and not the one on air: something has to be. */
  remove(id) {
    const setup = this.get(id);
    if (!setup) return { ok: false, error: "There's no such setup" };
    if (id === MAIN) return { ok: false, error: "Main can't be removed" };
    if (this.onStream.includes(setup)) return { ok: false, error: `${setup.name} is on air: put another on first` };
    if (this.open === setup) this.setOpen(MAIN);
    this._list = this._list.filter((s) => s !== setup);
    for (const undo of setup._undo.reverse()) {
      try { undo(); } catch (err) { this._log(`Letting ${setup.name} go failed: ${err?.stack ?? err}`); }
    }
    this.emit("changed");
    return { ok: true, setup };
  }

  /**
   * @param {string[]} [beside] — the others shown with it, small; none is on stream by itself
   * @param {boolean} [camera] — whether its players are on the camera; several at once leave it as it was
   */
  setOnAir(id, beside = [], camera = beside.length ? this._camera : true) {
    const others = [...new Set(beside)].filter((x) => x !== id);
    if (![id, ...others].every((x) => this.get(x))) return { ok: false, error: "There's no such setup" };
    const was = this._onAir;
    if (was === id && others.join() === this._beside.join() && camera === this._camera) return { ok: true, already: true };
    this._onAir = id;
    this._beside = others;
    this._camera = camera;
    this.save();
    this.emit("on-air", id, was);
    return { ok: true };
  }

  setOpen(id) {
    if (!this.get(id)) return { ok: false, error: "There's no such setup" };
    const was = this._open;
    if (was === id) return { ok: true, already: true };
    this._open = id;
    this.save();
    this.emit("open", id, was);
    return { ok: true };
  }

  /** The operator's Start tournament, or taking it back. */
  setBegun(on) {
    const now = tournamentOf(this.main.store.tournament().eventSlug);
    if (on && !now) return { ok: false, error: "Load tonight's event first" };
    if (on === this.begun) return { ok: true, already: true };
    this._playing = on ? now : null;
    this.save();
    this._log(on ? `${now} started: every game is a match now` : "The tournament hasn't started after all");
    this.emit("begun", on);
    return { ok: true };
  }

  // ── Saving ──────────────────────────────────────────────────────────────────

  /** What was saved: the setups' own settings (`main`: { station, tracking }; sides: [{ id, name, folder, station, tracking }]), on air, beside it, whether it has the camera, the open tab, and the tournament started. */
  read() {
    const none = { main: ownOf({}), sides: [], onAir: MAIN, beside: [], camera: true, open: MAIN, playing: null };
    if (!this._file) return none;
    try {
      const v = JSON.parse(fs.readFileSync(this._file, "utf8"));
      if (v?.v !== FILE_VERSION) return none;
      const sides = (Array.isArray(v.sides) ? v.sides : []).filter((s) => SIDES.includes(s?.id) && typeof s.folder === "string" && s.folder)
        .map((s) => ({ id: s.id, name: String(s.name || s.id), folder: s.folder, ...ownOf(s) }));
      return { main: ownOf(v.main ?? {}), sides, onAir: String(v.onAir ?? MAIN), beside: Array.isArray(v.beside) ? v.beside.map(String) : [], camera: v.camera !== false, open: String(v.open ?? MAIN), playing: v.playing ? String(v.playing) : null };
    } catch (err) {
      if (err.code !== "ENOENT") this._log(`Ignoring unreadable ${path.basename(this._file)}: ${err.message}`);
      return none;
    }
  }

  save() {
    if (!this._file) return;
    const sides = [...this._list.filter((s) => s.id !== MAIN), ...this.aside].map((s) => ({ id: s.id, name: s.name, folder: s.folder, ...ownOf(s) }));
    // Main alone, with nothing started, is the app with nothing added: no file to keep.
    if (!sides.length && !this._playing && !this.main.player && !fs.existsSync(this._file)) return;
    try {
      writeFileAtomic(this._file, JSON.stringify({ v: FILE_VERSION, main: ownOf(this.main), sides, onAir: this._onAir, ...(this._beside.length ? { beside: this._beside } : {}), ...(this._camera ? {} : { camera: false }), open: this._open, ...(this._playing ? { playing: this._playing } : {}) }, null, 2));
    } catch (err) {
      this._log(`Couldn't save ${path.basename(this._file)}: ${err.message}`);
    }
  }
}

/** The settings any setup has, Main too: the start.gg station it is, whether its games are followed, and whether our own player draws them. */
const ownOf = (s) => ({ station: Number.isInteger(s.station) ? s.station : null, tracking: s.tracking !== false, ...(s.player === true ? { player: true } : {}) });

/** A module's setups: the app's, or just the one store it was given (the tests, the showcase scripts). */
function setupsOf({ setups, store }) {
  if (setups) return setups;
  const one = new Setups();
  one.add({ id: MAIN, name: "Main", store });
  return one;
}

module.exports = { Setups, setupsOf, ownOf, MAIN, SIDES };
