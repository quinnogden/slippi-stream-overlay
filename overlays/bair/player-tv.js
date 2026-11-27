/**
 * player-tv.js — /o/bair/player-tv: both player cameras on one charcoal-silver set.
 *
 * The case, the bevel, the cameras' glass and the chin's fixed parts are one
 * baked plate; on the chin go each side's sticker stack and name tapes, the
 * two score readouts, the round's channel window and the maker's badge, the
 * same live parts as the gameplay page (live.js) at the player TV's places
 * and finishes (teal phosphor, chrome). No screen card.
 *
 * The glass changes channel (phase 6): the cameras both split down the
 * middle, or one player's on the whole glass (the app switches them in OBS,
 * lib/bair/player-tv-cams.js, on `bair-tv`), and the stats channel while the
 * stats popup is up (tv-stats.js), over whichever cameras are on. A change
 * is the set's own: the glass goes to black and static, the cameras switch
 * under the black (geometry.js TV_FLIP, the app's clock too), and the next
 * channel comes up with its number on the screen for a few seconds. All of
 * it is under the plate, so the glass's scanlines and shade lie over it.
 *
 * A doubles set shows each team's name on its tape and no stickers, as on
 * the gameplay page, and has no stats.
 */
(function (root) {
  "use strict";

  const G = root.BairGeometry.playerTv;
  const { TV_FLIP } = root.BairGeometry;
  const L = root.BairLive;
  const P = root.BairParts;

  const $ = (sel) => document.querySelector(sel);
  const tapes = G.tapes.map((a) => new L.Tapes($(".bair-layer.tapes"), a));
  const stickers = G.stickers.map((a) => new L.Stickers($(".bair-layer.stickers"), a));
  const controls = $(".bair-layer.controls");
  const readouts = G.readouts.map((r) => new L.Readout(controls, r));
  const channel = new L.Channel(controls, G.channel, "teal");
  const badge = new L.Badge(controls, G.badge, "chrome");
  const { at3 } = L;
  const { play } = Overlay.motion;
  const still = () => !document.body || document.body.classList.contains("no-animate") || !document.body.animate;

  // ── The glass ──────────────────────────────────────────────────────────────

  const glassBox = G.cams.glass;
  const glass = $(".tv-glass");
  Object.assign(glass.style, {
    left: `${glassBox.x}px`, top: `${glassBox.y}px`, width: `${glassBox.w}px`, height: `${glassBox.h}px`,
    clipPath: `path('${P.tube(0, 0, glassBox.w, glassBox.h, G.cams.radius, glassBox.w * 0.008, glassBox.h * 0.014)}')`,
  });
  const divider = $(".tv-divider");
  const [camL] = root.BairGeometry.splitCams(G.cams);
  Object.assign(divider.style, { left: `${camL.w}px`, width: `${G.cams.divider}px` });
  const statsEl = $(".tv-stats");
  const osd = $(".tv-osd");
  const blank = $(".tv-blank");
  const snow = $(".kd-static");

  const OSD_MS = 3500;   // the channel's number on screen after a change (a dwell: no tempo)
  let view = "both";     // the cameras the app has on (bair-tv)
  let tvSeq = null;      // its last change seen: null until the first, which draws without a flip
  let statsUp = false;   // the stats popup is up, with stats
  let shown = null;      // what the glass shows: "stats" or a view
  let statsKey = "";     // what the stats screen was drawn from
  const latest = { setStats: null, shot: null };
  let revealTimer = null, osdTimer = null, covered = false;

  const target = () => (statsUp ? "stats" : view);

  function drawStats() {
    const mode = latest.shot?.mode === "set" ? "set" : "game";
    const key = JSON.stringify([latest.setStats, mode, sb?.sides?.map((x) => [x.players?.[0]?.prefix, x.players?.[0]?.tag])]);
    if (key === statsKey) return;
    statsKey = key;
    const built = root.BairTvStats.build(latest.setStats, sb, mode);
    statsEl.replaceChildren(...(built ? [built.el] : []));
    if (built) built.fit();
  }

  /** Put `t` on the glass at once: the divider for both cameras, the stats screen or nothing. */
  function draw(t) {
    shown = t;
    divider.classList.toggle("off", t !== "both");
    statsEl.classList.toggle("off", t !== "stats");
    if (t === "stats") drawStats();
  }

  function showOsd(t) {
    clearTimeout(osdTimer);
    if (t === "stats") { osd.classList.add("off"); return; }
    const side = t === "left" ? 0 : t === "right" ? 1 : null;
    $(".tv-osd-ch").textContent = side == null ? "CH 04" : `CH 04-${side + 1}`;
    const p = side == null ? null : sb?.sides?.[side]?.players?.[0];
    const name = $(".tv-osd-name");
    name.replaceChildren();
    if (p?.prefix?.trim()) name.appendChild(Overlay.h("span", "tv-osd-prefix", p.prefix.trim().toUpperCase()));
    if (p?.tag) name.appendChild(document.createTextNode(p.tag.toUpperCase()));
    osd.classList.remove("off");
    osdTimer = setTimeout(() => osd.classList.add("off"), OSD_MS);
  }

  /**
   * Change channel: black and static over the glass, then the next channel
   * `revealAtMs` after the last change asked for (a second change while the
   * glass is black waits out the cameras' switch again).
   */
  function change() {
    const t = target();
    if (shown === null || still()) { draw(t); return; }
    if (t === shown && !covered) return;
    if (!covered) {
      covered = true;
      snow.classList.add("on");
      play(blank, [{ opacity: 0 }, { opacity: 1 }], { duration: at3(TV_FLIP.coverMs), easing: "ease-out", fill: "forwards" });
      play(snow, [{ opacity: 0 }, { opacity: 0.5 }], { duration: at3(TV_FLIP.coverMs), fill: "forwards" });
      osd.classList.add("off");
    }
    clearTimeout(revealTimer);
    revealTimer = setTimeout(reveal, at3(TV_FLIP.revealAtMs));
  }

  function reveal() {
    covered = false;
    const t = target();
    draw(t);
    const out = at3(TV_FLIP.doneMs - TV_FLIP.revealAtMs);
    play(blank, [{ opacity: 1 }, { opacity: 0 }], { duration: out, easing: "ease-in", fill: "forwards" });
    play(snow, [{ opacity: 0.5 }, { opacity: 0.7, offset: 0.3 }, { opacity: 0 }], { duration: out, fill: "forwards" });
    setTimeout(() => snow.classList.remove("on"), out);
    if (t === "stats") {
      play(statsEl, [
        { transform: "translateY(-12%) skewX(2deg)", filter: "brightness(1.9)", opacity: 0.2 },
        { transform: "translateY(2%) skewX(0deg)", filter: "brightness(1.1)", opacity: 1, offset: 0.6 },
        { transform: "translateY(0%) skewX(0deg)", filter: "brightness(1)", opacity: 1 },
      ], { duration: at3(460), easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
    }
    showOsd(t);
  }

  let sb = null;
  let liveGame = false;   // a game is on: its character is a sticker already

  function drawSets() {
    tapes.forEach((t) => t.update(sb));
    stickers.forEach((s) => s.update(sb, liveGame));
  }

  const ov = Overlay.connect({ tag: "bair-player-tv" });
  ov.select("scoreboard", (s) => {
    sb = s;
    drawSets();
    readouts.forEach((r, i) => r.set(s?.sides?.[i]?.score ?? 0));
    channel.set(s?.round, s?.bestOfLabel);
    onStats();
  });

  // The stats channel: up while the popup is, and there are stats to show.
  function onStats() {
    const up = !!(latest.shot?.shown && latest.setStats?.available && !sb?.isDoubles);
    if (up && shown === "stats") drawStats();   // new numbers, or the other reading: redrawn in place
    if (up === statsUp) return;
    statsUp = up;
    change();
  }
  ov.select("setStats", (d) => { latest.setStats = d; onStats(); });
  ov.select("statsShot", (s) => { latest.shot = s; onStats(); });
  ov.on("bair-tv", (t) => {
    if (!t || !["both", "left", "right"].includes(t.view)) return;
    const fresh = tvSeq !== null && t.seq !== tvSeq;
    tvSeq = t.seq;
    view = t.view;
    // Under the stats the cameras just switch: the glass changes when the stats go.
    if (statsUp) return;
    if (fresh) change();
    else draw(view);
  });
  ov.ready.then(() => { if (shown === null) draw(target()); });
  ov.select("tournament", (t) => badge.set(P.editionOf(t?.name)));
  // As on the gameplay page: wait a moment for the patch that carries the
  // game's characters (or the recorded game) before redrawing the stickers.
  let gameTimer = null;
  const afterPatch = (on, wait) => {
    clearTimeout(gameTimer);
    gameTimer = setTimeout(() => { liveGame = on; drawSets(); }, wait);
  };
  ov.on("game:start", () => afterPatch(true, 300));
  ov.on("game:end", () => afterPatch(false, 1500));

  // For poking at from OBS's devtools.
  root.BairPlayerTv = { tapes, stickers, readouts, channel, badge, state: () => ({ view, statsUp, shown, covered }) };
})(window);
