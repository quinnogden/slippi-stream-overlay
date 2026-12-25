/**
 * /o/multi — two to four Wiis on stream at once.
 *
 * Drawn from the `multi` event alone (app/lib/setups/multi.js): { covered,
 * cells: [{ id, card, scoreboard }] }, the big one first. One message has every
 * cell, so no cell ever shows one Wii's names and another's score.
 *
 * Which Wii is in which place, or how many there are, only ever changes behind the
 * curtain: `covered` brings it down, OBS moves its pictures, and the message after
 * that is drawn at once, unseen, before it lifts. A score, a round or a name that
 * changes in place turns or swaps as on the scoreboard.
 *
 * `card`: there's no picture of that Wii, so its cell is a score card.
 * ?guides=1 outlines each hole.
 */
(function () {
  "use strict";

  const { h, text, swap, reel, presence, squeeze, fitText, icon, param } = Overlay;
  const { FRAME, layout } = MultiGeometry;
  const ov = Overlay.connect({ tag: "multi" });

  const q = (sel) => document.querySelector(sel);
  const backdrop = q(".backdrop");
  const cellsEl = q(".cells");
  if (param("guides")) document.body.classList.add("guides");

  const ROUND_MIN = 11; // px a round's name is never drawn smaller than

  let cells = [];      // the drawn ones, in place
  let drawnFor = null; // which Wiis are where, as drawn

  ov.on("multi", (m) => {
    const now = m.cells.map((c) => c.id).join();
    if (!m.covered && now !== drawnFor) build(m.cells);
    if (now === drawnFor) m.cells.forEach((c, i) => draw(cells[i], c));
    document.body.classList.toggle("covered", m.covered);
  });

  ov.select("tournament", (t) => {
    text(q(".event-name"), t ? t.name : "", { fit: 18 });
    text(q(".event-kind"), t ? t.eventName : "", { fit: 14 });
  });

  // ── The places ──────────────────────────────────────────────────────────────

  const at = (el, r) => Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });

  /** Everything but the holes, as a clip path (a rounded one per picture). */
  function around(holes, radius) {
    const hole = ({ x, y, w, h: tall }) => {
      const r = Math.min(radius, w / 2, tall / 2);
      return `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + tall - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + tall}`
        + `H${x + r}A${r} ${r} 0 0 1 ${x} ${y + tall - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
    };
    return `path(evenodd, "M0 0H${FRAME.w}V${FRAME.h}H0Z${holes.map(hole).join("")}")`;
  }

  /** The cells from nothing: another Wii in a place, or another number of them. */
  function build(list) {
    drawnFor = list.map((c) => c.id).join();
    const places = list.length > 1 ? layout(list.length) : { cells: [], title: null };
    const radius = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--border-radius")) || 0;
    backdrop.style.clipPath = around(places.cells.map((p) => p.game), radius);
    const event = q(".event");
    event.hidden = !places.title;
    if (places.title) {
      at(event, places.title);
      event.classList.toggle("line", places.title.h < 100);
      for (const el of event.querySelectorAll(".text")) fitText(el, 14);
    }
    room?.disconnect(); // the old cells are gone
    cells = places.cells.map((p, i) => cell(p, i === 0));
    cellsEl.replaceChildren(...cells.map((c) => c.el));
  }

  /** One Wii's place: the ring round its picture, its board beside or under it, and its score card over both. */
  function cell(place, big) {
    const el = h("div", big ? "cell big" : "cell");
    const ring = h("div", "ring");
    const info = h("div", `info ${place.form}`);
    const card = h("div", `card ${place.form}`);
    at(ring, place.game);
    at(info, place.info);
    at(card, place.box);
    const boards = { info: board(info), card: board(card) };
    el.append(ring, info, card);
    return { el, card, boards };
  }

  const room = typeof ResizeObserver === "function"
    ? new ResizeObserver((seen) => { for (const mid of new Set(seen.map((e) => e.target.closest(".mid")))) fitText(mid?.querySelector(".round"), ROUND_MIN); })
    : null;

  /** The two sides with the round and best-of between them. */
  function board(host) {
    const sides = [0, 1].map((i) => {
      const el = h("div", `side p${i + 1}`);
      const chars = h("div", "chars");
      const name = h("div", "name");
      const nameText = h("span", "text");
      const sponsor = h("span", "sponsor empty");
      const prefix = h("span");
      const tag = h("span", "tag");
      const losers = h("span", "losers empty", "L");
      sponsor.append(prefix);
      nameText.append(sponsor, tag, losers);
      name.append(nameText);
      const score = h("div", "score");
      const digits = h("span", "text");
      score.append(digits);
      el.append(chars, name, score);
      return { el, chars, nameText, sponsor, prefix, tag, losers, score, digits };
    });
    const mid = h("div", "mid");
    const round = h("span", "text round");
    const bestOf = h("span", "best-of");
    const bestOfText = h("span", "text");
    bestOf.append(bestOfText);
    mid.append(round, bestOf);
    // A score card is drawn while it's hidden, with no width to fit a name to; and
    // the best-of beside the name takes its share of the line whenever it changes.
    room?.observe(mid);
    room?.observe(bestOf);
    const idle = h("span", "text idle");
    host.append(sides[0].el, mid, sides[1].el, idle);
    return { host, sides, round, bestOf, bestOfText, idle };
  }

  // ── What's in them ──────────────────────────────────────────────────────────

  function draw(c, { card, scoreboard }) {
    if (!c) return;
    presence(c.card, card, { hiddenClass: "off" });
    for (const b of Object.values(c.boards)) drawBoard(b, scoreboard);
  }

  /** What a side is called: the player, or in doubles the team or both players. */
  const nameOf = (side, doubles) => (doubles ? side.teamName || side.players.map((p) => p.tag).filter(Boolean).join(" / ") : side.players[0]?.tag) || "";

  function drawBoard(b, sb) {
    // Nobody is on that Wii's scoreboard: two blank names and 0–0 would say there is.
    b.idle.textContent = sb.friendlies ? "Friendlies" : "Between sets";
    b.host.classList.toggle("nobody", !sb.sides.some((s) => nameOf(s, sb.isDoubles) || s.score));
    swap(b.round, sb.round || "", (node) => {
      node.textContent = sb.round || "";
      node.classList.toggle("empty", !sb.round);
      fitText(node, ROUND_MIN);
    });
    text(b.bestOfText, sb.bestOfLabel || "", { emptyOn: b.bestOf });
    sb.sides.forEach((side, i) => drawSide(b.sides[i], side, sb.isDoubles));
  }

  function drawSide(el, side, doubles) {
    const p = side.players[0] || {};
    const name = nameOf(side, doubles);
    text(el.prefix, doubles ? "" : p.prefix || "", { emptyOn: el.sponsor });
    swap(el.tag, name, (node) => {
      node.textContent = name;
      squeeze(el.nameText);
    });
    presence(el.losers, !!side.losers);
    squeeze(el.nameText);

    // Singles: the character. Doubles has four, so the team's colour.
    const src = doubles ? null : icon(p.character);
    const color = doubles ? side.color : null;
    swap(el.chars, `${src}|${color}`, (node) => {
      node.replaceChildren();
      node.classList.toggle("empty", !src && !color);
      if (src) {
        const img = h("img");
        img.src = src;
        img.alt = p.character?.name ?? "";
        node.append(img);
      } else if (color) {
        const swatch = h("i", "team");
        swatch.style.background = color;
        node.append(swatch);
      }
    });
    reel(el.digits, side.score, ScoreDigits.build, { clip: el.score });
  }

  // The digits' ink is measured on a score box, whatever is drawn so far.
  const probe = h("div", "score probe");
  document.body.append(probe);
  ScoreDigits.calibrate(probe).finally(() => probe.remove());
})();
