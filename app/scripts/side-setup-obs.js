#!/usr/bin/env node
/**
 * side-setup-obs.js — put the other Wiis in OBS, beside Main (docs/SEVERAL-WIIS.md).
 *
 *   node scripts/side-setup-obs.js --list
 *       the scenes and inputs OBS has (changes nothing)
 *   node scripts/side-setup-obs.js --dry-run
 *       every change it would make, in order (changes nothing)
 *   node scripts/side-setup-obs.js [--picture "Slippi"] [--also "MeleeAudio"] [--game-scene "GameScene"] [--game "Game"]
 *                                  [--player "Player"] [--camera "PlayerCamScene"] [--players-bar "PlayerTSH"]
 *
 * Run it once with the Hundred Acres collection open, and again after adding a
 * Wii in the dock (Settings, Wii, Side setups). It knows the Wiis from there.
 *
 *   --picture     Main's game capture, in --game-scene
 *   --also        Main's other sound inputs there, comma-separated ("" for none)
 *   --game-scene  the scene with only the game in it, which --game and the player scene nest
 *   --game        the scene the app cuts to when a Wii goes on stream
 *
 *   --player      the scene of the players between games, and in it and --game:
 *   --camera      the player camera, and
 *   --players-bar the bar with the players' names (the app hides both for a Wii shown without the camera)
 *
 * For each Wii beside Main, all of it off until the app turns it on:
 *
 *   "Slippi <nickname>"          its mirror's picture, in --game-scene, placed and cropped as
 *                                Main's; and in "Clip Feed", past its right edge, where OBS
 *                                keeps drawing it: so it's on screen the moment it's wanted
 *   "Slippi <nickname> · Sound"  its mirror's sound, an item of its own
 *
 * Then a scene of its own, "Multi", for two to four of them at once: every Wii's picture and
 * sound, off until the app puts several on stream and places them; the microphones --game has,
 * as they are there; and over it all the page /o/multi ("Multi · Page").
 *
 * And for a Wii with no camera, the stats popup as a source of its own in --player, off
 * ("Stats · No camera", /o/set-stats): the players bar, which draws it otherwise, is hidden then.
 *
 * And Main's sound is taken off its picture onto an item of its own, "<picture> · Sound", at the
 * same volume and with the same sound filters: a picture that brings its sound can't be shown
 * small and silent beside another.
 *
 * **Our own player** (config.local.js WII_PLAYER, and its plugin in OBS; docs/WII.md): every Wii,
 * Main too, gets its picture and sound from it beside the mirror's, all of it off until the dock's
 * New player (Settings, Wii, Side setups) turns them over. With it, this runs with Main alone too:
 *
 *   "Wii player <nickname>"          placed and cropped as Main's mirror, wherever that is
 *   "Wii player <nickname> · Sound"  as loud as Main's, with the same sound filters
 *
 * It never takes anything out, and what it made is safe to make again. What everything is
 * called is kept in app/data/side-setup-obs.json, per scene collection (obs-saved.js): the app
 * reads it (lib/setups/on-air.js) and drives nothing in a collection that isn't in it.
 *
 * Back the collection up first: OBS → Scene Collection → Export.
 */
"use strict";

const path = require("path");

const APP = path.resolve(__dirname, "..");
const { Setups, MAIN } = require(path.join(APP, "lib", "setups", "setups"));
const { windowOf, placing, TITLE_MUST_MATCH } = require(path.join(APP, "lib", "setups", "on-air"));
const { FEED, NAMES: FEED_NAMES } = require(path.join(APP, "lib", "clips", "feed"));
const { readSaved, writeSaved } = require(path.join(APP, "scripts", "obs-saved"));

const SAVED = path.join(APP, "data", "side-setup-obs.json");
const FEED_SAVED = path.join(APP, "data", "clip-feed-obs.json");

const PICTURE = "game_capture";
const SOUND = "wasapi_process_output_capture";
const OWN = { picture: "wii_player", sound: "wii_player_sound" };
const MULTI = "Multi";
const MULTI_PAGE = "Multi · Page";
const STATS_PAGE = "Stats · No camera";
/** The sides a mirror's picture has beyond the game, when the clip feed can't say. */
const CROP = { cropLeft: 307, cropRight: 299, cropTop: 0, cropBottom: 0 };
const MIC = /^(wasapi_input_capture|asio_input_capture|audio_line)$/;
const DEFAULTS = { gameScene: "GameScene", game: "Game", picture: "Slippi", also: ["MeleeAudio"], player: "Player", camera: "PlayerCamScene", playersBar: "PlayerTSH" };
/** Filters that work on a source's sound: they follow it to its new input. */
const SOUND_FILTERS = /audio|noise|compressor|limiter|expander|gain|polarity|eq_filter|vst/;

const pictureName = (nick) => `Slippi ${nick}`;
const ownName = (nick) => `Wii player ${nick}`;
const soundName = (picture) => `${picture} · Sound`;
const must = (r, what) => { if (!r.ok) throw new Error(`${what}: ${r.error}`); return r; };

const where = (t) => `at (${Math.round(t.positionX)}, ${Math.round(t.positionY)}), crop ${t.cropLeft}/${t.cropRight}/${t.cropTop}/${t.cropBottom}`;

/**
 * What there is to do, read from OBS and changing nothing: { steps: [{ say, run }], names, warnings }.
 * @param {object} obs — a connected ObsClient
 * @param {{ sides: Array<{ id: string, nick: string }>, mainNick: string|null, onAir?: string, opts?: object, feedAudio?: string|null, port?: number, player?: boolean }} o — player: our own player is set up on this PC
 */
async function plan(obs, { sides, mainNick, onAir = MAIN, opts = {}, feedAudio = null, port = 5001, player = false }) {
  const o = { ...DEFAULTS, ...opts };
  const layout = must(await obs.sceneLayout(), "reading OBS");
  const inputs = new Map(layout.inputs.map((i) => [i.name, i.kind]));
  for (const [flag, scene] of [["--game-scene", o.gameScene], ["--game", o.game]]) {
    if (!layout.scenes.includes(scene)) throw new Error(`OBS has no scene "${scene}" in "${layout.collection}" (${flag}; --list shows them)`);
  }
  if (inputs.get(o.picture) !== PICTURE) throw new Error(`"${o.picture}" isn't a game capture in OBS (--picture; --list shows them)`);
  if (layout.kinds && !layout.kinds.includes(SOUND)) throw new Error("this OBS can't capture one program's sound (Application Audio Capture): it needs Windows 10 2004 or newer");

  const steps = [], warnings = [];
  const step = (say, run) => steps.push({ say, run });
  const items = must(await obs.sceneItems(o.gameScene), `reading "${o.gameScene}"`).items;
  const main = items.find((i) => i.source === o.picture);
  if (!main) throw new Error(`"${o.picture}" isn't in "${o.gameScene}"`);
  const also = o.also.filter((name) => {
    const there = items.some((i) => i.source === name);
    if (!there && opts.also) throw new Error(`"${name}" isn't in "${o.gameScene}" (--also)`);
    return there;
  });
  const its = must(await obs.inputSettings(o.picture), `reading "${o.picture}"`).settings;
  const at = placing(must(await obs.sceneItemTransform(o.gameScene, main.id), `reading "${o.picture}"'s place`).transform);
  const mainIndex = must(await obs.sceneItemIndex(o.gameScene, main.id), `reading "${o.picture}"'s place`).index;
  const { windows } = must(await obs.captureWindows(o.picture), "reading the windows OBS sees");
  /** The app points each at its mirror whenever one opens, so one that's closed now is no matter. */
  const aim = (nick, or = "") => {
    const w = nick ? windowOf(windows, nick) : null;
    if (!w) warnings.push(`No mirror called "${nick}" is open: the app finds its window when one is`);
    return { window: w?.value ?? or, priority: TITLE_MUST_MATCH };
  };

  /** Whether a Wii's picture is our own player's now: its mirror's is off, and stays off. */
  const ownOn = (nick) => Boolean(nick) && items.some((i) => i.source === ownName(nick) && i.enabled);
  const mainOn = onAir === MAIN && !ownOn(mainNick);

  // ── Main's sound, on its own ──
  const mainSound = soundName(o.picture);
  const names = { gameScene: o.gameScene, game: o.game, wiis: { [MAIN]: { picture: o.picture, sound: mainSound, also } } };
  const aimed = aim(mainNick, its.window);
  if (!inputs.has(mainSound)) {
    const { volume } = must(await obs.inputVolume(o.picture), `reading "${o.picture}"'s volume`);
    const filters = must(await obs.sourceFilters(o.picture), `reading "${o.picture}"'s filters`).filters.filter((f) => f.enabled && SOUND_FILTERS.test(f.kind));
    step(`Make "${mainSound}" in "${o.gameScene}": ${o.picture}'s mirror's sound, as an item of its own, at the volume "${o.picture}" has (${(20 * Math.log10(volume || 1e-5)).toFixed(1)} dB)${filters.length ? `, with its ${filters.map((f) => `"${f.name}"`).join(", ")} filter${filters.length > 1 ? "s" : ""}` : ""}`, async () => {
      must(await obs.addInputOff(o.gameScene, mainSound, SOUND, aimed), `making "${mainSound}"`);
      must(await obs.inputVolume(mainSound, volume), `setting "${mainSound}"'s volume`);
      for (const f of filters) must(await obs.ensureSourceFilter(mainSound, f.name, f.kind, f.settings), `its "${f.name}" filter`);
    });
  }
  if (its.capture_audio === true || !items.some((i) => i.source === mainSound && i.enabled === mainOn)) {
    step(`Take the sound off "${o.picture}" (its "Capture Audio" setting), and ${mainOn ? `turn "${mainSound}" on in its place` : `leave "${mainSound}" off while ${onAir === MAIN ? "our own player has Main's" : "another Wii is on stream"}`}`, async () => {
      must(await obs.setSceneItemsEnabled(o.gameScene, { [mainSound]: mainOn }), `turning "${mainSound}" on`);
      must(await obs.setInputSettings(o.picture, { capture_audio: false }), `taking the sound off "${o.picture}"`);
    });
  }

  // ── The clip feed ──
  const feedItems = layout.scenes.includes(FEED_NAMES.feed) ? must(await obs.sceneItems(FEED_NAMES.feed), `reading "${FEED_NAMES.feed}"`).items : null;
  const inFeed = feedItems?.find((i) => i.source === o.picture);
  if (!inFeed) warnings.push(`"${FEED_NAMES.feed}" doesn't show "${o.picture}" here, so clips stay as they are (app/scripts/clip-feed-obs.js makes it; then run this again)`);
  const feedAt = inFeed && placing(must(await obs.sceneItemTransform(FEED_NAMES.feed, inFeed.id), `reading the clip feed`).transform);
  // What the clips have for Main's sound now, unless that was its picture's.
  names.wiis[MAIN].clipSound = feedAudio && feedAudio !== o.picture ? feedAudio : mainSound;
  if (inFeed && mainOn && feedAudio === o.picture) {
    step(`Record the clips' sound from "${mainSound}" instead of "${o.picture}"`, async () => must(await obs.setFeedAudio(mainSound), "the clip feed's sound"));
  }

  // ── Each Wii ──
  for (const { id, nick } of sides) {
    const picture = pictureName(nick), sound = soundName(picture);
    names.wiis[id] = { picture, sound };
    const on = onAir === id && !ownOn(nick);
    const want = { ...its, ...aim(nick), capture_mode: "window", capture_audio: false, anti_cheat_hook: false };
    const has = inputs.get(picture);
    if (has && has !== PICTURE) throw new Error(`OBS already has a "${picture}", and it isn't a game capture: rename it first`);
    if (inputs.has(sound) && inputs.get(sound) !== SOUND) throw new Error(`OBS already has a "${sound}", and it isn't a program's sound: rename it first`);
    const there = items.some((i) => i.source === picture);

    step(`${there ? "Update" : "Put"} "${picture}" in "${o.gameScene}", ${nick}'s mirror, over "${o.picture}" and placed the same (${where(at)})${there ? "" : ", off"}`, async () => {
      if (!has) must(await obs.addInputOff(o.gameScene, picture, PICTURE, want), `making "${picture}"`);
      else {
        const { window, ...rest } = want;
        must(await obs.setInputSettings(picture, window ? want : rest), `updating "${picture}"`);
        if (!there) must(await obs.addItemOff(o.gameScene, picture), `adding "${picture}"`);
      }
      must(await obs.moveSceneItem(o.gameScene, picture, at), `placing "${picture}"`);
      if (!there) {
        const { sceneItemId } = must(await obs.findSceneItem(o.gameScene, picture), `finding "${picture}"`);
        must(await obs.sceneItemIndex(o.gameScene, sceneItemId, mainIndex + 1), `placing "${picture}"`);
      }
    });
    if (!items.some((i) => i.source === sound)) {
      const { volume } = must(await obs.inputVolume(inputs.has(mainSound) ? mainSound : o.picture), "reading the game's volume");
      step(`Put "${sound}" in "${o.gameScene}", ${nick}'s mirror's sound, as loud as Main's, off`, async () => {
        if (inputs.has(sound)) must(await obs.addItemOff(o.gameScene, sound), `adding "${sound}"`);
        else {
          must(await obs.addInputOff(o.gameScene, sound, SOUND, aim(nick)), `making "${sound}"`);
          must(await obs.inputVolume(sound, volume), `setting "${sound}"'s volume`);
        }
      });
    }
    if (inFeed) {
      const edge = { ...feedAt, positionX: on ? FEED.game.x : FEED.w };
      const inIt = feedItems.some((i) => i.source === picture);
      step(`${inIt ? "Place" : "Put"} "${picture}" in "${FEED_NAMES.feed}" ${on ? "in the game's place: it's on stream" : "past its right edge, drawn but in no clip"}`, async () => {
        if (!inIt) must(await obs.addItemOff(FEED_NAMES.feed, picture), `adding "${picture}" to the clip feed`);
        must(await obs.moveSceneItem(FEED_NAMES.feed, picture, edge), `placing "${picture}" in the clip feed`);
        must(await obs.setSceneItemsEnabled(FEED_NAMES.feed, { [picture]: true }), `turning "${picture}" on in the clip feed`);
      });
    }
  }

  // ── Our own player's, for every Wii ──
  const canOwn = player && (layout.kinds ?? []).includes(OWN.picture) && layout.kinds.includes(OWN.sound);
  if (player && !canOwn) warnings.push("This OBS doesn't have our own player's plugin, so it was left out (docs/WII.md: put the plugin in, start OBS again, then run this again)");
  for (const { id, nick } of canOwn ? [...(mainNick ? [{ id: MAIN, nick: mainNick }] : []), ...sides] : []) {
    const picture = ownName(nick), sound = soundName(picture);
    names.wiis[id].own = { picture, sound };
    for (const [name, kind] of [[picture, OWN.picture], [sound, OWN.sound]]) {
      if (inputs.has(name) && inputs.get(name) !== kind) throw new Error(`OBS already has a "${name}", and it isn't our own player's: rename it first`);
    }
    if (!items.some((i) => i.source === picture)) {
      step(`Put "${picture}" in "${o.gameScene}", our own player's picture of ${nick}, over "${o.picture}" and placed the same (${where(at)}), off`, async () => {
        if (inputs.has(picture)) must(await obs.addItemOff(o.gameScene, picture), `adding "${picture}"`);
        else must(await obs.addInputOff(o.gameScene, picture, OWN.picture, { wii: nick, sound: false }), `making "${picture}"`);
        must(await obs.moveSceneItem(o.gameScene, picture, at), `placing "${picture}"`);
        const { sceneItemId } = must(await obs.findSceneItem(o.gameScene, picture), `finding "${picture}"`);
        must(await obs.sceneItemIndex(o.gameScene, sceneItemId, mainIndex + 1), `placing "${picture}"`);
      });
    }
    if (!items.some((i) => i.source === sound)) {
      const from = inputs.has(mainSound) ? mainSound : o.picture;
      const { volume } = must(await obs.inputVolume(from), "reading the game's volume");
      const filters = must(await obs.sourceFilters(from), `reading "${from}"'s filters`).filters.filter((f) => f.enabled && SOUND_FILTERS.test(f.kind));
      step(`Put "${sound}" in "${o.gameScene}", its sound, as loud as Main's${filters.length ? ` and with its ${filters.map((f) => `"${f.name}"`).join(", ")} filter${filters.length > 1 ? "s" : ""}` : ""}, off`, async () => {
        if (inputs.has(sound)) return void must(await obs.addItemOff(o.gameScene, sound), `adding "${sound}"`);
        must(await obs.addInputOff(o.gameScene, sound, OWN.sound, { wii: nick }), `making "${sound}"`);
        must(await obs.inputVolume(sound, volume), `setting "${sound}"'s volume`);
        for (const f of filters) must(await obs.ensureSourceFilter(sound, f.name, f.kind, f.settings), `its "${f.name}" filter`);
      });
    }
    if (inFeed && !feedItems.some((i) => i.source === picture)) {
      step(`Put "${picture}" in "${FEED_NAMES.feed}" past its right edge, drawn but in no clip`, async () => {
        must(await obs.addItemOff(FEED_NAMES.feed, picture), `adding "${picture}" to the clip feed`);
        must(await obs.moveSceneItem(FEED_NAMES.feed, picture, { ...feedAt, positionX: FEED.w }), `placing "${picture}" in the clip feed`);
        must(await obs.setSceneItemsEnabled(FEED_NAMES.feed, { [picture]: true }), `turning "${picture}" on in the clip feed`);
      });
    }
  }
  /** Main alone needs nothing of what several Wiis do. */
  if (!sides.length) return { collection: layout.collection, steps, names, warnings: [...new Set(warnings)] };

  // ── Several at once ──
  const has = layout.scenes.includes(MULTI) ? must(await obs.sceneItems(MULTI), `reading "${MULTI}"`).items : null;
  if (has?.length && !has.some((i) => i.source === MULTI_PAGE)) throw new Error(`OBS already has a scene called "${MULTI}" that isn't the app's: rename it first`);
  const { cropLeft, cropRight, cropTop, cropBottom } = feedAt ?? CROP;
  names.multi = { scene: MULTI, crop: { cropLeft, cropRight, cropTop, cropBottom } };
  if (!has) step(`Make the scene "${MULTI}", for several Wiis at once`, async () => must(await obs.ensureScene(MULTI), `making "${MULTI}"`));
  const missing = Object.values(names.wiis).flatMap((w) => [w.picture, w.sound, ...(w.also ?? []), ...(w.own ? [w.own.picture, w.own.sound] : [])]).filter((source) => !has?.some((i) => i.source === source));
  if (missing.length) {
    step(`Put ${missing.map((m) => `"${m}"`).join(", ")} in "${MULTI}", off`, async () => {
      for (const source of missing) must(await obs.addItemOff(MULTI, source), `adding "${source}" to "${MULTI}"`);
    });
  }
  const mics = must(await obs.sceneItems(o.game), `reading "${o.game}"`).items.filter((i) => MIC.test(inputs.get(i.source) ?? "") && !has?.some((x) => x.source === i.source));
  if (mics.length) {
    step(`Put "${o.game}"'s microphones in "${MULTI}": ${mics.map((m) => `"${m.source}"${m.enabled ? "" : " (off, as it is there)"}`).join(", ")}`, async () => {
      for (const m of mics) {
        must(await obs.addItemOff(MULTI, m.source), `adding "${m.source}" to "${MULTI}"`);
        if (m.enabled) must(await obs.setSceneItemsEnabled(MULTI, { [m.source]: true }), `turning "${m.source}" on in "${MULTI}"`);
      }
    });
  }
  step(`${has ? "Keep" : "Put"} the page "${MULTI_PAGE}" (/o/multi) over them all`, async () => {
    const { sceneItemId } = must(await obs.ensureBrowserSource(MULTI, MULTI_PAGE, { url: `http://localhost:${port}/o/multi`, width: 1920, height: 1080 }), `making "${MULTI_PAGE}"`);
    const { items: now } = must(await obs.sceneItems(MULTI), `reading "${MULTI}"`);
    must(await obs.sceneItemIndex(MULTI, sceneItemId, now.length - 1), `putting "${MULTI_PAGE}" on top`);
  });

  // ── One Wii with no camera ──
  if (layout.scenes.includes(o.player)) {
    const inPlayer = must(await obs.sceneItems(o.player), `reading "${o.player}"`).items;
    const inGame = must(await obs.sceneItems(o.game), `reading "${o.game}"`).items;
    const lost = [[o.game, inGame, o.camera], [o.player, inPlayer, o.camera], [o.player, inPlayer, o.playersBar]].filter(([, list, source]) => !list.some((i) => i.source === source));
    if (lost.length) warnings.push(`${lost.map(([scene, , source]) => `"${source}" isn't in "${scene}"`).join(", ")}, so no Wii can be shown without the camera yet (--camera, --players-bar)`);
    else {
      names.noCam = {
        hide: [{ scene: o.game, source: o.camera }, { scene: o.player, source: o.camera }, { scene: o.player, source: o.playersBar }],
        show: [{ scene: o.player, source: STATS_PAGE }],
      };
      if (!inPlayer.some((i) => i.source === STATS_PAGE)) {
        step(`Put the stats popup in "${o.player}" as a source of its own, "${STATS_PAGE}" (/o/set-stats), off`, async () => {
          if (inputs.has(STATS_PAGE)) must(await obs.addItemOff(o.player, STATS_PAGE), `adding "${STATS_PAGE}"`);
          else must(await obs.addInputOff(o.player, STATS_PAGE, "browser_source", { url: `http://localhost:${port}/o/set-stats`, width: 1920, height: 1080 }), `making "${STATS_PAGE}"`);
        });
      }
    }
  } else warnings.push(`OBS has no scene "${o.player}", so no Wii can be shown without the camera yet (--player)`);

  return { collection: layout.collection, steps, names, warnings: [...new Set(warnings)] };
}

/** Do it, step by step. One that fails stops it there: running it again goes on from what's there. */
async function build(obs, p, log = console.log) {
  for (const s of p.steps) {
    await s.run();
    log(`  done: ${s.say}`);
  }
}

function args(argv) {
  const out = { opts: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--list") out.list = true;
    else if (a === "--dry-run") out.dryRun = true;
    else if (["--picture", "--game-scene", "--game", "--player", "--camera", "--players-bar"].includes(a)) out.opts[a.slice(2).replace(/-(\w)/g, (_, ch) => ch.toUpperCase())] = argv[++i];
    else if (a === "--also") out.opts.also = String(argv[++i] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    else throw new Error(`unknown argument: ${a}`);
  }
  return out;
}

async function main() {
  const { list, dryRun, opts } = args(process.argv.slice(2));
  const config = require(path.join(APP, "config.js"));
  const { ClipperSettings } = require(path.join(APP, "lib", "clipper-settings"));
  const { ObsClient } = require(path.join(APP, "lib", "obs-client"));
  const settings = new ClipperSettings(config);
  const obs = new ObsClient(() => ({ ...settings.get(), obsMonitor: true }));
  const conn = await obs.connectOnce();
  if (!conn.ok) throw new Error(conn.error);
  try {
    if (list) {
      const layout = must(await obs.sceneLayout(), "reading OBS");
      console.log(`${layout.collection}\n\nScenes:`);
      for (const s of layout.scenes) console.log(`  ${s}`);
      console.log("\nInputs:");
      for (const i of layout.inputs) console.log(`  ${i.name}  (${i.kind})`);
      return;
    }
    const saved = new Setups({ file: path.join(APP, "data", "setups.json") }).read();
    if (!saved.sides.length && !config.WII_PLAYER) throw new Error("there's no Wii beside Main yet: add it in the dock first (Settings, Wii, Side setups)");
    const nickOf = (folder) => path.basename(path.resolve(folder));
    const { collection } = must(await obs.sceneLayout(), "reading OBS");
    const before = readSaved(SAVED, collection);
    const feed = readSaved(FEED_SAVED, collection);
    const kept = before.wiis ? { gameScene: before.gameScene, game: before.game, picture: before.wiis[MAIN].picture, also: before.wiis[MAIN].also,
      ...(before.noCam ? { camera: before.noCam.hide[1].source, player: before.noCam.hide[1].scene, playersBar: before.noCam.hide[2].source } : {}) } : {};
    const p = await plan(obs, {
      sides: saved.sides.map((s) => ({ id: s.id, nick: nickOf(s.folder) })), mainNick: nickOf(config.SLP_FOLDER),
      onAir: saved.onAir, opts: { ...kept, ...opts }, feedAudio: feed.audio ?? null, port: config.BRIDGE_PORT, player: Boolean(config.WII_PLAYER),
    });
    console.log(`"${p.collection}": ${dryRun ? "it would" : ""}\n`);
    if (dryRun) p.steps.forEach((s, i) => console.log(`  ${i + 1}. ${s.say}`));
    else await build(obs, p);
    for (const w of p.warnings) console.log(`\nNote: ${w}`);
    if (dryRun) return console.log("\nNothing was changed. Export the collection first (OBS, Scene Collection, Export), then run this without --dry-run.");
    writeSaved(SAVED, p.collection, { ...before, ...p.names });
    if (feed.audio && feed.audio === p.names.wiis[MAIN].picture) writeSaved(FEED_SAVED, p.collection, { ...feed, audio: p.names.wiis[MAIN].sound });
    if (saved.sides.length) console.log("\nDone. The dock's On stream keys work now: put another Wii on once, and Main back, before an event.");
    else console.log("\nDone. The app uses it within a few seconds.");
    if (p.names.wiis[MAIN].own) console.log("New player, in the dock's Settings, Wii, Side setups, turns a Wii over to our own player, and back.");
  } finally {
    obs.close();
  }
}

if (require.main === module) {
  main().then(() => process.exit(0), (err) => { console.error(`[side-setup-obs] ${err.message}`); process.exit(1); });
}

module.exports = { plan, build, pictureName, soundName, ownName };
