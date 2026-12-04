/**
 * soon.js — SUNBEAR, the Starting Soon TV ("Bair Starting Soon", CH 2): what
 * its glass shows (its own screen, OBS's break video or the room camera),
 * the lines its chin runs, the credits and the pictures it cycles.
 *
 * The screen's mode is the dock's: Auto (STARTING SOON until the event's
 * first set is under way, then BE RIGHT BACK: overlays/bair/parts.js
 * soonSign), or STARTING SOON, BE RIGHT BACK, THANKS FOR WATCHING or the
 * credits. The page cycles the title card with the pictures; the credits
 * roll the casters and the credit lines instead.
 *
 * The pictures are uploaded from the dock into app/data/bair-slides/ (served
 * at /assets/bair-slides/), recognised by their bytes, never their name. A
 * machine's first start seeds them with the Bair logo and sponsor.
 *
 * The glass is one of three (`glass`): "cards", the page's own screen;
 * "video", OBS's break video, a media source under the page's glass
 * (scenes.js SOON_VIDEO; the operator picks the file in OBS); or "room", the
 * room camera (scenes.js ROOM_CAM) over it. Picking one turns the others
 * off. A change is the TV changing channel, as on the player TV
 * (overlays/bair/geometry.js TV_FLIP): the page takes the glass to black and
 * OBS switches under it `switchAtMs` in. The page leaves its glass clear only
 * once OBS has said the source is on (`shown`): with it missing, misnamed or
 * OBS away, the screen comes back and the dock's card says why (`error`), so
 * the stream never shows an empty glass. It's never saved: on each OBS
 * connect the app says the current one, so a restart puts the screen up.
 *
 * Everything else is saved in app/data/bair-soon.json (atomic; an unreadable
 * file is moved to bair-soon.json.bad, never overwritten). The page and the
 * dock hear of every change on `bair_soon` (sticky). With Hundred Acres on
 * (lib/series.js) the video and the room are refused and OBS is asked nothing; the rest is
 * only the page's, which Hundred Acres doesn't use.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const { CHANNELS, SOON_VIDEO, ROOM_CAM, OFF } = require("./scenes");
const { showOnly, explain } = require("./obs-items");
const { TV_FLIP } = require(path.join(__dirname, "..", "..", "..", "overlays", "bair", "geometry.js"));

const SCENE = CHANNELS.find((c) => c.id === "soon").scene;
const MODES = ["auto", "soon", "brb", "thanks", "credits"];
/** What the glass shows, and the OBS source each but the page's own screen needs on. */
const GLASSES = ["cards", "video", "room"];
const SOURCE = { video: SOON_VIDEO, room: ROOM_CAM };
const MAX_LINES = 30;
const MAX_LINE = 120;
const MAX_SLIDES = 40;
const MAX_BYTES = 15 * 1024 * 1024;
const SLIDES_URL = "/assets/bair-slides/";

/** A picture's kind, from its first bytes. */
const KINDS = [
  { ext: ".png",  is: (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47 },
  { ext: ".jpg",  is: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: ".gif",  is: (b) => b.length > 6 && b.toString("latin1", 0, 4) === "GIF8" },
  { ext: ".webp", is: (b) => b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP" },
];

/** Typed lines as the page shows them: trimmed, single-spaced, none empty, each and all capped. */
function cleanLines(list) {
  if (!Array.isArray(list)) return null;
  return list.map((l) => String(l ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_LINE)).filter(Boolean).slice(0, MAX_LINES);
}

/** A picture's name for the dock: its file name without the extension, or "Picture". */
const nameOf = (name) => String(name ?? "").replace(/\.[^.]*$/, "").replace(/\s+/g, " ").trim().slice(0, 60) || "Picture";

function createSoon({ obs, io, series = null, file, slidesDir, seed = [], timers = { setTimeout, clearTimeout }, log = console }) {
  const state = { mode: "auto", lines: [], credits: [], slides: [] };
  let glass = "cards";      // asked for, from the dock
  let shown = false;        // OBS said its source is on: the page clears its glass
  let error = null;         // why it isn't, for the dock
  let seq = 0;              // each change of glass, for the page's flip
  let pending = null;

  const on = () => !series || series.isBair();

  function save() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
      fs.renameSync(tmp, file);
      return null;
    } catch (err) {
      log.warn(`[bair] couldn't save ${path.basename(file)}: ${err.message}`);
      return `Not saved: ${err.message}`;
    }
  }

  function load() {
    let saved;
    try {
      saved = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (err) {
      if (err.code === "ENOENT") return seedSlides();
      log.warn(`[bair] couldn't read ${path.basename(file)} (${err.message}): moved to ${path.basename(file)}.bad`);
      try { fs.renameSync(file, `${file}.bad`); } catch { /* left where it is: the next save replaces it */ }
      return;
    }
    if (MODES.includes(saved?.mode)) state.mode = saved.mode;
    state.lines = cleanLines(saved?.lines) ?? [];
    state.credits = cleanLines(saved?.credits) ?? [];
    state.slides = (Array.isArray(saved?.slides) ? saved.slides : [])
      .filter((s) => /^[a-f0-9]{12}\.(png|jpg|gif|webp)$/.test(s?.file ?? "") && fs.existsSync(path.join(slidesDir, s.file)))
      .map((s) => ({ id: s.file.split(".")[0], file: s.file, name: nameOf(s.name) }));
  }

  /** A first start: the logo and the sponsor, so the screen has pictures before anyone uploads one. */
  function seedSlides() {
    for (const f of seed) {
      try { add(fs.readFileSync(f), path.basename(f)); } catch (err) { log.warn(`[bair] couldn't seed ${path.basename(f)}: ${err.message}`); }
    }
    save();
  }

  function add(bytes, name) {
    const kind = KINDS.find((k) => k.is(bytes));
    if (!kind) return { ok: false, error: "Not a picture: PNG, JPEG, GIF or WebP" };
    if (bytes.length > MAX_BYTES) return { ok: false, error: `Too big: ${Math.ceil(bytes.length / 1048576)} MB (up to ${MAX_BYTES / 1048576})` };
    if (state.slides.length >= MAX_SLIDES) return { ok: false, error: `Already ${MAX_SLIDES} pictures: remove one first` };
    const id = crypto.randomBytes(6).toString("hex");
    const slide = { id, file: id + kind.ext, name: nameOf(name) };
    fs.mkdirSync(slidesDir, { recursive: true });
    fs.writeFileSync(path.join(slidesDir, slide.file), bytes);
    state.slides.push(slide);
    return { ok: true, slide };
  }

  async function apply() {
    if (!on()) return;
    const want = glass;
    const r = await showOnly(obs, SCENE, SOURCE[want] ?? null, Object.values(SOURCE));
    if (want !== glass || want === "cards") return;   // a newer press is on its way, or the screen covers whatever OBS did
    const why = r.ok ? null : explain(r.error, SOURCE[want], SCENE);
    if (why && why !== error) log.warn(`[bair] couldn't put the ${want === "video" ? "break video" : "room"} on SUNBEAR: ${r.error}`);
    if (shown === r.ok && error === why) return;
    shown = r.ok;
    error = why;
    publish();
  }

  /** Change the glass: the page flips to black, and OBS switches under it. */
  function setGlass(want) {
    if (want === glass) return;
    glass = want;
    shown = false;
    error = null;
    seq++;
    if (pending) timers.clearTimeout(pending);
    pending = timers.setTimeout(() => { pending = null; apply(); }, TV_FLIP.switchAtMs);
  }

  /** Say the glass now, with no flip to wait for: a connect, or the start. */
  function sync() {
    if (pending) { timers.clearTimeout(pending); pending = null; }
    return apply();
  }

  const snapshot = () => ({
    mode: state.mode, glass, shown, error, seq, lines: state.lines, credits: state.credits,
    slides: state.slides.map((s) => ({ id: s.id, name: s.name, url: SLIDES_URL + s.file })),
  });
  const publish = () => io.emit("bair_soon", snapshot());
  const done = (extra = {}) => {
    const warning = save();
    publish();
    return { ok: true, ...snapshot(), ...extra, ...(warning ? { warning } : {}) };
  };

  load();

  return {
    start() {
      obs.onConnected(sync);
      publish();
      sync();
    },
    snapshot,
    publish,
    /** Say the glass to OBS again (a series switch to Bair). */
    sync,
    /** The room up, or the screen again (Ctrl+Alt+R while SUNBEAR is on air). */
    toggleRoom() { return this.set({ glass: glass === "room" ? "cards" : "room" }); },

    /** { mode?, glass?, lines?, credits? }: each one given is changed. */
    set(body = {}) {
      if (body.mode !== undefined && !MODES.includes(body.mode)) return { ok: false, error: `No mode "${body.mode}" (${MODES.join(", ")})` };
      if (body.glass !== undefined && !GLASSES.includes(body.glass)) return { ok: false, error: `No glass "${body.glass}" (${GLASSES.join(", ")})` };
      if (body.glass !== undefined && body.glass !== "cards" && !on()) return { ok: false, error: OFF };
      const lines = body.lines === undefined ? undefined : cleanLines(body.lines);
      const credits = body.credits === undefined ? undefined : cleanLines(body.credits);
      if (lines === null || credits === null) return { ok: false, error: "Lines are a list of text" };
      if (body.mode !== undefined) state.mode = body.mode;
      if (lines) state.lines = lines;
      if (credits) state.credits = credits;
      if (body.glass !== undefined) setGlass(body.glass);
      return done();
    },

    /** An uploaded picture, last in the cycle. */
    addSlide(bytes, name) {
      if (!Buffer.isBuffer(bytes) || !bytes.length) return { ok: false, error: "No picture in the upload" };
      const r = add(bytes, name);
      return r.ok ? done({ slide: r.slide.id }) : r;
    },

    removeSlide(id) {
      const at = state.slides.findIndex((s) => s.id === id);
      if (at < 0) return { ok: false, error: "No such picture (already removed?)" };
      const [gone] = state.slides.splice(at, 1);
      try { fs.unlinkSync(path.join(slidesDir, gone.file)); } catch (err) { if (err.code !== "ENOENT") log.warn(`[bair] couldn't delete ${gone.file}: ${err.message}`); }
      return done();
    },

    /** The cycle's order: every picture's id, each once. */
    orderSlides(ids) {
      const byId = new Map(state.slides.map((s) => [s.id, s]));
      if (!Array.isArray(ids) || ids.length !== byId.size || new Set(ids).size !== ids.length || !ids.every((id) => byId.has(id))) {
        return { ok: false, error: "The order must name every picture once (the list changed: reload it)" };
      }
      state.slides = ids.map((id) => byId.get(id));
      return done();
    },
  };
}

module.exports = { createSoon, MODES, GLASSES, SCENE, MAX_BYTES, cleanLines };
