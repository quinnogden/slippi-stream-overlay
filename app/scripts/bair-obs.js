#!/usr/bin/env node
/**
 * bair-obs.js — build or update the Bair Necessities scenes in OBS.
 *
 *   node scripts/bair-obs.js --list
 *       the scenes and inputs OBS has, to find the names below (changes nothing)
 *   node scripts/bair-obs.js --game "<input>" --cam-left "<input>" --cam-right "<input>" [--crop-from "<scene>"]
 *                            [--cam-top "<input>"] [--cam-bottom "<input>"] [--dry-run]
 *       make or update "Bair Gameplay", "Bair Player TV" and "Bair Bracket"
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
 * app/data/bair-obs.json, so a re-run needs none. Talks to OBS through
 * lib/obs-client.js, at the Clips tab's OBS address and password.
 *
 * "Bair Gameplay" holds each layout's cameras as a nested scene of its own:
 * "… · Singles cams" (the left and right cameras in the split screen) and
 * "… · Doubles cams" (a camera per team screen: --cam-top and --cam-bottom,
 * the left and right ones unless given; swap them in OBS freely). The app
 * turns on the one the set on the scoreboard needs (lib/bair/gameplay-cams.js);
 * the script leaves singles on.
 *
 * Phases 1 to 4 of docs/BAIR.md: the plain gameplay (singles and doubles),
 * player TV and bracket scenes (the bracket is all page: no holes).
 * The den, its nested sets, cameras and the Move transition come in phase 5.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const APP = path.resolve(__dirname, "..");
const { FRAME, gameplay, gameplayDoubles, playerTv, splitCams } = require(path.join(APP, "..", "overlays", "bair", "geometry.js"));
const { CAMS } = require(path.join(APP, "lib", "bair", "gameplay-cams.js"));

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

const cropOf = (t) => ({ left: t.cropLeft, right: t.cropRight, top: t.cropTop, bottom: t.cropBottom });
const must = (r, what) => { if (!r.ok) throw new Error(`${what}: ${r.error}`); return r; };

/** Make or update one scene: each source into its hole (bottom to top), then the page on top (if it has one). */
async function buildScene(obs, { name, page, url, plan, enabled }, port) {
  const scene = must(await obs.ensureScene(name), `making "${name}"`);
  console.log(`${name}: ${scene.created ? "made" : "updating"}`);

  for (const [index, p] of plan.entries()) {
    const item = must(await obs.ensureSceneItem(name, p.source), `adding "${p.source}"`);
    const { transform: t } = must(await obs.sceneItemTransform(name, item.sceneItemId), `reading "${p.source}"`);
    if (!(t.sourceWidth > 0 && t.sourceHeight > 0)) {
      console.warn(`  ${p.source}: OBS reports no picture size (is it active?) — left where it is; run again once it shows`);
      continue;
    }
    let start = item.created ? {} : cropOf(t);
    if (p.borrow) {
      // Read only: a scene that isn't Bair's is never changed.
      const ref = must(await obs.findSceneItem(p.borrow, p.source), `"${p.source}" isn't in "${p.borrow}"`);
      start = cropOf(must(await obs.sceneItemTransform(p.borrow, ref.sceneItemId), `reading "${p.borrow}"`).transform);
    }
    const crop = coverCrop({ w: t.sourceWidth, h: t.sourceHeight }, p.hole, start);
    must(await obs.placeSceneItem(name, item.sceneItemId, holeTransform(p.hole, crop), index), `placing "${p.source}"`);
    console.log(`  ${p.source} → ${p.hole.w}×${p.hole.h} at (${p.hole.x}, ${p.hole.y}), crop ${crop.left}/${crop.right}/${crop.top}/${crop.bottom}`);
  }
  if (enabled) must(await obs.setSceneItemsEnabled(name, enabled), `turning "${name}"'s cameras on or off`);
  if (!page) return;

  const item = must(await obs.ensureBrowserSource(name, page, {
    url: `http://localhost:${port}${url}`, width: FRAME.w, height: FRAME.h,
  }), `making "${page}"`);
  must(await obs.placeSceneItem(name, item.sceneItemId, {
    positionX: 0, positionY: 0, rotation: 0, alignment: ALIGN_TOP_LEFT, scaleX: 1, scaleY: 1, boundsType: "OBS_BOUNDS_NONE",
    cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0,
  }, plan.length), `making "${page}" the top item`);
  console.log(`  ${page} → the page, on top`);
}

function args(argv) {
  const out = { list: false, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--list") out.list = true;
    else if (a === "--dry-run") out.dryRun = true;
    else if (["--game", "--cam-left", "--cam-right", "--cam-top", "--cam-bottom", "--crop-from", "--port"].includes(a)) {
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

    const saved = fs.existsSync(SAVED) ? JSON.parse(fs.readFileSync(SAVED, "utf8")) : {};
    const pick = { ...saved, ...Object.fromEntries(["game", "camLeft", "camRight", "camTop", "camBottom", "cropFrom"].filter((k) => opts[k]).map((k) => [k, opts[k]])) };
    pick.camTop = pick.camTop || pick.camLeft;
    pick.camBottom = pick.camBottom || pick.camRight;
    const names = new Set(layout.inputs.map((i) => i.name));
    for (const k of ["game", "camLeft", "camRight", "camTop", "camBottom"]) {
      if (!pick[k]) throw new Error(`which input is ${k}? (--${k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase())}; --list shows them)`);
      if (!names.has(pick[k])) throw new Error(`OBS has no input "${pick[k]}" (--list shows them)`);
    }
    if (pick.cropFrom && !layout.scenes.includes(pick.cropFrom)) throw new Error(`OBS has no scene "${pick.cropFrom}"`);

    const port = Number(opts.port) || config.BRIDGE_PORT || 5001;
    const [camL, camR] = splitCams(gameplay.cams);
    const [tvL, tvR] = splitCams(playerTv.cams);
    const whole = { x: 0, y: 0, w: FRAME.w, h: FRAME.h };
    // Each scene bottom to top: what goes in its holes, then its page over them.
    // The gameplay's two camera scenes first: "Bair Gameplay" holds them.
    const scenes = [
      { name: CAMS.singles, plan: [
        { source: pick.camLeft, hole: camL },
        { source: pick.camRight, hole: camR },
      ] },
      { name: CAMS.doubles, plan: [
        { source: pick.camTop, hole: gameplayDoubles.cams[0].glass },
        { source: pick.camBottom, hole: gameplayDoubles.cams[1].glass },
      ] },
      { name: "Bair Gameplay", page: "Bair · Gameplay page", url: "/o/bair/gameplay", plan: [
        { source: pick.game, hole: gameplay.game, borrow: pick.cropFrom },
        { source: CAMS.singles, hole: whole },
        { source: CAMS.doubles, hole: whole },
      ], enabled: { [CAMS.singles]: true, [CAMS.doubles]: false } },
      { name: "Bair Player TV", page: "Bair · Player TV page", url: "/o/bair/player-tv", plan: [
        { source: pick.camLeft, hole: tvL },
        { source: pick.camRight, hole: tvR },
      ] },
      { name: "Bair Bracket", page: "Bair · Bracket page", url: "/o/bair/bracket", plan: [] },
    ];

    if (opts.dryRun) {
      for (const sc of scenes) {
        console.log(`Would make or update "${sc.name}" (bottom to top):`);
        for (const p of sc.plan) console.log(`  ${p.source} → ${p.hole.w}×${p.hole.h} at (${p.hole.x}, ${p.hole.y})${p.borrow ? `, its crop from "${p.borrow}"` : ""}`);
        if (sc.page) console.log(`  ${sc.page} → http://localhost:${port}${sc.url}, ${FRAME.w}×${FRAME.h} at (0, 0)`);
      }
      return;
    }

    for (const sc of scenes) await buildScene(obs, sc, port);

    fs.mkdirSync(path.dirname(SAVED), { recursive: true });
    fs.writeFileSync(SAVED, JSON.stringify({ game: pick.game, camLeft: pick.camLeft, camRight: pick.camRight, camTop: opts.camTop ?? saved.camTop ?? null, camBottom: opts.camBottom ?? saved.camBottom ?? null, cropFrom: pick.cropFrom ?? null }, null, 2));
  } finally {
    obs.close();
  }
}

if (require.main === module) {
  main().then(() => process.exit(0), (err) => { console.error(`[bair-obs] ${err.message}`); process.exit(1); });
}

module.exports = { coverCrop, holeTransform };
