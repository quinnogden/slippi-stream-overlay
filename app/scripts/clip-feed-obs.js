#!/usr/bin/env node
/**
 * clip-feed-obs.js — build or update the clip feed in OBS (docs/CLIP-FEED.md).
 *
 *   node scripts/clip-feed-obs.js --list
 *       the scenes and inputs OBS has, to find the names below (changes nothing)
 *   node scripts/clip-feed-obs.js [--game "<input>"] [--cam-left "<input>"] [--cam-right "<input>"]
 *                                 [--cam-split "<input>"]   (one camera with both players, instead of the two)
 *                                 [--game-card "<input>"]   (a capture card with the game, over --game: see bair-obs.js)
 *                                 [--crop-from "<scene>"] [--audio "<input>"] [--folder "<path>"]
 *                                 [--clip x,y,w,h] [--cam y,w,h] [--camx left,right] [--no-break | --break] [--dry-run]
 *
 * Makes or updates, bottom up:
 *
 *   "Clip Feed"             the game and both player cameras at the feed's
 *                           layout (lib/clips/feed.js), nothing else, with a
 *                           Source Record filter, "Clip Feed · Buffer": a 15s
 *                           replay buffer of the scene, with the game's sound
 *                           only and a keyframe every second, saved to
 *                           --folder. The app saves clips from it
 *                           (lib/obs-client.js saveClip).
 *   "Clip Feed · Playback"  "Clip Feed · Clip" and "Clip Feed · Clip B", the
 *                           two media sources the app plays the clips in,
 *                           taking turns so a change never blanks
 *                           (lib/clips/clip-tv.js), muted, stretched to the
 *                           frame. The app decides which one shows.
 *   "Clip Feed · Break …"   Hundred Acres' break: the playback cropped three
 *                           ways into the highlights frame's holes (its
 *                           defaults, or the same --clip/--cam/--camx as its
 *                           url's ?clip= ?cam= ?camx=), and "Clip Feed · Break"
 *                           holding them. Nest that under the highlights page
 *                           in the break scene, and name the break scene in the
 *                           dock. --no-break leaves these out (Bair's
 *                           collection: ZAINITH is its break), remembered
 *                           for the collection until --break.
 *
 * Bair's ZAINITH crops the same playback (app/scripts/bair-obs.js, run after this).
 *
 * The game and cameras default to the ones app/scripts/bair-obs.js was given
 * (app/data/bair-obs.json); the names given here are kept in
 * app/data/clip-feed-obs.json, per scene collection (scripts/obs-saved.js:
 * each event's collection has its own cameras and its own feed). --crop-from takes the game's crop (the capture
 * card's black bars) from a scene that already has it. --audio is the input
 * carrying the game's sound: the game audio picked in the dock, else the game input.
 *
 * It touches only scenes, inputs and the filter whose names start with "Clip
 * Feed", and refuses to run without Source Record (Exeldro's plugin, 0.5 or
 * newer). OBS's own replay buffer isn't touched: turn it off by hand.
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");

const APP = path.resolve(__dirname, "..");
const { FEED, NAMES, SOURCE_RECORD, SECONDS, KEYFRAME_SEC, cropsInto, highlightsHoles } = require(path.join(APP, "lib", "clips", "feed.js"));
const { PLAYER } = require(path.join(APP, "lib", "clips", "clip-tv.js"));
const { holeTransform, exactTransform, cropScene, buildScene, describe } = require(path.join(APP, "scripts", "bair-obs.js"));
const { Setups, MAIN } = require(path.join(APP, "lib", "setups", "setups"));
const { readSaved, writeSaved } = require(path.join(APP, "scripts", "obs-saved.js"));

const SAVED = path.join(APP, "data", "clip-feed-obs.json");
const BAIR_SAVED = path.join(APP, "data", "bair-obs.json");

/**
 * Every scene to make, bottom up. `camSplit`, one camera with both players
 * side by side (Hundred Acres), takes the place of the two cameras: its left
 * half is the left player's camera and its right half the right player's, each
 * fitted whole in its place in the feed (a half is too tall for the place's
 * 16:9, and trimming it would cut heads; the break's crop takes the middle of
 * the place). A break hole wider than a half (the highlights frame's 466×504
 * against a 1920×1080 camera's 960×1080) widens each half into the middle
 * until the half fills the break's crop, with two feed pixels to spare each side
 * so no edge of black shows in the hole. `gamePlayer`: our own player's picture,
 * which bair-obs.js made, kept between the mirror and the card.
 */
function feedScenes({ game, gameCard = null, gamePlayer = null, camLeft, camRight, camSplit = null, cropFrom = null, holes = highlightsHoles() }) {
  const whole = { x: 0, y: 0, w: FEED.w, h: FEED.h };
  const crops = cropsInto(holes);
  const minAspect = (i) => (crops.cams[i].from.w + 4) / FEED.cams[i].h;
  const halves = camSplit ? [
    { name: NAMES.camHalves.left, plan: [{ source: camSplit, hole: FEED.cams[0], half: "left", minAspect: minAspect(0) }] },
    { name: NAMES.camHalves.right, plan: [{ source: camSplit, hole: FEED.cams[1], half: "right", minAspect: minAspect(1) }] },
  ] : [];
  const cams = camSplit
    ? Object.values(NAMES.camHalves).map((source) => ({ source, transform: exactTransform(whole), note: "whole" }))
    : [{ source: camLeft, hole: FEED.cams[0] }, { source: camRight, hole: FEED.cams[1] }];
  return [
    ...halves,
    { name: NAMES.feed, plan: [{ source: game, hole: FEED.game, borrow: cropFrom }, ...(gamePlayer ? [{ source: gamePlayer, like: game, note: `our own player's picture, placed as "${game}" is, off (the app turns it on)` }] : []), ...(gameCard ? [{ source: gameCard, hole: FEED.game }] : []), ...cams], ...(gamePlayer ? { enabled: { [gamePlayer]: false } } : {}) },
    { name: NAMES.playback, plan: [NAMES.clip, NAMES.clipB].map((source) => ({
      source, muted: true,
      make: { kind: "ffmpeg_source", settings: PLAYER, initial: { local_file: "" } },
      transform: holeTransform(whole, { left: 0, right: 0, top: 0, bottom: 0 }), note: "the clips, muted, stretched to the frame (the app shows one of the two)",
    })) },
    cropScene(NAMES.breakCrops.game, crops.game, "the game"),
    cropScene(NAMES.breakCrops.left, crops.cams[0], "the left camera"),
    cropScene(NAMES.breakCrops.right, crops.cams[1], "the right camera"),
    { name: NAMES.break, plan: Object.values(NAMES.breakCrops).map((source) => ({ source, transform: exactTransform(whole), note: "whole" })) },
  ];
}

/**
 * The Source Record filter's settings: the buffer on, 15s, the game's sound
 * only, a keyframe every second (the encoder's own setting, which the filter
 * holds with the rest of the encoder's), into `folder`.
 */
function filterSettings({ folder, audio }) {
  return { replay_buffer: true, replay_duration: SECONDS, path: folder, different_audio: true, audio_source: audio, keyint_sec: KEYFRAME_SEC };
}

const nums = (v, n, what) => {
  const a = String(v).split(",").map(Number);
  if (a.length !== n || a.some((x) => !Number.isFinite(x))) throw new Error(`${what} wants ${n} numbers, comma-separated`);
  return a;
};

function args(argv) {
  const out = { list: false, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--list") out.list = true;
    else if (a === "--dry-run") out.dryRun = true;
    else if (a === "--no-break") out.noBreak = true;
    else if (a === "--break") out.noBreak = false;
    else if (["--game", "--game-card", "--cam-left", "--cam-right", "--cam-split", "--crop-from", "--audio", "--folder", "--clip", "--cam", "--camx"].includes(a)) {
      out[a.slice(2).replace(/-(\w)/g, (_, ch) => ch.toUpperCase())] = argv[++i];
    } else {
      throw new Error(`unknown argument: ${a}`);
    }
  }
  return out;
}

async function main() {
  const opts = args(process.argv.slice(2));
  // The app keeps every Wii's game in the feed, the ones off stream past its edge (lib/setups/on-air.js). This
  // puts Main's in its place, so another Wii on stream would be under it in every clip.
  const { onAir } = new Setups({ file: path.join(APP, "data", "setups.json") }).read();
  if (onAir !== MAIN && !opts.list && !opts.dryRun) throw new Error("another Wii is on stream: put Main on stream first (the dock's keys under the tabs)");
  const config = require(path.join(APP, "config.js"));
  const { ClipperSettings } = require(path.join(APP, "lib", "clipper-settings"));
  const { ObsClient } = require(path.join(APP, "lib", "obs-client"));
  const settings = new ClipperSettings(config);
  const obs = new ObsClient(() => ({ ...settings.get(), obsMonitor: true }));

  const conn = await obs.connectOnce();
  if (!conn.ok) throw new Error(conn.error);
  try {
    const layout = await obs.sceneLayout();
    if (!layout.ok) throw new Error(layout.error);

    if (opts.list) {
      console.log(`Canvas ${layout.canvas.w}×${layout.canvas.h}\n\nScenes:`);
      for (const s of layout.scenes) console.log(`  ${s}`);
      console.log("\nInputs:");
      for (const i of layout.inputs) console.log(`  ${i.name}  (${i.kind})`);
      return;
    }

    const kinds = await obs.filterKinds();
    if (!kinds.ok) throw new Error(kinds.error);
    if (!kinds.kinds.includes(SOURCE_RECORD.kind)) throw new Error("Source Record isn't in OBS: install Exeldro's Source Record plugin (0.5 or newer) and restart OBS");
    if (layout.canvas.w !== FEED.w || layout.canvas.h !== FEED.h) {
      throw new Error(`OBS's canvas is ${layout.canvas.w}×${layout.canvas.h}; the clip feed is ${FEED.w}×${FEED.h}`);
    }

    const bair = readSaved(BAIR_SAVED, layout.collection), saved = readSaved(SAVED, layout.collection);
    const from = (k) => opts[k] ?? saved[k] ?? bair[k] ?? null;
    // Two cameras named on the command line replace a saved split, and a split replaces two cameras.
    const camSplit = opts.camSplit ?? (opts.camLeft || opts.camRight ? null : saved.camSplit ?? null);
    const pick = camSplit
      ? { game: from("game"), gameCard: from("gameCard"), camSplit, cropFrom: from("cropFrom") }
      : { game: from("game"), gameCard: from("gameCard"), camLeft: from("camLeft"), camRight: from("camRight"), cropFrom: from("cropFrom") };
    const names = new Set(layout.inputs.map((i) => i.name));
    for (const k of camSplit ? ["game", "camSplit"] : ["game", "camLeft", "camRight"]) {
      if (!pick[k]) throw new Error(`which input is ${k}? (--${k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase())}; --list shows them)`);
      if (!names.has(pick[k])) throw new Error(`OBS has no input "${pick[k]}" (--list shows them)`);
    }
    if (pick.gameCard && !names.has(pick.gameCard)) throw new Error(`OBS has no input "${pick.gameCard}" (--list shows them)`);
    if (pick.cropFrom && !layout.scenes.includes(pick.cropFrom)) throw new Error(`OBS has no scene "${pick.cropFrom}"`);
    const gamePlayer = names.has(bair.gamePlayer) ? bair.gamePlayer : null;
    const audio = opts.audio ?? saved.audio ?? (settings.get().obsGameAudio || pick.game);
    if (!names.has(audio)) throw new Error(`OBS has no input "${audio}" for the game's sound (--audio; --list shows them)`);
    const folder = opts.folder ?? saved.folder ?? path.join(os.homedir(), "Videos", "Clip Feed");
    const hl = {
      clip: opts.clip ? nums(opts.clip, 4, "--clip") : saved.clip,
      cam: opts.cam ? nums(opts.cam, 3, "--cam") : saved.cam,
      camx: opts.camx ? nums(opts.camx, 2, "--camx") : saved.camx,
    };
    const noBreak = opts.noBreak ?? saved.noBreak ?? false;
    const isBreak = (name) => name === NAMES.break || Object.values(NAMES.breakCrops).includes(name);
    const scenes = feedScenes({ ...pick, gamePlayer, holes: highlightsHoles(Object.fromEntries(Object.entries(hl).filter(([, v]) => v))) })
      .filter((sc) => !(noBreak && isBreak(sc.name)));
    const filter = filterSettings({ folder, audio });

    if (opts.dryRun) {
      for (const sc of scenes) {
        console.log(`Would make or update "${sc.name}" (bottom to top):`);
        for (const p of sc.plan) console.log(`  ${describe(p)}`);
      }
      console.log(`Would put "${NAMES.filter}" (${SOURCE_RECORD.kind}) on "${NAMES.feed}": ${JSON.stringify(filter)}`);
      return;
    }

    fs.mkdirSync(folder, { recursive: true });
    for (const sc of scenes) await buildScene(obs, sc);
    const f = await obs.ensureSourceFilter(NAMES.feed, NAMES.filter, SOURCE_RECORD.kind, filter);
    if (!f.ok) throw new Error(`the Source Record filter: ${f.error}`);
    console.log(`${NAMES.filter}: ${f.created ? "made" : "updated"} — ${SECONDS}s, the sound of "${audio}", into ${folder}`);
    // Source Record keeps a running encoder as it was: a new keyframe
    // interval takes only once the buffer restarts (which empties it).
    if (!f.created && f.before?.replay_buffer === true && Number(f.before.keyint_sec) !== KEYFRAME_SEC) {
      const r = await obs.restartFeedBuffer();
      if (!r.ok) throw new Error(`restarting the buffer: ${r.error}`);
      console.log(`  restarted its buffer so the encoder takes a keyframe every ${KEYFRAME_SEC}s (what it held is gone)`);
    }
    console.log(`\nIn OBS: check the filter's encoder (the stream's, e.g. NVENC), turn OBS's own replay buffer off,`);
    if (!noBreak) console.log(`and nest "${NAMES.break}" under the highlights page in the break scene (Hundred Acres).`);

    writeSaved(SAVED, layout.collection, { ...pick, audio, folder, ...hl, ...(noBreak ? { noBreak } : {}) });
  } finally {
    obs.close();
  }
}

if (require.main === module) {
  main().then(() => process.exit(0), (err) => { console.error(`[clip-feed-obs] ${err.message}`); process.exit(1); });
}

module.exports = { feedScenes, filterSettings };
