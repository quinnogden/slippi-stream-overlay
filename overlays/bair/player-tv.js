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
 * middle, one player's on the whole glass, or the room camera (the app
 * switches them in OBS, lib/bair/player-tv-cams.js, on `bair-tv`), and the
 * stats channel while the stats popup is up (tv-stats.js), over whatever is
 * on. While the room is up the name tapes are peeled off; they go back on
 * as the cameras come back. On the wall the tapes and stickers are off
 * unless this is the channel picked (live.js picked()), and the channel
 * window and badge fade. A change
 * is the set's tuner change (live.js Tuner): the black rolls down over the
 * glass behind the roll bar and static comes up in one step; the cameras switch
 * under the black (geometry.js TV_FLIP, the app's clock too); then the black
 * rolls off downwards, the picture locks with a small lift, and the channel's
 * number is on the screen for a few seconds (with the player's name, ROOM or
 * STATS). It never shows on a glass that hasn't changed. The cameras are OBS's, under
 * this page, so only what's drawn over them moves. All of it is under the
 * plate, so the glass's scanlines and shade lie over it.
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
  const { at3, Tuner } = L;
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
  const flip = new L.GlassFlip(glass);

  const OSD_MS = 3500;   // the channel's number on screen after a change (a dwell: no tempo)
  /** Each picture's own channel: the cameras' match their hotkeys (Ctrl+Alt+7/8/9), and none is one of the wall's (0–6). */
  const CHANNEL = { both: "CH 07", left: "CH 08", right: "CH 09", stats: "CH 10", room: "CH 11" };
  let view = "both";     // what the app has on the glass (bair-tv): a camera view or the room
  let tvSeq = null;      // its last change seen: null until the first, which draws without a flip
  let statsUp = false;   // the stats popup is up, with stats
  let shown = null;      // what the glass shows: "stats" or a view
  let statsKey = "";     // what the stats screen was drawn from
  const latest = { setStats: null, shot: null };
  let osdTimer = null;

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
    const side = t === "left" ? 0 : t === "right" ? 1 : null;
    const label = { room: "ROOM", stats: "STATS" }[t] ?? null;
    $(".tv-osd-ch").textContent = CHANNEL[t] ?? CHANNEL.both;
    const p = side == null ? null : sb?.sides?.[side]?.players?.[0];
    const name = $(".tv-osd-name");
    name.replaceChildren();
    if (p?.prefix?.trim()) name.appendChild(Overlay.h("span", "tv-osd-prefix", p.prefix.trim().toUpperCase()));
    if (p?.tag) name.appendChild(document.createTextNode(p.tag.toUpperCase()));
    else if (label) name.textContent = label;
    osd.classList.remove("off");
    osdTimer = setTimeout(() => osd.classList.add("off"), OSD_MS);
  }

  /**
   * Change channel (live.js GlassFlip): the next one comes up `revealAtMs`
   * after the last change asked for, and its number once the picture locks.
   */
  function change() {
    const t = target();
    if (shown === null || still()) { draw(t); return; }
    if (t === shown && !flip.covered) return;
    if (!flip.covered) osd.classList.add("off");
    flip.change({
      reveal: () => { const next = target(); draw(next); if (next === "stats") Tuner.tuneIn(statsEl, at3(460)); },
      locked: () => showOsd(shown),
    });
  }

  let sb = null;
  let liveGame = false;   // a game is on: its character is a sticker already
  let roomUp = false;     // the room is on the glass: the labels are off
  let away = false;       // another channel is picked (live.js picked()): the labels are off
  let slapTimer = null;
  const labelsOn = () => !roomUp && !away;

  function drawSets() {
    if (!labelsOn()) return;
    tapes.forEach((t) => t.update(sb));
    stickers.forEach((s) => s.update(sb, liveGame));
  }

  /**
   * The labels (the name tapes and the sticker stacks, always together) off
   * or back on, after the room or another channel's turn changed whether
   * they're wanted: `animate` peels them, or lays them on `after` ms from now
   * in live.js's rhythm (the right side after the left); else at once.
   */
  function putLabels(was, animate, after) {
    if (labelsOn() === was) return;
    clearTimeout(slapTimer);
    const moving = animate && !still();
    if (!labelsOn()) {
      tapes.forEach((t) => (moving ? t.peelOff() : t.clear()));
      stickers.forEach((s) => (moving ? s.peelOff() : s.clear()));
      return;
    }
    if (!moving) {
      tapes.forEach((t) => { t.clear(); t.update(sb); });
      stickers.forEach((s) => { s.clear(); s.update(sb, liveGame); });
      return;
    }
    slapTimer = setTimeout(() => {
      if (!labelsOn()) return;
      tapes.forEach((t) => t.slapOn(sb));
      stickers.forEach((s) => s.slapOn(sb, liveGame));
    }, after);
  }

  /** The room up or down: the labels go back on once the cameras are back on the glass. */
  function roomLabels(on, animate) {
    const was = labelsOn();
    roomUp = on;
    putLabels(was, animate, at3(TV_FLIP.doneMs));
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
    if (!t || !["both", "left", "right", "room"].includes(t.view)) return;
    const fresh = tvSeq !== null && t.seq !== tvSeq;
    tvSeq = t.seq;
    view = t.view;
    roomLabels(view === "room", fresh);
    // Under the stats the cameras just switch: the glass changes when the stats go.
    if (statsUp) return;
    if (fresh) change();
    else draw(view);
  });
  ov.ready.then(() => { if (shown === null) draw(target()); });
  L.picked(ov, "playerTv", (picked, animate) => {
    const was = labelsOn();
    away = !picked;
    putLabels(was, animate, 0);
  });
  L.hiss(ov, "playerTv");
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
  root.BairPlayerTv = { tapes, stickers, readouts, channel, badge, state: () => ({ view, statsUp, shown, covered: flip.covered }) };
})(window);
