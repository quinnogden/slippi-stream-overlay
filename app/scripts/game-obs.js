#!/usr/bin/env node
/**
 * game-obs.js — build OBS's "Game" scene for the mirror (docs/MIRROR.md
 * decision 10), and put it in the place of whatever shows the game today.
 *
 *   node scripts/game-obs.js --list
 *       the scenes and inputs OBS has, to find the source's name (changes nothing)
 *   node scripts/game-obs.js --replace "<input>" [--crop-from "<scene>"] [--port 5001] [--no-swap] [--dry-run]
 *       no capture card: "<input>" is what shows the game in the scenes now
 *       (the Slippi Launcher's playback Dolphin, say); "Game" takes its place
 *       and size, and it isn't kept
 *   node scripts/game-obs.js --capture "<input>" [...the same]
 *       a capture card, kept under "Game" for a Wii marked as on it (Setup →
 *       Wiis) to show between games
 *
 * The capture card is never needed: the port draws every game, and between
 * games "Game" shows the still card. "Game" is a drop-in for the source it
 * replaces: that source's whole frame, stretched to the canvas (with
 * --capture, the capture card itself, bars and all), and over its picture
 * area (the source less the crop --crop-from's scene gives it: its black
 * bars), bottom to top:
 *
 *   "Game · Still"  the still card (/o/game-still), hidden;
 *   "Game · Port"   a window capture of the port (melee_source.exe), with its
 *                   sound, hidden.
 *
 * The app shows one or the other (or, with --capture, neither: the capture
 * card), and mutes the half that isn't on (lib/console/mirror.js).
 *
 * Then, unless --no-swap, every scene that shows the source shows
 * "Game" in its place instead: same position, size and crop, same place in
 * the list, shown or hidden as it was. That covers the hand-made scenes, the
 * break scene, Bair's and the clip feed's, so nothing is redone by hand. Run
 * clip-feed-obs.js and bair-obs.js with --game "Game" from then on (it's
 * remembered from their next run).
 *
 * Run it with the app up and the mirror on (Setup → Wiis), so the port's
 * window is there to pick; otherwise "Game · Port" is made without a window,
 * and a second run (or OBS's own properties) picks it. The names given are
 * kept in app/data/game-obs.json.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const APP = path.resolve(__dirname, "..");
const { NAMES } = require(path.join(APP, "lib", "console", "mirror-plan.js"));
const { holeTransform } = require(path.join(APP, "scripts", "bair-obs.js"));

const SAVED = path.join(APP, "data", "game-obs.json");
const PORT_EXE = "melee_source.exe";

/** The window capture's settings: Windows Graphics Capture (a Direct3D 12 window), no cursor, its sound, found by its exe. */
function portSettings(windowValue) {
  const s = { method: 2, cursor: false, capture_audio: true, priority: 2, client_area: true };
  if (windowValue) s.window = windowValue;
  return s;
}

/**
 * The capture card's picture area in the canvas's pixels, from its own size
 * and the crop that shows only its picture.
 */
function pictureArea(src, crop, canvas) {
  const sx = canvas.w / src.w, sy = canvas.h / src.h;
  const c = { left: crop.left || 0, right: crop.right || 0, top: crop.top || 0, bottom: crop.bottom || 0 };
  return {
    x: Math.round(c.left * sx), y: Math.round(c.top * sy),
    w: Math.round((src.w - c.left - c.right) * sx), h: Math.round((src.h - c.top - c.bottom) * sy),
  };
}

/**
 * An item's transform for "Game" in the capture card's place. "Game" is a
 * scene, the canvas's size; the capture card is its own. Bounds stay as they
 * were; a scale and a crop are in source pixels, so they're carried across.
 */
function swapTransform(t, src, canvas) {
  const kx = canvas.w / src.w, ky = canvas.h / src.h;
  const out = {
    positionX: t.positionX, positionY: t.positionY, rotation: t.rotation, alignment: t.alignment,
    boundsType: t.boundsType, boundsAlignment: t.boundsAlignment, boundsWidth: t.boundsWidth, boundsHeight: t.boundsHeight,
    cropLeft: Math.round(t.cropLeft * kx), cropRight: Math.round(t.cropRight * kx),
    cropTop: Math.round(t.cropTop * ky), cropBottom: Math.round(t.cropBottom * ky),
  };
  if (t.boundsType === "OBS_BOUNDS_NONE") {
    out.scaleX = t.scaleX / kx;
    out.scaleY = t.scaleY / ky;
  }
  // OBS refuses bounds under 1px even when they're off.
  if (!(out.boundsWidth >= 1)) out.boundsWidth = 1;
  if (!(out.boundsHeight >= 1)) out.boundsHeight = 1;
  return out;
}

function args(argv) {
  const out = { list: false, dryRun: false, swap: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--list") out.list = true;
    else if (a === "--dry-run") out.dryRun = true;
    else if (a === "--no-swap") out.swap = false;
    else if (["--capture", "--replace", "--crop-from", "--port"].includes(a)) out[a.slice(2).replace(/-(\w)/g, (_, ch) => ch.toUpperCase())] = argv[++i];
    else throw new Error(`unknown argument: ${a}`);
  }
  return out;
}

const must = (r, what) => { if (!r.ok) throw new Error(`${what}: ${r.error}`); return r; };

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
    const layout = must(await obs.sceneLayout(), "reading OBS");
    if (opts.list) {
      console.log(`Canvas ${layout.canvas.w}×${layout.canvas.h}\n\nScenes:`);
      for (const s of layout.scenes) console.log(`  ${s}`);
      console.log("\nInputs:");
      for (const i of layout.inputs) console.log(`  ${i.name}  (${i.kind})`);
      return;
    }

    const saved = fs.existsSync(SAVED) ? JSON.parse(fs.readFileSync(SAVED, "utf8")) : {};
    if (opts.capture && opts.replace) throw new Error(`--capture or --replace, not both`);
    // A capture card is kept under "Game"; a source --replace names only gives up its place.
    const capture = opts.capture ?? (opts.replace ? null : saved.capture ?? null);
    const base = capture ?? opts.replace ?? saved.replace ?? null;
    const cropFrom = opts.cropFrom ?? saved.cropFrom ?? null;
    const port = Number(opts.port) || config.BRIDGE_PORT || 5001;
    if (!base) throw new Error(`which source shows the game in your scenes now? --replace "<it>" (the Launcher's playback Dolphin, say), or --capture "<the capture card>" to keep one under "${NAMES.scene}" (--list shows them)`);
    if (!layout.inputs.some((i) => i.name === base)) throw new Error(`OBS has no input "${base}" (--list shows them)`);
    if (cropFrom && !layout.scenes.includes(cropFrom)) throw new Error(`OBS has no scene "${cropFrom}"`);
    if (base.startsWith(NAMES.scene)) throw new Error(`"${base}" is one of this script's own sources`);
    const canvas = layout.canvas;

    // The source's size, and the crop that shows only its picture: a capture
    // card from "Game" itself; a replaced source from a scene that still shows
    // it, else (swapped out by an earlier run) from that run.
    must(await obs.ensureScene(NAMES.scene), `making "${NAMES.scene}"`);
    const item = capture ? must(await obs.ensureSceneItem(NAMES.scene, capture), `adding "${capture}" to "${NAMES.scene}"`) : null;
    let t = null;
    if (item) t = must(await obs.sceneItemTransform(NAMES.scene, item.sceneItemId), `reading "${capture}"`).transform;
    else {
      for (const name of layout.scenes.filter((n) => n !== NAMES.scene)) {
        const ref = await obs.findSceneItem(name, base);
        if (ref.ok) { t = must(await obs.sceneItemTransform(name, ref.sceneItemId), `reading "${base}" in "${name}"`).transform; break; }
      }
    }
    const known = t && t.sourceWidth > 0 && t.sourceHeight > 0;
    if (!known && !(base === saved.replace && saved.src)) throw new Error(`OBS reports no picture size for "${base}": is it showing? Run again once it is`);
    const src = known ? { w: t.sourceWidth, h: t.sourceHeight } : saved.src;
    let crop = {};
    if (cropFrom) {
      const ref = must(await obs.findSceneItem(cropFrom, base), `"${base}" isn't in "${cropFrom}"`);
      const { transform: c } = must(await obs.sceneItemTransform(cropFrom, ref.sceneItemId), `reading "${cropFrom}"`);
      crop = { left: c.cropLeft, right: c.cropRight, top: c.cropTop, bottom: c.cropBottom };
    }
    const area = pictureArea(src, crop, canvas);
    const whole = { x: 0, y: 0, w: canvas.w, h: canvas.h };
    const none = { left: 0, right: 0, top: 0, bottom: 0 };

    // The port's window, if it's up.
    let win = null;
    const wc = layout.inputs.find((i) => i.name === NAMES.port);
    if (wc) {
      const items = await obs.inputPropertyItems(NAMES.port, "window");
      win = items.ok ? items.items.find((i) => String(i.value).toLowerCase().endsWith(`:${PORT_EXE}`))?.value ?? null : null;
    }

    const scenes = [];
    if (opts.swap) {
      for (const name of layout.scenes) {
        if (name === NAMES.scene) continue;
        const r = must(await obs.sceneItems(name), `reading "${name}"`);
        for (const it of r.items.filter((i) => i.sourceName === base)) scenes.push({ name, id: it.sceneItemId });
      }
    }

    console.log(`${capture ? "The capture card" : "The source replaced,"} "${base}": ${src.w}×${src.h}; its picture ${area.w}×${area.h} at (${area.x}, ${area.y}) on the ${canvas.w}×${canvas.h} canvas${cropFrom ? ` (the crop in "${cropFrom}")` : " (no --crop-from: the whole frame)"}`);
    if (opts.dryRun) {
      console.log(`Would make or update "${NAMES.scene}": ${capture ? `"${capture}" stretched to the canvas, ` : "no capture card, "}"${NAMES.still}" and "${NAMES.port}" over its picture, hidden`);
      console.log(win ? `"${NAMES.port}" would capture ${win}` : `"${NAMES.port}": no port window to pick yet`);
      for (const s of scenes) console.log(`Would put "${NAMES.scene}" in "${base}"'s place in "${s.name}"`);
      if (!scenes.length && opts.swap) console.log(`No other scene shows "${base}"`);
      return;
    }

    // "Game", bottom to top. Without a capture card nothing goes under the
    // still card, and one an earlier --capture run put there comes out.
    if (item) must(await obs.placeSceneItem(NAMES.scene, item.sceneItemId, holeTransform(whole, none), 0), `placing "${capture}"`);
    else {
      const r = must(await obs.sceneItems(NAMES.scene), `reading "${NAMES.scene}"`);
      for (const it of r.items.filter((i) => i.sourceName !== NAMES.still && i.sourceName !== NAMES.port)) {
        must(await obs.removeSceneItem(NAMES.scene, it.sceneItemId), `taking "${it.sourceName}" out of "${NAMES.scene}"`);
        console.log(`${NAMES.scene}: "${it.sourceName}" taken out (no capture card)`);
      }
    }
    const under = item ? 1 : 0;
    const still = must(await obs.ensureBrowserSource(NAMES.scene, NAMES.still, {
      url: `http://localhost:${port}/o/game-still`, width: area.w, height: area.h, shutdown: false, restart_when_active: false,
    }), `making "${NAMES.still}"`);
    must(await obs.placeSceneItem(NAMES.scene, still.sceneItemId, holeTransform(area, none), under), `placing "${NAMES.still}"`);
    const portItem = must(await obs.ensureInput(NAMES.scene, NAMES.port, "window_capture", portSettings(win)), `making "${NAMES.port}"`);
    must(await obs.placeSceneItem(NAMES.scene, portItem.sceneItemId, holeTransform(area, none), under + 1), `placing "${NAMES.port}"`);
    // With no capture card the still card is the resting picture; the app takes over once it's up.
    must(await obs.setSceneItemsEnabled(NAMES.scene, { [NAMES.still]: !item, [NAMES.port]: false }), `hiding the port`);
    must(await obs.setInputMute(NAMES.port, true), `muting "${NAMES.port}"`);
    console.log(`${NAMES.scene}: ${capture ? `"${capture}" under ` : ""}"${NAMES.still}" and "${NAMES.port}" (${area.w}×${area.h} at (${area.x}, ${area.y}))`);
    if (!win) {
      // A fresh window capture lists its windows only now.
      const items = await obs.inputPropertyItems(NAMES.port, "window");
      win = items.ok ? items.items.find((i) => String(i.value).toLowerCase().endsWith(`:${PORT_EXE}`))?.value ?? null : null;
      if (win) must(await obs.setInputSettings(NAMES.port, portSettings(win)), `pointing "${NAMES.port}" at the port`);
    }
    console.log(win
      ? `${NAMES.port}: captures ${win.split(":")[0].replace(/#3A/g, ":") || PORT_EXE}, found again by its exe each game`
      : `${NAMES.port}: no ${PORT_EXE} window yet. Start the app with the mirror on (Setup → Wiis) and run this again, or pick the window in OBS (match priority: same executable)`);

    for (const s of scenes) {
      const { transform } = must(await obs.sceneItemTransform(s.name, s.id), `reading "${base}" in "${s.name}"`);
      must(await obs.replaceSceneItem(s.name, s.id, NAMES.scene, swapTransform(transform, src, canvas)), `swapping "${s.name}"`);
      console.log(`${s.name}: "${NAMES.scene}" in "${base}"'s place`);
    }
    if (opts.swap && !scenes.length) console.log(`No other scene showed "${base}"`);

    fs.mkdirSync(path.dirname(SAVED), { recursive: true });
    fs.writeFileSync(SAVED, JSON.stringify(capture ? { capture, cropFrom } : { replace: base, cropFrom, src }, null, 2));
    console.log(`\nFrom now on run clip-feed-obs.js and bair-obs.js with --game "${NAMES.scene}" (and the clip feed with --audio "${NAMES.scene}").`);
    console.log(`Then the checklist in docs/MIRROR.md: a saved clip's sound, and the port's window in OBS after a game ends.`);
  } finally {
    obs.close();
  }
}

if (require.main === module) {
  main().then(() => process.exit(0), (err) => { console.error(`[game-obs] ${err.message}`); process.exit(1); });
}

module.exports = { pictureArea, swapTransform, portSettings };
