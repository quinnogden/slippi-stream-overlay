/**
 * clip-tv.js — which clip the clip feed's one media source plays, for both
 * series (docs/CLIP-FEED.md).
 *
 * "Clip Feed · Clip" and "Clip Feed · Clip B" are two media sources the
 * clip-feed script makes, muted, stacked in "Clip Feed · Playback" at the
 * feed's size. Scenes crop that three ways (the game and each player's
 * camera: lib/clips/feed.js) into their holes:
 *
 *   - Bair: ZAINITH, the replay TV ("Bair Replay"; the wall nests its glass).
 *   - Hundred Acres: the break scene, under the highlights frame
 *     ("Clip Feed · Break", nested in the operator's break scene).
 *
 * **Two sources, taking turns, because OBS blanks a media source for 2–5
 * frames whenever its settings change** (a new file or a new speed: it
 * destroys the player and builds another; measured 2026-12-16, 60–90ms). So
 * every change loads into the hidden one, waits for its first frame (an 8×8
 * screenshot of it), then shows it and hides the other, in that order, so a
 * frame always has one: a cut. The one taken off is emptied, so only one
 * decodes. A restart doesn't blank, but does nothing on a hidden source, and
 * neither does setting the same file again, which is why a source is
 * emptied before each load. Without "Clip Feed · Clip B" (the script not run again) it
 * plays in the one source, blanking as before.
 *
 * Only one series is on at a time, so one engine drives the sources. It plays
 * from two lists, both made of the clip library's clips (lib/clips/library.js):
 *
 *   - the last 20, which loop while the clips aren't on air (the wall's
 *     ZAINITH), if that's on for the series (`setLoop`: on for Bair, off for
 *     Hundred Acres, which shows its clips only on the break scene). Off,
 *     nothing plays and both sources are empty until the clips are on air;
 *   - the bank (the dock's "queue"): the clips saved since the last showing.
 *
 * Shown means ZAINITH's camera has come to rest on it (`bair_channel`: on air,
 * not moving), or with Hundred Acres on, the program scene is the Clips tab's
 * break scene. Shown, it plays the bank, oldest first, looping; with an empty
 * bank it goes on with the last 20, until a clip is saved, which cuts to it.
 * When it stops being shown the clip playing finishes, then the last 20 take
 * over again, and the bank stays as it was: shown again, it plays again.
 *
 * **The bank is cleared by the next clip, not by leaving** (the operator's
 * rule, 2026-12-16): the first clip saved off air after a showing dumps the
 * bank's clips that started playing (OBS's MediaInputPlaybackStarted), and
 * starts the next bank. A clip that never came up stays. With no showing in
 * between, clips just pile up (the newest 60).
 *
 * The operator steps through the list playing (`step`), slows the clip down
 * or speeds it up (`setSpeed`: the same clip at the new speed in the other
 * source, sent to where this one is, then the cut), and can empty the bank
 * (`clear`) or the last 20 (`clearRecent`: they start again from the next
 * clip saved; the library and the files stay), and take either back (`undoClear`). OBS seeks only to keyframes
 * (no decoding forward), so a speed change picks up from the keyframe before:
 * the feed's filter puts one every second (KEYFRAME_SEC, clip-feed-obs.js). A new clip plays at 100%. Changes
 * run one at a time; one pressed while another is loading replaces it.
 *
 * The bank (which of the library's clips, whether each started, and
 * whether the next clip dumps them), when the last 20 were cleared and each
 * series' loop are kept in app/data/clip-tv.json.
 *
 * It tells the dock what's playing as `clip_tv`, and with Bair on, ZAINITH's
 * page as `bair_replay` (the same snapshot). No such sources in OBS (the script
 * not run yet) does nothing.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { NAMES } = require("./feed");
const { writeFileAtomic } = require("../atomic-file");

const MAX_RECENT = 20;
const MAX_BANK = 60;          // a bank that's never shown keeps its newest
const ENDED_GRACE_MS = 750;   // an end this soon after a cut is the old clip's
/** The speeds the dock and the hotkeys step through, in percent (OBS's media source takes 1–200). */
const SPEEDS = [25, 50, 75, 100, 150, 200];
/** What both sources always have. */
const PLAYER = { is_local_file: true, looping: false, restart_on_activate: false, close_when_inactive: false, clear_on_media_end: false };
const START_WAIT_MS = 1500;   // a load that hasn't started by now goes on anyway
const FRAME_WAIT_MS = 800;    // …and one with no picture by now (a black first frame) is shown anyway
const POLL_MS = 15;
const WATCH_MS = 2000;        // how often the clip playing is checked for having got stuck
const STUCK_LOOKS = 3;        // …and how many looks in a row it hasn't moved before the next one plays
const SEEK_FROM_MS = 1500;    // nearer the start than this, a speed change starts the clip over (the seek would land on 0)
const SEEK_LANDED_MS = 1000;  // a seek has landed once the cursor is past this (keyframes ≥1s apart)…
const SEEK_WAIT_MS = 400;     // …or after this (it landed on 0)
const SEEK_SETTLE_MS = 100;   // the picture lags the cursor after a seek (~70ms measured)

/**
 * @param {{ obs, io, library, channels?, series?, breakScene?: () => string, file: string,
 *           portraitsOf?: (character) => object|null, now?: () => number, log?: Console }} opts
 */
function createClipTv({ obs, io, library, channels = null, series = null, breakScene = () => "", file, portraitsOf = () => null, now = Date.now, log = console }) {
  const bair = () => Boolean(series?.isBair());
  let bank = [];            // [{ id, started }], oldest first
  let dumpOnSave = false;   // shown since the last clip: the next one dumps what started
  let recentSince = 0;      // the last 20 were cleared then: only clips saved since are in them
  const cleared = { queue: null, recent: null };   // what each clear took, for its undo
  const loop = { "hundred-acres": false, bair: true };   // the last 20 play off air
  const loops = () => loop[bair() ? "bair" : "hundred-acres"];
  let speed = 100;          // the clip playing's, in percent
  const startWaiters = new Map();   // source → Set of resolves, for its next MediaInputPlaybackStarted
  const SOURCES = [NAMES.clip, NAMES.clipB];
  let live = 0;             // which of SOURCES is showing
  let two = false;          // OBS has both (else everything plays in SOURCES[0])
  let gen = 0;              // the newest change asked for: an older one still loading gives way
  let chain = Promise.resolve();
  let pending = 0;          // changes asked for and not done
  let mode = "recent";      // which list the next clip comes from
  const after = { recent: null, bank: null };   // the id each list last played
  let playing = null;       // { list, clip } the clip asked for last
  let cutAt = 0;
  let shown = false;
  let has = false;          // OBS has the source
  let program = null;       // OBS's program scene, as last heard

  // ── The bank, on disk ──────────────────────────────────────────────────────

  function load() {
    try {
      const d = JSON.parse(fs.readFileSync(file, "utf8"));
      bank = (Array.isArray(d.bank) ? d.bank : []).filter((b) => b && typeof b.id === "string").map((b) => ({ id: b.id, started: Boolean(b.started) })).slice(-MAX_BANK);
      dumpOnSave = d.dumpOnSave === true;
      if (d.after && typeof d.after.recent === "string") after.recent = d.after.recent;
      if (Number.isFinite(d.recentSince)) recentSince = d.recentSince;
      for (const id of Object.keys(loop)) if (typeof d.loop?.[id] === "boolean") loop[id] = d.loop[id];
    } catch (err) {
      if (err.code !== "ENOENT") log.warn(`[clips] The bank couldn't be read (${err.message}): starting with none`);
    }
  }

  function save() {
    try {
      writeFileAtomic(file, JSON.stringify({ version: 1, bank, dumpOnSave, after: { recent: after.recent }, recentSince, loop }, null, 2));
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
    return { recent: all.filter((c) => c.savedAt > recentSince).slice(-MAX_RECENT), bank: bank.map((b) => byId.get(b.id)) };
  }

  // ── What the page and the dock see ─────────────────────────────────────────

  const view = (c) => c && {
    id: c.id, savedAt: c.savedAt, combo: c.combo ?? null, file: path.basename(c.file),
    sides: c.sides.map((s) => ({ ...s, portraits: s.character ? portraitsOf(s.character) : null })),
  };

  function snapshot() {
    const both = lists();
    const L = playing ? both[playing.list] : [];
    const i = playing ? L.findIndex((c) => c.id === playing.clip.id) : -1;
    return {
      playing: playing ? playing.list : null,
      index: i + 1,              // 0: not in its list any more (a dumped clip finishing)
      count: L.length,
      clip: playing ? view(playing.clip) : null,
      banked: bank.filter((b) => !b.started).length,   // not shown yet
      queued: bank.length,       // the whole bank: what plays when it's next shown
      recent: both.recent.length,   // the last 20: how many there are, playing or not
      loop: loops(),             // the last 20 play off air (this series)
      dumpOnSave,                // the next clip saved clears what was shown
      shown,
      speed,
      ready: has,                // OBS has the media source
    };
  }
  let sent = null, sentBair = null;
  function publish() {
    const s = snapshot();
    const json = JSON.stringify(s);
    if (json !== sent) { sent = json; io.emit("clip_tv", s); }
    if (!bair()) { sentBair = null; return; }
    if (json === sentBair) return;
    sentBair = json;
    io.emit("bair_replay", s);
  }

  // ── Playing: two sources, taking turns ─────────────────────────────────────

  const sleep = (ms) => new Promise((r) => { setTimeout(r, ms).unref?.(); });

  /** Resolves on the source's next MediaInputPlaybackStarted (true), or false after `ms`. */
  function nextStart(source, ms) {
    let done;
    const promise = new Promise((resolve) => {
      done = resolve;
      if (!startWaiters.has(source)) startWaiters.set(source, new Set());
      startWaiters.get(source).add(done);
      setTimeout(() => done(false), ms).unref?.();
    });
    return { promise: promise.finally(() => startWaiters.get(source)?.delete(done)), cancel: () => done(false) };
  }

  /** Until the source shows a picture (playing, and its screenshot not black), or `ms`. */
  async function firstFrame(source, ms) {
    const until = now() + ms;
    for (;;) {
      const [st, pic] = [await obs.mediaStatus(source), await obs.sourcePicture(source)];
      if (st.ok && st.cursor > 0 && pic.ok && pic.level > 2) return true;
      if (now() >= until) return false;
      await sleep(POLL_MS);
    }
  }

  /** Until a seek has landed: the cursor past SEEK_LANDED_MS, or SEEK_WAIT_MS. */
  async function landed(source) {
    const until = now() + SEEK_WAIT_MS;
    for (;;) {
      const st = await obs.mediaStatus(source);
      if ((st.ok && st.cursor >= SEEK_LANDED_MS) || now() >= until) break;
      await sleep(POLL_MS);
    }
    await sleep(SEEK_SETTLE_MS);
  }

  /** Run changes one at a time; a change still waiting when a newer one is asked for is skipped. */
  function enqueue(fn) {
    const p = chain.then(fn);
    chain = p.catch((e) => log.warn(`[clips] ${e.message}`));
    return p;
  }
  function change(fn) {
    const my = ++gen;
    pending++;
    return enqueue(() => (my === gen ? fn(my) : { ok: true, superseded: true })).finally(() => { pending--; });
  }

  /**
   * `settings` into the hidden source; once it has a picture (and, `follow`,
   * has been sent to where the showing one is), show it and hide the other.
   */
  async function cutTo(settings, my, { follow = false } = {}) {
    const on = SOURCES[live];
    const next = two ? SOURCES[1 - live] : on;
    if (two) await obs.setSceneItemsEnabled(NAMES.playback, { [on]: true, [next]: false });
    const was = follow && !two ? await obs.mediaStatus(on) : null;   // one source: where it was, before it restarts
    // Emptied first: the same file at the same speed again wouldn't restart it.
    await obs.setInputSettings(next, { local_file: "" });
    const started = nextStart(next, START_WAIT_MS);
    const r = await obs.setInputSettings(next, { ...PLAYER, ...settings });
    if (!r.ok) { started.cancel(); return r; }
    if (!settings.local_file) { started.cancel(); return { ok: true }; }
    await started.promise;
    if (my !== gen) return { ok: true, superseded: true };
    if (follow) {
      const st = two ? await obs.mediaStatus(on) : was;
      if (st.ok && st.cursor >= SEEK_FROM_MS) {
        await obs.setMediaCursor(next, st.cursor);
        await landed(next);
      }
    }
    if (two) {
      await firstFrame(next, FRAME_WAIT_MS);
      if (my !== gen) return { ok: true, superseded: true };
      await obs.setSceneItemsEnabled(NAMES.playback, { [next]: true, [on]: false });
      live = 1 - live;
      await obs.setInputSettings(on, { local_file: "" });
    }
    cutAt = now();
    return { ok: true };
  }

  /** The clip a bank's entry is: it's been on screen. */
  function shownNow(clip) {
    if (playing?.list !== "bank" || playing.clip !== clip) return;
    const b = bank.find((x) => x.id === clip.id);
    if (b && !b.started) { b.started = true; save(); }
  }

  async function give(list, clip) {
    playing = { list, clip };
    after[list] = clip.id;
    speed = 100;
    publish();
    const r = await change((my) => cutTo({ local_file: clip.file, speed_percent: 100 }, my));
    if (!r.ok) log.warn(`[clips] Couldn't play ${path.basename(clip.file)}: ${r.error}`);
    else if (!r.superseded) shownNow(clip);
    return r;
  }

  /** Nothing playing: both sources emptied, so OBS decodes nothing. */
  async function blank() {
    playing = null;
    publish();
    await change(async () => {
      for (const s of two ? SOURCES : SOURCES.slice(0, 1)) await obs.setInputSettings(s, { local_file: "" });
      return { ok: true };
    });
  }

  /** The next clip in `mode`'s list, after the one it last played; looping. */
  async function next() {
    if (!has) return;
    const L = lists();
    if (mode === "bank" && !L.bank.length) mode = "recent";
    const list = L[mode];
    if (!list.length || resting()) return blank();
    const i = list.findIndex((c) => c.id === after[mode]);
    await give(mode, list[(i + 1) % list.length]);
  }
  const go = () => { next().catch((e) => log.warn(`[clips] ${e.message}`)); };
  /** Off air with the loop off: the last 20 don't play. */
  const resting = () => mode === "recent" && !shown && !loops();
  /** The loop or the series changed: stop the last 20, or start them, to match. */
  function settleLoop() {
    if (resting() ? playing?.list === "recent" : !playing) go();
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
      } else if (!playing) go();
      // An empty bank: the last 20 go on as they were, or start if they weren't playing.
      publish();
      return;
    }
    // Off air: the clip playing finishes, then the last 20. The bank stays
    // until the next clip saved, which dumps what was shown.
    const seen = bank.filter((b) => b.started).length;
    if (seen && !dumpOnSave) {
      dumpOnSave = true;
      save();
      log.log(`[clips] ${seen} clip${seen === 1 ? "" : "s"} shown: the next clip saved starts a new queue`);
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

  // ── A clip that can't play ─────────────────────────────────────────────────

  // The next clip comes on the playing one's end, and a file OBS can't decode
  // (cut short, or still being written) never ends: ZAINITH would sit on a
  // black glass. A clip whose place in its file hasn't moved for a few looks,
  // and that nobody paused in OBS, gives way to the next.
  let stuck = { clip: null, cursor: null, looks: 0 };
  async function watch() {
    if (!has || !playing || pending || now() - cutAt < START_WAIT_MS) { stuck = { clip: null, cursor: null, looks: 0 }; return; }
    const clip = playing.clip;
    const st = await obs.mediaStatus(SOURCES[live]);
    if (!st.ok || pending || playing?.clip !== clip) return;
    if (/PAUSED|BUFFERING|OPENING/.test(st.state ?? "")) { stuck.looks = 0; return; }
    const same = stuck.clip === clip && stuck.cursor === (st.cursor ?? null);
    stuck = { clip, cursor: st.cursor ?? null, looks: same ? stuck.looks + 1 : 0 };
    if (stuck.looks < STUCK_LOOKS) return;
    stuck = { clip: null, cursor: null, looks: 0 };
    log.warn(`[clips] ${path.basename(clip.file)} isn't playing (${st.state ?? "no state"}): on to the next`);
    await next();
  }

  // ── Banking a clip ─────────────────────────────────────────────────────────

  function saved(clip) {
    if (dumpOnSave && !shown) {
      const before = bank.length;
      bank = bank.filter((b) => !b.started);
      dumpOnSave = false;
      log.log(`[clips] A new queue: ${before - bank.length} shown clip${before - bank.length === 1 ? "" : "s"} cleared${bank.length ? `, ${bank.length} never shown kept` : ""}`);
    }
    bank = [...bank, { id: clip.id, started: false }].slice(-MAX_BANK);
    save();
    // On air with nothing banked, the last 20 were filling in: cut to the new clip.
    if (shown && mode !== "bank") {
      mode = "bank";
      after.bank = bank.at(-2)?.id ?? null;   // so the next is the new clip
      go();
      return;
    }
    publish();
    if (!playing && !resting()) go();
  }

  // ── The operator's controls ────────────────────────────────────────────────

  /** One clip on (`by` 1) or back (−1) in the list playing, looping. */
  async function step(by) {
    if (!has) return { ok: false, error: `OBS has no "${NAMES.clip}" (run app/scripts/clip-feed-obs.js)` };
    const L = lists();
    if (mode === "bank" && !L.bank.length) mode = "recent";
    const list = L[mode];
    if (resting()) return { ok: false, error: "The last 20 don't play off air (the switch in Clip playback settings)" };
    if (!list.length) return { ok: false, error: "No clips yet" };
    const at = playing?.list === mode ? list.findIndex((c) => c.id === playing.clip.id) : -1;
    const base = at >= 0 ? at : list.findIndex((c) => c.id === after[mode]);
    const j = base < 0 ? (by > 0 ? 0 : list.length - 1) : (((base + by) % list.length) + list.length) % list.length;
    await give(mode, list[j]);
    return { ok: true, ...snapshot() };
  }

  /** The clip playing's speed: "slower" | "faster" | "normal", or one of SPEEDS. */
  async function setSpeed(how) {
    if (!has || !playing) return { ok: false, error: "No clip playing" };
    const to = how === "normal" ? 100
      : how === "slower" ? (SPEEDS.filter((x) => x < speed).at(-1) ?? speed)
      : how === "faster" ? (SPEEDS.find((x) => x > speed) ?? speed)
      : Number(how);
    if (!SPEEDS.includes(to)) return { ok: false, error: `A speed is one of ${SPEEDS.join(", ")}` };
    if (to === speed) return { ok: true, already: true, ...snapshot() };
    // The same clip at the new speed in the other source, sent to where this one is.
    const clip = playing.clip;
    speed = to;
    publish();
    const r = await change((my) => cutTo({ local_file: clip.file, speed_percent: to }, my, { follow: true }));
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, ...snapshot() };
  }

  /** Empty the bank: on air, the last 20 take over at the next clip. */
  function clear() {
    const n = bank.length;
    if (n) cleared.queue = { bank, dumpOnSave };
    bank = [];
    dumpOnSave = false;
    save();
    if (mode === "bank") mode = "recent";
    publish();
    return { ok: true, cleared: n, ...snapshot() };
  }

  /** Empty the last 20: off air they stop at once, on air the clip playing finishes. */
  function clearRecent() {
    const n = lists().recent.length;
    if (n) cleared.recent = { since: recentSince, after: after.recent };
    recentSince = now();
    after.recent = null;
    save();
    if (playing?.list === "recent" && !shown) go();
    publish();
    return { ok: true, cleared: n, ...snapshot() };
  }

  /** Put back what the last clear of `list` took. Clips saved since stay, after it. */
  function undoClear(list) {
    const was = cleared[list];
    if (!was) return { ok: false, error: "Nothing to undo" };
    cleared[list] = null;
    if (list === "queue") {
      // A clip saved off air since would have dumped the ones already shown: they stay gone.
      const back = bank.length && was.dumpOnSave && !shown ? was.bank.filter((b) => !b.started) : was.bank;
      bank = [...back, ...bank].slice(-MAX_BANK);
      dumpOnSave = bank.some((b) => b.started) && (was.dumpOnSave || !shown);
      if (shown && bank.length) mode = "bank";
    } else {
      recentSince = was.since;
      after.recent ??= was.after;
    }
    save();
    publish();
    if (!playing && !resting()) go();
    return { ok: true, ...snapshot() };
  }

  /** Whether the last 20 play off air, for the series that's on. */
  function setLoop(on) {
    loop[bair() ? "bair" : "hundred-acres"] = on;
    save();
    settleLoop();
    publish();
    return { ok: true, ...snapshot() };
  }

  /**
   * Whether OBS has the sources and which scene is on; on (re)connecting, find
   * which source is showing (the one shown, else the first), make that the
   * only one, and start the right list.
   */
  async function sync() {
    const had = has;
    await enqueue(async () => {
      const a = await obs.inputSettings(NAMES.clip);
      has = a.ok;
      if (!has) { playing = null; two = false; return; }
      const b = await obs.inputSettings(NAMES.clipB);
      const wasTwo = two;
      two = b.ok;
      if (two && !wasTwo) {
        const items = await obs.sceneItems(NAMES.playback);
        const shows = (name) => Boolean(items.ok && items.items.some((i) => i.source === name && i.enabled));
        const playingIn = (name, r) => shows(name) && Boolean(r.settings?.local_file);
        live = (shows(NAMES.clipB) && !shows(NAMES.clip)) || (playingIn(NAMES.clipB, b) && !playingIn(NAMES.clip, a)) ? 1 : 0;
        await obs.setSceneItemsEnabled(NAMES.playback, { [SOURCES[live]]: true, [SOURCES[1 - live]]: false });
        await obs.setInputSettings(SOURCES[1 - live], { local_file: "" });
      }
      if (!two && !wasTwo && !had) log.warn(`[clips] OBS has no "${NAMES.clipB}": clips play in one source and blank for a moment at each change (run app/scripts/clip-feed-obs.js again)`);
    });
    if (!has) return;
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
      obs.onObsEvent("MediaInputPlaybackStarted", ({ inputName }) => {
        for (const w of startWaiters.get(inputName) ?? []) w(true);
      });
      // The clip showing ended: the next. Not while a change is loading (it replaces it anyway).
      obs.onObsEvent("MediaInputPlaybackEnded", ({ inputName }) => {
        if (inputName !== SOURCES[live] || !playing || pending || now() - cutAt < ENDED_GRACE_MS) return;
        go();
      });
      obs.onObsEvent("CurrentProgramSceneChanged", ({ sceneName }) => { program = sceneName; if (!bair()) judge(); });
      for (const ev of ["InputCreated", "InputRemoved", "InputNameChanged"]) obs.onObsEvent(ev, resync);
      obs.onObsEvent("ConnectionClosed", () => { has = false; two = false; });
      // Another scene collection: its clip sources are new, so what was
      // playing (and in which source) is forgotten, and the list starts again.
      obs.onConnected((why) => {
        if (why?.collection) { has = false; two = false; playing = null; }
        resync();
      });
      channels?.onChange((s) => { if (bair()) setShown(s.onAir === "replay" && !s.moving); });
      resync();
      publish();
      setInterval(() => { watch().catch((e) => log.warn(`[clips] ${e.message}`)); }, WATCH_MS).unref?.();
    },
    watch,
    /** A series switch, or the break scene picked on the Clips tab: judge again, and tell the page. */
    sync: () => { sent = sentBair = null; judge(); settleLoop(); publish(); },
    snapshot,
    /** Resolves once every change asked for is done (the tests). */
    idle: () => chain,
    step,
    setSpeed,
    clear,
    clearRecent,
    undoClear,
    setLoop,
  };
}

module.exports = { createClipTv, MAX_RECENT, MAX_BANK, SPEEDS, PLAYER };
