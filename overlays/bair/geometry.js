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
    game: { x: 8, y: 12, w: 1285, h: 1056 },
    /** The bezel: its corner radius, and how far each side bows out (fractions of the glass). */
    bezel: { w: 1309, r: 40, bowX: 0.009, bowY: 0.012 },
    seamX: 1301,
    panel: { x: PANEL_X, y: 0, w: 611, h: 1080 },

    /** The rotating screen card: its outer box, the lip, and the glass inside. */
    card: { ...P(18, 18), w: 575, h: 424, lip: 12, outerR: 34, innerR: 24 },

    /** Both cameras in one screen, split down the middle (glass rect; the lip is outside it). */
    cams: {
      glass: { ...P(22, 540), w: 567, h: 322 }, lip: 12, radius: 28, divider: 4,
    },

    /**
     * The name tapes: each tag's anchor (its outer edge, so the two mirror
     * about the panel's centre), the widest it may print before it steps
     * down a size, the x no strip crosses towards the other side (limit)
     * and the span every strip stays in (bounds: the panel). `room` is the
     * height the labels share, between the screens: with no strip above or
     * under it the tag prints bigger, into theirs.
     */
    tapes: [
      { side: 0, edge: "left",  x: PANEL_X + 70,  y: 468, maxW: 226, room: { top: 444, bottom: 526 }, limit: PANEL_X + 301, bounds: [PANEL_X + 6, FRAME.w - 6] },
      { side: 1, edge: "right", x: PANEL_X + 541, y: 472, maxW: 226, room: { top: 444, bottom: 526 }, limit: PANEL_X + 310, bounds: [PANEL_X + 6, FRAME.w - 6] },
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

  // ── Gameplay (doubles) ─────────────────────────────────────────────────────
  //
  // The same tube; the panel is laid out again around two team screens, one
  // camera each, top and bottom. Between them a smaller screen card, the
  // round's channel window and the badge, flanked by each team's knob, with
  // each team's tapes under (or over) its screen. The page crossfades
  // between the two layouts, and the app turns the OBS cam items of the
  // layout that's off out of the scene (lib/bair/gameplay-cams.js): the
  // bottom team's hole overlaps the singles split screen's.

  const teamCam = (y) => ({ glass: { ...P(32, y), w: 547, h: 294 }, lip: 12, radius: 28, divider: 0 });
  const gameplayDoubles = {
    frame: FRAME,
    game: gameplay.game,
    bezel: gameplay.bezel,
    seamX: gameplay.seamX,
    panel: gameplay.panel,
    /** The screen card: smaller, so a thinner lip and tighter corners (the canvas's compact card). */
    card: { ...P(32, 428), w: 340, h: 232, lip: 9, outerR: 22, innerR: 15, rim: 18 },
    /** [the scoreboard's left team, its right team]: one camera each. */
    cams: [teamCam(26), teamCam(760)],
    /**
     * Each team's two tags in a row from x, the second slapped over the end
     * of the first (overlap) and set off from it by dy2; maxW is the row's
     * widest, clear of the knob. The (L) goes above the first tag's outer end.
     */
    tapes: [
      { side: 0, team: true, edge: "left", x: PANEL_X + 32, y: 352, dy2: 8,  overlap: 10, maxW: 392, room: { top: 342, bottom: 420 }, bounds: [PANEL_X + 6, FRAME.w - 6] },
      { side: 1, team: true, edge: "left", x: PANEL_X + 32, y: 678, dy2: -6, overlap: 10, maxW: 392, room: { top: 678, bottom: 744 }, bounds: [PANEL_X + 6, FRAME.w - 6] },
    ],
    knobs: [
      { side: 0, ...P(435, 340), size: 92 },
      { side: 1, ...P(435, 592), size: 92 },
    ],
    channel: { ...P(384, 474), w: 195, h: 80 },
    badge: { cx: PANEL_X + 384 + 195 / 2, y: 562, fs: 12 },
  };

  /**
   * Switching layouts, at tempo 3: the old tapes peel for `peelMs` (live.js
   * PEEL_MS 650 at a piece's slowest pace, 1.12, and three 80ms staggers: the
   * last of four pieces), then the panel crossfades for `fadeMs`. The app
   * turns the incoming layout's cams on as the fade starts and the outgoing
   * ones off as it ends.
   */
  const LAYOUT_SWAP = { peelMs: 970, fadeMs: 520 };

  /**
   * The player TV changing channel, at tempo 3: the glass goes to black and
   * static over `coverMs`, holds while the app switches the cameras in OBS
   * (`switchAtMs` after the change), and the next channel comes up at
   * `revealAtMs`, done by `doneMs`. Quick on purpose, for quick swapping
   * between cameras (the operator's call, 2026-12-20): the reveal lands
   * inside the tuner's 420ms static (live.js Tuner.STATIC_MS). The switch is
   * a request to OBS and the black has to outlast it, so 150ms is left
   * between the two (260 / 520 / 900 before).
   */
  const TV_FLIP = { coverMs: 60, switchAtMs: 110, revealAtMs: 260, doneMs: 480 };

  // ── Player TV ──────────────────────────────────────────────────────────────
  //
  // Both cameras full size in one charcoal-silver 16:9 set: a bevel funnels
  // in to the tube, and the chin under it is mirrored about the middle —
  // each side's stickers and tapes outside its score readout, the round's
  // channel window between the two.

  const TV_TAPES = { tag: ["xl", "tag", "small"], squeeze: 0.88, strip: "small", pronoun: "small" };
  /** TOSHIBAIR's band with three or four casters: two names a side, so the tag a size down (the strips stay at 18px: smaller is lost at 720p). */
  const CASTER_TAPES4 = { tag: ["tag", "small"], squeeze: 0.88, strip: "small", pronoun: "small" };
  /** The height TOSHIBAIR's names share, on its band. */
  const BAND_ROOM = { top: 974, bottom: 1076 };
  const playerTv = {
    frame: FRAME,
    /** The bevel's outer box and its width; the glass sits inside it, edge to edge. */
    bevel: { x: 134, y: 12, w: 1652, h: 943, edge: 16 },
    /**
     * The two cameras, split down the middle. No lip: the bevel is the surround.
     * The divider is the page's, not the plate's: one camera on the whole
     * glass (the player TV's channels) has none.
     */
    cams: { glass: { x: 150, y: 28, w: 1620, h: 911 }, lip: 0, radius: 44, divider: 4 },
    /** The chrome trim under the bevel. */
    trim: { x: 134, y: 955, w: 1652, h: 4 },
    grilles: [
      { x: 22, y: 24, w: 96, h: 1032 },
      { x: 1802, y: 24, w: 96, h: 1032 },
    ],
    /**
     * The tags print a size up here (xl, condensed to 88% before it steps
     * down to the gameplay's sizes) and so do the pronoun strips. Anchored
     * at the outer edge, beside the stickers; maxW keeps the tag clear of the
     * readout, and limit is the x no strip crosses towards it.
     */
    tapes: [
      { side: 0, edge: "left",  x: 477,  y: 996,  maxW: 194, room: { top: 966, bottom: 1070 }, limit: 684,  sizes: TV_TAPES },
      { side: 1, edge: "right", x: 1443, y: 1000, maxW: 194, room: { top: 966, bottom: 1070 }, limit: 1236, sizes: TV_TAPES },
    ],
    stickers: [
      { side: 0, x: 382,  y: 996, size: 70 },
      { side: 1, x: 1468, y: 990, size: 70 },
    ],
    /** The score readouts (h = the window's height), their buttons on the outside edge. */
    readouts: [
      { side: 0, x: 692,  y: 974, h: 76, buttons: "left" },
      { side: 1, x: 1130, y: 974, h: 76, buttons: "right" },
    ],
    channel: { x: 810, y: 974, w: 300, h: 76 },
    badge: { cx: 960, y: 1056, fs: 14 },
    power: { x: 1690, y: 1024 },
  };

  // ── SAMUSUNG (the bracket) ───────────────────────────────────────────────────
  //
  // The silver widescreen from the TV wall, pushed in: its sloped surround on
  // the frame's edges and its chin along the bottom. No holes: the bracket is
  // all page. The wall nests the whole scene as SAMUSUNG's front (phase 7).

  const SAMUSUNG_TUBE = { x: 62, y: 28, w: 1796, h: 954 };
  const SAMUSUNG_LIP = 12;
  const SAMUSUNG_GLASS = { w: SAMUSUNG_TUBE.w - SAMUSUNG_LIP * 2, h: SAMUSUNG_TUBE.h - SAMUSUNG_LIP * 2 };
  /** The board's width on the glass: as wide as its height allows under the title, 16px clear of the bottom. */
  const SAMUSUNG_BOARD = { y: 62, w: 1704 };
  const bracket = {
    frame: FRAME,
    /** The tube: its corner radius and how far each side bows out (fractions of its size). */
    tube: { ...SAMUSUNG_TUBE, r: 56, bowX: 0.008, bowY: 0.012 },
    /** The sloped surround outside the tube, and the black lip round the picture inside it. */
    surround: 22,
    lip: SAMUSUNG_LIP,
    glass: { x: SAMUSUNG_TUBE.x + SAMUSUNG_LIP, y: SAMUSUNG_TUBE.y + SAMUSUNG_LIP, ...SAMUSUNG_GLASS, r: 44 },
    /**
     * In the glass's own pixels: the slim title line, and the app's board
     * viewport (overlays/bracket/layout.js VIEWPORT, 1824×912) scaled evenly
     * to `w` under it, so the dock's pages show here as they are cut.
     */
    title: { x: (SAMUSUNG_GLASS.w - 1232) / 2, y: 12, w: 1232, h: 44 },
    dots: { right: 46, y: 32 },
    board: { x: (SAMUSUNG_GLASS.w - SAMUSUNG_BOARD.w) / 2, ...SAMUSUNG_BOARD },
    /** The chin, from the surround's foot down: the parts are baked. */
    chin: { y: 1004 },
  };

  // ── TOSHIBAIR (the casters) ────────────────────────────────────────────────────
  //
  // The wall's graphite TV/DVD combo, pushed in: the smoked frame round the
  // tube, the maker's name under it, and the brushed band with the disc
  // slot, the channel readout, the speaker and the keys. The casters' camera
  // goes in the glass's hole, and the wall nests the whole scene as TOSHIBAIR's
  // front (phase 7). The casters' names go on the band in tape, on air only.

  const TOSHIBAIR_LIP = 10;
  const casters = {
    frame: FRAME,
    /** The smoked frame round the tube. */
    smoked: { x: 16, y: 4, w: 1888, h: 958, r: 14 },
    lip: TOSHIBAIR_LIP,
    /** The camera's hole: its corner radius and how far each side bows out (fractions of its size). */
    glass: { x: 174, y: 22, w: 1572, h: 884, r: 46, bowX: 0.003, bowY: 0.004 },
    badge: { y: 927, fs: 26 },
    band: { y: 970 },
    slot: { x: 640, y: 984, w: 640, h: 10 },
    model: { x: 1640, y: 983 },
    readout: { x: 56, y: 1002, w: 244, h: 56 },
    speaker: { x: 760, y: 1002, w: 400, h: 56 },
    keys: { x: 1640, y: 1008 },
    /** The channel's number and name on the glass after a switch to or from the room camera, in the glass's own pixels. */
    osd: { x: 64, y: 48 },
    /**
     * The names' anchors on the band, either side of the speaker. Up to two
     * casters, one a side at the player TV's sizes; three or four, two a
     * side, a size down, the strips at their smallest.
     */
    tapes: {
      two: [
        { edge: "left",  x: 340,  y: 1004, maxW: 260, room: BAND_ROOM, limit: 752,  bounds: [304, 756],   sizes: TV_TAPES },
        { edge: "right", x: 1600, y: 1006, maxW: 260, room: BAND_ROOM, limit: 1168, bounds: [1164, 1636], sizes: TV_TAPES },
      ],
      four: [
        { edge: "left",  x: 314,  y: 1004, maxW: 200, room: BAND_ROOM, limit: 528,  bounds: [304, 530],   sizes: CASTER_TAPES4 },
        { edge: "right", x: 746,  y: 1014, maxW: 200, room: BAND_ROOM, limit: 532,  bounds: [530, 756],   sizes: CASTER_TAPES4 },
        { edge: "left",  x: 1174, y: 1006, maxW: 200, room: BAND_ROOM, limit: 1398, bounds: [1164, 1400], sizes: CASTER_TAPES4 },
        { edge: "right", x: 1626, y: 1012, maxW: 200, room: BAND_ROOM, limit: 1402, bounds: [1400, 1636], sizes: CASTER_TAPES4 },
      ],
    },
  };

  // ── ZAINITH (the replays) ─────────────────────────────────────────────────────
  //
  // The wall's pearl set with speaker strips, pushed in: a perforated strip
  // each side of the tube, a sloped bevel round it, a slim chin. The wall
  // nests the whole scene as ZAINITH's front (phase 7).
  //
  // Each clip is "Bair Gameplay" as it was on air, so OBS shows it three
  // times, cropped (`crops`): the game in the middle of the glass at its full
  // height, and each player's camera in a side band, with the character that
  // side played under it. The names go on the chin in tape, on air only.

  const ZAINITH_GLASS = { x: 170, y: 34, w: 1580, h: 858 };
  const ZAINITH_LIP = 8, ZAINITH_BEVEL = 18;
  const ZAINITH_FRAME = {
    x: ZAINITH_GLASS.x - ZAINITH_LIP - ZAINITH_BEVEL, y: ZAINITH_GLASS.y - ZAINITH_LIP - ZAINITH_BEVEL,
    w: ZAINITH_GLASS.w + (ZAINITH_LIP + ZAINITH_BEVEL) * 2, h: ZAINITH_GLASS.h + (ZAINITH_LIP + ZAINITH_BEVEL) * 2,
  };
  const ZAINITH_SPEAKER = { margin: 24, gap: 12 };
  const zainithSpeakerW = ZAINITH_FRAME.x - ZAINITH_SPEAKER.gap - ZAINITH_SPEAKER.margin;
  /** The game at the glass's full height, Melee's 73:60, in the middle; a band each side. */
  const zainithGameW = Math.round(ZAINITH_GLASS.h * 73 / 60);
  const zainithBand = (ZAINITH_GLASS.w - zainithGameW) / 2;
  /** Each camera in its band: inset 8, at the recorded camera's shape. */
  const zainithCamW = Math.floor(zainithBand) - 16;
  const zainithCamH = Math.round(zainithCamW * 322 / 273);
  const replay = {
    frame: FRAME,
    /** The glass: its corner radius and how far each side bows out (fractions of its size). */
    glass: { ...ZAINITH_GLASS, r: 40, bowX: 0.004, bowY: 0.0064 },
    lip: ZAINITH_LIP,
    /** The sloped bevel round the lip, and its outer box. */
    bevel: ZAINITH_BEVEL,
    surround: ZAINITH_FRAME,
    speakers: [
      { x: ZAINITH_SPEAKER.margin, y: ZAINITH_FRAME.y, w: zainithSpeakerW, h: ZAINITH_FRAME.h },
      { x: FRAME.w - ZAINITH_SPEAKER.margin - zainithSpeakerW, y: ZAINITH_FRAME.y, w: zainithSpeakerW, h: ZAINITH_FRAME.h },
    ],
    chin: { y: ZAINITH_FRAME.y + ZAINITH_FRAME.h },
    badge: { y: 932, fs: 28 },
    /** Which clip of how many: the seven-segment window between the names, its caption under it. */
    counter: { x: 850, y: 974, w: 220, h: 70 },
    caption: { y: 1050 },
    power: { x: ZAINITH_SPEAKER.margin + zainithSpeakerW / 2 - 30, y: 978 },
    keys: { x: FRAME.w - ZAINITH_SPEAKER.margin - zainithSpeakerW / 2 - 62, y: 984 },
    model: { x: FRAME.w - ZAINITH_SPEAKER.margin - zainithSpeakerW, y: 1026, w: zainithSpeakerW },

    // In the glass's own pixels:
    /** The game, and each player's camera [left, right]. */
    game: { x: Math.floor(zainithBand), y: 0, w: zainithGameW, h: ZAINITH_GLASS.h },
    cams: [
      { x: 8, y: 150, w: zainithCamW, h: zainithCamH },
      { x: ZAINITH_GLASS.w - 8 - zainithCamW, y: 150, w: zainithCamW, h: zainithCamH },
    ],
    /** The bands either side of the game: [left, right], each the camera's and its character's. */
    bands: [
      { x: 0, w: Math.floor(zainithBand) },
      { x: Math.floor(zainithBand) + zainithGameW, w: ZAINITH_GLASS.w - Math.floor(zainithBand) - zainithGameW },
    ],
    /**
     * Each side's character under its camera, as the stats channel draws them
     * (the phosphor duotone, fading up toward the camera): from `top` down,
     * the face under the camera's middle at `faceY`, the render `zoom` × its
     * pack's own size.
     */
    portraits: { top: 150 + zainithCamH + 14, faceY: 150 + zainithCamH + 178, zoom: 0.66 },
    /** PLAY on arrival and at each new clip (top right). */
    play: { right: 40, y: 40 },
    /**
     * The names' anchors on the chin, either side of the counter: each
     * player's under their camera, at the player TV's sizes. The combo's
     * player gets a gold COMBO strip above the tag's inner end.
     */
    tapes: [
      { side: 0, edge: "left",  x: 248,  y: 968, maxW: 380, room: { top: 938, bottom: 1046 }, limit: 830,  bounds: [172, 840],  sizes: TV_TAPES },
      { side: 1, edge: "right", x: 1672, y: 972, maxW: 380, room: { top: 938, bottom: 1046 }, limit: 1090, bounds: [1080, 1750], sizes: TV_TAPES },
    ],
  };

  // ── SHINEY (Starting Soon) ────────────────────────────────────────────────
  //
  // The wall's black tape-deck set, made widescreen: a speaker grille each
  // side of a 16:9 glass, and in the chin a long display window that runs
  // the event's details, with the clock at its right end. The glass is the
  // page's (title cards, pictures, the credits) or, for a break video, OBS's
  // media source under it, fitted to the glass exactly.

  const SOON_GLASS = { x: 182, y: 18, w: 1556, h: 875 };
  const soon = {
    frame: FRAME,
    glass: { ...SOON_GLASS, r: 40, bowX: 0.003, bowY: 0.004 },
    lip: 10,
    grilles: [
      { x: 32, y: 40, w: 120, h: 830 },
      { x: FRAME.w - 32 - 120, y: 40, w: 120, h: 830 },
    ],
    /** The display window in the chin, and the clock's part of it at its right end. */
    strip: { x: SOON_GLASS.x, y: 916, w: SOON_GLASS.w, h: 80 },
    clock: { w: 236 },
    keys: { x: SOON_GLASS.x, y: 1022 },
    badge: { y: 1028, fs: 26 },
    meter: { x: SOON_GLASS.x + SOON_GLASS.w - 180, y: 1018, w: 180, h: 42 },
    /** The channel's number and name on the glass after the glass changes (cards, video, room), in the glass's own pixels. */
    osd: { x: 64, y: 48 },
  };

  // ── The Den (the TV wall) ──────────────────────────────────────────────────
  //
  // The wall is the page's plate, with every channel's real scene nested whole
  // over it as its set's front. Each channel has a camera on it, a scene
  // holding the wall's pieces scaled up until that front fills the frame;
  // OBS's Move transition travels between them, and
  // the app comes to rest on the real scene once a push-in ends (docs/BAIR.md,
  // phases 5 and 7).

  /** Where a scene shows on the wall, at `at`: its scale there. */
  const nest = (at) => ({ ...at, scale: at.w / FRAME.w });
  const den = {
    frame: FRAME,
    /**
     * Each set's front: the scene OBS nests over the page, whole. The plate
     * draws the set's depth round it (its case, its feet, its shadow) and
     * keeps the front dark under it. Every one is 16:9 to the pixel.
     */
    faces: {
      gameplay: { x: 584, y: 444, w: 756, h: 425 },
      playerTv: { x: 584, y: 100, w: 512, h: 288 },
      bracket:  { x: 188, y: 778, w: 336, h: 189 },
      casters:  { x: 204, y: 345, w: 304, h: 171 },
      replay:   { x: 1400, y: 593, w: 320, h: 180 },
      soon:     { x: 1400, y: 187, w: 320, h: 180 },
    },
  };
  den.nested = Object.fromEntries(Object.entries(den.faces).map(([id, at]) => [id, nest(at)]));
  /**
   * Each channel's camera: the wall's transform in its scene (scale, then
   * position), so the set's scene lands where it is on air, at 1:1. The Den
   * itself is the wall at 1:1.
   */
  den.cameras = {
    den: { scale: 1, x: 0, y: 0 },
    ...Object.fromEntries(Object.entries(den.nested).map(([id, n]) => {
      const k = 1 / n.scale;
      return [id, { scale: k, x: -n.x * k, y: -n.y * k }];
    })),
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

  /** The player TV's camera views: the holes each one fills. */
  function tvViews() {
    const [l, r] = splitCams(playerTv.cams);
    const g = playerTv.cams.glass;
    return { both: [l, r], left: [g], right: [g] };
  }

  return { FRAME, gameplay, gameplayDoubles, LAYOUT_SWAP, TV_FLIP, playerTv, bracket, casters, replay, soon, den, splitCams, tvViews };
});
