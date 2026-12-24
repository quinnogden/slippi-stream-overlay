/**
 * score-digits.js — a score's digits, each centred on its own ink
 * (score-digits.css). Load it after overlay-client.js.
 *
 *   ScoreDigits.calibrate(el)   el: a score box, whose font is measured
 *   ScoreDigits.build(value)    the spans for Overlay.reel()
 */
(function (root) {
  "use strict";

  /* ── Optically centring the score digits ─────────────────────────────────
     .score centres with flex, which aligns the LINE BOX. The renderer sizes
     that box from the font's ascent/descent, and nothing requires those to be
     symmetric about the digits' ink — so "centred" by layout can still read as
     off-centre on stream. BabyDoll misses on both available counts:

       - usWinAscent 1716 / usWinDescent 418, with USE_TYPO_METRICS unset. That
         is the pair Windows Chrome (and so OBS's CEF) uses, putting the line-box
         centre 649/2048 em above the baseline while the digits' ink centres sit
         near 513 — every digit ~3.3px low in the 64px box at font-size 50.
       - its zero is a short glyph, 836 units tall against 952-1016 for 1-9,
         which drops that one a further ~1.8px. Hence the 0 standing out.

     So this is not a per-font constant to hand-tune: it is per font, per GLYPH,
     and per renderer — a Mac reads the typo metrics (1434/-410, centre 512) and
     needs no correction at all. Measure it instead. Canvas reports both boxes
     for the font actually in use: fontBoundingBox* is the line box the layout
     centres, actualBoundingBox* is the ink. Half the difference between their
     centres is the correction. Emitted as em so one measurement covers .score
     and .fgc.thin .score alike, and published on :root so it lands on digits
     that are already on screen rather than needing a re-render.

     Degrades to plain flex centring: an unsupported metric gives NaN, the
     guard skips it, and the var falls back to 0. */
  async function calibrate(el) {
    if (!el || !document.fonts) return;

    const cs   = getComputedStyle(el);
    const size = parseFloat(cs.fontSize);
    if (!size) return;
    const font = `${cs.fontStyle} ${cs.fontWeight} ${size}px ${cs.fontFamily}`;

    /* fonts.ready alone can resolve before a face this page hasn't drawn yet is
       requested, which would measure the fallback and bake in its metrics. */
    try { await document.fonts.load(font, "0123456789"); } catch (e) { /* fall through */ }
    await document.fonts.ready;

    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return;
    ctx.font = font;

    for (const digit of "0123456789") {
      const m = ctx.measureText(digit);
      /* A digit whose ink clears the baseline entirely gives a NEGATIVE
         actualBoundingBoxDescent. That is meaningful here — do not clamp it. */
      const box = (m.fontBoundingBoxAscent   - m.fontBoundingBoxDescent)   / 2;
      const ink = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
      if (!isFinite(box) || !isFinite(ink)) continue;
      document.documentElement.style.setProperty(
        `--score-nudge-${digit}`, `${((ink - box) / size).toFixed(4)}em`
      );
    }
  }

  /* Per-digit, because the 0 needs its own figure (see above). */
  function build(value) {
    return [...String(value)].map((d) => {
      const span = Overlay.h("span", "digit", d);
      span.dataset.d = d;
      return span;
    });
  }

  root.ScoreDigits = { calibrate, build };
})(window);
