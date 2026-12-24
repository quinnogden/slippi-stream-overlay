/**
 * geometry.js — where each Wii goes when several are on stream (/o/multi).
 *
 * One table, read by the page (overlays/multi/multi.js: the holes, the names
 * beside them) and by the app and its OBS script (app/lib/setups/on-air.js,
 * app/scripts/side-setup-obs.js: the pictures under the holes), so the two agree
 * to the pixel. A number changed here needs nothing run again: the app places
 * the pictures each time it puts several on.
 *
 * Every rect is { x, y, w, h } on the 1920×1080 frame. The first cell is the big
 * one. In a cell: `game` is the picture (Melee's 73:60), `info` the names, score
 * and round beside or under it, `form` how those are laid out ("bar" across,
 * "stack" down). `box` is the whole cell: a Wii with no picture has its score card there.
 *
 * Loaded as a plain script in a page (window.MultiGeometry) and required from Node.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.MultiGeometry = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const FRAME = { w: 1920, h: 1080 };
  const MAX = 4;
  const EDGE = 28;
  const GAP = 16;
  const ASPECT = 73 / 60;

  const wide = (h) => Math.round(h * ASPECT);
  const right = FRAME.w - EDGE;
  const foot = FRAME.h - EDGE;

  /** A picture with its bar under it. */
  const under = (x, y, w, h, bar) => ({
    form: "bar", game: { x, y, w, h }, info: { x, y: y + h + GAP, w, h: bar }, box: { x, y, w, h: h + GAP + bar },
  });
  /** A picture with its stack at its right, out to the frame's edge. */
  const beside = (x, y, h) => {
    const w = wide(h);
    return { form: "stack", game: { x, y, w, h }, info: { x: x + w + GAP, y, w: right - x - w - GAP, h }, box: { x, y, w: right - x, h } };
  };

  /**
   * @param {number} n — how many are shown, 2 to 4
   * @returns {{ cells: object[], title: object|null }} title: where the event's name goes, when there's room for it
   */
  function layout(n) {
    const bar = 128;
    // Three leaves less of a column to fill, so the big one gives the small ones more.
    const h = n === 3 ? 806 : FRAME.h - 2 * EDGE - GAP - bar;
    const w = wide(h);
    const big = under(EDGE, foot - bar - GAP - h, w, h, bar);
    const x = EDGE + w + 2 * GAP;
    if (n === 2) {
      const sw = right - x, sh = Math.round(sw / ASPECT), sbar = 112;
      const small = under(x, foot - sbar - GAP - sh, sw, sh, sbar);
      return { cells: [big, small], title: { x, y: EDGE, w: sw, h: small.game.y - GAP - EDGE } };
    }
    const k = n - 1;
    const each = (FRAME.h - 2 * EDGE - (k - 1) * GAP) / k;
    const small = Array.from({ length: k }, (_, i) => beside(x, Math.round(EDGE + i * (each + GAP)), Math.floor(each)));
    return { cells: [big, ...small], title: n === 3 ? { x: EDGE, y: EDGE, w, h: big.game.y - GAP - EDGE } : null };
  }

  return { FRAME, MAX, ASPECT, layout };
});
