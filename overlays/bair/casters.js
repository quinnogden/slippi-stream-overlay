/**
 * casters.js — /o/bair/casters: BRUIN, the commentary TV.
 *
 * The graphite TV/DVD combo is one baked plate (plates/casters-tv.png) with
 * a hole for the casters' camera, which OBS puts under this page. The wall
 * shows this same glass in its BRUIN (geometry.js den.nested.casters), so on
 * the wall there are no names: only the camera.
 *
 * The names go on the band in tape, the player TV's way (live.js Tapes: the
 * tag, the prefix over its corner, the pronouns under it), **once BRUIN is on
 * air**: after the camera's push in has come to rest on "Bair Commentary"
 * (the app's `bair-channel`: onAir is this channel and nothing is moving),
 * one caster after another, with the channel's number on the glass for a few
 * seconds. When it goes off air they come off at once: by then the picture
 * is the camera on the wall, where they don't show. With no word from OBS
 * (the app isn't connected to it, or Hundred Acres is on) the names just stay on.
 *
 * Up to two casters, one each side of the speaker; three or four, two a
 * side a size down (geometry.js casters.tapes). A caster with no tag has none.
 */
(function (root) {
  "use strict";

  const G = root.BairGeometry.casters;
  const L = root.BairLive;
  const P = root.BairParts;
  const $ = (sel) => document.querySelector(sel);
  const still = () => !document.body || document.body.classList.contains("no-animate") || !document.body.animate;

  const LAND_MS = 400;      // after the rest: the push in's last step (a short fade) is over
  const SLAP_GAP_MS = 260;  // between one caster's tapes and the next's
  const OSD_MS = 3500;      // the channel's number on the glass (a dwell: no tempo)

  // ── The glass: only the channel's number, under the plate ─────────────────

  const g = G.glass;
  Object.assign($(".tv-glass").style, {
    left: `${g.x}px`, top: `${g.y}px`, width: `${g.w}px`, height: `${g.h}px`,
    clipPath: `path('${P.tube(0, 0, g.w, g.h, g.r, g.w * g.bowX, g.h * g.bowY)}')`,
  });
  const osd = $(".tv-osd");
  Object.assign(osd.style, { left: `${G.osd.x}px`, top: `${G.osd.y}px` });
  let osdTimer = null;
  function showOsd() {
    clearTimeout(osdTimer);
    osd.classList.remove("off");
    osdTimer = setTimeout(() => osd.classList.add("off"), OSD_MS);
  }
  function hideOsd() { clearTimeout(osdTimer); osd.classList.add("off"); }

  // ── The names ──────────────────────────────────────────────────────────────

  const layer = $(".bair-layer.tapes");
  let casters = [];      // the casters with a tag, in order, at most four
  let layout = null;     // "two" | "four": the anchors the tapes are on
  let tapes = [];
  let up = false;        // the names are on
  let timers = [];

  /** The casters as the tapes' scoreboard: each one a side of its own, one "set" so a name edit reprints in place. */
  const board = () => ({ setId: "bair-casters", sides: casters.map((c) => ({ players: [c] })) });
  const layoutFor = (n) => (n > 2 ? "four" : "two");

  function build(name) {
    tapes.forEach((t) => t.clear());
    layout = name;
    tapes = G.tapes[name].map((a, i) => new L.Tapes(layer, { ...a, side: i }));
  }

  function clearAll() {
    timers.forEach(clearTimeout);
    timers = [];
    tapes.forEach((t) => t.clear());
  }

  /** Slap every name on, one caster after another, `wait` from now. */
  function slapAll(wait) {
    if (layoutFor(casters.length) !== layout) build(layoutFor(casters.length));
    tapes.forEach((t, i) => {
      if (still()) { t.update(board()); return; }
      timers.push(setTimeout(() => t.slapOn(board()), wait + i * SLAP_GAP_MS));
    });
  }

  /** The names changed while they're on: reprint, slap on or peel what changed; a new layout peels and starts over. */
  function redraw() {
    if (layoutFor(casters.length) === layout) { tapes.forEach((t) => t.update(board())); return; }
    timers.forEach(clearTimeout);
    timers = [];
    const gone = Math.max(0, ...tapes.map((t) => t.peelOff()));
    timers.push(setTimeout(() => slapAll(0), gone));
  }

  /** On air or not. `landed`: the camera has just come to rest here, so the names go on one by one. */
  function setUp(next, landed) {
    if (next === up) { if (up) redraw(); return; }
    up = next;
    clearAll();
    if (!up) { hideOsd(); return; }
    if (layoutFor(casters.length) !== layout) build(layoutFor(casters.length));
    if (landed) {
      if (!still()) showOsd();
      slapAll(LAND_MS);
    } else {
      tapes.forEach((t) => t.update(board()));   // the first draw: no slap
    }
  }

  // ── The app ────────────────────────────────────────────────────────────────

  let channel = null;    // the last bair-channel
  let ready = false;     // the first state is in
  const known = () => !!(channel && channel.show);
  const onAir = () => !known() || (channel.onAir === "casters" && !channel.moving);

  const ov = Overlay.connect({ tag: "bair-casters" });
  ov.select("casters", (list) => {
    casters = (list || []).filter((c) => String(c?.tag ?? "").trim()).slice(0, 4)
      .map((c) => ({ tag: c.tag, prefix: c.prefix, pronoun: c.pronoun }));
    if (up) redraw();
  });
  ov.on("bair-channel", (s) => {
    const was = channel ? onAir() : null;
    channel = s;
    const now = onAir();
    if (was === null) { if (ready) setUp(now, false); return; }
    setUp(now, now && !was && known());
  });
  ov.ready.then(() => {
    ready = true;
    setUp(onAir(), false);
  });

  // For poking at from OBS's devtools.
  root.BairCasters = { state: () => ({ up, layout, names: casters.map((c) => c.tag), onAir: onAir() }) };
})(window);
