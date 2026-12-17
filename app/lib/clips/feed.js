/**
 * feed.js — the clip feed's layout and its OBS names, in one place
 * (docs/CLIP-FEED.md).
 *
 * "Clip Feed" is a scene of the game and the two player cameras, nothing
 * else, at a fixed layout; a Source Record filter on it keeps a replay buffer
 * of that scene whether it's on air or not. Every clip is that picture, so
 * everything that shows a clip crops it from here: the OBS scripts
 * (app/scripts/clip-feed-obs.js for the feed and the Hundred Acres break,
 * app/scripts/bair-obs.js for ZAINITH) read these rects, and `cropsInto` says
 * which part of a clip goes in which hole.
 *
 * Pure: no OBS, no browser.
 */
"use strict";

/** The feed, in its own pixels (the canvas): the game at full height on the left, the cameras stacked on the right. */
const W = 1920, H = 1080;
const GAME_W = Math.round(H * 73 / 60);           // Melee's 73:60 picture: 1314
const CAM_W = W - GAME_W, CAM_H = Math.round(CAM_W * 9 / 16);   // 606×341, 16:9
const CAM_Y = Math.round((H - CAM_H * 2) / 2);
const FEED = {
  w: W, h: H,
  game: { x: 0, y: 0, w: GAME_W, h: H },
  cams: [
    { x: GAME_W, y: CAM_Y, w: CAM_W, h: CAM_H },             // the left player's
    { x: GAME_W, y: CAM_Y + CAM_H, w: CAM_W, h: CAM_H },     // the right player's
  ],
};

/** The OBS names. Everything starts "Clip Feed", the only names clip-feed-obs.js touches. */
const NAMES = {
  feed: "Clip Feed",
  /** The Source Record filter on it. */
  filter: "Clip Feed · Buffer",
  /**
   * The two media sources the app plays clips in, taking turns
   * (lib/clips/clip-tv.js): one shows while the next clip, or the same one at
   * a new speed, loads in the other, hidden. Muted, stacked over…
   */
  clip: "Clip Feed · Clip",
  clipB: "Clip Feed · Clip B",
  /** …this scene, so a clip is the feed's frame whatever size it was saved at. */
  playback: "Clip Feed · Playback",
  /** The Hundred Acres break: the clip's game and cameras in the highlights frame's holes, and the scene holding them. */
  break: "Clip Feed · Break",
  breakCrops: { game: "Clip Feed · Break game", left: "Clip Feed · Break left cam", right: "Clip Feed · Break right cam" },
  /**
   * One camera for both players (Hundred Acres: both in one shot, side by
   * side): each half in a scene of its own at its camera's place in the feed,
   * since a scene holds a source once.
   */
  camHalves: { left: "Clip Feed · Cam left", right: "Clip Feed · Cam right" },
};

/** Source Record's filter kind and its obs-websocket vendor. */
const SOURCE_RECORD = { kind: "source_record_filter", vendor: "source-record" };

/**
 * The buffer the clipper needs: what it judges is the combo's last
 * comboWindowSec (10s), and the save waits ~2.5s more. Longer only costs
 * memory, and each clip is the buffer's whole length.
 */
const MIN_SECONDS = 15;
const SECONDS = 15;
/**
 * A keyframe every second in the clips (the filter's encoder; its default is
 * ~4s): OBS's media source seeks only to keyframes, and a speed change seeks
 * the clip to where it was (lib/clips/clip-tv.js).
 */
const KEYFRAME_SEC = 1;

/** `src` trimmed evenly — sides or top and bottom — to `hole`'s shape, in whole pixels. */
function trimTo(src, hole) {
  const want = hole.w / hole.h;
  let { x, y, w, h } = src;
  if (w / h > want) { const cut = w - h * want; x += cut / 2; w -= cut; }
  else { const cut = h - w / want; y += cut / 2; h -= cut; }
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

/**
 * Which part of a clip goes in each hole, unstretched: { game, cams: [l, r] },
 * each { from, to } — `from` a rect of the feed trimmed to the hole's shape,
 * `to` the hole as given.
 * @param {{ game: Rect, cams: [Rect, Rect] }} holes
 */
function cropsInto(holes) {
  return {
    game: { from: trimTo(FEED.game, holes.game), to: holes.game },
    cams: FEED.cams.map((c, i) => ({ from: trimTo(c, holes.cams[i]), to: holes.cams[i] })),
  };
}

/**
 * The Hundred Acres highlights frame's holes (overlays/highlights/highlights.css's
 * defaults; its url's ?clip= ?cam= ?camx= move them, and so do the script's
 * same-named arguments). Each camera's hole runs to the clip's frame (466 =
 * 480 − the frame's 14px plate), so nothing shows between them.
 */
const HIGHLIGHTS = { clip: [480, 140, 960, 800], cam: [288, 466, 504], camx: [0, 1454] };
function highlightsHoles({ clip = HIGHLIGHTS.clip, cam = HIGHLIGHTS.cam, camx = HIGHLIGHTS.camx } = {}) {
  const [x, y, w, h] = clip;
  const [cy, cw, ch] = cam;
  return { game: { x, y, w, h }, cams: camx.map((cx) => ({ x: cx, y: cy, w: cw, h: ch })) };
}

module.exports = { FEED, NAMES, SOURCE_RECORD, MIN_SECONDS, SECONDS, KEYFRAME_SEC, cropsInto, highlightsHoles, HIGHLIGHTS };
