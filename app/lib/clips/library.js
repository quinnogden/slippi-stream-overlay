/**
 * library.js — every clip saved from the clip feed, in one list
 * (app/data/clips.json), with what was on the scoreboard when it was saved.
 *
 * A clip is saved by the combo clipper or by hand (Ctrl+Shift+C, the dock's
 * Save clip): lib/clip-recorder.js asks OBS, then adds the file here.
 * Each clip keeps:
 *
 *   { id, file, savedAt, by: "clipper" | "hand", setId, round,
 *     sides: [{ tag, prefix, pronoun, character }, …], combo }
 *
 * `combo` is the side (0 left, 1 right) whose combo the clipper saved, else
 * null. A doubles side is its team's name (or its players' tags) with no
 * character. Everything that shows clips hears `onSaved` (lib/clips/clip-tv.js:
 * ZAINITH's and the break's bank). A file gone from disk is dropped the next
 * time the list is read.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { writeFileAtomic } = require("../atomic-file");

const MAX_CLIPS = 200;

/** A side as a clip keeps it: the scoreboard's names and character at the save. */
function sideAtSave(side, doubles = false) {
  const players = side?.players ?? [];
  if (doubles) {
    const tags = players.map((p) => p?.tag).filter(Boolean);
    return { tag: String(side?.teamName || tags.join(" & ")), prefix: "", pronoun: "", character: null };
  }
  const p = players[0] ?? {};
  const c = p.character;
  return {
    tag: String(p.tag ?? ""), prefix: String(p.prefix ?? ""), pronoun: String(p.pronoun ?? ""),
    character: c?.codename ? { codename: c.codename, name: c.name ?? null, skin: Number(c.skin) || 0 } : null,
  };
}

const isClip = (c) => c && typeof c.id === "string" && typeof c.file === "string" && Array.isArray(c.sides);

/**
 * @param {{ store, file: string, exists?: (file: string) => boolean, now?: () => number, log?: Console }} opts
 */
function createClipLibrary({ store, file, exists = fs.existsSync, now = Date.now, log = console }) {
  let clips = [];          // oldest first
  const listeners = [];

  try {
    const d = JSON.parse(fs.readFileSync(file, "utf8"));
    clips = (Array.isArray(d.clips) ? d.clips : []).filter(isClip).slice(-MAX_CLIPS);
  } catch (err) {
    if (err.code !== "ENOENT") log.warn(`[clips] ${path.basename(file)} couldn't be read (${err.message}): starting with none`);
  }

  function save() {
    try {
      writeFileAtomic(file, JSON.stringify({ version: 1, clips }, null, 2));
    } catch (err) {
      log.warn(`[clips] The clip list couldn't be saved: ${err.message}`);
    }
  }

  /**
   * A clip OBS saved: kept with the scoreboard as it is now, and told to every listener.
   * @param {{ path: string, by?: "clipper" | "hand", combo?: 0 | 1 | null, of?: object }} saved — of: the scoreboard
   *   it's a clip of, when that isn't Main's (lib/setups/)
   */
  function add({ path: file_, by = "hand", combo = null, of = store }) {
    if (!file_) return null;
    const sb = of.scoreboard();
    const clip = {
      id: `${now()}-${path.basename(file_)}`,
      file: file_,
      savedAt: now(),
      by: by === "clipper" ? "clipper" : "hand",
      setId: sb.setId ?? null,
      round: sb.round || "",
      sides: [0, 1].map((i) => sideAtSave(sb.sides[i], sb.isDoubles)),
      combo: combo === 0 || combo === 1 ? combo : null,
    };
    clips = [...clips, clip].slice(-MAX_CLIPS);
    save();
    for (const fn of listeners) {
      try { fn(clip); } catch (e) { log.warn(`[clips] a clip-saved listener threw: ${e.message}`); }
    }
    return clip;
  }

  /** Every clip whose file is still there, oldest first. */
  function list() {
    const kept = clips.filter((c) => exists(c.file));
    if (kept.length !== clips.length) { clips = kept; save(); }
    return clips.slice();
  }

  return {
    add,
    list,
    /** Hear each clip as it's added. */
    onSaved: (fn) => { listeners.push(fn); },
  };
}

module.exports = { createClipLibrary, sideAtSave, MAX_CLIPS };
