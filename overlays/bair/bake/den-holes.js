/**
 * den-holes.js — the Den's bake source's script (bake/den.html): checks the live
 * screens against geometry.js, cuts the holes and lifts their glass.
 *
 * A hole (data-hole) is a screen whose picture is under the page: a feed in
 * OBS, or the deck's text, which /o/bair/den draws under its plate. The room
 * is masked to cut it, and the hole's own glass (the scanlines, the dust and
 * the vignette, all laid on normally) moves to a layer over the cut, so the
 * plate carries the glass and the picture shows through it. A face
 * (data-face) stays dark in the plate: OBS nests its scene over the page.
 *
 * A rect off from geometry.js by more than half a pixel throws: the OBS
 * script places the scenes and feeds from geometry.js, and a hole that
 * disagreed would show the room's edge or cut into the picture.
 */
(function () {
  "use strict";
  // ?probe: print each screen's rect instead of checking it (for a new geometry.js den).
  const PROBE = /[?&]probe/.test(location.search);
  const probe = { faces: {}, screens: {} };
  try {
  const K = BairKit, D = BairGeometry.den || { faces: {}, screens: {} }, P = BairParts;
  const plate = document.getElementById("plate"), room = document.getElementById("room"), glass = document.getElementById("glass");
  const at = (el) => {
    const p = plate.getBoundingClientRect(), r = el.getBoundingClientRect();
    return { x: r.left - p.left, y: r.top - p.top, w: r.width, h: r.height };
  };
  const agree = (kind, what, got) => {
    if (PROBE) return void (probe[kind][what] = got);
    const want = D[kind][what];
    if (!want) throw new Error(`den: no ${kind}.${what} in geometry.js`);
    for (const k of ["x", "y", "w", "h"]) {
      if (Math.abs(got[k] - want[k]) > 0.5) throw new Error(`den: ${kind}.${what}.${k} is ${got[k]} in the plate, ${want[k]} in geometry.js`);
    }
  };

  for (const el of room.querySelectorAll("[data-face]")) agree("faces", el.dataset.face, at(el));

  // The VHS spine's tape.
  for (const el of room.querySelectorAll("[data-tape]")) {
    const text = el.dataset.tape;
    el.appendChild(BairLive.tapeEl({ text, tone: "teal", size: "mini", seed: 22, maxTilt: 3, x: 0, y: 0, w: P.tapeWidth(text, "mini"), k: 1 }));
    el.style.transform = "scale(0.8)";
    el.style.transformOrigin = "0 0";
  }

  let cut = "M0 0H1920V1080H0Z";
  for (const el of [...room.querySelectorAll("[data-hole]")]) {
    const id = el.dataset.hole, r = at(el);
    agree("screens", id, r);
    const shape = getComputedStyle(el).clipPath.match(/path\("(.+)"\)/)[1];
    cut += " " + K.shift(shape, r.x, r.y);
    // The glass, over the cut. The canvas screen-blended its dust at 12%; on
    // a transparent plate that comes out grey, so it's the baked white dust
    // (alpha = brightness × 8%) laid twice, 8% then 4%: 12% over a picture.
    for (const img of el.querySelectorAll("img")) {
      if (img.style.mixBlendMode !== "screen") continue;
      const dust = (o) => {
        const d = document.createElement("div");
        Object.assign(d.style, { position: "absolute", inset: "0", opacity: String(o),
          background: "url(/o/bair/plates/made/glass-dust.png) center / cover" });
        return d;
      };
      img.replaceWith(dust(1), dust(0.5));
    }
    el.style.background = "transparent";
    const lifted = el.cloneNode(true);
    Object.assign(lifted.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`, right: "auto", bottom: "auto" });
    glass.appendChild(lifted);
    el.replaceChildren();
  }
  const mask = `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><path fill-rule="evenodd" d="${cut}"/></svg>`)}")`;
  room.style.webkitMaskImage = mask;
  room.style.maskImage = mask;
  if (PROBE) document.body.insertAdjacentHTML("beforeend", `<pre id="probe">${JSON.stringify(probe)}</pre>`);
  } catch (err) {
    // The bake reads this before it screenshots, and stops.
    document.body.dataset.bakeError = err.message;
    document.body.insertAdjacentHTML("beforeend", `<pre id="probe" style="position:absolute;left:20px;top:20px;font:30px monospace;color:red;background:#fff">${err.message}</pre>`);
  }
})();
