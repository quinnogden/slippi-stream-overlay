/**
 * player-tv.js — /o/bair/player-tv: both player cameras on one charcoal-silver set.
 *
 * The case, the bevel, the cameras' glass and the chin's fixed parts are one
 * baked plate; on the chin go each side's sticker stack and name tapes, the
 * two score readouts, the round's channel window and the maker's badge, the
 * same live parts as the gameplay page (live.js) at the player TV's places
 * and finishes (teal phosphor, chrome). No screen card and no stats popup.
 *
 * Until phase 4 a doubles set shows each team's name on its tape and no
 * stickers, as on the gameplay page.
 */
(function (root) {
  "use strict";

  const G = root.BairGeometry.playerTv;
  const L = root.BairLive;
  const P = root.BairParts;

  const $ = (sel) => document.querySelector(sel);
  const tapes = G.tapes.map((a) => new L.Tapes($(".bair-layer.tapes"), a));
  const stickers = G.stickers.map((a) => new L.Stickers($(".bair-layer.stickers"), a));
  const controls = $(".bair-layer.controls");
  const readouts = G.readouts.map((r) => new L.Readout(controls, r));
  const channel = new L.Channel(controls, G.channel, "teal");
  const badge = new L.Badge(controls, G.badge, "chrome");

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
  });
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
  root.BairPlayerTv = { tapes, stickers, readouts, channel, badge };
})(window);
