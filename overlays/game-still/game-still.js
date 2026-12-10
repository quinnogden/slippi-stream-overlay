/**
 * The still card: who's playing, from the scoreboard (names, round). The
 * logo is the pack's, in CSS. A crew battle shows each crew's player in, as
 * the scoreboard does; doubles the team names or the tags.
 */
(function () {
  "use strict";

  const { swap } = Overlay;
  const ov = Overlay.connect({ tag: "game-still" });

  const left = document.querySelector(".name.left");
  const right = document.querySelector(".name.right");
  const match = document.querySelector(".match");
  const round = document.querySelector(".round");

  function nameOf(side, isDoubles) {
    if (!side) return "";
    const players = side.players || [];
    if (isDoubles) return side.teamName || players.map((p) => p.tag).filter(Boolean).join(" / ");
    return players[0]?.tag || "";
  }

  ov.select("scoreboard", (sb) => {
    const a = nameOf(sb?.sides?.[0], sb?.isDoubles);
    const b = nameOf(sb?.sides?.[1], sb?.isDoubles);
    swap(match, JSON.stringify([a, b]), () => {
      left.textContent = a;
      right.textContent = b;
      match.classList.toggle("empty", !a && !b);
    });
    const r = String(sb?.round || "").trim();
    swap(round, r, (node) => {
      node.textContent = r;
      node.classList.toggle("empty", !r);
    });
  });
})();
