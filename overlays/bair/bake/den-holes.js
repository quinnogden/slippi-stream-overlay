/**
 * den-holes.js — the Den's bake source's script (bake/den.html): checks each
 * set's front against geometry.js, and prints the tape on the VHS spine.
 *
 * A front (data-face) stays dark in the plate: OBS nests that channel's
 * whole scene over the page there. A rect off from geometry.js by more than
 * half a pixel throws: the OBS script places the scenes from geometry.js,
 * and a front that disagreed would show the room's edge or the dark face.
 */
(function () {
  "use strict";
  // ?probe: print each front's rect instead of checking it (for a new geometry.js den).
  const PROBE = /[?&]probe/.test(location.search);
  const probe = {};
  try {
  const D = BairGeometry.den, P = BairParts;
  const plate = document.getElementById("plate"), room = document.getElementById("room");
  const at = (el) => {
    const p = plate.getBoundingClientRect(), r = el.getBoundingClientRect();
    return { x: r.left - p.left, y: r.top - p.top, w: r.width, h: r.height };
  };

  const seen = new Set();
  for (const el of room.querySelectorAll("[data-face]")) {
    const id = el.dataset.face, got = at(el);
    seen.add(id);
    if (PROBE) { probe[id] = got; continue; }
    const want = D.faces[id];
    if (!want) throw new Error(`den: no faces.${id} in geometry.js`);
    for (const k of ["x", "y", "w", "h"]) {
      if (Math.abs(got[k] - want[k]) > 0.5) throw new Error(`den: faces.${id}.${k} is ${got[k]} in the plate, ${want[k]} in geometry.js`);
    }
  }
  const missing = Object.keys(D.faces).filter((id) => !seen.has(id));
  if (!PROBE && missing.length) throw new Error(`den: no set in the plate for ${missing.join(", ")}`);

  // The VHS spine's tape, centred on its left and top.
  for (const el of room.querySelectorAll("[data-tape]")) {
    const text = el.dataset.tape;
    el.style.marginLeft = `${-P.tapeWidth(text, "small") / 2}px`;
    el.appendChild(BairLive.tapeEl({ text, tone: "teal", size: "small", seed: 22, maxTilt: 3, x: 0, y: 0, w: P.tapeWidth(text, "small"), k: 1 }));
  }
  if (PROBE) document.body.insertAdjacentHTML("beforeend", `<pre id="probe">${JSON.stringify(probe)}</pre>`);
  } catch (err) {
    // The bake reads this before it screenshots, and stops.
    document.body.dataset.bakeError = err.message;
    document.body.insertAdjacentHTML("beforeend", `<pre id="probe" style="position:absolute;left:20px;top:20px;font:30px monospace;color:red;background:#fff">${err.message}</pre>`);
  }
})();
