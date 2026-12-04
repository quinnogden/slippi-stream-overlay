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
     * about the panel's centre), the widest it may print before it steps
     * down a size, the x no strip crosses towards the other side (limit)
     * and the span every strip stays in (bounds: the panel).
     */
    tapes: [
      { side: 0, edge: "left",  x: PANEL_X + 70,  y: 468, maxW: 226, limit: PANEL_X + 301, bounds: [PANEL_X + 6, FRAME.w - 6] },
      { side: 1, edge: "right", x: PANEL_X + 541, y: 472, maxW: 226, limit: PANEL_X + 310, bounds: [PANEL_X + 6, FRAME.w - 6] },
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

  const teamCam = (y) => ({ glass: { ...P(44, y), w: 523, h: 294 }, lip: 12, radius: 28, divider: 0 });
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
      { side: 0, team: true, edge: "left", x: PANEL_X + 44, y: 352, dy2: 8,  overlap: 10, maxW: 380, bounds: [PANEL_X + 6, FRAME.w - 6] },
      { side: 1, team: true, edge: "left", x: PANEL_X + 44, y: 678, dy2: -6, overlap: 10, maxW: 380, bounds: [PANEL_X + 6, FRAME.w - 6] },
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
   * `revealAtMs`, done by `doneMs`. The hold is long on purpose: the switch
   * is a request to OBS, and the black has to outlast it.
   */
  const TV_FLIP = { coverMs: 120, switchAtMs: 260, revealAtMs: 520, doneMs: 900 };

  // ── Player TV ──────────────────────────────────────────────────────────────
  //
  // Both cameras full size in one charcoal-silver 16:9 set: a bevel funnels
  // in to the tube, and the chin under it is mirrored about the middle —
  // each side's stickers and tapes outside its score readout, the round's
  // channel window between the two.

  const TV_TAPES = { tag: ["xl", "tag", "small"], squeeze: 0.88, strip: "small", pronoun: "small" };
  /** BRUIN's band with three or four casters: two names a side, so the tag a size down (the strips stay at 18px: smaller is lost at 720p). */
  const CASTER_TAPES4 = { tag: ["tag", "small"], squeeze: 0.88, strip: "small", pronoun: "small" };
  const playerTv = {
    frame: FRAME,
    /** The bevel's outer box and its width; the glass sits inside it, edge to edge. */
    bevel: { x: 166, y: 28, w: 1588, h: 914, edge: 24 },
    /**
     * The two cameras, split down the middle. No lip: the bevel is the surround.
     * The divider is the page's, not the plate's: one camera on the whole
     * glass (the player TV's channels) has none.
     */
    cams: { glass: { x: 190, y: 52, w: 1540, h: 866 }, lip: 0, radius: 44, divider: 4 },
    /** The chrome trim under the bevel. */
    trim: { x: 166, y: 944, w: 1588, h: 4 },
    grilles: [
      { x: 26, y: 64, w: 114, h: 982 },
      { x: 1780, y: 64, w: 114, h: 982 },
    ],
    /**
     * The tags print a size up here (xl, condensed to 88% before it steps
     * down to the gameplay's sizes) and so do the pronoun strips. Anchored
     * at the outer edge, beside the stickers; maxW keeps the tag clear of the
     * readout, and limit is the x no strip crosses towards it.
     */
    tapes: [
      { side: 0, edge: "left",  x: 477,  y: 990, maxW: 194, limit: 684,  sizes: TV_TAPES },
      { side: 1, edge: "right", x: 1443, y: 994, maxW: 194, limit: 1236, sizes: TV_TAPES },
    ],
    stickers: [
      { side: 0, x: 382,  y: 990, size: 70 },
      { side: 1, x: 1468, y: 984, size: 70 },
    ],
    /** The score readouts (h = the window's height), their buttons on the outside edge. */
    readouts: [
      { side: 0, x: 692,  y: 968, h: 76, buttons: "left" },
      { side: 1, x: 1130, y: 968, h: 76, buttons: "right" },
    ],
    channel: { x: 810, y: 968, w: 300, h: 76 },
    badge: { cx: 960, y: 1050, fs: 14 },
    power: { x: 1690, y: 1018 },
  };

  // ── KODIAK (the bracket) ───────────────────────────────────────────────────
  //
  // The silver widescreen from the TV wall, pushed in: its sloped surround on
  // the frame's edges and its chin along the bottom. No holes: the bracket is
  // all page. The wall nests the whole scene as KODIAK's front (phase 7).

  const KODIAK_TUBE = { x: 128, y: 36, w: 1664, h: 936 };
  const KODIAK_LIP = 20;
  const bracket = {
    frame: FRAME,
    /** The tube: its corner radius and how far each side bows out (fractions of its size). */
    tube: { ...KODIAK_TUBE, r: 56, bowX: 0.008, bowY: 0.012 },
    /** The sloped surround outside the tube, and the black lip round the picture inside it. */
    surround: 32,
    lip: KODIAK_LIP,
    glass: {
      x: KODIAK_TUBE.x + KODIAK_LIP, y: KODIAK_TUBE.y + KODIAK_LIP,
      w: KODIAK_TUBE.w - KODIAK_LIP * 2, h: KODIAK_TUBE.h - KODIAK_LIP * 2, r: 36,
    },
    /**
     * In the glass's own pixels: the slim title line, and the app's board
     * viewport (overlays/bracket/layout.js VIEWPORT, 1824×912) scaled evenly
     * to `w` under it, so the dock's pages show here as they are cut.
     */
    title: { x: 196, y: 14, w: 1232, h: 44 },
    dots: { right: 46, y: 34 },
    board: { x: 24, y: 66, w: 1576 },
    /** The chin, from the surround's foot down: the parts are baked; only the label is a tape. */
    chin: { y: 1004 },
    label: { x: 190, y: 1032, text: "BRACKET", seed: 35 },
  };

  // ── BRUIN (the casters) ────────────────────────────────────────────────────
  //
  // The wall's graphite TV/DVD combo, pushed in: the smoked frame round the
  // tube, the maker's name under it, and the brushed band with the disc
  // slot, the channel readout, the speaker and the keys. The casters' camera
  // goes in the glass's hole, and the wall nests the whole scene as BRUIN's
  // front (phase 7). The casters' names go on the band in tape, on air only.

  const BRUIN_LIP = 10;
  const casters = {
    frame: FRAME,
    /** The smoked frame round the tube. */
    smoked: { x: 24, y: 8, w: 1872, h: 954, r: 14 },
    lip: BRUIN_LIP,
    /** The camera's hole: its corner radius and how far each side bows out (fractions of its size). */
    glass: { x: 162, y: 28, w: 1597, h: 880, r: 46, bowX: 0.003, bowY: 0.004 },
    badge: { y: 922, fs: 28 },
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
        { edge: "left",  x: 340,  y: 1004, maxW: 260, limit: 752,  bounds: [304, 756],   sizes: TV_TAPES },
        { edge: "right", x: 1600, y: 1006, maxW: 260, limit: 1168, bounds: [1164, 1636], sizes: TV_TAPES },
      ],
      four: [
        { edge: "left",  x: 314,  y: 1004, maxW: 200, limit: 528,  bounds: [304, 530],   sizes: CASTER_TAPES4 },
        { edge: "right", x: 746,  y: 1014, maxW: 200, limit: 532,  bounds: [530, 756],   sizes: CASTER_TAPES4 },
        { edge: "left",  x: 1174, y: 1006, maxW: 200, limit: 1398, bounds: [1164, 1400], sizes: CASTER_TAPES4 },
        { edge: "right", x: 1626, y: 1012, maxW: 200, limit: 1402, bounds: [1400, 1636], sizes: CASTER_TAPES4 },
      ],
    },
  };

  // ── URSA (the replays) ─────────────────────────────────────────────────────
  //
  // The wall's pearl set with speaker strips, pushed in: a perforated strip
  // each side of the tube, a sloped bevel round it, a slim chin. The wall
  // nests the whole scene as URSA's front (phase 7).
  //
  // Each clip is "Bair Gameplay" as it was on air, so OBS shows it three
  // times, cropped (`crops`): the game in the middle of the glass at its full
  // height, and each player's camera in a side band, with the character that
  // side played under it. The names go on the chin in tape, on air only.

  const URSA_GLASS = { x: 210, y: 52, w: 1500, h: 826 };
  const URSA_LIP = 10, URSA_BEVEL = 26;
  const URSA_FRAME = {
    x: URSA_GLASS.x - URSA_LIP - URSA_BEVEL, y: URSA_GLASS.y - URSA_LIP - URSA_BEVEL,
    w: URSA_GLASS.w + (URSA_LIP + URSA_BEVEL) * 2, h: URSA_GLASS.h + (URSA_LIP + URSA_BEVEL) * 2,
  };
  const URSA_SPEAKER = { margin: 24, gap: 14 };
  const ursaSpeakerW = URSA_FRAME.x - URSA_SPEAKER.gap - URSA_SPEAKER.margin;
  /** The game at the glass's full height, Melee's 73:60, in the middle; a band each side. */
  const ursaGameW = Math.round(URSA_GLASS.h * 73 / 60);
  const ursaBand = (URSA_GLASS.w - ursaGameW) / 2;
  /** Each camera in its band: inset 8, at the recorded camera's shape. */
  const ursaCamW = Math.floor(ursaBand) - 16;
  const ursaCamH = Math.round(ursaCamW * 322 / 273);
  const replay = {
    frame: FRAME,
    /** The glass: its corner radius and how far each side bows out (fractions of its size). */
    glass: { ...URSA_GLASS, r: 40, bowX: 0.004, bowY: 0.0064 },
    lip: URSA_LIP,
    /** The sloped bevel round the lip, and its outer box. */
    bevel: URSA_BEVEL,
    surround: URSA_FRAME,
    speakers: [
      { x: URSA_SPEAKER.margin, y: URSA_FRAME.y, w: ursaSpeakerW, h: URSA_FRAME.h },
      { x: FRAME.w - URSA_SPEAKER.margin - ursaSpeakerW, y: URSA_FRAME.y, w: ursaSpeakerW, h: URSA_FRAME.h },
    ],
    chin: { y: URSA_FRAME.y + URSA_FRAME.h },
    badge: { y: 930, fs: 28 },
    /** Which clip of how many: the seven-segment window between the names, its caption under it. */
    counter: { x: 850, y: 974, w: 220, h: 70 },
    caption: { y: 1050 },
    power: { x: URSA_SPEAKER.margin + ursaSpeakerW / 2 - 30, y: 978 },
    keys: { x: FRAME.w - URSA_SPEAKER.margin - ursaSpeakerW / 2 - 60, y: 984 },
    model: { x: FRAME.w - URSA_SPEAKER.margin - ursaSpeakerW, y: 1026, w: ursaSpeakerW },

    // In the glass's own pixels:
    /** The game, and each player's camera [left, right]. */
    game: { x: Math.floor(ursaBand), y: 0, w: ursaGameW, h: URSA_GLASS.h },
    cams: [
      { x: 8, y: 150, w: ursaCamW, h: ursaCamH },
      { x: URSA_GLASS.w - 8 - ursaCamW, y: 150, w: ursaCamW, h: ursaCamH },
    ],
    /** The bands either side of the game: [left, right], each the camera's and its character's. */
    bands: [
      { x: 0, w: Math.floor(ursaBand) },
      { x: Math.floor(ursaBand) + ursaGameW, w: URSA_GLASS.w - Math.floor(ursaBand) - ursaGameW },
    ],
    /**
     * Each side's character under its camera, as the stats channel draws them
     * (the phosphor duotone, fading up toward the camera): from `top` down,
     * the face under the camera's middle at `faceY`, the render `zoom` × its
     * pack's own size.
     */
    portraits: { top: 150 + ursaCamH + 14, faceY: 600, zoom: 0.66 },
    /** PLAY on arrival and at each new clip (top right). */
    play: { right: 40, y: 40 },
    /**
     * The names' anchors on the chin, either side of the counter: each
     * player's under their camera, at the player TV's sizes. The combo's
     * player gets a gold COMBO strip above the tag's inner end.
     */
    tapes: [
      { side: 0, edge: "left",  x: 248,  y: 968, maxW: 380, limit: 830,  bounds: [172, 840],  sizes: TV_TAPES },
      { side: 1, edge: "right", x: 1672, y: 972, maxW: 380, limit: 1090, bounds: [1080, 1750], sizes: TV_TAPES },
    ],
  };

  // ── SUNBEAR (Starting Soon) ────────────────────────────────────────────────
  //
  // The wall's black tape-deck set, made widescreen: a speaker grille each
  // side of a 16:9 glass, and in the chin a long display window that runs
  // the event's details, with the clock at its right end. The glass is the
  // page's (title cards, pictures, the credits) or, for a break video, OBS's
  // media source under it, fitted to the glass exactly.

  const SOON_GLASS = { x: 208, y: 40, w: 1504, h: 846 };
  const soon = {
    frame: FRAME,
    glass: { ...SOON_GLASS, r: 40, bowX: 0.003, bowY: 0.004 },
    lip: 12,
    grilles: [
      { x: 36, y: 64, w: 140, h: 798 },
      { x: FRAME.w - 36 - 140, y: 64, w: 140, h: 798 },
    ],
    /** The display window in the chin, and the clock's part of it at its right end. */
    strip: { x: SOON_GLASS.x, y: 910, w: SOON_GLASS.w, h: 88 },
    clock: { w: 236 },
    keys: { x: SOON_GLASS.x, y: 1024 },
    badge: { y: 1030, fs: 26 },
    meter: { x: 1532, y: 1020, w: 180, h: 42 },
    /** The channel's number and name on the glass after the glass changes (cards, video, room), in the glass's own pixels. */
    osd: { x: 64, y: 48 },
  };

  // ── The Den (the TV wall) ──────────────────────────────────────────────────
  //
  // The wall is one OBS scene ("Bair Den · Wall"): the page's plate, with
  // every channel's real scene nested whole over it as its set's front. Each
  // channel has a camera on it, a scene with the wall scaled up until that
  // front fills the frame; OBS's Move transition travels between them, and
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
