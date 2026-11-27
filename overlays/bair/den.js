/**
 * den.js — /o/bair/den: the TV wall.
 *
 * Everything on the wall is the baked plate (plates/den.png) except what's
 * live: the sets that show a real scene or a feed are OBS's (the page leaves
 * them dark, or holes), and the boombox deck's screen, which this page
 * prints under the plate's glass: STARTING SOON with the tournament's name,
 * then BE RIGHT BACK once the event's first set is under way
 * (BairParts.denSign). A change is the phosphor swap.
 */
(function (root) {
  "use strict";

  const G = root.BairGeometry.den;
  const P = root.BairParts;

  const deck = document.querySelector(".bair-deck");
  const top = deck.querySelector(".deck-top"), name = deck.querySelector(".deck-name");
  const s = G.screens.deck;
  Object.assign(deck.style, { left: `${s.x}px`, top: `${s.y}px`, width: `${s.w}px`, height: `${s.h}px`, background: G.deck.bg });

  const state = {};
  function draw() {
    const sign = P.denSign(state);
    Overlay.swap(top, sign.top, () => { top.textContent = sign.top; }, { motion: "phosphor" });
    Overlay.swap(name, sign.name, () => {
      name.textContent = sign.name;
      Overlay.fitText(name, 8);
    }, { motion: "phosphor" });
  }

  const ov = Overlay.connect({ tag: "bair-den" });
  for (const key of ["tournament", "bracket", "scoreboard"]) {
    ov.select(key, (v) => { state[key] = v; draw(); });
  }

  // For poking at from OBS's devtools.
  root.BairDen = { deck, sign: () => P.denSign(state) };
})(window);
