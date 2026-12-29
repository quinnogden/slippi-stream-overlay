/**
 * parts.js — the Bair parts' rules and shapes, with no DOM.
 *
 * Shared by the live pages (live.js draws from it), the bake (the plates'
 * static half of each part) and the tests (tests/bair.test.js). What's here
 * must come out the same everywhere: a tape's tilt and letter jitter, the
 * sticker stack, a knob's angles, the tube's bowed outline.
 *
 * Loaded as a plain script in a page (window.BairParts) and required from Node.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.BairParts = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ── Palette ────────────────────────────────────────────────────────────────

  /** Phosphor on the screens, and the dim and bright inks beside it. */
  const INK = { teal: "#66DACB", gold: "#E9C964", dim: "#7f938a", white: "#E6F2EA" };   // bair.css --ph-teal, --ph-gold, --ph-grey

  // ── The tube ───────────────────────────────────────────────────────────────

  /**
   * A rounded rectangle whose four sides bow outward like a CRT's face, as an
   * SVG path (also usable in CSS `clip-path: path()`). bx, by: how far the
   * top/bottom and the left/right sides bow, in px.
   */
  function tube(x, y, w, h, r, bx, by) {
    const f = (n) => String(Math.round(n * 10) / 10);
    const L = x + by, R = x + w - by, T = y + bx, B = y + h - bx;
    return "M" + f(x + r) + " " + f(T)
      + " Q" + f(x + w / 2) + " " + f(y - bx) + " " + f(x + w - r) + " " + f(T)
      + " Q" + f(R) + " " + f(T) + " " + f(R) + " " + f(y + r)
      + " Q" + f(x + w + by) + " " + f(y + h / 2) + " " + f(R) + " " + f(y + h - r)
      + " Q" + f(R) + " " + f(B) + " " + f(x + w - r) + " " + f(B)
      + " Q" + f(x + w / 2) + " " + f(y + h + bx) + " " + f(x + r) + " " + f(B)
      + " Q" + f(L) + " " + f(B) + " " + f(L) + " " + f(y + h - r)
      + " Q" + f(x - by) + " " + f(y + h / 2) + " " + f(L) + " " + f(y + r)
      + " Q" + f(L) + " " + f(T) + " " + f(x + r) + " " + f(T) + " Z";
  }

  // ── Seeds ──────────────────────────────────────────────────────────────────

  /** A string → a 32-bit seed (FNV-1a). */
  function hashSeed(text) {
    let h = 0x811c9dc5;
    const s = String(text);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h;
  }

  /** A repeatable number in [0, 1) for (seed, i, k): the same inputs give the same jitter on every source. */
  function rnd(seed, i, k) {
    const x = Math.sin((i + 1) * 12.9898 + ((seed % 100000) + 1) * 78.233 + k * 37.719) * 43758.5453;
    return x - Math.floor(x);
  }

  /**
   * The seed for one of a set's tapes or stickers. Keyed by the set and the
   * side — never the text — so a name corrected mid-set reprints at the same
   * tilt. A set with no start.gg id keys on its round instead.
   */
  function seedFor(sb, side, what) {
    const set = sb?.setId || `manual:${sb?.round ?? ""}`;
    return hashSeed(`${set}|${side}|${what}`);
  }

  // ── Tape ───────────────────────────────────────────────────────────────────
  //
  // Impact Label's capitals are 0.54em tall and 0.6em apart, so the sizes run
  // larger than a normal font's. The band is about twice the capital height,
  // like real embosser tape. Width ≈ 2 × px + letters × 0.6 × fs.

  const TAPE_SIZES = {
    xxl:   { fs: 54,   h: 56, px: 20 },   // a tag alone in its place
    xl:    { fs: 42,   h: 44, px: 16 },   // the player TV's tags
    lg:    { fs: 36,   h: 38, px: 14 },
    tag:   { fs: 31,   h: 33, px: 12 },
    md:    { fs: 24,   h: 26, px: 10 },
    small: { fs: 18,   h: 20, px: 8 },
  };
  const TAPE_TONES = {
    black: { base: "#151418", ink: "#f2f0e8" },
    teal:  { base: "#116C6A", ink: "#eefaf6" },
    green: { base: "#1E481A", ink: "#eef4e8" },
    gold:  { base: "#BE9F32", ink: "#2a2006" },
  };
  const ADVANCE = 0.6;  // the font's advance, in em

  /** The font has no square brackets, so [L] prints as (L). */
  const printable = (ch) => (ch === "[" ? "(" : ch === "]" ? ")" : ch);

  /**
   * What a tape prints, one piece per character as a reader sees it (an
   * accented letter or an emoji with its joiners is one), each with how many
   * of the font's advances it takes: 2 for an emoji or a CJK character, which
   * come from a fallback font and print about twice as wide; 1 for the rest.
   */
  const WIDE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/u;
  const segmenter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter() : null;
  function glyphs(text) {
    const s = String(text ?? "");
    const parts = segmenter ? Array.from(segmenter.segment(s), (x) => x.segment) : Array.from(s);
    return parts.map((ch) => ({ ch, units: WIDE.test(ch) ? 2 : 1 }));
  }

  /** A tape's printed width at a size, before any condensing. */
  function tapeWidth(text, size) {
    const S = TAPE_SIZES[size] || TAPE_SIZES.tag;
    const units = glyphs(text).reduce((n, g) => n + g.units, 0);
    return Math.round(S.px * 2 + units * ADVANCE * S.fs);
  }

  /**
   * A tag's size: the first of `steps` (big, then a size down) it fits maxW
   * at, condensed to `squeeze` at most (1: not at all), else the last. Past
   * that the page condenses it (fitText's rules).
   */
  function tagSize(text, maxW, steps = ["tag", "small"], squeeze = 1) {
    const fits = (s) => {
      const px = TAPE_SIZES[s].px * 2;
      return px + (tapeWidth(text, s) - px) * squeeze <= maxW;
    };
    return steps.find(fits) || steps[steps.length - 1];
  }

  /** A small strip's height and the most it's set off from the tag: what one takes from the tag's room. */
  const STRIP_ROOM = TAPE_SIZES.small.h + 8;

  /**
   * A tag printed bigger, in the height the strips leave it: the biggest size
   * that fits `maxH` and, uncondensed, `maxW`. `size` (tagSize's) if none does.
   */
  function grownTag(text, size, maxW, maxH) {
    return ["xxl", "xl", "lg", "md"].find((s) => TAPE_SIZES[s].h > TAPE_SIZES[size].h && TAPE_SIZES[s].h <= maxH && tapeWidth(text, s) <= maxW) || size;
  }

  /**
   * Everything a tape draws from its seed: the tilt (±maxTilt°), each
   * letter's nudge, turn and ink, and the cut of its two ends.
   */
  function tapeLook(text, size, seed, maxTilt) {
    const S = TAPE_SIZES[size] || TAPE_SIZES.tag;
    const chars = glyphs(String(text).toUpperCase()).map(({ ch, units }, i) => ({
      ch: printable(ch), units,
      dy: +((rnd(seed, i, 1) - 0.5) * S.fs * 0.06).toFixed(2),
      r: +((rnd(seed, i, 2) - 0.5) * 2.8).toFixed(2),
      o: +(0.86 + rnd(seed, i, 3) * 0.14).toFixed(2),
    }));
    return {
      chars,
      tilt: +((rnd(seed, 0, 4) * 2 - 1) * maxTilt).toFixed(2),
      cutA: +(rnd(seed, 0, 5) * S.h * 0.08).toFixed(1),
      cutB: +(rnd(seed, 1, 6) * S.h * 0.08).toFixed(1),
    };
  }

  // ── Stickers ───────────────────────────────────────────────────────────────

  /**
   * One side's sticker stack: what it has played this set, newest on top, up
   * to 3 different characters. `played` is every character in order — each
   * recorded game's, then the live game's. A character played again goes back
   * on top; a costume change keeps its sticker and updates the skin.
   *
   * Each sticker has a spot (0–2) it keeps while it's on, so stickers never
   * slide around: a new one takes a spot no sticker still on is using.
   * `n` counts every sticker slapped this set, for its seeded tilt.
   *
   * @returns {Array<{ codename, skin, spot, n }>} bottom first
   */
  function stickerStack(played, max = 3) {
    const stack = [];
    let n = 0;
    for (const c of played) {
      if (!c || !c.codename) continue;
      const top = stack[stack.length - 1];
      if (top && top.codename === c.codename) { top.skin = c.skin ?? 0; continue; }
      const at = stack.findIndex((s) => s.codename === c.codename);
      if (at !== -1) stack.splice(at, 1);
      while (stack.length >= max) stack.shift();
      const used = new Set(stack.map((s) => s.spot));
      let spot = n % max;
      while (used.has(spot)) spot = (spot + 1) % max;
      stack.push({ codename: c.codename, skin: c.skin ?? 0, spot, n });
      n++;
    }
    return stack;
  }

  /**
   * What one side has played this set, in order: each recorded game's
   * character, then the live game's (the scoreboard's, while a game is on).
   * Singles only; a manual game has no characters.
   */
  function playedBy(sb, side, liveGame) {
    const out = [];
    for (const g of sb?.games ?? []) {
      const c = g?.characters?.[side]?.[0];
      if (c && c.codename) out.push({ codename: c.codename, skin: c.skin ?? 0 });
    }
    if (liveGame) {
      const c = sb?.sides?.[side]?.players?.[0]?.character;
      if (c && c.codename) out.push({ codename: c.codename, skin: c.skin ?? 0 });
    }
    return out;
  }

  /** A sticker's baked image (bake/stickers.html): one per stock icon. */
  const stickerUrl = (codename, skin) =>
    `/o/bair/stickers/${codename}_${String(skin ?? 0).padStart(2, "0")}.png`;

  // ── Knob ───────────────────────────────────────────────────────────────────

  /** The knob's face: 0–5. Games won past 5 stay on 5. */
  const KNOB_MAX = 5;
  const knobValue = (score) => Math.max(0, Math.min(KNOB_MAX, Math.round(Number(score) || 0)));
  /** How far the dial turns to bring a score under the arrow, in degrees. */
  const knobAngle = (score) => -knobValue(score) * (360 / (KNOB_MAX + 1));

  /** The knob's measurements for a dial diameter D (the bake and the page share them). */
  function knobGeom(D) {
    const f1 = (n) => Math.round(n * 10) / 10;
    const A = Math.max(8, Math.round(D * 0.1));   // the index arrow's height
    const C = Math.max(11, Math.round(D * 0.13)); // the caption plate's height
    const g = Math.round(D * 0.06);
    const c = D / 2, rn = D * 0.34, nb = Math.round(D * 0.18);
    const fD = Math.round(D * 0.88), hD = Math.round(D * 0.3);
    const bw = Math.max(8, Math.round(D * 0.15)), bl = Math.round(D * 0.56);
    const pW = Math.round(D * 0.64);
    return {
      D, A, C, g, H: A + D + g + C, c: f1(c), rn, nb,
      aW: Math.round(A * 1.4), fD, hD, bw, bl, pW, step: 360 / (KNOB_MAX + 1),
      fs: Math.round(D * 0.14), cfs: Math.max(8, Math.round(C * 0.62)),
    };
  }

  // ── Readout ────────────────────────────────────────────────────────────────
  //
  // The player TV's score: one seven-segment digit behind smoked glass, its
  // ▲/▼ buttons on the outside edge, GAMES printed under it. Segments are
  // named the usual way: a top, b/c right, d bottom, e/f left, g middle.

  const READOUT_MAX = 9;
  const readoutValue = (score) => Math.max(0, Math.min(READOUT_MAX, Math.round(Number(score) || 0)));
  /** Which segments each digit lights. */
  const SEGMENTS = { 0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc", 5: "afgcd", 6: "afgecd", 7: "abc", 8: "abcdefg", 9: "abcdfg" };

  /**
   * The readout's measurements for a window height h, in its own box (the
   * bake and the page share them). `right`: the buttons are on the right.
   */
  function readoutGeom(h, right = false) {
    const f1 = (n) => Math.round(n * 10) / 10;
    const dh = Math.round(h * 0.6), dw = Math.round(dh * 0.58), padX = Math.round(h * 0.22);
    const ww = dw + padX * 2, gapB = Math.round(h * 0.1), bw = Math.round(h * 0.38);
    const rim = Math.max(3, Math.round(h * 0.07));
    const cfs = Math.max(8, Math.round(h * 0.13)), capT = h + Math.round(h * 0.07);
    const winX = right ? 0 : bw + gapB;
    return {
      h, W: ww + gapB + bw, H: capT + cfs + 2, ww, bw, rim, cfs, capT, dw, dh,
      winX, btnX: right ? ww + gapB : 0,
      bGap: Math.max(4, Math.round(h * 0.08)), bR: Math.max(4, Math.round(h * 0.08)),
      aw: Math.round(bw * 0.38), ah: Math.round(bw * 0.38 * 0.62),
      wR: Math.max(5, Math.round(h * 0.11)), gR: Math.max(3, Math.round(h * 0.05)),
      /** The digit's box, from the readout's top left. */
      dX: f1(winX + rim + (ww - rim * 2 - dw) / 2), dY: f1(rim + (h - rim * 2 - dh) / 2),
    };
  }

  /** Each segment's outline (pointed ends) for a digit dw × dh: { a: "x,y x,y …", … }. */
  function segmentPoints(dw, dh) {
    const f1 = (n) => Math.round(n * 10) / 10;
    const t = dh * 0.13, g = t * 0.18;
    const L = t / 2, R = dw - t / 2, T = t / 2, M = dh / 2, B = dh - t / 2;
    const hz = (x1, x2, y) => [[x1, y], [x1 + t / 2, y - t / 2], [x2 - t / 2, y - t / 2], [x2, y], [x2 - t / 2, y + t / 2], [x1 + t / 2, y + t / 2]];
    const vt = (x, y1, y2) => [[x, y1], [x + t / 2, y1 + t / 2], [x + t / 2, y2 - t / 2], [x, y2], [x - t / 2, y2 - t / 2], [x - t / 2, y1 + t / 2]];
    const geo = {
      a: hz(L + g, R - g, T), g: hz(L + g, R - g, M), d: hz(L + g, R - g, B),
      f: vt(L, T + g, M - g), b: vt(R, T + g, M - g), e: vt(L, M + g, B - g), c: vt(R, M + g, B - g),
    };
    const out = {};
    for (const k of "abcdefg") out[k] = geo[k].map(([x, y]) => `${f1(x)},${f1(y)}`).join(" ");
    return out;
  }

  // ── Channel window and badge ───────────────────────────────────────────────

  /** The best-of line: "Bo5" → "BEST OF 5", any other label as it is, "" (None) → no line. */
  function bestOfLine(label) {
    const s = String(label ?? "").trim();
    if (!s) return "";
    const m = /^bo\s*(\d+)$/i.exec(s);
    return (m ? `Best of ${m[1]}` : s).toUpperCase();
  }

  /** The window's two font sizes, from the text's length (no measuring: it's the same on every source). */
  function channelSizes(round, bestOf, w, h) {
    const inner = w - 14 - 22;
    const len = (s, min) => Math.max(String(s).length, min);
    return {
      round: Math.floor(Math.min(h * 0.4, inner / (len(round, 4) * 0.53))),
      bestOf: Math.floor(Math.min(h * 0.24, inner / (len(bestOf, 4) * 0.62))),
    };
  }

  /**
   * The event, fixed: Bair is one event, not a series, so the loaded
   * tournament's name never prints (the operator's call, 2026-12-20).
   * The badge prints EDITION; SHINEY prints EVENT.
   */
  const EDITION = "2";
  const EVENT = `BAIR NECESSITIES Nº ${EDITION}`;

  /** SHINEY's title cards, by the dock's screen mode (lib/bair/soon.js MODES). */
  const SOON_TITLES = { soon: "STARTING SOON", brb: "BE RIGHT BACK", thanks: "THANKS FOR WATCHING" };

  /**
   * SHINEY's title card: in Auto, STARTING SOON until the event's first set
   * has started (a set in the bracket under way or done, or a game on the
   * scoreboard), then BE RIGHT BACK; any other mode, its own title. Under
   * it the event (EVENT).
   */
  function soonSign(state, mode = "auto") {
    const sets = Object.values(state?.bracket?.sets ?? {});
    const started = (!!state?.bracket && !state.bracket.preview && sets.some((s) => s.state === "live" || s.state === "done"))
      || (state?.scoreboard?.games?.length ?? 0) > 0;
    return { top: SOON_TITLES[mode] ?? (started ? SOON_TITLES.brb : SOON_TITLES.soon), name: EVENT };
  }

  return {
    INK, tube, hashSeed, rnd, seedFor,
    TAPE_SIZES, TAPE_TONES, STRIP_ROOM, glyphs, tapeWidth, tagSize, grownTag, tapeLook, printable,
    stickerStack, playedBy, stickerUrl,
    KNOB_MAX, knobValue, knobAngle, knobGeom,
    READOUT_MAX, readoutValue, SEGMENTS, readoutGeom, segmentPoints,
    bestOfLine, channelSizes, EDITION, EVENT, soonSign,
  };
});
