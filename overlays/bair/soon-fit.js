/**
 * soon-fit.js — where an item of SHINEY's main screen goes on the glass and
 * how big its text is: a heading, body lines and a picture, any of them left
 * out. Pure, and loaded by the page (soon.js) and the dock's Soon blocks alike,
 * so the dock's "too long" is what the glass would do. And which glass a
 * picture needs: dark, or lit cream for a logo in dark ink.
 *
 * The glass prints in VT323, a monospace, so a line's width is its letters
 * counted: nothing is measured.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./geometry"));
  else root.BairSoonFit = factory(root.BairGeometry);
})(typeof self !== "undefined" ? self : this, function (G) {
  "use strict";

  const GLASS = G.soon.glass;
  const EDGE = 96;            // clear of the tube's edge
  const GUTTER = 64;          // between the picture and its text
  const ADVANCE = 0.4;        // a VT323 letter's width, in em
  const HEADING = { max: 168, beside: 128, min: 60, spacing: 0.06, leading: 1 };
  const BODY = { max: 76, beside: 64, min: 36, spacing: 0.02, leading: 1.15 };
  const GAP = 0.5;            // between the heading and the body, in body em
  const LINE_GAP = 0.3;       // between body lines, so one that wraps still reads as one
  const STEPS = 20;

  /** The picture's box and the text's, on the glass. */
  function boxes(withPicture) {
    const box = { x: EDGE, y: EDGE, w: GLASS.w - 2 * EDGE, h: GLASS.h - 2 * EDGE };
    if (!withPicture) return { picture: null, text: box };
    const w = Math.round(box.w * 0.45);
    return { picture: { ...box, w }, text: { ...box, x: box.x + w + GUTTER, w: box.w - w - GUTTER } };
  }

  /** How many lines `text` wraps to at `perLine` letters, and whether every word fits on one. */
  function wrap(text, perLine) {
    let lines = 1, used = 0, whole = true;
    for (const word of text.split(" ")) {
      if (word.length > perLine) whole = false;
      if (used && used + 1 + word.length > perLine) { lines += 1; used = word.length; }
      else used += (used ? 1 : 0) + word.length;
    }
    return { lines, whole };
  }

  /**
   * The biggest sizes at which the text fits its box, heading and body
   * shrinking together; `fits` is false when it doesn't even at the smallest
   * that reads on stream.
   * @param {{ heading: string, body: string[], image: any }} item
   */
  function fit({ heading, body, image }) {
    const { picture, text } = boxes(Boolean(image));
    const sizeAt = (spec, k) => Math.round(spec.min + ((picture ? spec.beside : spec.max) - spec.min) * k);
    const perLine = (spec, size) => Math.floor(text.w / (size * (ADVANCE + spec.spacing)));
    for (let step = STEPS; ; step--) {
      const h = sizeAt(HEADING, step / STEPS), b = sizeAt(BODY, step / STEPS);
      const parts = [
        ...(heading ? [{ ...wrap(heading, perLine(HEADING, h)), leading: h * HEADING.leading }] : []),
        ...body.map((l) => ({ ...wrap(l, perLine(BODY, b)), leading: b * BODY.leading })),
      ];
      const tall = parts.reduce((sum, p) => sum + p.lines * p.leading, 0) + (heading && body.length ? b * GAP : 0) + Math.max(0, body.length - 1) * b * LINE_GAP;
      const fits = tall <= text.h && parts.every((p) => p.whole);
      if (fits || step === 0) return { fits, picture, text, heading: h, body: b, gap: b * GAP, lineGap: b * LINE_GAP };
    }
  }

  /**
   * Whether a picture needs the lit screen: it's see-through, and more of its
   * ink would be lost on the dark glass than on the cream. The bear's lettering
   * is near-black; The Park's is white and stays on the dark. A picture that
   * fills its box carries its own background, so it stays on the dark too.
   * @param {ArrayLike<number>} rgba
   */
  function litFor(rgba) {
    let clear = 0, dark = 0, light = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 3] < 128) { clear++; continue; }
      const luma = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      if (luma < 70) dark++;
      else if (luma > 180) light++;
    }
    return clear > rgba.length / 4 * 0.05 && dark > light;
  }

  return { fit, litFor, HEADING, BODY };
});
