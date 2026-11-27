/**
 * gameplay.js — /o/bair/gameplay: the singles gameplay frame.
 *
 * The tube's bezel around the game and the walnut panel beside it are one
 * baked plate; on it go the screen card (the side cards, on the shared
 * engine), each side's name tapes and sticker stack, the two score knobs,
 * the round's channel window and the maker's badge. Everything comes from
 * the app's state: the scoreboard, the tournament, the stats and the stats
 * popup's numbers, plus the live game (a sticker goes on when a game starts).
 *
 * The doubles layout is phase 4 of docs/BAIR.md; until then a doubles set
 * shows each team's name on its tape and no stickers.
 */
(function (root) {
  "use strict";

  const G = root.BairGeometry.gameplay;
  const L = root.BairLive;
  const P = root.BairParts;

  const $ = (sel) => document.querySelector(sel);
  const tapes = G.tapes.map((a) => new L.Tapes($(".bair-layer.tapes"), a));
  const stickers = G.stickers.map((a) => new L.Stickers($(".bair-layer.stickers"), a));
  const controls = $(".bair-layer.controls");
  const knobs = G.knobs.map((k) => new L.Knob(controls, k));
  const channel = new L.Channel(controls, G.channel);
  const badge = new L.Badge(controls, G.badge);
  const screen = root.BairScreenCard.mount($(".bair-screen"), G.card);

  let sb = null;
  let liveGame = false;   // a game is on: its character is a sticker already

  function drawSets() {
    tapes.forEach((t) => t.update(sb));
    stickers.forEach((s) => s.update(sb, liveGame));
  }

  const ov = Overlay.connect({ tag: "bair-gameplay" });
  screen.connect(ov);
  ov.select("scoreboard", (s) => {
    sb = s;
    drawSets();
    knobs.forEach((k, i) => k.set(s?.sides?.[i]?.score ?? 0));
    channel.set(s?.round, s?.bestOfLabel);
  });
  ov.select("tournament", (t) => badge.set(P.editionOf(t?.name)));
  // game:start is sticky, so a source loaded mid-game hears it too. Each
  // waits a moment for the scoreboard: the event can land before the state
  // patch that carries the game's characters (or, at the end, the recorded
  // game), and drawing in between would peel a sticker and stick it again.
  let gameTimer = null;
  const afterPatch = (on, wait) => {
    clearTimeout(gameTimer);
    gameTimer = setTimeout(() => { liveGame = on; drawSets(); }, wait);
  };
  ov.on("game:start", () => afterPatch(true, 300));
  ov.on("game:end", () => afterPatch(false, 1500));

  // For poking at from OBS's devtools.
  root.BairGameplay = { tapes, stickers, knobs, channel, badge, screen };
})(window);
