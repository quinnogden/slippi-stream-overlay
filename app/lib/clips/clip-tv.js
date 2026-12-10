/**
 * clip-tv.js — which clip the clip feed's one media source plays, for both
 * series (docs/CLIP-FEED.md).
 *
 * "Clip Feed · Clip" is a media source the clip-feed script makes, muted, in
 * "Clip Feed · Playback" at the feed's size. Scenes crop that three ways (the
 * game and each player's camera: lib/clips/feed.js) into their holes:
 *
 *   - Bair: ZAINITH, the replay TV ("Bair Replay"; the wall nests its glass).
 *   - Hundred Acres: the break scene, under the highlights frame
 *     ("Clip Feed · Break", nested in the operator's break scene).
 *
 * Only one series is on at a time, so one engine drives the source. It plays
 * from two lists, both made of the clip library's clips (lib/clips/library.js):
 *
 *   - the last 20, which loop while the clips aren't on air (the wall's ZAINITH);
 *   - the bank: every clip saved since the clips were last shown.
 *
 * Shown means ZAINITH's camera has come to rest on it (`bair_channel`: on air,
 * not moving), or with Hundred Acres on, the program scene is the Clips tab's
 * break scene. Shown, it plays the bank, oldest first, looping; with an empty
 * bank it goes on with the last 20. When it stops being shown, the bank's
 * clips that started playing are dumped, and the clip playing finishes before
 * the last 20 take over again. The bank (which of the library's clips, and
 * whether each started) is kept in app/data/clip-tv.json.
 *
 * With Bair on it tells ZAINITH's page and the dock which clip is playing, as
 * `bair_replay`. No such source in OBS (the script not run yet) does nothing.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { NAMES } = require("./feed");

const MAX_RECENT = 20;
const MAX_BANK = 60;          // a bank that's never shown keeps its newest
const ENDED_GRACE_MS = 750;   // an end this soon after asking for a clip is the old one's

/**
 * @param {{ obs, io, library, channels?, series?, breakScene?: () => string, file: string,
 *           portraitsOf?: (character) => object|null, now?: () => number, log?: Console }} opts
 */
function createClipTv({ obs, io, library, channels = null, series = null, breakScene = () => "", file, portraitsOf = () => null, now = Date.now, log = console }) {
  const bair = () => Boolean(series?.isBair());
  let bank = [];            // [{ id, started }], oldest first
  let mode = "recent";      // which list the next clip comes from
  const after = { recent: null, bank: null };   // the id each list last played
  let playing = null;       // { list, clip } the clip the source was last given
  let askedAt = 0;
  let shown = false;
  let has = false;          // OBS has the source
  let program = null;       // OBS's program scene, as last heard

  // ── The bank, on disk ──────────────────────────────────────────────────────

  function load() {
    try {
      const d = JSON.parse(fs.readFileSync(file, "utf8"));
      bank = (Array.isArray(d.bank) ? d.bank : []).filter((b) => b && typeof b.id === "string").map((b) => ({ id: b.id, started: Boolean(b.started) })).slice(-MAX_BANK);
      if (d.after && typeof d.after.recent === "string") after.recent = d.after.recent;
    } catch (err) {
      if (err.code !== "ENOENT") log.warn(`[clips] The bank couldn't be read (${err.message}): starting with none`);
    }
  }

  function save() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ version: 1, bank, after: { recent: after.recent } }, null, 2));
      fs.renameSync(tmp, file);
    } catch (err) {
      log.warn(`[clips] The bank couldn't be saved: ${err.message}`);
    }
  }

  // ── The two lists, from the library ────────────────────────────────────────

  /** Both lists as clips, the files gone from disk left out (and dropped from the bank). */
  function lists() {
    const all = library.list();
    const byId = new Map(all.map((c) => [c.id, c]));
    const kept = bank.filter((b) => byId.has(b.id));
    if (kept.length !== bank.length) { bank = kept; save(); }
    return { recent: all.slice(-MAX_RECENT), bank: bank.map((b) => byId.get(b.id)) };
  }

  // ── What the page and the dock see ─────────────────────────────────────────

  const view = (c) => c && {
    id: c.id, savedAt: c.savedAt, combo: c.combo ?? null,
    sides: c.sides.map((s) => ({ ...s, portraits: s.character ? portraitsOf(s.character) : null })),
  };

  function snapshot() {
    const L = playing ? lists()[playing.list] : [];
    const i = playing ? L.findIndex((c) => c.id === playing.clip.id) : -1;
    return {
      playing: playing ? playing.list : null,
      index: i + 1,              // 0: not in its list any more (a dumped clip finishing)
      count: L.length,
      clip: playing ? view(playing.clip) : null,
      banked: bank.length,
    };
  }
  let sent = null;
  function publish() {
    if (!bair()) return;
    const s = snapshot();
    const json = JSON.stringify(s);
    if (json === sent) return;
    sent = json;
    io.emit("bair_replay", s);
  }

  // ── Playing ────────────────────────────────────────────────────────────────

  async function give(list, clip) {
    const same = playing && playing.clip.file === clip.file;
    playing = { list, clip };
    after[list] = clip.id;
    askedAt = now();
    publish();
    // The same file again (a list of one) doesn't restart by its settings: ask for a restart.
    const r = same
      ? await obs.restartMedia(NAMES.clip)
      : await obs.setInputSettings(NAMES.clip, { local_file: clip.file, is_local_file: true, looping: false, restart_on_activate: false, close_when_inactive: false });
    if (!r.ok) log.warn(`[clips] Couldn't play ${path.basename(clip.file)}: ${r.error}`);
  }

  async function blank() {
    if (!playing) return;
    playing = null;
    publish();
    await obs.setInputSettings(NAMES.clip, { local_file: "" });
  }

  /** The next clip in `mode`'s list, after the one it last played; looping. */
  async function next() {
    if (!has) return;
    const L = lists();
    if (mode === "bank" && !L.bank.length) mode = "recent";
    const list = L[mode];
    if (!list.length) return blank();
    const i = list.findIndex((c) => c.id === after[mode]);
    await give(mode, list[(i + 1) % list.length]);
  }
  const go = () => { next().catch((e) => log.warn(`[clips] ${e.message}`)); };

  function startedNow() {
    if (playing?.list !== "bank") return;
    const b = bank.find((x) => x.id === playing.clip.id);
    if (b && !b.started) { b.started = true; save(); }
  }

  /** The clips came on air, or went off it. */
  function setShown(now_) {
    if (now_ === shown) return;
    shown = now_;
    if (shown) {
      if (bank.length) {
        mode = "bank";
        after.bank = null;
        go();
      }
      // An empty bank: the last 20 go on as they were.
      publish();
      return;
    }
    // Off air: what was shown is dumped; the clip playing finishes, then the last 20.
    const before = bank.length;
    bank = bank.filter((b) => !b.started);
    if (bank.length !== before) {
      log.log(`[clips] ${before - bank.length} clip${before - bank.length === 1 ? "" : "s"} shown, ${bank.length} still banked`);
      save();
    }
    mode = "recent";
    publish();
  }

  /** Whether the clips are on air now, for the series that's on. */
  function judge() {
    if (bair()) {
      const s = channels?.snapshot() ?? {};
      setShown(s.onAir === "replay" && !s.moving);
    } else {
      const scene = breakScene();
      setShown(Boolean(scene) && program === scene);
    }
  }

  // ── Banking a clip ─────────────────────────────────────────────────────────

  function saved(clip) {
    bank = [...bank, { id: clip.id, started: false }].slice(-MAX_BANK);
    save();
    publish();
    if (!playing) go();
  }

  /** Whether OBS has the source and which scene is on; on (re)connecting, start the right list. */
  async function sync() {
    const r = await obs.inputSettings(NAMES.clip);
    const had = has;
    has = r.ok;
    if (!has) { playing = null; return; }
    const sc = await obs.scenes();
    if (sc.ok) program = sc.program;
    judge();
    if (!had || !playing) {
      playing = null;
      await next();
    }
  }
  const resync = () => { sync().catch((e) => log.warn(`[clips] ${e.message}`)); };

  return {
    start() {
      load();
      library.onSaved(saved);
      obs.onObsEvent("MediaInputPlaybackStarted", ({ inputName }) => { if (inputName === NAMES.clip) startedNow(); });
      obs.onObsEvent("MediaInputPlaybackEnded", ({ inputName }) => {
        if (inputName !== NAMES.clip || now() - askedAt < ENDED_GRACE_MS) return;
        startedNow();
        go();
      });
      obs.onObsEvent("CurrentProgramSceneChanged", ({ sceneName }) => { program = sceneName; if (!bair()) judge(); });
      for (const ev of ["InputCreated", "InputRemoved", "InputNameChanged"]) obs.onObsEvent(ev, resync);
      obs.onObsEvent("ConnectionClosed", () => { has = false; });
      obs.onConnected(resync);
      channels?.onChange((s) => { if (bair()) setShown(s.onAir === "replay" && !s.moving); });
      resync();
      publish();
    },
    /** A series switch, or the break scene picked on the Clips tab: judge again, and tell the page. */
    sync: () => { sent = null; judge(); publish(); },
    snapshot,
  };
}

module.exports = { createClipTv, MAX_RECENT, MAX_BANK };
