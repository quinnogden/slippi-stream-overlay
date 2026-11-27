/**
 * geometry.js — where everything sits in the Bair Necessities scenes.
 *
 * One table of numbers, read by three things that must agree to the pixel:
 * the bake (overlays/bair/bake/: the plates' static art), the live pages
 * (their DOM goes on top of the plates) and the OBS script
 * (app/scripts/bair-obs.js: the game capture and the cameras sit under the
 * page, in its holes). Change a number here and re-run both.
 *
 * Every rect is page pixels on the 1920×1080 frame: { x, y, w, h }.
 * Loaded as a plain script in a page (window.BairGeometry) and required
 * from Node.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.BairGeometry = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const FRAME = { w: 1920, h: 1080 };

  // ── Gameplay (singles) ─────────────────────────────────────────────────────
  //
  // The tube bleeds off the top, left and bottom behind a thin lip; the
  // walnut control panel is the right-hand 611px, the side panel's width.

  const PANEL_X = 1309;
  const P = (x, y) => ({ x: PANEL_X + x, y });

  const gameplay = {
    frame: FRAME,
    /** The game capture: Melee's 73:60 frame. */
    game: { x: 16, y: 16, w: 1277, h: 1048 },
    /** The bezel: its corner radius, and how far each side bows out (fractions of the glass). */
    bezel: { w: 1309, r: 46, bowX: 0.009, bowY: 0.012 },
    seamX: 1301,
    panel: { x: PANEL_X, y: 0, w: 611, h: 1080 },

    /** The rotating screen card: its outer box, the lip, and the glass inside. */
    card: { ...P(24, 22), w: 563, h: 420, lip: 12, outerR: 34, innerR: 24 },

    /** Both cameras in one screen, split down the middle (glass rect; the lip is outside it). */
    cams: {
      glass: { ...P(30, 540), w: 551, h: 322 }, lip: 12, radius: 28, divider: 4,
    },

    /**
     * The name tapes: each tag's anchor (its outer edge, so the two mirror
     * about the panel's centre) and the widest it may print before it steps
     * down a size.
     */
    tapes: [
      { side: 0, edge: "left",  x: PANEL_X + 70,  y: 468, maxW: 226 },
      { side: 1, edge: "right", x: PANEL_X + 541, y: 472, maxW: 226 },
    ],

    /** Each side's sticker stack, in the camera screen's top corners: where the top sticker lands. */
    stickers: [
      { side: 0, x: PANEL_X + 26,  y: 522, size: 66 },
      { side: 1, x: PANEL_X + 520, y: 516, size: 66 },
    ],

    /** The score knobs (size = the dial's diameter) and the round's channel window. */
    knobs: [
      { side: 0, ...P(40, 892),  size: 124 },
      { side: 1, ...P(447, 892), size: 124 },
    ],
    channel: { ...P(193, 922), w: 225, h: 88 },
    /** The maker's badge: centred on cx, its top at y. */
    badge: { cx: PANEL_X + 193 + 225 / 2, y: 1020, fs: 14 },
  };

  /** The two camera holes of the split screen: [left, right]. */
  function splitCams(cams) {
    const g = cams.glass;
    const half = Math.floor((g.w - cams.divider) / 2);
    return [
      { x: g.x, y: g.y, w: half, h: g.h },
      { x: g.x + g.w - half, y: g.y, w: half, h: g.h },
    ];
  }

  return { FRAME, gameplay, splitCams };
});
