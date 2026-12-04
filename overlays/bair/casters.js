/**
 * casters.js — /o/bair/casters: BRUIN, the commentary TV.
 *
 * The graphite TV/DVD combo is one baked plate (plates/casters-tv.png) with
 * a hole for the casters' camera, which OBS puts under this page. The wall
 * nests this whole scene as its BRUIN (geometry.js den.nested.casters, phase 7).
 *
 * The names go on the band in tape, the player TV's way (live.js Tapes: the
 * tag, the prefix over its corner, the pronouns under it), on the wall as on
 * air.
 *
 * The glass changes channel to the room camera and back (the app switches it
 * in OBS, lib/bair/casters-cam.js, on `bair-casters`): the player TV's tuner
 * change (live.js GlassFlip), and the channel's number on the glass for a few
 * seconds once the picture locks, with ROOM or COMMENTARY. It never shows on
 * a glass that hasn't changed. The names peel off as the room comes up and
 * go back on once the casters are back.
 *
 * Up to two casters, one each side of the speaker; three or four, two a
 * side a size down (geometry.js casters.tapes). A caster with no tag has none.
 */
(function (root) {
  "use strict";

  const G = root.BairGeometry.casters;
  const { TV_FLIP } = root.BairGeometry;
  const L = root.BairLive;
  const P = root.BairParts;
  const $ = (sel) => document.querySelector(sel);
  const still = () => !document.body || document.body.classList.contains("no-animate") || !document.body.animate;

  const SLAP_GAP_MS = 260;  // between one caster's tapes and the next's
  const OSD_MS = 3500;      // the channel's number on the glass (a dwell: no tempo)

  // ── The glass: the room camera's flip and the channel's number, under the plate ──

  const g = G.glass;
  const glass = $(".tv-glass");
  Object.assign(glass.style, {
    left: `${g.x}px`, top: `${g.y}px`, width: `${g.w}px`, height: `${g.h}px`,
    clipPath: `path('${P.tube(0, 0, g.w, g.h, g.r, g.w * g.bowX, g.h * g.bowY)}')`,
  });
  const flip = new L.GlassFlip(glass);
  const osd = $(".tv-osd");
  Object.assign(osd.style, { left: `${G.osd.x}px`, top: `${G.osd.y}px` });
  let osdTimer = null;
  function showOsd() {
    clearTimeout(osdTimer);
    $(".tv-osd-name").textContent = room ? "ROOM" : "COMMENTARY";
    osd.classList.remove("off");
    osdTimer = setTimeout(() => osd.classList.add("off"), OSD_MS);
  }
  function hideOsd() { clearTimeout(osdTimer); osd.classList.add("off"); }

  // ── The names ──────────────────────────────────────────────────────────────

  const layer = $(".bair-layer.tapes");
  let casters = [];      // the casters with a tag, in order, at most four
  let layout = null;     // "two" | "four": the anchors the tapes are on
  let tapes = [];
  let timers = [];
  let room = false;      // the room is on the glass: the names are off

  /** The casters as the tapes' scoreboard: each one a side of its own, one "set" so a name edit reprints in place. */
  const board = () => ({ setId: "bair-casters", sides: casters.map((c) => ({ players: [c] })) });
  const layoutFor = (n) => (n > 2 ? "four" : "two");

  function build(name) {
    tapes.forEach((t) => t.clear());
    layout = name;
    tapes = G.tapes[name].map((a, i) => new L.Tapes(layer, { ...a, side: i }));
  }

  function stopTimers() { timers.forEach(clearTimeout); timers = []; }

  /** Slap every name on, one caster after another, `after` ms from now. */
  function slapAll(after = 0) {
    build(layoutFor(casters.length));
    tapes.forEach((t, i) => {
      if (still()) { t.update(board()); return; }
      timers.push(setTimeout(() => { if (!room) t.slapOn(board()); }, after + i * SLAP_GAP_MS));
    });
  }

  /** The names changed: reprint, slap on or peel what changed; a new layout peels and starts over. */
  function redraw() {
    if (room) return;   // they go on with the casters' camera
    if (layoutFor(casters.length) === layout) { tapes.forEach((t) => t.update(board())); return; }
    stopTimers();
    const gone = Math.max(0, ...tapes.map((t) => t.peelOff()));
    timers.push(setTimeout(() => slapAll(), gone));
  }

  /** The names off for the room (peeled, or at once), and back on after it once the casters are on the glass. */
  function roomTapes(animate) {
    stopTimers();
    if (room) { tapes.forEach((t) => (animate && !still() ? t.peelOff() : t.clear())); return; }
    if (animate && !still()) slapAll(L.at3(TV_FLIP.doneMs));
    else { build(layoutFor(casters.length)); tapes.forEach((t) => t.update(board())); }
  }

  // ── The app ────────────────────────────────────────────────────────────────

  let ready = false;     // the first state is in
  let seq = null;        // the last room change seen: null until the first, which draws without a flip

  const ov = Overlay.connect({ tag: "bair-casters" });
  ov.select("casters", (list) => {
    casters = (list || []).filter((c) => String(c?.tag ?? "").trim()).slice(0, 4)
      .map((c) => ({ tag: c.tag, prefix: c.prefix, pronoun: c.pronoun }));
    if (ready) redraw();
  });
  ov.on("bair-casters", (s) => {
    if (!s || typeof s.room !== "boolean") return;
    const fresh = seq !== null && s.seq !== seq;
    seq = s.seq;
    if (s.room === room) return;
    room = s.room;
    if (!ready) return;   // the first draw puts the names on or leaves them off
    roomTapes(fresh);
    if (!fresh || still()) return;
    hideOsd();
    flip.change({ reveal: () => {}, locked: showOsd });
  });
  ov.ready.then(() => {
    ready = true;
    build(layoutFor(casters.length));
    if (!room) tapes.forEach((t) => t.update(board()));   // the first draw: no slap
  });

  // For poking at from OBS's devtools.
  root.BairCasters = { state: () => ({ layout, names: casters.map((c) => c.tag), room, covered: flip.covered }) };
})(window);
