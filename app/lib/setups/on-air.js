/**
 * on-air.js — putting a Wii on stream (docs/superpowers/specs/2026-12-23-side-setup-design.md,
 * "Going on air"): OBS shows its game and plays its sound, and the overlays show its set.
 *
 * In order, so viewers never see one Wii's game under another's names:
 *
 *   1. the stats popup comes down
 *   2. OBS: its picture and sound on, then the others' off (items, never mutes)
 *   3. the overlays turn to its set, in one patch (setups.setOnAir)
 *   4. OBS cuts to the Game scene
 *
 * **If OBS refuses 2, what changed goes back and nothing else happens**: the Wii
 * that was on stays up whole. With OBS not connected the overlays still change,
 * and the answer says the picture didn't. On a connect, and when a Wii is added,
 * OBS is set to match what's on air (sync()); the scene is left alone then.
 *
 * Presses run one at a time, in the order they came.
 *
 * It also keeps two things right in OBS, for every Wii:
 *   - **each capture takes its own Wii's mirror and no other** (point()): the
 *     window whose title ends in exactly its nickname, so `side` never takes
 *     `side2`'s, and no window rather than somebody else's.
 *   - **the clip feed shows the game on air**, the others' off its edge: still
 *     drawn there, so each stays hooked and is on screen the moment it's wanted.
 *     The clips never hold up a change; they only warn. For CLIP_WAIT_MS after one
 *     none is saved: the buffer still holds the other game.
 *
 * What everything is called in OBS comes from app/scripts/side-setup-obs.js,
 * which made it, per scene collection. With Main alone and no such names, nothing
 * here changes OBS. With them, Main's captures still follow its mirror: they only
 * take the window they're told, and a Slippi update changes its title.
 */

const { MAIN } = require("./setups");
const { NAMES: FEED_NAMES, FEED, SECONDS } = require("../clips/feed");

/** The buffer's length: until then a clip would hold some of the game before. */
const CLIP_WAIT_MS = SECONDS * 1000;
/** The stats popup's way out, before the game behind it changes. */
const POPUP_MS = 700;
/** "Window title must match" (libobs' WINDOW_PRIORITY_TITLE): no window, rather than another Wii's. */
const TITLE_MUST_MATCH = 1;
const SCRIPT = "app/scripts/side-setup-obs.js";

const offline = (error) => /not connected/i.test(error ?? "");
/** What a mirror's window title ends in: its Wii's nickname. */
const nickIn = (title) => (title.includes("|") ? title.split("|").at(-1).trim().toLowerCase() : null);
/** The window showing `nick`'s mirror, or undefined. */
const windowOf = (windows, nick) => windows.find((w) => nickIn(w.title) === String(nick).toLowerCase());

/** The items one Wii's game is in GameScene: its picture, its sound, and any other input that goes with it. */
const itemsOf = (wii) => [wii.picture, wii.sound, ...(wii.also ?? [])].filter(Boolean);

/**
 * @param {object} o
 * @param {import("./setups").Setups} o.setups
 * @param {object} o.obs — obs-client.js
 * @param {(collection: string) => object} o.names — side-setup-obs.js's, for a scene collection:
 *   { gameScene, game, wiis: { <id>: { picture, sound, also?, clipSound? } } }, {} when it hasn't run there
 * @param {(setup: object) => string|null} o.nickOf
 * @param {{ isOpen: (nick: string) => boolean|null }} [o.mirrors]
 * @param {() => object} [o.bracketOps]
 * @param {() => void} [o.changed] — something the dock shows about this has
 */
function createOnAir({ setups, obs, names, nickOf, mirrors = null, bracketOps = () => null, changed = () => {}, now = Date.now, popupMs = POPUP_MS, log = (m) => console.log(`[on-air] ${m}`) }) {
  let changing = null;   // the Wii being put on
  let problem = null;    // OBS doesn't show what's on air
  let lastWarn = null;
  let holdUntil = 0;     // no clips until then
  let known = null;      // the names, for the collection OBS has open
  let queue = Promise.resolve();

  /** One at a time: a slow OBS never ends on the older press. */
  const inTurn = (fn) => {
    const run = queue.then(fn);
    queue = run.catch(() => {});
    return run;
  };
  const several = () => setups.all().length > 1;
  /** Whether there's anything of this in OBS to keep right. */
  const inUse = () => several() || known !== null;
  const setProblem = (text) => {
    if (text && text !== problem) log(text);
    problem = text;
    changed();
  };
  const warn = (text) => {
    if (text && text !== lastWarn) log(text);
    lastWarn = text;
  };

  // ── OBS ─────────────────────────────────────────────────────────────────────

  /** What OBS has: { offline } | { error } | { collection, names }. */
  async function inObs() {
    const c = await obs.collection();
    if (!c.ok) return offline(c.error) ? { offline: true } : { error: c.error };
    let n = {};
    try { n = names(c.name) ?? {}; } catch (err) { log(`The names for "${c.name}" couldn't be read: ${err.message}`); }
    known = n.wiis ? n : null;
    return { collection: c.name, names: known };
  }

  /** The items GameScene shows for `id`, and the ones it doesn't: [{ scene, source, on }]. */
  function itemsFor(n, id) {
    return Object.entries(n.wiis).flatMap(([wii, its]) => itemsOf(its).map((source) => ({ scene: n.gameScene, source, on: wii === id })));
  }

  /**
   * Turn these on and off, or change nothing: what was changed goes back when OBS
   * refuses one. Everything is looked up first, so an item that isn't there is
   * found before anything has moved. What comes on goes first: never a black frame between.
   */
  async function setItems(items) {
    const have = {};
    for (const scene of new Set(items.map((i) => i.scene))) {
      const r = await obs.sceneItems(scene);
      if (!r.ok) return { ok: false, error: `"${scene}": ${r.error}` };
      have[scene] = r.items;
    }
    const todo = [];
    for (const i of items) {
      const is = have[i.scene].find((x) => x.source === i.source);
      if (is ? is.enabled !== i.on : i.on) todo.push(i);
      if (!is && i.on) return { ok: false, error: `there's no "${i.source}" in "${i.scene}" (run ${SCRIPT} again)` };
    }
    todo.sort((a, b) => b.on - a.on);
    const done = [];
    for (const i of todo) {
      done.unshift(i); // one that timed out may have landed all the same
      const r = await obs.setSceneItemsEnabled(i.scene, { [i.source]: i.on });
      if (r.ok) continue;
      let back = true;
      for (const was of done) back = (await obs.setSceneItemsEnabled(was.scene, { [was.source]: !was.on })).ok && back;
      return { ok: false, error: `"${i.source}" in "${i.scene}": ${r.error}`, back };
    }
    return { ok: true };
  }

  /** Each Wii's capture on its own mirror's window. */
  async function point(n) {
    const wiis = setups.all().filter((s) => n.wiis[s.id]);
    if (!wiis.length) return;
    const list = await obs.captureWindows(n.wiis[wiis[0].id].picture);
    if (!list.ok) return warn(`Couldn't read the windows OBS sees: ${list.error}`);
    for (const s of wiis) {
      const { picture, sound } = n.wiis[s.id];
      const w = windowOf(list.windows, nickOf(s));
      const want = { priority: TITLE_MUST_MATCH, ...(w ? { window: w.value } : {}) };
      for (const [input, settings] of [[picture, { ...want, anti_cheat_hook: false }], [sound, want]]) {
        if (!input) continue;
        const is = await obs.inputSettings(input);
        // Only what differs: setting a capture's window again hooks its game again.
        const diff = is.ok ? Object.fromEntries(Object.entries(settings).filter(([k, v]) => is.settings[k] !== v)) : {};
        if (!is.ok) warn(`Couldn't look at "${input}": ${is.error}`);
        else if (Object.keys(diff).length) {
          const r = await obs.setInputSettings(input, diff);
          if (!r.ok) warn(`Couldn't point "${input}" at ${s.name}'s mirror: ${r.error}`);
          else if (diff.window) log(`"${input}" takes ${s.name}'s mirror`);
        }
      }
    }
  }

  /** The clip feed on `id`'s game, with its sound. */
  async function feed(n, id) {
    const items = await obs.sceneItems(FEED_NAMES.feed);
    if (!items.ok) return warn(`The clip feed still shows the last Wii: ${items.error}`);
    for (const [wii, { picture }] of Object.entries(n.wiis)) {
      if (!items.items.some((i) => i.source === picture)) {
        if (wii === id) warn(`The clip feed has no "${picture}", so clips won't show ${setups.get(id)?.name ?? id}'s game (run ${SCRIPT} again)`);
        continue;
      }
      const r = await obs.moveSceneItem(FEED_NAMES.feed, picture, { positionX: wii === id ? FEED.game.x : FEED.w });
      if (!r.ok) return warn(`The clip feed may show the wrong Wii: ${r.error}`);
    }
    const sound = n.wiis[id]?.clipSound ?? n.wiis[id]?.sound;
    const r = sound ? await obs.setFeedAudio(sound) : { ok: true };
    if (!r.ok) return warn(`The clip feed's sound is still the last Wii's: ${r.error}`);
    lastWarn = null;
  }

  // ── Changes ─────────────────────────────────────────────────────────────────

  const mirrorShut = (s) => mirrors?.isOpen(nickOf(s) ?? "") === false;
  const refuse = (s, error) => ({ ok: false, error: `${s.name} isn't on: ${error}` });

  async function change({ id, sure = false, cut = true }) {
    const s = setups.get(id);
    if (!s) return { ok: false, error: "There's no such Wii" };
    const was = setups.onAir;
    if (was === s && !problem) return { ok: true, already: true };
    if (!sure && mirrorShut(s)) {
      return { ok: false, confirm: true, error: "its mirror isn't open, so its game would be black on stream" };
    }

    changing = id;
    changed();
    try {
      const o = await inObs();
      if (o.error) return refuse(s, o.error);
      if (o.names && !o.names.wiis[id]) return refuse(s, `OBS has no picture of it yet (run ${SCRIPT} again)`);
      // Main needs nothing from a collection the script never ran on: it's all there is in it.
      if (!o.offline && !o.names && id !== MAIN) return refuse(s, `the scene collection open in OBS isn't set up for it (run ${SCRIPT})`);

      if (was !== s && was.store.statsShot().shown) {
        was.setStats.command({ action: "hide" });
        await new Promise((ok) => setTimeout(ok, popupMs));
      }
      if (o.names) {
        await point(o.names);
        const r = await setItems(itemsFor(o.names, id));
        if (!r.ok) {
          if (r.back === false) setProblem(`OBS stopped partway to ${s.name}, so its picture may not match ${was.name}'s set: ${r.error}`);
          return refuse(s, `${r.error}. ${was === s ? "Try again" : `${was.name} is still up`}`);
        }
      }

      problem = null;
      if (was !== s) {
        holdUntil = now() + CLIP_WAIT_MS;
        setTimeout(changed, CLIP_WAIT_MS + 50).unref?.();
        setups.setOnAir(id);
        log(`${s.name} is on stream`);
      }
      setups.setOpen(id);

      const warnings = [];
      if (o.offline) warnings.push("OBS isn't connected, so its picture didn't change");
      else if (o.names) {
        if (cut) {
          const at = await obs.scenes();
          const r = at.ok && at.program === o.names.game ? at : await obs.switchScene(o.names.game);
          if (!r.ok) warnings.push(`OBS didn't cut to "${o.names.game}": ${r.error}`);
        }
        feed(o.names, id).catch((err) => warn(`The clip feed: ${err.message}`));
      }
      const { setId } = s.store.scoreboard();
      if (setId != null) bracketOps()?.markLoaded(setId).catch(() => {});
      else if (!s.store.scoreboard().crew && id !== MAIN) warnings.push("it has no set on its scoreboard yet");
      return { ok: true, ...(warnings.length ? { warning: warnings.join("; ") } : {}) };
    } finally {
      changing = null;
      changed();
    }
  }

  /** OBS as it should be for what's on air: on a connect, another scene collection, a Wii added. Never the scene. */
  async function match() {
    const o = await inObs();
    if (!inUse()) { problem = null; return; }
    if (o.offline) return;
    const s = setups.onAir;
    if (o.error) return setProblem(`Couldn't check ${s.name}'s picture in OBS: ${o.error}`);
    if (!o.names) return setProblem(s.id === MAIN ? null : `${s.name} is on stream, but the scene collection open in OBS isn't set up for it (run ${SCRIPT})`);
    await point(o.names);
    if (!o.names.wiis[s.id]) return setProblem(`${s.name} is on stream, but OBS has no picture of it (run ${SCRIPT} again)`);
    const r = await setItems(itemsFor(o.names, s.id));
    setProblem(r.ok ? null : `OBS isn't showing ${s.name}'s game: ${r.error}`);
    await feed(o.names, s.id);
  }
  const sync = () => inTurn(match).catch((err) => log(`Matching OBS failed: ${err?.stack ?? err}`));

  let due = null;
  const soon = () => { due ??= setTimeout(() => { due = null; sync(); }, 300); due.unref?.(); };

  /** Why no clip can be saved now, or null. */
  function clipHold() {
    if (now() < holdUntil) return `the clip buffer still holds the last Wii's game: ${Math.ceil((holdUntil - now()) / 1000)} seconds more`;
    return null;
  }

  return {
    /**
     * Put a Wii on stream.
     * @param {{ id: string, sure?: boolean, cut?: boolean }} o — sure: the operator knows its mirror is closed; cut: to the Game scene
     * @returns {Promise<{ ok: boolean, already?: boolean, warning?: string, confirm?: boolean, error?: string }>}
     */
    put: (o) => inTurn(() => change(o)),
    sync,
    /** A mirror opened or closed: each capture finds its own window again. */
    mirrorsChanged: () => (inUse() ? inTurn(async () => { const o = await inObs(); if (o.names) await point(o.names); }).catch((err) => log(err.message)) : null),
    clipHold,
    /** What the dock shows of it. */
    snapshot: () => ({ changing, problem, clipHold: clipHold() !== null }),
    problem: () => problem,
    inUse,
    mirrorShut,
    /** The input the game's sound is on, for OBS's health; null for the one the operator `picked`: Main's, unless its sound has moved off its picture. */
    audioInput(picked) {
      const its = known?.wiis[setups.onAir.id];
      return its && several() && (setups.onAir.id !== MAIN || picked === its.picture) ? its.sound ?? null : null;
    },
    start() {
      obs.onConnected(() => { sync(); });
      setups.on("changed", soon);
    },
  };
}

module.exports = { createOnAir, windowOf, itemsOf, CLIP_WAIT_MS, TITLE_MUST_MATCH };
