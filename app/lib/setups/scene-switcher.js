/**
 * scene-switcher.js — what the app changes on stream by itself, with Hundred
 * Acres on. Two switches (the dock's Scene switcher), saved in
 * data/scene-switcher.json:
 *
 * **Player camera between games** (`playerCam`, on): `Game` to `Player` once the
 * game has left the picture, and back when there's one again. It goes by the
 * picture (a mirror is black with no game on), so it works for a friendlies
 * setup too, whose games aren't read. A Wii shown without the camera goes there
 * too: its stats popup is in `Player`, and nowhere in `Game`. This was Advanced Scene Switcher's job;
 * while that plugin is loaded in OBS this stands down, or the two would race.
 *
 * **Auto overlay** (`overlay`, off): the Wiis on stream are the ones with a set
 * being played. One: by itself. Two to four: together, in the `Multi` scene.
 *
 *   - Counted: a Wii with a live game, that isn't a friendlies setup, whose
 *     mirror is open, with names on its scoreboard (Main needs none). Its next
 *     game is waited for BREAK_MS, a set that's won stays WON_MS.
 *   - Main is the big one whenever it's counted; else the one that's big now.
 *   - With nobody playing, nothing changes until everything on stream has been
 *     idle or over for a while; then it's Main's player camera.
 *   - It comes before the player camera: that's only gone to with one Wii on
 *     stream, so never while another set is being played.
 *   - It waits for the stats popup to come down (POPUP_MS at most), and MIN_MS after any change.
 *   - A Wii beside Main is shown without the camera (it's looking at Main's
 *     players), unless it was last put on with it by hand.
 *   - **Putting a Wii on stream by hand turns it off.** What the operator picked
 *     is never taken away.
 *
 * Neither does anything with OBS on another scene (a break, the bracket): they
 * only ever leave `Game`, `Player` and `Multi`. Back from one with several on,
 * auto goes to `Multi`. The dock's tab is never changed.
 */

const fs = require("fs");
const path = require("path");
const { MAIN } = require("./setups");
const { writeFileAtomic } = require("../atomic-file");
const { DARK_LEVEL } = require("../picture-watch");
const { HOLD_MS } = require("../console/players");

const GAME = "Game", PLAYER = "Player";
/** A hotkey Advanced Scene Switcher registers in OBS: it's loaded. */
const PLUGIN_KEY = "startSwitcherHotkey";
/** obs-websocket's RequestProcessingFailed: it couldn't draw the screenshot. */
const NO_PICTURE = 702;

const LOOK_MS = 500;
const SETTLED_MS = 2000;    // between looks while a game is on, on its own scene: its end is told
const DARK_MS = 700;        // no picture this long with no game on: it's over
const GONE_MS = 2500;       // …with one on: more than a black frame in the game
const QUIET_MS = 60000;     // a live game whose file stopped growing: paused long, or the Wii is off
const START_MS = 4000;      // a game just started: named by now, and its mirror has a picture
const BREAK_MS = 30000;     // half the breaks in a set are under 16 seconds, nine in ten under 48
const WON_MS = 10000;
const IDLE_MS = 3 * 60000;  // no game this long: nobody is coming back
const MIN_MS = 8000;
const POPUP_MS = 60000;     // one can be set to stay up until the next game
const RETRY_MS = 5000, REFUSED_MS = 15000;

/**
 * @param {object} o
 * @param {import("./setups").Setups} o.setups
 * @param {object} o.onAir — on-air.js
 * @param {object} o.obs — obs-client.js
 * @param {() => string|null} o.program — the scene on air, null while that isn't known
 * @param {() => boolean} [o.changing] — a transition is running: a cut now would start it over
 * @param {(collection: string|null) => string|null} o.mainPicture — Main's game capture there
 * @param {(setup: object) => number|null} [o.overAt] — when our own player's last game of a Wii left the picture (players.js)
 * @param {() => boolean} [o.wanted] — Hundred Acres is on
 * @param {string|null} [o.file]
 * @param {() => void} [o.changed] — something the dock shows about this has
 */
function createSceneSwitcher({ setups, onAir, obs, program, changing = () => false, mainPicture, overAt = () => null, wanted = () => true, file = null, changed = () => {}, now = Date.now, log = (m) => console.log(`[scenes] ${m}`) }) {
  const saved = { playerCam: true, overlay: false, cams: {} };
  try {
    const v = file ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
    if (typeof v.playerCam === "boolean") saved.playerCam = v.playerCam;
    if (typeof v.overlay === "boolean") saved.overlay = v.overlay;
    if (v.cams && typeof v.cams === "object") saved.cams = v.cams;
  } catch (err) {
    if (err.code !== "ENOENT") log(`Couldn't read ${path.basename(file)}: ${err.message}`);
  }

  let plugin = false;         // Advanced Scene Switcher is loaded in OBS
  let collection = null;
  let note = null;            // why the auto overlay isn't doing what it would
  let changedAt = -Infinity;  // what's on stream last changed
  let waitUntil = 0;          // it was refused: not before then
  let uncut = null;           // { from, on, o }: the change went through but OBS refused the cut from that scene
  let away = false;           // OBS has been on a scene of the operator's
  let darkSince = null, lookedAt = -Infinity, camWait = 0;
  let looking = false, choosing = false;
  const seen = new Map();     // setup → { from: its live game began, last: it was last playing, won: since when }

  function save() {
    if (!file) return null;
    try { writeFileAtomic(file, JSON.stringify(saved, null, 2)); return null; } catch (err) {
      log(`Couldn't save ${path.basename(file)}: ${err.message}`);
      return `Not saved: ${err.message}`;
    }
  }
  const say = (text) => {
    if (text === note) return;
    note = text;
    if (text) log(text);
    changed();
  };

  const playing = (s) => !!s.state.currentGameState && s.source.quietMs() < QUIET_MS;
  const busy = () => !!onAir.snapshot().changing || changing();

  // ── The player camera between games ───────────────────────────────────────

  const camOn = () => saved.playerCam && !plugin && wanted();
  const picture = () => onAir.names()?.wiis[setups.onAir.id]?.picture ?? (setups.onAir.id === MAIN ? mainPicture(collection) : null);

  async function look() {
    const at = program();
    if (looking || !camOn() || (at !== GAME && at !== PLAYER) || setups.beside.length || busy()) { darkSince = null; return; }
    const t = now(), live = playing(setups.onAir), ended = overAt(setups.onAir);
    // Our own player's picture has just ended: OBS holds its last one, and the cut is made over that, never over black.
    const held = ended !== null && t - ended < HOLD_MS && !(live && setups.onAir.tracking);
    if (t < camWait || (!held && live && at === GAME && darkSince === null && t - lookedAt < SETTLED_MS)) return;
    looking = true;
    try {
      const name = picture();
      if (!name) return; // the clip feed's script never ran here: nothing says which capture is the game
      lookedAt = t;
      const wii = setups.onAir;
      const r = held ? { ok: true, level: 0 } : await obs.sourcePicture(name);
      // A capture with no picture at all has OBS refuse the screenshot: black
      // too. No answer, or no such source, says nothing about the game.
      if (!r.ok && r.code !== NO_PICTURE) { darkSince = null; return; }
      const has = r.ok && r.level >= DARK_LEVEL;
      darkSince = has ? null : darkSince ?? t;
      const to = has ? GAME : held || t - darkSince >= (live ? GONE_MS : DARK_MS) ? PLAYER : null;
      if (!to || to === at || program() !== at || setups.onAir !== wii || setups.beside.length || busy()) return;
      const cut = await obs.switchScene(to);
      if (cut.ok) log(to === GAME ? "A game is on: to it" : `No game on the picture: to "${PLAYER}"`);
      else { camWait = now() + RETRY_MS; log(`OBS didn't cut to "${to}": ${cut.error}`); }
    } finally {
      looking = false;
    }
  }

  // ── The auto overlay ──────────────────────────────────────────────────────

  /** What each Wii is doing, as of now. */
  function watch(t) {
    for (const s of setups.all()) {
      const w = seen.get(s) ?? { from: null, last: t, won: null };
      seen.set(s, w);
      if (playing(s)) { w.from ??= t; w.last = t; } else w.from = null;
      w.won = s.store.scoreboard().isWon ? w.won ?? t : null;
    }
    for (const s of seen.keys()) if (!setups.all().includes(s)) seen.delete(s);
  }

  const named = (s, sb) => s.id === MAIN || sb.setId != null || !!sb.crew || sb.sides.some((x) => x.players.some((p) => p.tag));

  /** Whether it has a set being played that viewers can be shown: "live", "break", or null. */
  function part(s, t) {
    const sb = s.store.scoreboard(), w = seen.get(s);
    if (!s.tracking || !named(s, sb) || onAir.mirrorShut(s)) return null;
    if (w.from !== null && !sb.reported) return t - w.from >= START_MS || setups.onStream.includes(s) ? "live" : null;
    if (!setups.onStream.includes(s)) return null; // over or between games: no reason to bring it on
    return t - (w.won ?? w.last) < (w.won !== null ? WON_MS : BREAK_MS) ? "break" : null;
  }

  /** What should be on stream: { ids, rest? }, the big one first; null to leave it as it is. */
  function choose(t) {
    const all = setups.all(), parts = new Map(all.map((s) => [s, part(s, t)]));
    if (![...parts.values()].includes("live")) {
      // Nobody is playing. Main's player camera, once whatever was on is over.
      const over = (s) => { const w = seen.get(s); return !s.tracking || onAir.mirrorShut(s) || t - (w.won ?? w.last) >= (w.won !== null ? WON_MS : IDLE_MS); };
      const { main } = setups;
      if ((setups.onAir === main && !setups.beside.length) || !main.tracking || !(saved.playerCam || plugin) || !setups.onStream.every(over)) return null;
      return { ids: [MAIN], rest: true };
    }
    const on = all.filter((s) => parts.get(s));
    const big = on.find((s) => s.id === MAIN) ?? (on.includes(setups.onAir) ? setups.onAir : on.find((s) => parts.get(s) === "live"));
    return { ids: [big, ...on.filter((s) => s !== big)].map((s) => s.id) };
  }

  async function pick() {
    const t = now();
    watch(t);
    if (choosing || !saved.overlay || !wanted()) return say(null);
    if (busy() || t < waitUntil || setups.all().length < 2) return;
    const n = onAir.names(), at = program();
    if (at === null) return say("OBS isn't connected, so nothing is changed by itself");
    if (!n) return say("The scene collection open in OBS isn't set up for more than one Wii (run app/scripts/side-setup-obs.js)");
    if (![GAME, PLAYER, n.game, n.multi?.scene].includes(at)) { away = true; return say(`OBS is on "${at}": nothing changes until it's back on a game`); }
    const want = choose(t), on = setups.onStream.map((s) => s.id).join();
    const ids = want && (want.ids.length > 1 && !n.multi ? want.ids.slice(0, 1) : want.ids);
    // Unless what's on has moved since, by us or in OBS.
    if (uncut && (uncut.from !== at || uncut.on !== on)) uncut = null;
    const same = !want || ids.join() === on;
    // Back from a break to one game, with several on.
    if (away && !uncut && same && setups.beside.length && at !== n.multi?.scene) uncut = { from: at, on, o: { id: setups.onAir.id, beside: setups.beside.map((s) => s.id), camera: setups.camera, auto: true, recut: true } };
    away = false;
    if (same && !uncut) return say(null);
    const popup = setups.onAir.store.statsShot();
    if ((!same && t - changedAt < MIN_MS) || (popup.shown && t - popup.since < POPUP_MS)) return;

    choosing = true;
    try {
      const [id, ...beside] = same ? on.split(",") : ids;
      const camera = id === MAIN || beside.length > 0 || !n.noCam || saved.cams[id] === true;
      // With nobody playing there's no picture to ask about: it goes straight to the player camera.
      const o = same ? uncut.o : { id, beside, camera, auto: true, ...(want.rest ? { sure: true, to: PLAYER } : {}) };
      const r = await onAir.put(o);
      const name = setups.get(id)?.name ?? id;
      uncut = r.ok && /didn't cut/.test(r.warning ?? "") ? { from: at, on: setups.onStream.map((s) => s.id).join(), o } : null;
      if (uncut) waitUntil = now() + RETRY_MS;
      if (r.ok) return say(uncut ? `${name} is on, but OBS didn't cut to it yet` : null);
      waitUntil = now() + (r.confirm ? RETRY_MS : REFUSED_MS);
      say(`${name} isn't on yet: ${r.error}`);
    } finally {
      choosing = false;
    }
  }

  // ──────────────────────────────────────────────────────────────────────────

  async function connected() {
    const [c, keys] = [await obs.collection(), await obs.hotkeyNames()];
    if (c.ok) collection = c.name;
    if (!keys.ok) return;
    const is = keys.names.includes(PLUGIN_KEY);
    if (is && !plugin && saved.playerCam) log("Advanced Scene Switcher is loaded in OBS, so the player camera is left to it");
    plugin = is;
    changed();
  }

  const tick = () => {
    look().catch((err) => log(`The player camera: ${err?.stack ?? err}`));
    pick().catch((err) => log(`The auto overlay: ${err?.stack ?? err}`));
  };

  return {
    start() {
      obs.onConnected(() => { connected().catch((err) => log(err.message)); });
      setups.on("on-air", () => { changedAt = now(); darkSince = null; });
      onAir.onHand(({ id, camera, beside }) => {
        if (id !== MAIN && !beside?.length && !!saved.cams[id] !== (camera !== false)) { saved.cams[id] = camera !== false; save(); }
        if (!saved.overlay) return;
        saved.overlay = false;
        save();
        log("Auto overlay is off: a Wii was put on stream by hand");
        say(null);
        changed();
      });
      setInterval(tick, LOOK_MS).unref?.();
    },
    look, pick,
    /** The scene for a Wii put on by itself with no game on, so that's never a black picture; null for the game's. */
    rest: (s) => (camOn() && s.tracking && !s.state.currentGameState ? PLAYER : null),
    /** @param {{ playerCam?: boolean, overlay?: boolean }} o */
    set(o) {
      const keys = ["playerCam", "overlay"].filter((k) => o[k] !== undefined);
      if (!keys.length || keys.some((k) => typeof o[k] !== "boolean")) return { ok: false, error: "playerCam or overlay (boolean) required" };
      away = false;
      if (!wanted()) return { ok: false, error: "Bair Necessities has its own switch, on the Channel block" };
      for (const k of keys) saved[k] = o[k];
      waitUntil = camWait = 0;
      const warning = save();
      log(keys.map((k) => `${k === "overlay" ? "Auto overlay" : "Player camera between games"} ${o[k] ? "on" : "off"}`).join(", "));
      if (!saved.overlay) note = null;
      changed();
      return { ok: true, ...(warning ? { warning } : {}) };
    },
    snapshot: () => ({ playerCam: saved.playerCam, overlay: saved.overlay, plugin, note }),
  };
}

module.exports = { createSceneSwitcher, GAME, PLAYER, BREAK_MS, WON_MS, IDLE_MS, MIN_MS, START_MS };
