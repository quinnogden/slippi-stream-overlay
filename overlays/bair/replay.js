/**
 * replay.js — /o/bair/replay: URSA, the replay TV.
 *
 * The pearl set is one baked plate (plates/replay-tv.png) with a hole for
 * the glass. Under it OBS shows the clip three times, cropped from the clip
 * feed (lib/clips/feed.js; the scenes: app/scripts/bair-obs.js): the game in
 * the middle, each player's camera in its band. The app says which clip is
 * playing (`bair-replay`: lib/clips/clip-tv.js),
 * with each side's name and character at the save and the side whose combo
 * it was.
 *
 * On the glass, under the plate: the bands round the game and the cameras,
 * and each side's character under its camera as the stats
 * channel draws them, whenever a clip is playing: the wall's URSA shows them
 * too. On air only (the camera has come to rest on "Bair Replay", as BRUIN's
 * names): the channel's number on arrival, PLAY at each new clip, and the
 * players' names in tape on the chin, the combo's player marked with a gold
 * COMBO strip, peeled and slapped on again for each clip. With no word from
 * OBS they just stay on. The counter between the names is which clip of how
 * many is playing.
 */
(function (root) {
  "use strict";

  const BG = root.BairGeometry;
  const G = BG.replay;
  const L = root.BairLive;
  const P = root.BairParts;
  const $ = (sel) => document.querySelector(sel);
  const still = () => !document.body || document.body.classList.contains("no-animate") || !document.body.animate;

  const LAND_MS = 400;      // after the rest: the push in's last step (a short fade) is over
  const SLAP_GAP_MS = 260;  // between one side's tapes and the other's
  const OSD_MS = 3500;      // the channel's number on the glass (a dwell: no tempo)
  const PLAY_MS = 3000;     // PLAY at each new clip (a dwell)
  /** Packs to draw the characters from, best first (the stats channel's). */
  const PACKS = ["full", "CSProject_MeleeFull", "CSProject_AltFull"];

  // ── The glass, under the plate ─────────────────────────────────────────────

  const g = G.glass;
  const px = (n) => `${Math.round(n * 10) / 10}px`;
  Object.assign($(".tv-glass").style, {
    left: px(g.x), top: px(g.y), width: px(g.w), height: px(g.h),
    clipPath: `path('${P.tube(0, 0, g.w, g.h, g.r, g.w * g.bowX, g.h * g.bowY)}')`,
  });
  // The bands: the glass less the game and the two cameras (the feed's are clean rectangles).
  const rect = (r) => `M${r.x} ${r.y} H${r.x + r.w} V${r.y + r.h} H${r.x} Z`;
  $(".ursa-bands").style.clipPath = `path(evenodd, '${[{ x: 0, y: 0, w: g.w, h: g.h }, G.game, ...G.cams].map(rect).join(" ")}')`;
  ["l", "r"].forEach((s, i) => {
    const c = G.cams[i], b = G.bands[i];
    Object.assign($(`.ursa-cam.${s}`).style, { left: px(c.x), top: px(c.y), width: px(c.w), height: px(c.h) });
    Object.assign($(`.ursa-por.${s}`).style, { left: px(b.x), top: px(G.portraits.top), width: px(b.w), height: px(g.h - G.portraits.top) });
  });
  const osd = $(".tv-osd"), play = $(".ursa-play");
  Object.assign(osd.style, { left: px(G.osd.x), top: px(G.osd.y) });
  Object.assign(play.style, { right: px(G.play.right), top: px(G.play.y) });
  Object.assign($(".ursa-counter").style, { left: px(G.counter.x), top: px(G.counter.y), width: px(G.counter.w), height: px(G.counter.h) });

  const timers = { osd: null, play: null };
  function flash(el, key, ms) {
    clearTimeout(timers[key]);
    el.classList.remove("off");
    timers[key] = setTimeout(() => el.classList.add("off"), ms);
  }
  function hide(el, key) { clearTimeout(timers[key]); el.classList.add("off"); }

  // ── Each side's character ──────────────────────────────────────────────────

  function pick(portraits) {
    if (!portraits) return null;
    for (const id of PACKS) if (portraits[id]?.url) return portraits[id];
    return Object.values(portraits).find((p) => p?.url) ?? null;
  }

  /** A side's render, placed by its face under the camera's middle, looking in toward the game. */
  function drawPortrait(box, i, p) {
    box.replaceChildren();
    if (!p) return;
    const b = G.bands[i], c = G.cams[i];
    const s = p.k * G.portraits.zoom;
    const facesRight = (p.faces ?? "right") === "right";
    const mirror = i === 0 ? !facesRight : facesRight;
    const ex = (mirror ? p.w - p.eye[0] : p.eye[0]) * s, ey = p.eye[1] * s;
    const img = box.appendChild(document.createElement("img"));
    img.alt = "";
    img.src = p.url;
    Object.assign(img.style, {
      left: px(c.x + c.w / 2 - b.x - ex), top: px(G.portraits.faceY - G.portraits.top - ey),
      width: px(p.w * s), height: px(p.h * s), transform: mirror ? "scaleX(-1)" : "",
    });
  }

  const boxes = [$(".ursa-por.l"), $(".ursa-por.r")];
  function drawPortraits(clip) {
    boxes.forEach((box, i) => {
      const p = pick(clip?.sides?.[i]?.portraits);
      Overlay.swap(box, p ? p.url : "", () => drawPortrait(box, i, p), { motion: "phosphor" });
    });
  }

  // ── The counter ────────────────────────────────────────────────────────────

  const [nEl, ofEl] = document.querySelectorAll(".ursa-n");
  function drawCounter(r) {
    const known = r?.clip && r.index > 0;
    nEl.textContent = known ? String(r.index) : "–";
    ofEl.textContent = known ? String(r.count) : "–";
  }

  // ── The names ──────────────────────────────────────────────────────────────

  const layer = $(".bair-layer.tapes");
  const tapes = G.tapes.map((a) => new L.Tapes(layer, a));
  let replay = null;     // the last bair-replay
  let up = false;        // on air: the names and the OSD
  let timersUp = [];

  /** The clip as the tapes' scoreboard: one "set" per clip, so a new clip peels and slaps on again. */
  const board = () => {
    const c = replay?.clip;
    if (!c) return { setId: "bair-replay:none", sides: [] };
    return {
      setId: `bair-replay:${c.id}`,
      sides: c.sides.map((s, i) => ({ players: [{ tag: s.tag, prefix: s.prefix, pronoun: s.pronoun }], mark: c.combo === i ? "COMBO" : "" })),
    };
  };

  function clearUp() {
    timersUp.forEach(clearTimeout);
    timersUp = [];
    tapes.forEach((t) => t.clear());
  }

  /** On air or not. `landed`: the camera has just come to rest here, so the names go on one side after the other. */
  function setUp(next, landed) {
    if (next === up) return;
    up = next;
    clearUp();
    if (!up) { hide(osd, "osd"); hide(play, "play"); return; }
    if (landed && !still()) {
      flash(osd, "osd", OSD_MS);
      if (replay?.clip) flash(play, "play", PLAY_MS);
      tapes.forEach((t, i) => timersUp.push(setTimeout(() => t.slapOn(board()), LAND_MS + i * SLAP_GAP_MS)));
    } else {
      tapes.forEach((t) => t.update(board()));   // the first draw: no slap
    }
  }

  // ── The app ────────────────────────────────────────────────────────────────

  let channel = null;    // the last bair-channel
  let ready = false;     // the first state is in
  const known = () => !!(channel && channel.show);
  const onAir = () => !known() || (channel.onAir === "replay" && !channel.moving);

  const ov = Overlay.connect({ tag: "bair-replay" });
  ov.on("bair-replay", (r) => {
    const was = replay?.clip?.id ?? null;
    replay = r;
    drawPortraits(r?.clip);
    drawCounter(r);
    if (!up) return;
    tapes.forEach((t) => t.update(board()));
    if ((r?.clip?.id ?? null) !== was && r?.clip && !still()) flash(play, "play", PLAY_MS);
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
  root.BairReplay = { state: () => ({ up, onAir: onAir(), clip: replay?.clip?.id ?? null, index: replay?.index ?? 0, count: replay?.count ?? 0 }) };
})(window);
