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
  const INK = { teal: "#6BE8D8", gold: "#F5D46C", dim: "#7f938a", white: "#E6F2EA" };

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
    tag:   { fs: 31,   h: 33, px: 12 },
    small: { fs: 18,   h: 20, px: 8 },
    mini:  { fs: 13.5, h: 16, px: 6 },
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

  /** A tape's printed width at a size, before any condensing. */
  function tapeWidth(text, size) {
    const S = TAPE_SIZES[size] || TAPE_SIZES.tag;
    return Math.round(S.px * 2 + String(text).length * ADVANCE * S.fs);
  }

  /**
   * A tag's size: the tag size if it fits maxW, else a size down. Past that
   * the page condenses it (fitText's rules).
   */
  function tagSize(text, maxW) {
    return tapeWidth(text, "tag") <= maxW ? "tag" : "small";
  }

  /**
   * Everything a tape draws from its seed: the tilt (±maxTilt°), each
   * letter's nudge, turn and ink, and the cut of its two ends.
   */
  function tapeLook(text, size, seed, maxTilt) {
    const S = TAPE_SIZES[size] || TAPE_SIZES.tag;
    const chars = Array.from(String(text).toUpperCase()).map((ch, i) => ({
      ch: printable(ch),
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
   * The badge's edition, read from the tournament's name: its last number
   * ("Bair Necessities #3" → "3"), or "" when it has none.
   */
  function editionOf(name) {
    const nums = String(name ?? "").match(/\d+/g);
    return nums ? String(Number(nums[nums.length - 1])) : "";
  }

  return {
    INK, tube, hashSeed, rnd, seedFor,
    TAPE_SIZES, TAPE_TONES, tapeWidth, tagSize, tapeLook, printable,
    stickerStack, playedBy, stickerUrl,
    KNOB_MAX, knobValue, knobAngle, knobGeom,
    bestOfLine, channelSizes, editionOf,
  };
});
