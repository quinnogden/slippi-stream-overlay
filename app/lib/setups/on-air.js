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
 * that was on stays up whole. When it refuses only 4, that's said, and the same
 * press again makes the cut. With OBS not connected the overlays still change,
 * and the answer says the picture didn't. On a connect, and when a Wii is added,
 * OBS is set to match what's on air (sync()); the scene is left alone then.
 *
 * **Several at once** (`beside`): the first is the big one, whose sound is heard;
 * the others are small, in a scene of their own (Multi) with the page /o/multi over
 * their pictures. Which goes where is overlays/multi/geometry.js. When that scene
 * is on air already, the page covers the pictures while OBS moves them (multi.js).
 * A Wii with its mirror closed has a score card there, so nothing asks first.
 *
 * **Without the camera** (`camera: false`; one Wii, not Main): the side panel is
 * tall instead of open for it. What OBS hides and shows for that is the script's
 * `noCam`; what it shows (the popup's own source) being on is how this knows OBS
 * was left that way, so nothing of the camera's is touched otherwise. In the
 * scene on stream the camera goes last, once the panel has closed over it.
 *
 * **A black picture asks first**: a mirror that's closed (looked at again at the
 * press: it may have been opened, or closed, a second ago), or one that's open
 * with a game on that OBS has no picture of.
 *
 * Presses run one at a time, in the order they came.
 *
 * It also keeps two things right in OBS, for every Wii:
 *   - **each capture takes its own Wii's mirror and no other** (point()): the
 *     window whose title ends in exactly its nickname, so `side` never takes
 *     `side2`'s, and no window rather than somebody else's. A Wii that OBS shows
 *     with our own player has no window, so no mirror of it can be closed.
 *   - **a Wii's picture is the one its setting says** (`setup.player`): the mirror's, or
 *     our own player's, and its sound with it. The other's items stay off, and off the
 *     clip feed. A collection the script hasn't given a player's keeps the mirror's.
 *   - **the clip feed shows the game on air**, the others' off its edge: still
 *     drawn there, so each stays hooked and is on screen the moment it's wanted.
 *     The clips never hold up a change (follow()). For CLIP_WAIT_MS after one none is
 *     saved, the buffer still holds the other game, nor while OBS refuses to change it.
 *
 * What everything is called in OBS comes from app/scripts/side-setup-obs.js,
 * which made it, per scene collection. With Main alone and no such names, nothing
 * here changes OBS. With them, Main's captures still follow its mirror: they only
 * take the window they're told, and a Slippi update changes its title.
 */

const { MAIN } = require("./setups");
const { NAMES: FEED_NAMES, FEED, SECONDS } = require("../clips/feed");
const { DARK_LEVEL } = require("../picture-watch");
const { layout } = require("../../../overlays/multi/geometry");

/** The buffer's length: until then a clip would hold some of the game before. */
const CLIP_WAIT_MS = SECONDS * 1000;
/** The stats popup's way out, before the game behind it changes. */
const POPUP_MS = 700;
/** The page's covers coming down over the pictures (multi.css), before OBS moves them. */
const COVER_MS = 450;
/** The side panel closing over the camera (side-panel.css), before OBS turns it off under it. */
const PANEL_MS = 2500;
/** How long a mirror just opened has to get its picture into OBS, before a press asks. */
const DARK_TRIES = 5;
const DARK_MS = 600;
/** A clip feed OBS refused to change: again this often, this many times. */
const FEED_MS = 3000;
const FEED_TRIES = 20;
/** "Window title must match" (libobs' WINDOW_PRIORITY_TITLE): no window, rather than another Wii's. */
const TITLE_MUST_MATCH = 1;
/** Our own player's sources (docs/superpowers/specs/2026-12-24-wii-player-design.md): a Wii by its nickname, and no window. */
const PLAYER_KIND = /^wii_player/;
/** The game frames its picture keeps in hand. Main's stays with the player camera (the plugin's own 3); a side's
 *  can wait a tenth of a second, which hides the usual late frames. Only 24 or more hid a bad network's
 *  (0.2 to 0.4s), and that was too far behind the players. */
const CUSHION = 3, SIDE_CUSHION = 6;
/** A small picture goes this far under the page's edge round it, so nothing beside the game ever shows. */
const UNDER = 3;
const SCRIPT = "app/scripts/side-setup-obs.js";

const offline = (error) => /not connected/i.test(error ?? "");
/** What a mirror's window title ends in: its Wii's nickname. */
const nickIn = (title) => (title.includes("|") ? title.split("|").at(-1).trim().toLowerCase() : null);
/** The window showing `nick`'s mirror, or undefined. */
const windowOf = (windows, nick) => windows.find((w) => nickIn(w.title) === String(nick).toLowerCase());

/** An item's placing, without the sizes OBS works out itself (it refuses a bounds size of 0, which "no bounds" has). */
function placing(t) {
  const keys = ["positionX", "positionY", "rotation", "scaleX", "scaleY", "alignment", "cropLeft", "cropRight", "cropTop", "cropBottom", "cropToBounds", "boundsType"];
  if (t.boundsType && t.boundsType !== "OBS_BOUNDS_NONE") keys.push("boundsAlignment", "boundsWidth", "boundsHeight");
  return Object.fromEntries(keys.filter((k) => t[k] !== undefined).map((k) => [k, t[k]]));
}

/**
 * The names with each Wii's picture and sound the ones it uses now, and `spare`: the
 * others'. A clip has the sound it had: only a mirror's own is swapped for the player's.
 */
function inUseOf(n, uses) {
  const spare = [], wiis = {};
  for (const [id, { own, ...its }] of Object.entries(n.wiis)) {
    const mine = own && uses(id);
    if (own) spare.push(mine ? { picture: its.picture, sound: its.sound } : own);
    wiis[id] = mine ? { ...its, ...own, ...(its.clipSound ? { clipSound: its.clipSound === its.sound ? own.sound : its.clipSound } : {}) } : its;
  }
  return { ...n, wiis, spare };
}

/** The items one Wii's game is in GameScene: its picture, its sound, and any other input that goes with it. */
const soundsOf = (wii) => [wii.sound, ...(wii.also ?? [])].filter(Boolean);
const itemsOf = (wii) => [wii.picture, ...soundsOf(wii)];

/**
 * @param {object} o
 * @param {import("./setups").Setups} o.setups
 * @param {object} o.obs — obs-client.js
 * @param {(collection: string) => object} o.names — side-setup-obs.js's, for a scene collection:
 *   { gameScene, game, multi?: { scene, crop }, noCam?: { hide, show: [{ scene, source }] }, wiis: { <id>: { picture, sound, also?, clipSound?, own?: { picture, sound } } } }, {} when it hasn't run there: `own`, our player's
 * @param {(setup: object) => string|null} o.nickOf
 * @param {{ isOpen: (nick: string) => boolean|null, look?: () => Promise<void> }} [o.mirrors]
 * @param {{ cover: (on: boolean) => void }} [o.multi] — multi.js
 * @param {() => object} [o.bracketOps]
 * @param {(setup: object) => string|null} [o.rest] — the scene for a Wii put on by itself with no game on; null for the game's
 * @param {() => void} [o.changed] — something the dock shows about this has
 */
function createOnAir({ setups, obs, names, nickOf, mirrors = null, multi = null, bracketOps = () => null, rest = () => null, changed = () => {}, now = Date.now, popupMs = POPUP_MS, coverMs = COVER_MS, panelMs = PANEL_MS, darkMs = DARK_MS, feedMs = FEED_MS, log = (m) => console.log(`[on-air] ${m}`) }) {
  let changing = null;   // the Wii being put on
  let problem = null;    // OBS doesn't show what's on air
  let uncut = false;     // the last press never got its scene: OBS refused the cut, or wasn't there
  let lastWarn = null;
  let holdUntil = 0;     // no clips until then
  let known = null;      // the names, for the collection OBS has open
  let queue = Promise.resolve();
  let following = false; // the clip feed is being changed
  let toFollow = null;   // …and the names to change it by next
  let feedWrong = false; // it shows another Wii's game: OBS refused
  let amiss = 0;         // looks at OBS since it refused to be put right
  let hand = () => {};   // told of each press by hand that went through
  let players = new Set(); // the Wiis whose picture in OBS is our own player's
  let open = null;       // the scene collection OBS has open, once it's known
  const uses = (id) => setups.get(id)?.player === true;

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

  /** What the script called things in a scene collection, {} where it never ran. */
  function namesOf(collection) {
    try { return names(collection) ?? {}; } catch (err) { log(`The names for "${collection}" couldn't be read: ${err.message}`); return {}; }
  }
  /** What OBS has: { offline } | { error } | { collection, names }. */
  async function inObs() {
    const c = await obs.collection();
    if (!c.ok) return offline(c.error) ? { offline: true } : { error: c.error };
    open = c.name;
    const n = namesOf(open);
    known = n.wiis ? inUseOf(n, uses) : null;
    return { collection: c.name, names: known };
  }

  /** Where a picture goes to fill `rect`, and a little more: the game alone, its sides cropped off. */
  const placeIn = (rect, crop) => ({
    positionX: rect.x - UNDER, positionY: rect.y - UNDER, alignment: 5, rotation: 0, ...crop,
    boundsType: "OBS_BOUNDS_STRETCH", boundsAlignment: 0, boundsWidth: rect.w + 2 * UNDER, boundsHeight: rect.h + 2 * UNDER,
  });

  /**
   * Every item as it should be with `ids` on stream, the big one first: [{ scene, source, on, at? }].
   * The scene with one game in it always has the big one's; the one with several is
   * only touched for several, so one game never pulls the others from under a fade.
   */
  function itemsFor(n, ids) {
    const [big] = ids;
    const all = Object.entries(n.wiis);
    const out = all.flatMap(([wii, its]) => itemsOf(its).map((source) => ({ scene: n.gameScene, source, on: wii === big })));
    const spare = (scene) => n.spare.flatMap((its) => itemsOf(its)).map((source) => ({ scene, source, on: false }));
    out.push(...spare(n.gameScene));
    if (ids.length < 2) return out;
    const { scene, crop } = n.multi;
    const { cells } = layout(ids.length);
    for (const [wii, its] of all) {
      const i = ids.indexOf(wii);
      out.push({ scene, source: its.picture, on: i >= 0, ...(i >= 0 ? { at: placeIn(cells[i].game, crop) } : {}) });
      out.push(...soundsOf(its).map((source) => ({ scene, source, on: wii === big })));
    }
    out.push(...spare(scene));
    return out;
  }

  /** What the camera being there or not changes: { items: [{ scene, source, on }] } (none, when OBS is as it always was and should be), or { error }. */
  async function camItems(n, camera) {
    if (!n.noCam) return { items: [] };
    const { hide, show } = n.noCam;
    if (camera) {
      const r = await obs.sceneItems(show[0].scene);
      if (!r.ok) return { error: `"${show[0].scene}": ${r.error}` };
      if (!r.items.some((i) => i.source === show[0].source && i.enabled)) return { items: [] };
    }
    return { items: [...show.map((i) => ({ ...i, on: !camera })), ...hide.map((i) => ({ ...i, on: camera }))] };
  }

  /**
   * Place these, and turn them on and off, or change nothing: what was changed goes back when OBS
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
    const moves = [], turns = [];
    for (const i of items) {
      const is = have[i.scene].find((x) => x.source === i.source);
      if (!is && i.on) return { ok: false, error: `there's no "${i.source}" in "${i.scene}" (run ${SCRIPT} again)` };
      if (!is) continue;
      if (is.enabled !== i.on) turns.push({ ...i, to: (on) => obs.setSceneItemsEnabled(i.scene, { [i.source]: on }), now: i.on, was: is.enabled });
      if (!i.at) continue;
      const t = await obs.sceneItemTransform(i.scene, is.id);
      if (!t.ok) return { ok: false, error: `"${i.source}" in "${i.scene}": ${t.error}` };
      if (Object.entries(i.at).some(([k, v]) => t.transform[k] !== v)) {
        moves.push({ ...i, to: (at) => obs.moveSceneItem(i.scene, i.source, at), now: i.at, was: placing(t.transform) });
      }
    }
    turns.sort((a, b) => b.on - a.on);
    const done = [];
    for (const i of [...moves, ...turns]) {
      done.unshift(i); // one that timed out may have landed all the same
      const r = await i.to(i.now);
      if (r.ok) continue;
      let back = true;
      for (const d of done) back = (await d.to(d.was)).ok && back;
      return { ok: false, error: `"${i.source}" in "${i.scene}": ${r.error}`, back };
    }
    return { ok: true };
  }

  /** Each Wii's capture on its own mirror's window. */
  async function point(n) {
    const wiis = setups.all().filter((s) => n.wiis[s.id]);
    if (!wiis.length) return;
    const own = new Set(), mirrored = [];
    for (const s of wiis) {
      const { picture, sound } = n.wiis[s.id];
      const is = await obs.inputSettings(picture);
      if (is.ok ? !PLAYER_KIND.test(is.kind) : !players.has(s.id)) { mirrored.push(s); continue; }
      own.add(s.id);
      const nick = nickOf(s);
      for (const input of nick ? [picture, sound] : []) {
        const has = input && await obs.inputSettings(input);
        if (!has?.ok || !PLAYER_KIND.test(has.kind)) continue;
        // The picture and the sound share one cushion: the same on both.
        const cushion = s.id === MAIN ? CUSHION : SIDE_CUSHION;
        if (has.settings.wii === nick && (has.settings.cushion ?? CUSHION) === cushion) continue;
        const r = await obs.setInputSettings(input, { wii: nick, cushion });
        if (!r.ok) warn(`Couldn't point "${input}" at ${s.name}'s player: ${r.error}`);
        else log(`"${input}" takes ${s.name}'s player`);
      }
    }
    if ([...own].sort().join() !== [...players].sort().join()) {
      players = own;
      changed();
    }
    if (!mirrored.length) return;
    const list = await obs.captureWindows(n.wiis[mirrored[0].id].picture);
    if (!list.ok) return warn(`Couldn't read the windows OBS sees: ${list.error}`);
    for (const s of mirrored) {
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

  /** The clip feed on `id`'s game, with its sound, and the cameras when it has one. Returns what OBS refused, or null. */
  async function feed(n, id) {
    const items = await obs.sceneItems(FEED_NAMES.feed);
    if (!items.ok) return `The clip feed still shows the last Wii: ${items.error}`;
    let missing = null;
    for (const [wii, { picture }] of Object.entries(n.wiis)) {
      if (!items.items.some((i) => i.source === picture)) {
        if (wii === id) missing = `The clip feed has no "${picture}", so clips won't show ${setups.get(id)?.name ?? id}'s game (run ${SCRIPT} again)`;
        continue;
      }
      const r = await obs.moveSceneItem(FEED_NAMES.feed, picture, { positionX: wii === id ? FEED.game.x : FEED.w });
      if (!r.ok) return `The clip feed may show the wrong Wii: ${r.error}`;
    }
    // The other picture of each Wii, the mirror's or the player's: off its edge as well, still drawn.
    for (const { picture } of n.spare) {
      if (!items.items.some((i) => i.source === picture)) continue;
      const r = await obs.moveSceneItem(FEED_NAMES.feed, picture, { positionX: FEED.w });
      if (!r.ok) return `The clip feed may show a picture that isn't in use: ${r.error}`;
    }
    // The feed is the games and the cameras, nothing else.
    const games = [...Object.values(n.wiis), ...n.spare].map((w) => w.picture);
    const cams = items.items.filter((i) => !games.includes(i.source) && i.enabled !== setups.camera);
    if (cams.length && (n.noCam || setups.camera)) {
      const r = await obs.setSceneItemsEnabled(FEED_NAMES.feed, Object.fromEntries(cams.map((i) => [i.source, setups.camera])));
      if (!r.ok) return `The clip feed's cameras: ${r.error}`;
    }
    const sound = n.wiis[id]?.clipSound ?? n.wiis[id]?.sound;
    const r = sound ? await obs.setFeedAudio(sound) : { ok: true };
    if (!r.ok) return `The clip feed's sound is still the last Wii's: ${r.error}`;
    if (missing) warn(missing); else lastWarn = null;
    return null;
  }

  /**
   * The clip feed follows what's on air by itself, never two changes of it at once: the older could
   * land last. One OBS refuses is tried again, and no clip is saved until it's right.
   */
  async function follow(n) {
    toFollow = n;
    if (following) return;
    following = true;
    let tries = 0;
    while (toFollow) {
      const names = toFollow;
      toFollow = null;
      const wrong = await feed(names, setups.onAir.id).catch((err) => `The clip feed: ${err.message}`);
      if (!wrong && !toFollow) {
        if (feedWrong) holdUntil = Math.max(holdUntil, now() + CLIP_WAIT_MS);
        feedWrong = false;
      }
      if (toFollow) tries = 0; // something else is on by now
      else if (wrong) {
        feedWrong = true;
        warn(wrong);
        changed();
        // With OBS gone, or nothing of ours in it, the next connect sees to it.
        if (++tries >= FEED_TRIES || offline(wrong) || !known) break;
        await new Promise((ok) => setTimeout(ok, feedMs));
        toFollow ??= known;
      }
    }
    following = false;
    changed();
  }

  // ── Changes ─────────────────────────────────────────────────────────────────

  /** Whether its mirror is open; null when it isn't known, or it has our own player. */
  const mirrorOpen = (s) => (players.has(s.id) || (s.player && !known) ? null : mirrors?.isOpen(nickOf(s) ?? "") ?? null);
  const mirrorShut = (s) => mirrorOpen(s) === false;
  /** Its mirror is open with a game on, and OBS has no picture of it, though it was given a moment. */
  async function dark(s, picture) {
    for (let i = 0; i < DARK_TRIES; i++) {
      if (!s.state.currentGameState) return false; // between games nothing says what it should show
      if (i) await new Promise((ok) => setTimeout(ok, darkMs));
      const r = await obs.lookAt(picture);
      if (!r.ok || !r.showing || r.level >= DARK_LEVEL) return false;
    }
    return true;
  }
  const theirs = (list) => list.map((s) => s.name).join(", ").replace(/, ([^,]*)$/, " and $1");

  async function change({ id, beside = [], camera: wanted = true, sure = false, cut = true, auto = false, recut = false, to = null }) {
    const ids = [...new Set([id, ...beside])];
    const list = ids.map((x) => setups.get(x));
    if (!list.every(Boolean)) return { ok: false, error: "There's no such Wii" };
    const [s] = list;
    const several = list.length > 1;
    const camera = several ? setups.camera : wanted || id === MAIN;
    const before = setups.onStream;
    const was = before[0];
    const sameWiis = before.map((x) => x.id).join() === ids.join();
    const same = sameWiis && camera === setups.camera;
    const refuse = (error) => ({ ok: false, error: several || sameWiis ? `Nothing changed: ${error}` : `${s.name} isn't on: ${error}` });
    if (same && !problem && !(cut && (uncut || recut))) return { ok: true, already: true };
    const ask = !several && !sure && !sameWiis;
    if (ask) await Promise.race([mirrors?.look?.(), new Promise((ok) => setTimeout(ok, 1000))]);
    if (ask && mirrorShut(s)) {
      return { ok: false, confirm: true, error: "its mirror isn't open, so its game would be black on stream" };
    }

    changing = id;
    changed();
    let covered = false;
    try {
      const o = await inObs();
      if (o.error) return refuse(o.error);
      const bare = o.names && list.filter((x) => !o.names.wiis[x.id]);
      if (bare?.length) return refuse(`OBS has no picture of ${several ? theirs(bare) : "it"} yet (run ${SCRIPT} again)`);
      // Main needs nothing from a collection the script never ran on: it's all there is in it.
      if (!o.offline && !o.names && (several || id !== MAIN)) return refuse(`the scene collection open in OBS isn't set up for it (run ${SCRIPT})`);
      if (several && o.names && !o.names.multi) return refuse(`OBS has no scene for several yet (run ${SCRIPT} again)`);
      if (!camera && !several && o.names && !o.names.noCam) return refuse(`OBS isn't set up to go without the camera yet (run ${SCRIPT} again)`);
      const scene = several ? o.names?.multi.scene : to ?? (rest(s) || o.names?.game);
      const at = o.names ? await obs.scenes() : null;

      if (o.names) {
        await point(o.names);
        if (ask && await dark(s, o.names.wiis[id].picture)) {
          return { ok: false, confirm: true, error: players.has(id) ? "it has a game on, but its picture is still black in OBS" : "its mirror is open, but its picture is still black in OBS" };
        }
      }
      if (was !== s && was.store.statsShot().shown) {
        was.setStats.command({ action: "hide" });
        await new Promise((ok) => setTimeout(ok, popupMs));
      }
      if (o.names) {
        // On air already: out of sight while they move.
        if (several && multi && before.length > 1 && at.ok && at.program === scene) {
          covered = true;
          multi.cover(true);
          await new Promise((ok) => setTimeout(ok, coverMs));
        }
        const cam = several ? { items: [] } : await camItems(o.names, camera);
        const r = cam.error ? { ok: false, error: cam.error } : await setItems([...itemsFor(o.names, ids), ...cam.items.filter((i) => i.on || i.scene !== o.names.game)]);
        if (!r.ok) {
          if (r.back === false) { amiss = 0; mend(); }
          if (r.back === false) setProblem(`OBS stopped partway to ${theirs(list)}, so its picture may not match ${was.name}'s set: ${r.error}`);
          return refuse(`${r.error}. ${sameWiis ? "Try again" : `${theirs(before)} ${before.length > 1 ? "are" : "is"} still up`}`);
        }
      }

      problem = null;
      uncut = cut && Boolean(o.offline);
      if (!same) {
        if (!sameWiis) {
          holdUntil = now() + CLIP_WAIT_MS;
          setTimeout(changed, CLIP_WAIT_MS + 50).unref?.();
        }
        setups.setOnAir(id, ids.slice(1), camera);
        if (!camera && !several) setTimeout(() => inTurn(camOff), panelMs).unref?.();
        log(several ? `${theirs(list)} are on stream, ${s.name} the big one` : `${s.name} is on stream${camera ? "" : ", without the camera"}`);
      }
      // The big one's tab, but nobody's is taken from them for a change among the small ones, or one the app made.
      if (!auto && (was !== s || !several)) setups.setOpen(id);

      const warnings = [];
      if (o.offline) warnings.push("OBS isn't connected, so its picture didn't change");
      else if (o.names) {
        if (cut) {
          const r = at.ok && at.program === scene ? at : await obs.switchScene(scene);
          if (!r.ok) warnings.push(`OBS didn't cut to "${scene}" (${r.error}): press it again`);
          uncut = !r.ok;
        }
        follow(o.names);
      }
      const none = list.filter((x) => x.store.scoreboard().setId == null && !x.store.scoreboard().crew && x.tracking && x.id !== MAIN);
      for (const x of list) if (!before.includes(x) && x.store.scoreboard().setId != null) bracketOps()?.markLoaded(x.store.scoreboard().setId).catch(() => {});
      if (none.length) warnings.push(!several ? "it has no set on its scoreboard yet" : none.length > 1 ? `${theirs(none)} have no sets on their scoreboards yet` : `${none[0].name} has no set on its scoreboard yet`);
      return { ok: true, ...(warnings.length ? { warning: warnings.join("; ") } : {}) };
    } finally {
      if (covered) multi.cover(false);
      changing = null;
      changed();
    }
  }

  /** The camera off under the tall side panel, if that's still what's on. The panel hides it either way. */
  async function camOff() {
    if (setups.camera || setups.beside.length) return;
    const o = await inObs();
    if (!o.names) return;
    const r = await setItems((await camItems(o.names, false)).items.filter((i) => i.scene === o.names.game));
    if (!r.ok) warn(`The camera is still on behind the side panel: ${r.error}`);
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
    const list = setups.onStream;
    const bare = list.find((x) => !o.names.wiis[x.id]);
    if (bare) return setProblem(`${bare.name} is on stream, but OBS has no picture of it (run ${SCRIPT} again)`);
    if (list.length > 1 && !o.names.multi) return setProblem(`Several Wiis are on stream, but OBS has no scene for them (run ${SCRIPT} again)`);
    if (!setups.camera && list.length < 2 && !o.names.noCam) return setProblem(`${s.name} is on stream without the camera, but OBS isn't set up for that (run ${SCRIPT} again)`);
    const cam = list.length > 1 ? { items: [] } : await camItems(o.names, setups.camera);
    const r = cam.error ? { ok: false, error: cam.error } : await setItems([...itemsFor(o.names, list.map((x) => x.id)), ...cam.items]);
    setProblem(r.ok ? null : `OBS isn't showing ${theirs(list)} right: ${r.error}`);
    if (r.ok) amiss = 0; else mend();
    follow(o.names);
  }
  /** OBS refused partway, and shows a mix of two Wiis: put right as soon as it will, however long that is. */
  function mend() {
    setTimeout(() => { if (problem) sync(); }, feedMs * (++amiss > FEED_TRIES ? 10 : 1)).unref?.();
  }
  const sync = () => inTurn(match).catch((err) => log(`Matching OBS failed: ${err?.stack ?? err}`));

  let due = null;
  const soon = () => { due ??= setTimeout(() => { due = null; sync(); }, 300); due.unref?.(); };

  /** Why no clip can be saved now, or null. */
  function clipHold() {
    if (setups.beside.length) return "several Wiis are on stream, so there's no one game to clip";
    if (feedWrong) return "the clip feed still shows another Wii's game: OBS refused to change it";
    if (now() < holdUntil) return `the clip buffer still holds the last Wii's game: ${Math.ceil((holdUntil - now()) / 1000)} seconds more`;
    return null;
  }

  return {
    /**
     * Put a Wii on stream, by itself or with others beside it.
     * @param {{ id: string, beside?: string[], camera?: boolean, sure?: boolean, cut?: boolean, auto?: boolean, recut?: boolean, to?: string }} o — camera: false for none (one Wii, not Main); sure: the operator knows its mirror is closed; cut: to the Game scene (or `to`); auto: the app's own doing, not a press; recut: the cut again with the same ones on
     * @returns {Promise<{ ok: boolean, already?: boolean, warning?: string, confirm?: boolean, error?: string }>}
     */
    put: (o) => inTurn(async () => {
      const r = await change(o);
      if (r.ok && !o.auto) hand(o);
      return r;
    }),
    /** Hear of each press by hand that went through (scene-switcher.js). */
    onHand(fn) { hand = fn; },
    /** What the script called things, in the collection OBS has open; null where it never ran. */
    names: () => known,
    sync,
    /** A mirror opened or closed: each capture finds its own window again. */
    mirrorsChanged: () => (inUse() ? inTurn(async () => { const o = await inObs(); if (o.names) await point(o.names); }).catch((err) => log(err.message)) : null),
    clipHold,
    /** What the dock shows of it. */
    snapshot: () => ({ changing, problem, clipHold: clipHold() !== null }),
    problem: () => problem,
    inUse,
    mirrorOpen, mirrorShut, ownPlayer: (s) => players.has(s.id),
    /** Whether OBS has a picture of its game now; null when it doesn't say. */
    async lit(s) {
      const name = known?.wiis[s.id]?.picture;
      const r = name ? await obs.sourcePicture(name) : { ok: false };
      return r.ok ? r.level >= DARK_LEVEL : null;
    },
    /** Whether the collection OBS has open has our own player's picture of it; null when none is known. Read now: the script may have run since. */
    ownReady: (s) => (open === null ? null : Boolean(namesOf(open).wiis?.[s.id]?.own)),
    /** `names`, with each Wii's picture the one it uses. */
    inUseOf: (n) => (n.wiis ? inUseOf(n, uses) : n),
    /** The input the game's sound is on, for OBS's health; null for the one the operator `picked`: Main's, unless its sound has moved off its picture. */
    audioInput(picked) {
      const its = known?.wiis[setups.onAir.id];
      if (its && players.has(setups.onAir.id) && !its.also?.includes(picked)) return its.sound ?? null;
      return its && (setups.onAir.id !== MAIN || picked === its.picture) ? its.sound ?? null : null;
    },
    start() {
      obs.onConnected(() => { sync(); });
      setups.on("changed", soon);
    },
  };
}

module.exports = { createOnAir, windowOf, placing, CLIP_WAIT_MS, TITLE_MUST_MATCH };
