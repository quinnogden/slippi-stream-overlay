#!/usr/bin/env node
/**
 * bair-obs.js — build or update the Bair Necessities scenes in OBS.
 *
 *   node scripts/bair-obs.js --list
 *       the scenes and inputs OBS has, to find the names below (changes nothing)
 *   node scripts/bair-obs.js --game "<input>" --cam-left "<input>" --cam-right "<input>" [--crop-from "<scene>"]
 *                            [--cam-top "<input>"] [--cam-bottom "<input>"] [--cam-casters "<input>"] [--cam-room "<input>"] [--dry-run]
 *       make or update "Bair Gameplay", "Bair Player TV", "Bair Bracket",
 *       "Bair Commentary", "Bair Replay", "Bair Starting Soon", the Den's
 *       wall, "Bair Den" and the channels' camera scenes
 *
 * Every number comes from overlays/bair/geometry.js, the same file the page is
 * drawn from, so the game and the cameras land exactly in the page's holes. A
 * hole is filled edge to edge at the right shape: each source is cropped,
 * evenly from the middle, to the hole's aspect and scaled to it — a camera
 * that overflowed its hole would show in the next one. An item's crop is kept
 * when it's already the hole's shape (an operator's framing survives a re-run),
 * and --crop-from takes the game's crop (the capture card's black bars) from
 * a scene that already has it.
 *
 * It touches only scenes and inputs whose names start with "Bair", and adds
 * the existing game and camera inputs to them by reference: nothing of the
 * Hundred Acres scenes changes. The names given are kept in
 * app/data/bair-obs.json, so a re-run needs none; a first run takes the game
 * and cameras the clip feed's script was given. Talks to OBS through
 * lib/obs-client.js, at the Clips tab's OBS address and password.
 *
 * "Bair Gameplay" holds each layout's cameras as a nested scene of its own:
 * "… · Singles cams" (the left and right cameras in the split screen) and
 * "… · Doubles cams" (a camera per team screen: --cam-top and --cam-bottom,
 * the left and right ones unless given; swap them in OBS freely). The app
 * turns on the one the set on the scoreboard needs (lib/bair/gameplay-cams.js);
 * the script leaves singles on.
 *
 * "Bair Player TV" holds its camera views the same way (phase 6): "… · Both
 * cams" (split down the middle), "… · Left cam" and "… · Right cam" (one on
 * the whole glass, a 16:9 camera uncropped). The app turns on the one the
 * operator asks for (lib/bair/player-tv-cams.js); the script leaves both on.
 *
 * "Bair Commentary" (phase 6) is TOSHIBAIR, the casters' TV: their camera
 * (--cam-casters) in the glass's hole, under the page. Without one the glass
 * stays black.
 *
 * "Bair Replay" (phase 6) is ZAINITH, the replay TV: the clip feed's playback
 * ("Clip Feed · Playback", which app/scripts/clip-feed-obs.js makes, so run
 * that first; the app plays the clips in it one by one: lib/clips/clip-tv.js)
 * cropped three ways, each a scene of its own (the game, the left and right
 * cameras: lib/clips/feed.js cropsInto ZAINITH's holes); then the page.
 *
 * "Bair Starting Soon" (phase 7) is SHINEY, the break TV: black, then the
 * break video ("Bair Starting Soon · Video", a media source fitted to the
 * glass, off until the dock's Video key turns it on: lib/bair/soon.js; pick
 * its file in OBS), then the page.
 *
 * The room camera (--cam-room) is a scene of its own, "Bair Room camera",
 * the camera filling the frame; SHINEY, TOSHIBAIR and the player TV each hold it
 * over everything else in their glass, cropped to the glass's shape and off.
 * The app turns it on when the operator switches a TV to the room
 * (lib/bair/soon.js, casters-cam.js, player-tv-cams.js). Without one the
 * dock's Room keys say there's no room camera.
 *
 * The Den (phases 5 and 7) is one scene, "Bair Den · Wall", bottom to top:
 * black, the den page, and every channel's scene nested whole over its set's
 * front. "Bair Den" is the wall at 1:1, and each channel's camera scene is the wall
 * scaled until that set fills the frame (geometry.js den.cameras), with no
 * crop: OBS draws a nested scene's items through the composed transform, so
 * a camera at full zoom is the real scene, pixel for pixel. The Move
 * transition the cameras travel by ("Bair Move") can't be made from here:
 * the script says so when it's missing (docs/BAIR.md, setting up OBS).
 */
"use strict";

const fs = require("fs");
const path = require("path");

const APP = path.resolve(__dirname, "..");
const { FRAME, gameplay, gameplayDoubles, casters, replay, soon, den, splitCams, tvViews } = require(path.join(APP, "..", "overlays", "bair", "geometry.js"));
const { CHANNELS, GAMEPLAY_CAMS: CAMS, PLAYER_TV_CAMS: TV_CAMS, WALL, DEN_PAGE, DEN_BLACK, REPLAY_CROPS, SOON_VIDEO, ROOM_CAM, MOVE } = require(path.join(APP, "lib", "bair", "scenes.js"));
const { NAMES: FEED_NAMES, cropsInto } = require(path.join(APP, "lib", "clips", "feed.js"));

const SAVED = path.join(APP, "data", "bair-obs.json");
const ALIGN_TOP_LEFT = 5;   // OBS_ALIGN_LEFT | OBS_ALIGN_TOP

/**
 * The crop that shows a source at a hole's shape: `crop` (the item's own, or
 * one borrowed) when its picture is already within 2% of the hole's aspect,
 * else that picture trimmed evenly — sides or top and bottom — until it is.
 */
function coverCrop(src, hole, crop = {}) {
  const c = { left: crop.left || 0, right: crop.right || 0, top: crop.top || 0, bottom: crop.bottom || 0 };
  const w = src.w - c.left - c.right, h = src.h - c.top - c.bottom;
  if (!(w > 0 && h > 0)) return coverCrop(src, hole, {});
  const want = hole.w / hole.h, have = w / h;
  if (Math.abs(have / want - 1) <= 0.02) return c;
  if (have > want) {
    const cut = w - h * want;
    return { ...c, left: c.left + Math.floor(cut / 2), right: c.right + Math.ceil(cut / 2) };
  }
  const cut = h - w / want;
  return { ...c, top: c.top + Math.floor(cut / 2), bottom: c.bottom + Math.ceil(cut / 2) };
}

/** An item's transform for a hole: placed by its top-left, stretched to the hole over its cropped picture. */
function holeTransform(hole, crop) {
  return {
    positionX: hole.x, positionY: hole.y, rotation: 0, alignment: ALIGN_TOP_LEFT,
    boundsType: "OBS_BOUNDS_STRETCH", boundsWidth: hole.w, boundsHeight: hole.h, boundsAlignment: 0,
    cropLeft: crop.left, cropRight: crop.right, cropTop: crop.top, cropBottom: crop.bottom,
  };
}

/**
 * Half of a camera that has both players side by side: the crop that leaves
 * its left or right half. Always from the source's whole picture, so a re-run
 * doesn't halve it again.
 */
function halfCrop(src, half) {
  const cut = half === "left" ? Math.ceil(src.w / 2) : Math.floor(src.w / 2);
  return half === "left" ? { left: 0, right: cut, top: 0, bottom: 0 } : { left: cut, right: 0, top: 0, bottom: 0 };
}

/** An item's transform for a hole, fitted whole and centred in it, unstretched: a half camera, not trimmed to the hole's shape. */
function fitTransform(hole, crop) {
  return { ...holeTransform(hole, crop), boundsType: "OBS_BOUNDS_SCALE_INNER", boundsAlignment: 0 };
}

/** An item's transform at a fixed place and scale (its top-left), with an optional crop of its own pixels. */
function exactTransform(at, scale = 1, crop = {}) {
  return {
    positionX: at.x, positionY: at.y, rotation: 0, alignment: ALIGN_TOP_LEFT, scaleX: scale, scaleY: scale,
    boundsType: "OBS_BOUNDS_NONE",
    cropLeft: crop.left || 0, cropRight: crop.right || 0, cropTop: crop.top || 0, cropBottom: crop.bottom || 0,
  };
}

/**
 * One crop of the clip feed's playback as a scene of its own: the playback
 * scene cropped to `from` (a rect of the feed) and stretched into `to`, which
 * `from` already has the shape of (feed.js cropsInto). clip-feed-obs.js makes
 * the break's the same way.
 */
function cropScene(name, { from, to }, what) {
  const crop = { left: from.x, top: from.y, right: FRAME.w - from.x - from.w, bottom: FRAME.h - from.y - from.h };
  return { name, plan: [{
    source: FEED_NAMES.playback, transform: holeTransform(to, crop),
    note: `${what} (${from.w}×${from.h} at (${from.x}, ${from.y}) of the feed) → ${to.w}×${to.h} at (${to.x}, ${to.y})`,
  }] };
}

/** ZAINITH's holes on its page: the game and the two cameras, glass pixels moved onto the frame. */
function replayHoles() {
  const g = replay.glass;
  const onPage = (r) => ({ x: g.x + r.x, y: g.y + r.y, w: r.w, h: r.h });
  return { game: onPage(replay.game), cams: replay.cams.map(onPage) };
}

/**
 * ZAINITH's scenes, bottom up: the feed's playback cropped three ways into the
 * page's holes, then "Bair Replay" holding them under the page.
 */
function replayScenes({ port }) {
  const whole = { x: 0, y: 0, w: FRAME.w, h: FRAME.h };
  const crops = cropsInto(replayHoles());
  return [
    cropScene(REPLAY_CROPS.game, crops.game, "the game"),
    cropScene(REPLAY_CROPS.left, crops.cams[0], "the left camera"),
    cropScene(REPLAY_CROPS.right, crops.cams[1], "the right camera"),
    { name: CHANNELS.find((c) => c.id === "replay").scene, plan: [
      ...Object.values(REPLAY_CROPS).map((source) => ({ source, transform: exactTransform(whole), note: "whole" })),
      page("Bair · Replay page", "/o/bair/replay", port),
    ] },
  ];
}

/** A page of this app as a plan entry: a browser source the size of the frame, at its top-left. */
function page(source, url, port) {
  return {
    source, make: { kind: "browser_source", settings: { url: `http://localhost:${port}${url}`, width: FRAME.w, height: FRAME.h } },
    transform: exactTransform({ x: 0, y: 0 }), note: `the page, http://localhost:${port}${url}`,
  };
}

/**
 * The room camera in a TV's glass: its scene (the frame's size) cropped evenly
 * to the glass's shape and stretched over it, above everything else there.
 */
function roomIn(glass, what) {
  return { source: ROOM_CAM, transform: holeTransform(glass, coverCrop(FRAME, glass)), note: `the room camera, over ${what} (${glass.w}×${glass.h} at (${glass.x}, ${glass.y})), off` };
}

const BLACK = { source: DEN_BLACK, make: { kind: "color_source_v3", settings: { color: 0xFF000000, width: FRAME.w, height: FRAME.h } },
  transform: exactTransform({ x: 0, y: 0 }), note: "black, the frame's size" };

/**
 * SHINEY, bottom to top: black, the break video fitted inside the glass
 * (its own settings are the operator's: only a new one starts looping, and
 * restarting each time the dock turns it on), then the page.
 */
function soonScene({ port, room = false }) {
  const g = soon.glass;
  return { name: CHANNELS.find((c) => c.id === "soon").scene, plan: [
    BLACK,
    { source: SOON_VIDEO,
      make: { kind: "ffmpeg_source", settings: {}, initial: { is_local_file: true, local_file: "", looping: true, restart_on_activate: true, close_when_inactive: true } },
      transform: { ...holeTransform(g, { left: 0, right: 0, top: 0, bottom: 0 }), boundsType: "OBS_BOUNDS_SCALE_INNER" },
      note: `the break video, fitted inside the glass (${g.w}×${g.h} at (${g.x}, ${g.y})); pick its file in OBS` },
    ...(room ? [roomIn(g, "the break video")] : []),
    page("Bair · Starting Soon page", "/o/bair/soon", port),
  ], enabled: { [SOON_VIDEO]: false, ...(room ? { [ROOM_CAM]: false } : {}) } };
}

/**
 * The Den's scenes, bottom to top, from geometry.js den: the wall, then
 * "Bair Den" and each camera holding it.
 */
function denScenes({ port }) {
  const N = den.nested;
  const wall = { name: WALL, plan: [
    BLACK,
    page(DEN_PAGE, "/o/bair/den", port),
    ...CHANNELS.filter((c) => N[c.id]).map((c) => ({
      source: c.scene, transform: exactTransform(N[c.id], N[c.id].scale),
      note: `whole, over its set: ${N[c.id].w}×${N[c.id].h} at (${N[c.id].x}, ${N[c.id].y})`,
    })),
  ] };
  const cameras = CHANNELS.map((c) => {
    const cam = den.cameras[c.id];
    return { name: c.camera, plan: [{
      source: WALL, transform: exactTransform(cam, cam.scale),
      note: cam.scale === 1 ? "the wall at 1:1" : `the wall ×${cam.scale.toFixed(4)} at (${cam.x.toFixed(2)}, ${cam.y.toFixed(2)}): ${c.label} fills the frame`,
    }] };
  });
  return [wall, ...cameras];
}

const cropOf = (t) => ({ left: t.cropLeft, right: t.cropRight, top: t.cropTop, bottom: t.cropBottom });
const must = (r, what) => { if (!r.ok) throw new Error(`${what}: ${r.error}`); return r; };

/**
 * Make or update one scene, its plan bottom to top. An entry is a source put
 * in a hole at the hole's shape (`hole`, cropped from its own picture size),
 * or at a fixed `transform`; `make` makes the input if OBS hasn't got it.
 */
async function buildScene(obs, { name, plan, enabled }) {
  const scene = must(await obs.ensureScene(name), `making "${name}"`);
  console.log(`${name}: ${scene.created ? "made" : "updating"}`);

  for (const [index, p] of plan.entries()) {
    const item = p.make
      ? must(await obs.ensureInput(name, p.source, p.make.kind, p.make.settings, p.make.initial), `making "${p.source}"`)
      : must(await obs.ensureSceneItem(name, p.source), `adding "${p.source}"`);
    let transform = p.transform;
    if (!transform) {
      const { transform: t } = must(await obs.sceneItemTransform(name, item.sceneItemId), `reading "${p.source}"`);
      if (!(t.sourceWidth > 0 && t.sourceHeight > 0)) {
        console.warn(`  ${p.source}: OBS reports no picture size (is it active?) — left where it is; run again once it shows`);
        continue;
      }
      if (p.half) {
        const crop = halfCrop({ w: t.sourceWidth, h: t.sourceHeight }, p.half);
        must(await obs.placeSceneItem(name, item.sceneItemId, fitTransform(p.hole, crop), index), `placing "${p.source}"`);
        console.log(`  ${p.source}, its ${p.half} half → fitted in ${p.hole.w}×${p.hole.h} at (${p.hole.x}, ${p.hole.y}), crop ${crop.left}/${crop.right}/0/0`);
        continue;
      }
      let start = item.created ? {} : cropOf(t);
      if (p.borrow) {
        // Read only: a scene that isn't Bair's is never changed.
        const ref = must(await obs.findSceneItem(p.borrow, p.source), `"${p.source}" isn't in "${p.borrow}"`);
        start = cropOf(must(await obs.sceneItemTransform(p.borrow, ref.sceneItemId), `reading "${p.borrow}"`).transform);
      }
      const crop = coverCrop({ w: t.sourceWidth, h: t.sourceHeight }, p.hole, start);
      transform = holeTransform(p.hole, crop);
      console.log(`  ${p.source} → ${p.hole.w}×${p.hole.h} at (${p.hole.x}, ${p.hole.y}), crop ${crop.left}/${crop.right}/${crop.top}/${crop.bottom}`);
    } else {
      console.log(`  ${p.source} → ${p.note}`);
    }
    must(await obs.placeSceneItem(name, item.sceneItemId, transform, index), `placing "${p.source}"`);
    if (p.muted) must(await obs.setInputMute(p.source, true), `muting "${p.source}"`);
  }
  if (enabled) must(await obs.setSceneItemsEnabled(name, enabled), `turning "${name}"'s cameras on or off`);
}

/** What an entry will do, for --dry-run. */
function describe(p) {
  if (p.note) return `${p.source} → ${p.note}`;
  return `${p.source}${p.half ? `, its ${p.half} half,` : ""} → ${p.hole.w}×${p.hole.h} at (${p.hole.x}, ${p.hole.y})${p.borrow ? `, its crop from "${p.borrow}"` : ""}`;
}

function args(argv) {
  const out = { list: false, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--list") out.list = true;
    else if (a === "--dry-run") out.dryRun = true;
    else if (["--game", "--cam-left", "--cam-right", "--cam-top", "--cam-bottom", "--cam-casters", "--cam-room", "--crop-from", "--port"].includes(a)) {
      out[a.slice(2).replace(/-(\w)/g, (_, ch) => ch.toUpperCase())] = argv[++i];
    } else {
      throw new Error(`unknown argument: ${a}`);
    }
  }
  return out;
}

async function main() {
  const opts = args(process.argv.slice(2));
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

    if (layout.canvas.w !== FRAME.w || layout.canvas.h !== FRAME.h) {
      throw new Error(`OBS's canvas is ${layout.canvas.w}×${layout.canvas.h}; the Bair pages are ${FRAME.w}×${FRAME.h}`);
    }

    const read = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : {});
    const saved = read(SAVED);
    // A first run takes the game and cameras the clip feed's script was given (it runs first).
    const feed = read(path.join(APP, "data", "clip-feed-obs.json"));
    const pick = { ...Object.fromEntries(["game", "camLeft", "camRight", "cropFrom"].filter((k) => feed[k]).map((k) => [k, feed[k]])), ...saved, ...Object.fromEntries(["game", "camLeft", "camRight", "camTop", "camBottom", "camCasters", "camRoom", "cropFrom"].filter((k) => opts[k]).map((k) => [k, opts[k]])) };
    pick.camTop = pick.camTop || pick.camLeft;
    pick.camBottom = pick.camBottom || pick.camRight;
    const names = new Set(layout.inputs.map((i) => i.name));
    for (const k of ["game", "camLeft", "camRight", "camTop", "camBottom"]) {
      if (!pick[k]) throw new Error(`which input is ${k}? (--${k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase())}; --list shows them)`);
      if (!names.has(pick[k])) throw new Error(`OBS has no input "${pick[k]}" (--list shows them)`);
    }
    if (pick.cropFrom && !layout.scenes.includes(pick.cropFrom)) throw new Error(`OBS has no scene "${pick.cropFrom}"`);
    if (!layout.scenes.includes(FEED_NAMES.playback)) throw new Error(`OBS has no scene "${FEED_NAMES.playback}": run app/scripts/clip-feed-obs.js first (ZAINITH plays the clip feed)`);
    if (pick.camCasters && !names.has(pick.camCasters)) throw new Error(`OBS has no input "${pick.camCasters}" (--list shows them)`);
    if (!pick.camCasters) console.warn("No casters' camera (--cam-casters): TOSHIBAIR, the commentary TV, stays a black screen");
    if (pick.camRoom && !names.has(pick.camRoom)) throw new Error(`OBS has no input "${pick.camRoom}" (--list shows them)`);
    if (!pick.camRoom) console.warn("No room camera (--cam-room): the dock's Room keys say so");
    const room = !!pick.camRoom;

    const port = Number(opts.port) || config.BRIDGE_PORT || 5001;
    const [camL, camR] = splitCams(gameplay.cams);
    const tv = tvViews();
    const whole = { x: 0, y: 0, w: FRAME.w, h: FRAME.h };
    // Each scene bottom to top: what goes in its holes, then its page over them.
    // The gameplay's two camera scenes first: "Bair Gameplay" holds them.
    const scenes = [
      // The room camera, filling the frame: SHINEY, TOSHIBAIR and the player TV nest it in their glass.
      ...(room ? [{ name: ROOM_CAM, plan: [{ source: pick.camRoom, hole: whole }] }] : []),
      { name: CAMS.singles, plan: [
        { source: pick.camLeft, hole: camL },
        { source: pick.camRight, hole: camR },
      ] },
      { name: CAMS.doubles, plan: [
        { source: pick.camTop, hole: gameplayDoubles.cams[0].glass },
        { source: pick.camBottom, hole: gameplayDoubles.cams[1].glass },
      ] },
      { name: "Bair Gameplay", plan: [
        { source: pick.game, hole: gameplay.game, borrow: pick.cropFrom },
        { source: CAMS.singles, transform: exactTransform(whole), note: "the singles cameras, whole" },
        { source: CAMS.doubles, transform: exactTransform(whole), note: "the doubles cameras, whole" },
        page("Bair · Gameplay page", "/o/bair/gameplay", port),
      ], enabled: { [CAMS.singles]: true, [CAMS.doubles]: false } },
      // The player TV's three camera views, then the scene holding them.
      { name: TV_CAMS.both, plan: [
        { source: pick.camLeft, hole: tv.both[0] },
        { source: pick.camRight, hole: tv.both[1] },
      ] },
      { name: TV_CAMS.left, plan: [{ source: pick.camLeft, hole: tv.left[0] }] },
      { name: TV_CAMS.right, plan: [{ source: pick.camRight, hole: tv.right[0] }] },
      { name: "Bair Player TV", plan: [
        ...Object.entries(TV_CAMS).map(([view, source]) => ({ source, transform: exactTransform(whole), note: `the ${view === "both" ? "two cameras" : `${view} camera`}, whole` })),
        ...(room ? [roomIn(tv.left[0], "the cameras")] : []),
        page("Bair · Player TV page", "/o/bair/player-tv", port),
      ], enabled: { [TV_CAMS.both]: true, [TV_CAMS.left]: false, [TV_CAMS.right]: false, ...(room ? { [ROOM_CAM]: false } : {}) } },
      { name: "Bair Bracket", plan: [page("Bair · Bracket page", "/o/bair/bracket", port)] },
      // TOSHIBAIR: the casters' camera in the glass, under the page.
      { name: "Bair Commentary", plan: [
        ...(pick.camCasters ? [{ source: pick.camCasters, hole: casters.glass }] : []),
        ...(room ? [roomIn(casters.glass, "the casters' camera")] : []),
        page("Bair · Commentary page", "/o/bair/casters", port),
      ], ...(room ? { enabled: { [ROOM_CAM]: false } } : {}) },
      // ZAINITH: the feed's playback cropped three ways, and the scene holding them.
      ...replayScenes({ port }),
      soonScene({ port, room }),
      // The Den last: its wall nests the six above.
      ...denScenes({ port }),
    ];

    if (opts.dryRun) {
      for (const sc of scenes) {
        console.log(`Would make or update "${sc.name}" (bottom to top):`);
        for (const p of sc.plan) console.log(`  ${describe(p)}`);
      }
      return;
    }

    for (const sc of scenes) await buildScene(obs, sc);

    // The channel change travels by the Move transition, which only OBS's own UI can add.
    const tr = await obs.transitions();
    const move = tr.ok && tr.transitions.find((t) => t.name === MOVE);
    if (!move) console.warn(`\nNo transition named "${MOVE}": add one (Exeldro's Move plugin: Scene Transitions → + → Move, named "${MOVE}"). The dock's channel keys stay off until it's there.`);
    else if (move.kind !== "move_transition") console.warn(`\n"${MOVE}" is a ${move.kind}, not a Move transition: the camera would cut, not travel.`);
    else console.log(`\n${MOVE}: there.`);

    fs.mkdirSync(path.dirname(SAVED), { recursive: true });
    fs.writeFileSync(SAVED, JSON.stringify({ game: pick.game, camLeft: pick.camLeft, camRight: pick.camRight, camTop: opts.camTop ?? saved.camTop ?? null, camBottom: opts.camBottom ?? saved.camBottom ?? null, camCasters: pick.camCasters ?? null, camRoom: pick.camRoom ?? null, cropFrom: pick.cropFrom ?? null }, null, 2));
  } finally {
    obs.close();
  }
}

if (require.main === module) {
  main().then(() => process.exit(0), (err) => { console.error(`[bair-obs] ${err.message}`); process.exit(1); });
}

module.exports = { coverCrop, halfCrop, fitTransform, describe, holeTransform, exactTransform, cropScene, buildScene, denScenes, replayScenes, replayHoles, soonScene, roomIn };
