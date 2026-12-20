/**
 * channels.js — changing the Bair channel: the camera pulls back to the wall
 * and pushes into the next set (docs/BAIR.md, phase 5).
 *
 * A channel rests on its real scene ("Bair Gameplay", "Bair Player TV",
 * "Bair Bracket", "Bair Commentary", "Bair Replay", or "Bair Den", the wall
 * itself). One change is up to four
 * program switches, each waited out before the next:
 *
 *   1. cut   the real scene → its camera (the same picture: the set fills the frame)
 *   2. move  → "Bair Den", the wall at 1:1 (OBS's Move transition, "Bair Move")
 *   3. move  → the next set's camera
 *   4. rest  → its real scene: a cut (every set's front on the wall is its
 *            whole scene, so the camera at full zoom is the same picture)
 *
 * Move alone would pan straight across the wall at full zoom; through the
 * wide shot it reads as a pull back and a push in. Every switch, a cut too,
 * is over when OBS says its transition ended: SceneTransitionEnded after the
 * SceneTransitionStarted it caused, never on a timer of its own (a timer only
 * stops a lost event from hanging the change). A cut's program change comes
 * ~15ms before its end, and the next switch sent in between swaps the
 * transition mid-cut: the cut's late end was taken for the move's, which then
 * ended at once and left every later step one behind (seen on the stream PC,
 * 2026-12-17). The operator's own transition and
 * its duration are put back when the change ends.
 *
 * A press while the camera is still pulling back changes where it goes
 * next; a press once it's pushing in is refused, so a burst of presses is
 * never a queue of moves. From a scene that isn't Bair's the change is one
 * cut. OBS's own scene buttons still work: the cameras pan between each
 * other directly.
 *
 * Without the Move transition (the plugin missing or broken on a new OBS)
 * a change is one fade straight to the real scene, a cut if OBS has no
 * Fade: the wall's zoom is lost, the channels aren't. The cameras aren't
 * needed then, and the dock says why the zoom is off.
 *
 * Talks to OBS through obs-client.js, which needs the connection open (Watch
 * OBS or the clipper on). Tells the dock what's on air and what's missing
 * as `bair_channel`, and anything in the app that asks (`onChange`: ZAINITH's
 * clips change list when the camera comes to rest on it).
 */
"use strict";

const { CHANNELS, MOVE, OFF } = require("./scenes");

const MOVE_MS = 1200;          // each hop; config.BAIR_MOVE_MS overrides
const CUT_SETTLE_MS = 600;     // a cut whose end OBS never says is taken as done after this
const MOVE_SLACK_MS = 4000;    // …and a move, after its own length plus this
const FADE_MS = 300;           // the change with no Move transition

const byId = Object.fromEntries(CHANNELS.map((c) => [c.id, c]));

/** The channel a program scene belongs to (its real scene or its camera), or null. */
function channelOf(sceneName) {
  return CHANNELS.find((c) => c.scene === sceneName || c.camera === sceneName)?.id ?? null;
}

/**
 * The switches from `program` to channel `to`, as [{ scene, how, phase }]:
 * how is "cut" | "move" | "rest" | "fade", phase "out" (pulling back) or "in".
 * `moves` false: no Move transition, so one fade straight there.
 * Pure, so the rules are testable without OBS.
 */
function plan(program, to, moves = true) {
  const target = byId[to];
  if (!moves) return program === target.scene ? [] : [{ scene: target.scene, how: "fade", phase: "in" }];
  const from = channelOf(program);
  if (!from) return [{ scene: target.scene, how: "cut", phase: "in" }];
  if (from === to) return program === target.scene ? [] : [{ scene: target.scene, how: "cut", phase: "in" }];
  const steps = [];
  if (from !== "den") {
    if (program === byId[from].scene) steps.push({ scene: byId[from].camera, how: "cut", phase: "out" });
    steps.push({ scene: byId.den.scene, how: "move", phase: "out" });
  }
  if (to !== "den") {
    steps.push({ scene: target.camera, how: "move", phase: "in" });
    steps.push({ scene: target.scene, how: "rest", phase: "in" });
  }
  return steps;
}

/** `series` (lib/series.js): with Hundred Acres on, the row is hidden and a change refused. */
function createChannels({ obs, io, config = {}, series = null, timers = { setTimeout, clearTimeout }, log = console }) {
  const on = () => !series || series.isBair();
  const moveMs = Number(config.BAIR_MOVE_MS) > 0 ? Number(config.BAIR_MOVE_MS) : MOVE_MS;
  let connected = false;
  let scenes = new Set();
  let program = null;
  let transitions = [];          // [{ name, kind }]
  let moving = null;             // { target, phase }
  let lastError = null;
  const waiters = new Set();     // ({ event, data }) => bool: true when it's what they waited for

  const bairScenes = () => [...scenes].filter((s) => s.startsWith("Bair"));
  const kindOf = (kind) => transitions.find((t) => t.kind === kind)?.name ?? null;

  const moves = () => transitions.some((t) => t.name === MOVE);
  const NO_MOVE = `OBS has no Move transition named "${MOVE}": channels change by a fade, without the wall's zoom`;

  /** What's missing for a change, in the dock's words; [] when nothing is. */
  function missing() {
    const out = [];
    for (const c of CHANNELS) {
      if (!scenes.has(c.scene)) out.push(`the scene "${c.scene}"`);
      if (moves() && !scenes.has(c.camera)) out.push(`the scene "${c.camera}"`);
    }
    if (!kindOf("cut_transition")) out.push("a Cut transition");
    return [...new Set(out)];
  }

  function snapshot() {
    const gaps = connected ? missing() : [];
    return {
      show: on() && connected && bairScenes().length > 0,
      ready: connected && gaps.length === 0,
      moves: connected && moves(),
      problem: !connected ? "Not connected to OBS" : gaps.length ? `OBS has no ${gaps.join(", no ")} (scripts/bair-obs.js)` : lastError || (moves() ? null : NO_MOVE),
      onAir: (() => { const c = CHANNELS.find((x) => x.scene === program); return c ? c.id : null; })(),
      target: moving?.target ?? null,
      moving: !!moving,
      // Whose labels show on the wall (the pages, live.js picked()): the set the camera is on or
      // pushing into, "den" while it pulls back, null with no Bair scene on air.
      selected: moving ? (moving.phase === "in" ? moving.target : "den") : channelOf(program),
      channels: CHANNELS.map(({ id, label, ch, action }) => ({ id, label, ch, action })),
    };
  }
  let sent = null;
  const listeners = [];
  function publish() {
    const s = snapshot();
    const json = JSON.stringify(s);
    if (json === sent) return;
    sent = json;
    io.emit("bair_channel", s);
    for (const fn of listeners) {
      try { fn(s); } catch (err) { log.error("[bair] a channel listener threw:", err); }
    }
  }

  async function refresh() {
    const sc = await obs.scenes();
    const tr = await obs.transitions();
    connected = sc.ok && tr.ok;
    if (sc.ok) { scenes = new Set(sc.scenes); program = sc.program; }
    if (tr.ok) transitions = tr.transitions;
    publish();
  }
  // With Hundred Acres on, OBS isn't asked: the series switch to Bair (index.js) refreshes.
  const refreshIfOn = () => { if (on()) refresh().catch((e) => log.warn(`[bair] ${e.message}`)); };
  let refreshTimer = null;
  const refreshSoon = () => {
    timers.clearTimeout(refreshTimer);
    refreshTimer = timers.setTimeout(refreshIfOn, 250);
  };

  function hear(event, data) {
    if (event === "CurrentProgramSceneChanged") { program = data.sceneName; publish(); }
    for (const w of [...waiters]) if (w({ event, data })) waiters.delete(w);
  }

  /** Resolves when `match` says an OBS event is the one, or after `ms` (true if it came). */
  function waitFor(match, ms) {
    return new Promise((resolve) => {
      const timer = timers.setTimeout(() => { waiters.delete(w); resolve(false); }, ms);
      const w = (e) => {
        if (!match(e)) return false;
        timers.clearTimeout(timer);
        resolve(true);
        return true;
      };
      waiters.add(w);
    });
  }

  async function step({ scene, how }) {
    let transition, duration = null, ms;
    if (how === "move") {
      transition = MOVE; duration = moveMs; ms = moveMs + MOVE_SLACK_MS;
    } else if (how === "fade" && kindOf("fade_transition")) {
      transition = kindOf("fade_transition"); duration = FADE_MS; ms = FADE_MS + MOVE_SLACK_MS;
    } else {
      transition = kindOf("cut_transition"); ms = CUT_SETTLE_MS;
    }
    // This switch's own end: an end with no start after the switch was sent is an earlier one's.
    let began = false;
    const wait = waitFor(({ event }) => {
      if (event === "SceneTransitionStarted") began = true;
      return began && event === "SceneTransitionEnded";
    }, ms);
    const r = await obs.switchScene(scene, transition, duration);
    if (!r.ok) throw new Error(r.error);
    program = scene;   // as OBS will say: the next step plans from here even if its event is late
    if (!(await wait) && how !== "cut" && how !== "rest") log.warn(`[bair] OBS never said the ${how} to "${scene}" ended; going on`);
  }

  async function run(to) {
    const before = await obs.transitions();
    const operator = before.ok ? before.current : null;
    try {
      // Pull back. The target can change until the push in starts.
      for (const s of plan(program, to, moves()).filter((x) => x.phase === "out")) await step(s);
      moving.phase = "in";
      publish();
      for (const s of plan(program, moving.target, moves()).filter((x) => x.phase === "in")) await step(s);
      lastError = null;
      log.log(`[bair] On air: ${byId[moving.target].label}`);
    } catch (err) {
      lastError = `Couldn't change the channel: ${err.message}`;
      log.warn(`[bair] ${lastError}`);
    } finally {
      if (operator?.name) await obs.setTransition(operator.name, operator.durationMs);
      moving = null;
      publish();
    }
  }

  /** The dock's key and the hotkeys: put channel `id` on air. Answers at once; the change runs on. */
  function change(id) {
    const c = byId[id];
    if (!c) return { ok: false, error: `no channel "${id}"` };
    if (!on()) return { ok: false, error: OFF };
    if (!connected) return { ok: false, error: "Not connected to OBS" };
    const gaps = missing();
    if (gaps.length) return { ok: false, error: `OBS has no ${gaps.join(", no ")}` };
    if (moving) {
      if (moving.phase === "out") {
        moving.target = id;
        publish();
        return { ok: true, retargeted: true };
      }
      return { ok: false, error: `Already moving into ${byId[moving.target].label}` };
    }
    if (!plan(program, id, moves()).length) return { ok: true, already: true };
    moving = { target: id, phase: "out" };
    publish();
    run(id).catch((e) => log.error("[bair] channel change:", e));
    return { ok: true };
  }

  return {
    start() {
      for (const ev of ["CurrentProgramSceneChanged", "SceneTransitionStarted", "SceneTransitionEnded"]) obs.onObsEvent(ev, (d) => hear(ev, d));
      for (const ev of ["SceneListChanged", "SceneCreated", "SceneRemoved", "SceneNameChanged",
        "SceneTransitionCreated", "SceneTransitionRemoved", "SceneTransitionNameChanged", "CurrentSceneTransitionChanged"]) {
        obs.onObsEvent(ev, refreshSoon);
      }
      obs.onObsEvent("ConnectionClosed", () => { connected = false; publish(); });
      obs.onConnected(refreshIfOn);
      refreshIfOn();
    },
    change,
    snapshot,
    refresh,
    publish,
    /** Hear every new snapshot (what's on air, and whether the camera is moving). */
    onChange(fn) { listeners.push(fn); },
  };
}

module.exports = { createChannels, plan, channelOf, MOVE_MS };
