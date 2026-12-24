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
 * wide shot it reads as a pull back and a push in. Two sets stacked one on
 * the other (TILTS: the gameplay console and the player TV, the change made
 * most, between games) skip the wide shot: one Move from camera to camera,
 * the camera tilting up or down the stack (HOPS.tilt), then the rest.
 * The two hops aren't the
 * same move: the pull back is quick (HOPS.out, quartic in-out), the push in
 * longer with a soft landing (HOPS.in, quintic in-out). "Bair Move" is the
 * app's own transition, so each hop sets its easing and length on it as it
 * goes and the stream PC's OBS needs no setting for it. Every switch, a cut too,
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
 * One missing scene never stops the rest: a channel can go on air as long as
 * its own scene is in OBS. A camera missing on the way there is the same fade
 * straight to it, and a change that fails partway ends on a plain cut to the
 * channel asked for, so the air isn't left on a camera between two sets.
 *
 * Talks to OBS through obs-client.js, which needs the connection open (Watch
 * OBS or the clipper on). Tells the dock what's on air and what's missing
 * as `bair_channel`, and anything in the app that asks (`onChange`: ZAINITH's
 * clips change list when the camera comes to rest on it).
 */
"use strict";

const { CHANNELS, MOVE, OFF } = require("./scenes");

// Each hop's length and easing. config.BAIR_MOVE_MS overrides the lengths:
// a number for the pull back and the push in, or { out, in, tilt }. Move's
// easing is its own enum (move-transition.h): EASE_IN_OUT 3; EASING_CUBIC 2,
// EASING_QUARTIC 3, EASING_QUINTIC 4.
const HOPS = {
  out:  { ms: 900, easing: "quartic" },   // quick out of the set it leaves
  in:   { ms: 1150, easing: "quintic" },  // a soft landing on the next
  tilt: { ms: 700, easing: "cubic" },     // straight to the set stacked on it: short, so it eases gently and keeps moving
};
const EASING_FUNCTION = { cubic: 2, quartic: 3, quintic: 4 };
/** Sets stacked one on the other on the wall (geometry.js den.faces): the camera tilts between them, no wide shot. */
const TILTS = [["gameplay", "playerTv"]];
const tilts = (a, b) => TILTS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
/** The set stacked on channel `id`, or null. */
const tiltOf = (id) => TILTS.flat().find((x) => x !== id && tilts(id, x)) ?? null;
const EASE_IN_OUT = 3;
/** The settings "Bair Move" takes for a hop: the easing of the items it matches (every set's front). */
const moveSettings = (easing) => ({ easing_match: EASE_IN_OUT, easing_function_match: EASING_FUNCTION[easing] });

const CUT_SETTLE_MS = 600;     // a cut whose end OBS never says is taken as done after this
const MOVE_SLACK_MS = 4000;    // …and a move, after its own length plus this
const FADE_MS = 300;           // the change with no Move transition
const ASK_AGAIN_MS = 3000;     // OBS connected but didn't answer: its scenes are asked for again after this

const byId = Object.fromEntries(CHANNELS.map((c) => [c.id, c]));

/** The channel a program scene belongs to (its real scene or its camera), or null. */
function channelOf(sceneName) {
  return CHANNELS.find((c) => c.scene === sceneName || c.camera === sceneName)?.id ?? null;
}

/**
 * The switches from `program` to channel `to`, as [{ scene, how, phase, hop }]:
 * how is "cut" | "move" | "rest" | "fade", phase "out" (pulling back) or "in",
 * and a move's hop is "out", "in" or "tilt" (HOPS).
 * `moves` false: no Move transition, so one fade straight there; the same when
 * `has` (is that scene in OBS?) says no to one on the way.
 * Pure, so the rules are testable without OBS.
 */
function plan(program, to, moves = true, has = () => true) {
  const target = byId[to];
  const direct = () => (program === target.scene ? [] : [{ scene: target.scene, how: "fade", phase: "in" }]);
  if (!moves) return direct();
  const from = channelOf(program);
  if (!from) return [{ scene: target.scene, how: "cut", phase: "in" }];
  if (from === to) return program === target.scene ? [] : [{ scene: target.scene, how: "cut", phase: "in" }];
  const steps = [];
  const tilt = tilts(from, to);
  if (from !== "den") {
    if (program === byId[from].scene) steps.push({ scene: byId[from].camera, how: "cut", phase: "out" });
    if (!tilt) steps.push({ scene: byId.den.scene, how: "move", phase: "out", hop: "out" });
  }
  if (to !== "den") {
    steps.push({ scene: target.camera, how: "move", phase: "in", hop: tilt ? "tilt" : "in" });
    steps.push({ scene: target.scene, how: "rest", phase: "in" });
  }
  if (!steps.every((s) => has(s.scene))) return direct();
  return steps;
}

/** `series` (lib/series.js): with Hundred Acres on, the row is hidden and a change refused. */
function createChannels({ obs, io, config = {}, series = null, timers = { setTimeout, clearTimeout }, log = console }) {
  const on = () => !series || series.isBair();
  const given = config.BAIR_MOVE_MS;
  const lengthOf = (hop) => {
    const n = Number(typeof given === "object" && given ? given[hop] : hop === "tilt" ? null : given);
    return n > 0 ? n : HOPS[hop].ms;
  };
  const moveMs = Object.fromEntries(Object.keys(HOPS).map((hop) => [hop, lengthOf(hop)]));
  let connected = false;
  let noAnswer = null;           // why OBS's scenes couldn't be read though it's connected
  let scenes = new Set();
  let program = null;
  let transitions = [];          // [{ name, kind }]
  let operator = null;           // OBS's transition and its length as the operator has them: put back after a change
  let moving = null;             // { from, target, phase, landed, wide }: wide once it has pulled back to the wall
  let lastError = null;          // { text, to }: the last change that failed, until one works
  const waiters = new Set();     // ({ event, data }) => bool: true when it's what they waited for

  const bairScenes = () => [...scenes].filter((s) => s.startsWith("Bair"));
  const kindOf = (kind) => transitions.find((t) => t.kind === kind)?.name ?? null;

  const moves = () => transitions.some((t) => t.name === MOVE);
  const NO_MOVE = `OBS has no Move transition named "${MOVE}": channels change by a fade, without the wall's zoom`;

  const has = (scene) => scenes.has(scene);
  const steps = (to) => plan(program, to, moves(), has);

  /** The scenes OBS doesn't have, in the channels' order: a channel's own (it can't go on air) or a camera (no zoom there). */
  function missing() {
    const own = CHANNELS.filter((c) => !has(c.scene));
    const cameras = moves() ? CHANNELS.filter((c) => has(c.scene) && !has(c.camera)) : [];
    return { own, cameras };
  }
  function gapsText() {
    const { own, cameras } = missing();
    const names = [...own.map((c) => c.scene), ...cameras.map((c) => c.camera)];
    return names.length ? `OBS has no ${names.map((n) => `"${n}"`).join(", no ")} (app/scripts/bair-obs.js makes ${names.length > 1 ? "them" : "it"})` : null;
  }

  const offline = () => noAnswer ?? "Not connected to OBS";

  function snapshot() {
    return {
      show: on() && connected && bairScenes().length > 0,
      ready: connected && CHANNELS.some((c) => has(c.scene)),   // some channel can go on air
      moves: connected && moves(),
      problem: !connected ? offline() : gapsText() || lastError?.text || (moves() ? null : NO_MOVE),
      onAir: (() => { const c = CHANNELS.find((x) => x.scene === program); return c ? c.id : null; })(),
      target: moving?.target ?? null,
      next: moving?.next ?? null,   // pressed while it pushes in: where it goes from there
      moving: !!moving,
      // Whose labels show on the wall (the pages, live.js picked(), which counts the set stacked on
      // it too): the set the camera rests on; "den" from the press until the push in has landed (the
      // set being left peels as the camera leaves it, the next one's go on once it's there, at full
      // size), but a tilt between the stacked sets is the one it's going to, so the pair keep theirs
      // throughout; null with no Bair scene on air.
      selected: !moving ? channelOf(program)
        : moving.landed || (!moving.wide && tilts(moving.from, moving.target)) ? moving.target : "den",
      channels: CHANNELS.map(({ id, label, ch, action }) => ({ id, label, ch, action, tilt: tiltOf(id) })),
      missing: connected ? missing().own.map((c) => c.id) : [],   // the channels that can't: OBS lacks their scene
    };
  }

  /**
   * What lib/obs-health.js judges, synchronously: whether OBS has Bair's
   * scenes at all, what's missing, the last change that failed, and a camera
   * left on air between two sets (`between`: the channel it belongs to).
   */
  function facts() {
    const c = CHANNELS.find((x) => x.camera === program && x.scene !== program);
    return {
      on: on(), connected, hasScenes: bairScenes().length > 0,
      gaps: connected && bairScenes().length ? gapsText() : null,
      moves: moves(), error: moving ? null : lastError,
      between: !moving && c ? { id: c.id, label: c.label } : null,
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
    const why = connected ? "" : sc.error ?? tr.error ?? "";
    noAnswer = why && !/not connected/i.test(why) ? why : null;
    // Connected and no answer (OBS busy loading, or frozen): nothing else would
    // ask again until a scene changed, and every key would stay dead.
    if (noAnswer) refreshSoon(ASK_AGAIN_MS);
    if (sc.ok) { scenes = new Set(sc.scenes); program = sc.program; }
    if (tr.ok) {
      transitions = tr.transitions;
      if (!moving) operator = tr.current;
    }
    publish();
  }
  // With Hundred Acres on, OBS isn't asked: the series switch to Bair (index.js) refreshes.
  const refreshIfOn = () => { if (on()) refresh().catch((e) => log.warn(`[bair] ${e.message}`)); };
  let refreshTimer = null;
  const refreshSoon = (ms = 250) => {
    timers.clearTimeout(refreshTimer);
    refreshTimer = timers.setTimeout(refreshIfOn, ms);
    refreshTimer?.unref?.();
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

  async function step({ scene, how, hop }) {
    let transition, duration = null, ms, settings = null;
    if (how === "move") {
      transition = MOVE; duration = moveMs[hop]; ms = duration + MOVE_SLACK_MS;
      settings = moveSettings(HOPS[hop].easing);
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
    const r = await obs.switchScene(scene, transition, duration, settings);
    if (!r.ok) throw new Error(r.error);
    program = scene;   // as OBS will say: the next step plans from here even if its event is late
    if (hop === "out" && moving && !moving.wide) { moving.wide = true; publish(); }
    if (!(await wait) && how !== "cut" && how !== "rest") log.warn(`[bair] OBS never said the ${how} to "${scene}" ended; going on`);
  }

  async function run(to) {
    const before = await obs.transitions();
    if (before.ok) operator = before.current;   // no answer: as last seen
    try {
      // Pull back. The target can change until the push in starts, so each step is planned
      // afresh: a press for the set stacked on this one, made while pulling back, tilts there
      // from the camera without going on to the wall.
      for (let s; (s = steps(moving.target)[0])?.phase === "out";) await step(s);
      moving.phase = "in";
      publish();
      // The first switch in reaches the set (the push in, or the one cut or fade): the labels go
      // on from there. The rest after it is the same picture.
      for (const s of steps(moving.target)) {
        await step(s);
        if (!moving.landed) { moving.landed = true; publish(); }
      }
      lastError = null;
      log.log(`[bair] On air: ${byId[moving.target].label}`);
    } catch (err) {
      lastError = { text: `Couldn't change to ${byId[moving.target].label}: ${err.message}`, to: moving.target };
      log.warn(`[bair] ${lastError.text}`);
      await land(byId[moving.target]);
    } finally {
      if (operator?.name) await obs.setTransition(operator.name, operator.durationMs);
      const { next } = moving;
      moving = null;
      publish();
      if (next) change(next);
    }
  }

  /** A change that failed partway: one plain cut to where it was going. */
  async function land(c) {
    if (program === c.scene) return;
    const r = await obs.switchScene(c.scene, kindOf("cut_transition"), null, null);
    if (!r.ok) return log.warn(`[bair] …nor cut straight to it: ${r.error}`);
    program = c.scene;
    log.log(`[bair] …so cut straight to ${c.label}`);
    lastError = null;
  }

  /** The dock's key and the hotkeys: put channel `id` on air. Answers at once; the change runs on. */
  function change(id) {
    const c = byId[id];
    if (!c) return { ok: false, error: `no channel "${id}"` };
    if (!on()) return { ok: false, error: OFF };
    if (!connected) return { ok: false, error: offline() };
    if (!has(c.scene)) return { ok: false, error: `OBS has no scene "${c.scene}" (app/scripts/bair-obs.js makes it)` };
    if (moving) {
      if (moving.phase === "out") {
        moving.target = id;
        publish();
        return { ok: true, retargeted: true };
      }
      // Too late to turn: it goes on from there. Only the last press, so a burst is never a queue of moves.
      moving.next = id === moving.target ? null : id;
      publish();
      return { ok: true, queued: true };
    }
    if (!steps(id).length) return { ok: true, already: true };
    moving = { from: channelOf(program), target: id, phase: "out" };
    publish();
    run(id).catch((e) => log.error("[bair] channel change:", e));
    return { ok: true };
  }

  return {
    start() {
      for (const ev of ["CurrentProgramSceneChanged", "SceneTransitionStarted", "SceneTransitionEnded"]) obs.onObsEvent(ev, (d) => hear(ev, d));
      for (const ev of ["SceneListChanged", "SceneCreated", "SceneRemoved", "SceneNameChanged",
        "SceneTransitionCreated", "SceneTransitionRemoved", "SceneTransitionNameChanged", "CurrentSceneTransitionChanged"]) {
        obs.onObsEvent(ev, () => refreshSoon());
      }
      obs.onObsEvent("ConnectionClosed", () => { connected = false; noAnswer = null; publish(); });
      obs.onConnected(refreshIfOn);
      refreshIfOn();
    },
    change,
    snapshot,
    facts,
    refresh,
    publish,
    /** Hear every new snapshot (what's on air, and whether the camera is moving). */
    onChange(fn) { listeners.push(fn); },
  };
}

module.exports = { createChannels, plan, channelOf, HOPS, TILTS, moveSettings };
