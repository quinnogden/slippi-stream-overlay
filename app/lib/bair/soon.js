/**
 * soon.js — SHINEY, the Starting Soon TV ("Bair Starting Soon", CH 2): what
 * its glass shows (its own screen, a break video or the room camera), and
 * three lists the dock's Soon tab edits: the main screen's items, the lower
 * third's lines and the credits.
 *
 * The main screen and the lower third each run a rotation here
 * (soon-rotation.js), and the page draws the row it's told is up (`at`), so
 * the dock can mark it and Show is exact. The credits are the page's to roll:
 * only it knows how tall they are. It's told to jump to a row, and whether to
 * roll or hold.
 *
 * The main screen's first row is the title card, which can be moved and
 * skipped but not deleted. What it says is the dock's: Auto (STARTING SOON
 * until the event's first set is under way, then BE RIGHT BACK:
 * overlays/bair/parts.js soonSign), STARTING SOON, BE RIGHT BACK or THANKS
 * FOR WATCHING. `mode` is that, or "credits" while they roll in the main
 * screen's place; `title` keeps the wording to go back to.
 *
 * Pictures are uploaded into app/data/bair-slides/ (served at
 * /assets/bair-slides/), recognised by their bytes, never their name, and
 * belong to the item saved with them: a file goes with the last item using
 * it, and one uploaded and never saved goes at the next start.
 *
 * The glass is one of three (`glass`): "cards", the page's own screen;
 * "video", the break video, an OBS media source under the page's glass
 * (scenes.js SOON_VIDEO); or "room", the room camera (scenes.js ROOM_CAM)
 * over it. Picking one turns the others off. A change is the TV changing
 * channel, as on the player TV (overlays/bair/geometry.js TV_FLIP): the page
 * takes the glass to black and OBS switches under it `switchAtMs` in. The
 * page leaves its glass clear only once OBS has said the source is on
 * (`shown`): with it missing, misnamed or OBS away, the screen comes back and
 * the dock says why (`error`), so the stream never shows an empty glass. It's
 * never saved: on each OBS connect the app says the current one, so a restart
 * puts the screen up.
 *
 * The video is a file in BAIR_VIDEO_FOLDER, picked on the Soon tab and loaded
 * into the source as it goes up. With none picked the source keeps the file
 * it was given in OBS. With Loop off, its end brings the cards back.
 *
 * Everything else is saved in app/data/bair-soon.json (atomic; an unreadable
 * file is moved to bair-soon.json.bad, never overwritten; one from before the
 * lists is converted, its original kept as bair-soon.v1.json). The page and
 * the dock hear of every change on `bair_soon` (sticky). With Hundred Acres
 * on (lib/series.js) the video and the room are refused, OBS is asked nothing
 * and the rotations stand still.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { writeFileAtomic } = require("../atomic-file");
const { createRotation } = require("./soon-rotation");

const { CHANNELS, SOON_VIDEO, ROOM_CAM, OFF } = require("./scenes");
const { showOnly, explain } = require("./obs-items");
const { TV_FLIP } = require(path.join(__dirname, "..", "..", "..", "overlays", "bair", "geometry.js"));

const SCENE = CHANNELS.find((c) => c.id === "soon").scene;
const VERSION = 2;
const TITLE = "title";      // the title card's row
const TITLES = ["auto", "soon", "brb", "thanks"];
const MODES = [...TITLES, "credits"];
/** What the glass shows, and the OBS source each but the page's own screen needs on. */
const GLASSES = ["cards", "video", "room"];
const SOURCE = { video: SOON_VIDEO, room: ROOM_CAM };
const LISTS = ["screen", "lines", "credits"];
const MAX = { screen: 40, lines: 30, credits: 30, heading: 80, body: 120, bodyLines: 6, line: 120, role: 40, name: 60, names: 20 };
const SECONDS = { min: 3, max: 300 };
const MAX_BYTES = 15 * 1024 * 1024;
const SLIDES_URL = "/assets/bair-slides/";
const PICTURE_FILE = /^[a-f0-9]{12}\.(png|jpg|gif|webp)$/;
const VIDEO_FILE = /\.(mp4|mov|mkv|webm|m4v)$/i;
const ENDED_GRACE_MS = 750;   // an end this soon after a change is the old video's

/** A picture's kind, from its first bytes. */
const KINDS = [
  { ext: ".png",  is: (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47 },
  { ext: ".jpg",  is: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: ".gif",  is: (b) => b.length > 6 && b.toString("latin1", 0, 4) === "GIF8" },
  { ext: ".webp", is: (b) => b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP" },
];

/** Typed text as the page shows it: trimmed and single-spaced. */
const clean = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
const cleanAll = (list) => (Array.isArray(list) ? list : []).map(clean).filter(Boolean);
const newId = () => crypto.randomBytes(6).toString("hex");

/** Refused with the reason, as the dock shows it. */
class Refused extends Error {}
const upTo = (what, text, max) => {
  if (text.length > max) throw new Refused(`${what} is ${text.length} characters (up to ${max})`);
  return text;
};
/** A list's seconds, or a row's own: null for the list's. */
function secondsOf(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < SECONDS.min || n > SECONDS.max) throw new Refused(`Seconds go from ${SECONDS.min} to ${SECONDS.max}`);
  return n;
}

/** "Role: a name, another" as a credit; a line with no role is a name alone. */
function creditOf(line) {
  const m = /^([^:]{1,40}):\s*(.+)$/.exec(line);
  return m ? { role: clean(m[1]), names: cleanAll(m[2].split(",")) } : { role: "", names: [line] };
}

/** A picture's name for the dock: its file name without the extension, or "Picture". */
const nameOf = (name) => String(name ?? "").replace(/\.[^.]*$/, "").replace(/\s+/g, " ").trim().slice(0, 60) || "Picture";

function createSoon({ obs, io, config = {}, series = null, file, slidesDir, seed = [], timers = { setTimeout, clearTimeout }, now = Date.now, log = console }) {
  const state = {
    version: VERSION, mode: "auto", title: "auto",
    screen: { auto: true, seconds: 10, held: null, items: [{ id: TITLE, seconds: null, skip: false }] },
    lines: { auto: true, seconds: 7, held: null, items: [] },
    credits: { auto: true, items: [] },
    video: { file: null, loop: true },
  };
  let glass = "cards";      // asked for, from the dock
  let shown = false;        // OBS said its source is on: the page clears its glass
  let error = null;         // why it isn't, for the dock
  let seq = 0;              // each change of glass, for the page's flip
  let pending = null;
  let changedAt = 0;        // when OBS last put a glass up
  let jump = { id: null, seq: 0 };   // the credit to roll from

  const on = () => !series || series.isBair();
  const turns = {
    screen: createRotation({ timers, now, onChange: () => publish() }),
    lines: createRotation({ timers, now, onChange: () => publish() }),
  };

  // ── Saving ──────────────────────────────────────────────────────────────────

  function save() {
    for (const list of ["screen", "lines"]) state[list].held = state[list].auto ? null : turns[list].at;
    try {
      writeFileAtomic(file, JSON.stringify(state, null, 2));
      return null;
    } catch (err) {
      log.warn(`[bair] couldn't save ${path.basename(file)}: ${err.message}`);
      return `Not saved: ${err.message}`;
    }
  }

  const onDisk = (f) => PICTURE_FILE.test(f ?? "") && fs.existsSync(path.join(slidesDir, f));

  function load() {
    let saved;
    try {
      saved = JSON.parse(fs.readFileSync(file, "utf8"));
      if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw new Error("not an object");
    } catch (err) {
      if (err.code === "ENOENT") return seedPictures();
      log.warn(`[bair] couldn't read ${path.basename(file)} (${err.message}): moved to ${path.basename(file)}.bad`);
      try { fs.renameSync(file, `${file}.bad`); } catch { /* left where it is: the next save replaces it */ }
      return;   // the pictures stay: the .bad file may be all that says whose they were
    }
    if (saved.version === undefined) {
      fs.copyFileSync(file, file.replace(/\.json$/, ".v1.json"));
      convert(saved);
      save();
    } else {
      restore(saved);
    }
    sweepPictures();
  }

  /** A file from before the lists: each picture, line and credit becomes a row. */
  function convert(old) {
    if (MODES.includes(old.mode)) state.mode = old.mode;
    if (TITLES.includes(old.mode)) state.title = old.mode;
    for (const s of Array.isArray(old.slides) ? old.slides : []) {
      if (onDisk(s?.file)) state.screen.items.push({ id: newId(), heading: "", body: [], image: { file: s.file, name: nameOf(s.name) }, seconds: null, skip: false });
    }
    for (const text of cleanAll(old.lines)) state.lines.items.push({ id: newId(), text, seconds: null, skip: false });
    for (const line of cleanAll(old.credits)) state.credits.items.push({ id: newId(), ...creditOf(line), skip: false });
  }

  function restore(saved) {
    state.mode = saved.mode;
    state.title = saved.title;
    for (const list of LISTS) Object.assign(state[list], saved[list]);
    Object.assign(state.video, saved.video);
    for (const item of state.screen.items) {
      if (item.image && !onDisk(item.image.file)) {
        log.warn(`[bair] the picture "${item.image.name}" is gone from ${path.basename(slidesDir)}`);
        item.image = null;
      }
    }
    state.screen.items = state.screen.items.filter((i) => i.id === TITLE || i.heading || i.body.length || i.image);
  }

  /** A first start: the logo and the sponsor, so the screen has pictures before anyone uploads one. */
  function seedPictures() {
    for (const f of seed) {
      try {
        const r = store(fs.readFileSync(f), path.basename(f));
        if (r.ok) state.screen.items.push({ id: newId(), heading: "", body: [], image: r.picture, seconds: null, skip: false });
      } catch (err) {
        log.warn(`[bair] couldn't seed ${path.basename(f)}: ${err.message}`);
      }
    }
    save();
  }

  // ── Pictures ────────────────────────────────────────────────────────────────

  /** An uploaded picture on disk, under a name of its own. */
  function store(bytes, name) {
    const kind = KINDS.find((k) => k.is(bytes));
    if (!kind) return { ok: false, error: "Not a picture: PNG, JPEG, GIF or WebP" };
    if (bytes.length > MAX_BYTES) return { ok: false, error: `Too big: ${Math.ceil(bytes.length / 1048576)} MB (up to ${MAX_BYTES / 1048576})` };
    const picture = { file: newId() + kind.ext, name: nameOf(name) };
    fs.mkdirSync(slidesDir, { recursive: true });
    fs.writeFileSync(path.join(slidesDir, picture.file), bytes);
    return { ok: true, picture };
  }

  const inUse = (f) => state.screen.items.some((i) => i.image?.file === f);
  function dropPicture(image) {
    if (!image || inUse(image.file)) return;
    try { fs.unlinkSync(path.join(slidesDir, image.file)); } catch (err) { if (err.code !== "ENOENT") log.warn(`[bair] couldn't delete ${image.file}: ${err.message}`); }
  }
  /** Uploaded and never saved with an item: gone at the next start, when no dock can still be holding one. */
  function sweepPictures() {
    let files = [];
    try { files = fs.readdirSync(slidesDir); } catch (err) { if (err.code !== "ENOENT") log.warn(`[bair] couldn't list ${path.basename(slidesDir)}: ${err.message}`); }
    for (const f of files) if (PICTURE_FILE.test(f)) dropPicture({ file: f });
  }

  // ── The video ───────────────────────────────────────────────────────────────

  /** The break videos in BAIR_VIDEO_FOLDER, by name. */
  function videos() {
    const folder = config.BAIR_VIDEO_FOLDER || null;
    if (!folder) return { ok: true, folder: null, files: [] };
    try {
      const files = fs.readdirSync(folder, { withFileTypes: true }).filter((f) => f.isFile() && VIDEO_FILE.test(f.name)).map((f) => f.name);
      return { ok: true, folder, files: files.sort((a, b) => a.localeCompare(b, "en", { numeric: true })) };
    } catch (err) {
      return { ok: false, folder, files: [], error: err.code === "ENOENT" ? `No folder ${folder}` : `Couldn't read ${folder}: ${err.message}` };
    }
  }

  /** Why the picked video can't play; null when it can, or none is picked. */
  function videoMissing(name = state.video.file) {
    if (!name) return null;
    const r = videos();
    if (!r.ok) return r.error;
    if (!r.folder) return "No Bair video folder: set it on Setup → Accounts & folders";
    return r.files.includes(name) ? null : `No "${name}" in ${r.folder}`;
  }

  /** The picked file and Loop into the source, only where they differ: setting a file starts it again. */
  async function loadVideo() {
    const missing = videoMissing();
    if (missing) return { ok: false, error: missing };
    const have = await obs.inputSettings(SOON_VIDEO);
    if (!have.ok) return have;
    const want = {};
    if (state.video.file) {
      const full = path.join(config.BAIR_VIDEO_FOLDER, state.video.file);
      if (path.resolve(have.settings.local_file || ".") !== path.resolve(full)) Object.assign(want, { is_local_file: true, local_file: full.replace(/\\/g, "/") });
    }
    if (Boolean(have.settings.looping) !== state.video.loop) want.looping = state.video.loop;
    return Object.keys(want).length ? obs.setInputSettings(SOON_VIDEO, want) : { ok: true };
  }

  // ── The glass ───────────────────────────────────────────────────────────────

  async function apply() {
    if (!on()) return;
    const want = glass, mine = seq;
    let r = want === "video" ? await loadVideo() : { ok: true };
    if (mine !== seq) return;   // a newer press is on its way
    if (r.ok) r = await showOnly(obs, SCENE, SOURCE[want] ?? null, Object.values(SOURCE));
    if (mine !== seq || want === "cards") return;   // the screen covers whatever OBS did
    changedAt = now();
    const why = r.ok ? null : explain(r.error, SOURCE[want], SCENE);
    if (why && why !== error) log.warn(`[bair] couldn't put the ${want === "video" ? "break video" : "room"} on SHINEY: ${r.error}`);
    if (shown === r.ok && error === why) return;
    shown = r.ok;
    error = why;
    publish();
  }

  /** Change the glass: the page flips to black, and OBS switches under it. */
  function flipTo(want) {
    glass = want;
    shown = false;
    error = null;
    seq++;
    if (pending) timers.clearTimeout(pending);
    pending = timers.setTimeout(() => { pending = null; apply(); }, TV_FLIP.switchAtMs);
  }
  const setGlass = (want) => { if (want !== glass) flipTo(want); };

  /** Say the glass now, with no flip to wait for: a connect, or the start. */
  function sync() {
    if (pending) { timers.clearTimeout(pending); pending = null; }
    return apply();
  }

  // ── What goes out ───────────────────────────────────────────────────────────

  const snapshot = () => ({
    mode: state.mode, title: state.title, glass, shown, error, seq,
    screen: { auto: state.screen.auto, seconds: state.screen.seconds, at: turns.screen.at,
      items: state.screen.items.map((i) => (i.image ? { ...i, image: { ...i.image, url: SLIDES_URL + i.image.file } } : i)) },
    lines: { auto: state.lines.auto, seconds: state.lines.seconds, at: turns.lines.at, items: state.lines.items },
    credits: { auto: state.credits.auto, jump, items: state.credits.items },
    video: state.video,
  });
  const publish = () => io.emit("bair_soon", snapshot());
  const turn = (list) => turns[list]?.update({ rows: state[list].items, auto: state[list].auto, seconds: state[list].seconds });
  const done = (extra = {}) => {
    const warning = save();
    publish();
    return { ok: true, ...snapshot(), ...extra, ...(warning ? { warning } : {}) };
  };

  /** One of the dock's edits: what it refuses comes back as { ok: false, error }. */
  const edit = (fn) => (body = {}) => {
    try {
      return done(fn(body));
    } catch (err) {
      if (err instanceof Refused) return { ok: false, error: err.message };
      throw err;
    }
  };
  function listOf({ list }) {
    if (!LISTS.includes(list)) throw new Refused(`No list "${list}" (${LISTS.join(", ")})`);
    return state[list];
  }
  function rowOf(body) {
    const row = listOf(body).items.find((i) => i.id === body.id);
    if (!row) throw new Refused("No such row (already deleted?)");
    return row;
  }

  /** What each list's row holds, from the dock's form. */
  const FIELDS = {
    screen({ heading, body, image }) {
      const text = { heading: upTo("The heading", clean(heading), MAX.heading), body: cleanAll(body), image: null };
      if (text.body.length > MAX.bodyLines) throw new Refused(`The body has ${text.body.length} lines (up to ${MAX.bodyLines})`);
      text.body.forEach((l) => upTo("A body line", l, MAX.body));
      if (image) {
        if (!onDisk(image.file)) throw new Refused("That picture isn't here any more: upload it again");
        text.image = { file: image.file, name: nameOf(image.name) };
      }
      if (!text.heading && !text.body.length && !text.image) throw new Refused("Nothing to show: add text or a picture");
      return text;
    },
    lines({ text }) {
      const line = upTo("The line", clean(text), MAX.line);
      if (!line) throw new Refused("Nothing to show: type a line");
      return { text: line };
    },
    credits({ role, names }) {
      const credit = { role: upTo("The role", clean(role), MAX.role), names: cleanAll(names) };
      if (!credit.names.length) throw new Refused("Add at least one name");
      if (credit.names.length > MAX.names) throw new Refused(`${credit.names.length} names (up to ${MAX.names})`);
      credit.names.forEach((n) => upTo("A name", n, MAX.name));
      return credit;
    },
  };

  load();
  turn("screen");
  turn("lines");

  return {
    start() {
      const run = () => { for (const list of Object.keys(turns)) if (on()) turns[list].start(state[list].held); else turns[list].stop(); };
      run();
      series?.onChange?.(() => { run(); publish(); });
      obs.onConnected(sync);
      obs.onObsEvent("MediaInputPlaybackEnded", ({ inputName }) => {
        if (inputName !== SOON_VIDEO || glass !== "video" || !shown || state.video.loop || now() - changedAt < ENDED_GRACE_MS) return;
        setGlass("cards");
        publish();
      });
      publish();
      sync();
    },
    snapshot,
    publish,
    /** Say the glass to OBS again (a series switch to Bair). */
    sync,
    /** The room up, or the screen again (Ctrl+Alt+R while SHINEY is on air). */
    toggleRoom() { return this.set({ glass: glass === "room" ? "cards" : "room" }); },

    /** { mode?, glass? }: each one given is changed. A title's wording puts the title card up. */
    set: edit(({ mode, glass: want }) => {
      if (mode !== undefined && !MODES.includes(mode)) throw new Refused(`No mode "${mode}" (${MODES.join(", ")})`);
      if (want !== undefined && !GLASSES.includes(want)) throw new Refused(`No glass "${want}" (${GLASSES.join(", ")})`);
      if (want !== undefined && want !== "cards" && !on()) throw new Refused(OFF);
      if (mode !== undefined) {
        state.mode = mode;
        if (mode !== "credits") { state.title = mode; turns.screen.show(TITLE); }
      }
      if (want !== undefined) setGlass(want);
    }),

    /** A row added (no id) or its text, picture and seconds replaced. */
    saveItem: edit((body) => {
      const list = listOf(body);
      const seconds = body.list === "credits" ? {} : { seconds: secondsOf(body.seconds) };
      const row = body.id === undefined ? null : rowOf(body);
      const was = row?.image;
      if (row?.id === TITLE) {
        Object.assign(row, seconds);
      } else if (row) {
        Object.assign(row, FIELDS[body.list](body), seconds);
        dropPicture(was);
      } else {
        if (list.items.length >= MAX[body.list]) throw new Refused(`Already ${MAX[body.list]} rows: delete one first`);
        list.items.push({ id: newId(), ...FIELDS[body.list](body), ...seconds, skip: false });
      }
      turn(body.list);
      return { id: row?.id ?? list.items.at(-1).id };
    }),

    skipItem: edit((body) => {
      rowOf(body).skip = Boolean(body.skip);
      turn(body.list);
    }),

    /** A row up now, skipped or not; the cards or the credits come back for it. */
    showItem: edit((body) => {
      const row = rowOf(body);
      if (body.list === "lines") return void turns.lines.show(row.id);
      if (body.list === "screen") {
        state.mode = state.title;
        turns.screen.show(row.id);
      } else {
        state.mode = "credits";
        jump = { id: row.id, seq: jump.seq + 1 };
      }
      setGlass("cards");
    }),

    removeItem: edit((body) => {
      const row = rowOf(body);
      if (row.id === TITLE) throw new Refused("The title card can be skipped, not deleted");
      const list = listOf(body);
      list.items = list.items.filter((i) => i !== row);
      dropPicture(row.image);
      turn(body.list);
    }),

    /** { list, ids }: every row's id, each once. */
    order: edit((body) => {
      const list = listOf(body), ids = body.ids;
      const byId = new Map(list.items.map((i) => [i.id, i]));
      if (!Array.isArray(ids) || ids.length !== byId.size || new Set(ids).size !== ids.length || !ids.every((id) => byId.has(id))) {
        throw new Refused("The order must name every row once (the list changed: try again)");
      }
      list.items = ids.map((id) => byId.get(id));
      turn(body.list);
    }),

    /** { list, auto?, seconds? } */
    setList: edit((body) => {
      const list = listOf(body);
      const seconds = secondsOf(body.seconds);
      if (seconds !== null && body.list !== "credits") list.seconds = seconds;
      if (body.auto !== undefined) list.auto = Boolean(body.auto);
      turn(body.list);
    }),

    /** An uploaded picture: `picture` goes back with the item it's saved in. */
    addPicture(bytes, name) {
      if (!Buffer.isBuffer(bytes) || !bytes.length) return { ok: false, error: "No picture in the upload" };
      const r = store(bytes, name);
      return r.ok ? { ok: true, picture: { ...r.picture, url: SLIDES_URL + r.picture.file } } : r;
    },

    videos,

    /** { file?, loop?, show? }: the pick, Loop, and the video on the glass from its start. */
    setVideo: edit((body) => {
      if (body.show && !on()) throw new Refused(OFF);
      const missing = body.file !== undefined || body.show ? videoMissing(body.file) : null;
      if (missing) throw new Refused(missing);
      const another = body.file !== undefined && body.file !== state.video.file;
      if (another) state.video.file = body.file;
      if (body.loop !== undefined) state.video.loop = Boolean(body.loop);
      if (glass === "video" ? another || (body.show && !shown) : body.show) flipTo("video");
      else if (glass === "video" && on()) {
        if (body.show) obs.restartMedia(SOON_VIDEO);
        else apply();
      }
    }),
  };
}

module.exports = { createSoon, MODES, GLASSES, SCENE, MAX_BYTES };
