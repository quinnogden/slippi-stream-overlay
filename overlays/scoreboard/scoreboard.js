/**
 * The scoreboard overlays — index.html (the Melee scoreboard) and
 * players.html (the thin name bar). One script for both: each draws only the
 * parts its markup has.
 *
 * Everything comes from the store's `scoreboard` section, including the live
 * character and costume — Slippi writes them to the store at game start.
 */
(function () {
  "use strict";

  const { h, text, swap, presence, reel, glide, squeeze, fitText, icon } = Overlay;
  const ov = Overlay.connect({ tag: "scoreboard" });

  const sides = [0, 1].map((i) => ({
    card:  document.querySelector(`.player[data-side="${i}"]`),
    chips: document.querySelector(`.chips[data-side="${i}"]`),
  }));
  const q = (root, sel) => (root ? root.querySelector(sel) : null);

  const roundEl = document.querySelector(".match .round");
  // Only index.html has the pill; players.html shows no best-of.
  const bestOfPill = document.querySelector(".best-of-pill");
  ScoreDigits.calibrate(document.querySelector(".score"));
  const ROUND_MIN_PX = 11; // below this the round stops being legible on stream

  ov.select("scoreboard", (sb) => {
    // A friendlies setup: only the round card, which says so. No blank names, no 0–0.
    for (const el of sides) {
      presence(el.card, !sb.friendlies, { hiddenClass: "away" });
      presence(el.chips, !sb.friendlies, { hiddenClass: "away" });
    }
    sb.sides.forEach((side, i) => drawSide(sides[i], side, sb.isDoubles, crewChip(sb.crew, i)));
    drawRound(sb.round || "");
    // The dock's "None" is an empty label, which hides the pill entirely.
    text(q(bestOfPill, ".text"), sb.bestOfLabel || "", { emptyOn: bestOfPill });
  });

  /* ── The logo makes way for the stats popup (players.html) ────────────────
     /o/set-stats's window comes down over the badge's place, so the badge
     sinks back into the round card — the way it rose out of it, under the
     card's edge and its own mask — while the window grows up out of the bar
     (set-stats.js holds the window WINDOW_IN_DELAY for it). Going down, the
     window clears and the badge climbs back out as it does: `backDelay` is
     about when the window's exit is mostly gone. Both pages get the same
     state patch, so the two halves start together. Down only when the popup
     is: shown, with stats to show (it never goes up without them).
     --logo-y is a registered property, so script can animate it; the CSS
     entrance stays as it is underneath (a script animation wins over it). */
  const logo = document.querySelector(".logo");
  const LOGO = { outMs: 280, inMs: 560, backDelay: 170 };
  const popup = { shown: false, available: false };
  let tucked = null;   // null until the first state: a page loaded under the popup starts tucked, unanimated
  let tuckAnims = [];
  let tuckQueued = false;

  function placeLogo() {
    tuckQueued = false;
    const want = popup.shown && popup.available;
    if (want === tucked) return;
    const first = tucked === null;
    tucked = want;
    if (first && !want) return;
    const instant = first || document.body.classList.contains("no-animate");
    const cs = getComputedStyle(logo);
    const y = (cs.getPropertyValue("--logo-y") || "").trim() || "0%";
    const op = cs.opacity || "1";
    tuckAnims.forEach((a) => a.cancel());
    const timing = (dur, delay) => ({
      duration: instant ? 0 : Overlay.motion.ms(dur),
      delay: instant ? 0 : Overlay.motion.ms(delay),
      easing: Overlay.motion.ease("out"),
      fill: "both",
    });
    tuckAnims = want
      ? [logo.animate([{ "--logo-y": y }, { "--logo-y": "100%" }], timing(LOGO.outMs, 0)),
         logo.animate([{ opacity: op }, { opacity: op, offset: 0.6 }, { opacity: "0" }], timing(LOGO.outMs, 0))]
      : [logo.animate([{ "--logo-y": y }, { "--logo-y": "0%" }], timing(LOGO.inMs, LOGO.backDelay)),
         logo.animate([{ opacity: op }, { opacity: "1" }], timing(LOGO.inMs, LOGO.backDelay))];
  }
  /** Both sections arrive in one state message: decide once they have. */
  function queueLogo() {
    if (!logo || !logo.animate || tuckQueued) return;
    tuckQueued = true;
    Promise.resolve().then(placeLogo);
  }
  ov.select("statsShot.shown", (v) => { popup.shown = !!v; queueLogo(); });
  ov.select("setStats.available", (v) => { popup.available = !!v; queueLogo(); });

  /** The round shrinks to fit the card instead of spilling past it. */
  function drawRound(round) {
    swap(roundEl, round, (node) => {
      node.textContent = round;
      node.classList.toggle("empty", !round);
      fitText(node, ROUND_MIN_PX);
    });
  }

  /**
   * A crew battle's crew name, for the chip under the player in. With nobody
   * in, the name card is the crew's name already, so the chip would repeat it.
   */
  function crewChip(crew, i) {
    return crew && crew.active[i] != null ? crew.teams[i].name : "";
  }

  /** A name card's pieces, made once so each can come and go on its own. */
  function nameParts(nameText) {
    if (nameText.__parts) return nameText.__parts;
    const sponsor = h("span", "sponsor empty");
    const prefix = h("span");
    sponsor.append(prefix);
    const tag = h("span", "tag");
    const losers = h("span", "losers empty", "L");
    nameText.replaceChildren(sponsor, tag, losers);
    glide(sponsor, tag, losers);
    return (nameText.__parts = { sponsor, prefix, tag, losers });
  }

  function drawSide(el, side, isDoubles, crewName) {
    const p = side.players[0] ?? {};

    // Name: sponsor prefix + tag in singles; the team name (or the tags) in
    // doubles. [L] in grand finals. Each piece changes on its own — a sponsor
    // or [L] comes and goes whole, a new tag swaps — and what's left slides
    // over to make room, as it does when the character icon beside it arrives.
    const prefix = isDoubles ? "" : p.prefix;
    const name = isDoubles
      ? side.teamName || side.players.map((x) => x.tag).filter(Boolean).join(" / ")
      : p.tag;
    const nameText = q(el.card, ".name .text");
    if (nameText) {
      const part = nameParts(nameText);
      text(part.prefix, prefix || "", { emptyOn: part.sponsor });
      swap(part.tag, name || "", (node) => {
        node.textContent = name || "";
        squeeze(nameText);
      });
      presence(part.losers, !!side.losers);
      nameText.classList.toggle("empty", !name);
      squeeze(nameText);
    }

    // Character: singles shows the icon (doubles has four, so none); doubles
    // shows the team colour swatch instead.
    const chars = q(el.card, ".character_container");
    const src = isDoubles ? null : icon(p.character);
    const color = isDoubles ? side.color : null;
    swap(chars, `${src}|${color}`, (node) => {
      node.replaceChildren();
      node.classList.toggle("team-color", !!color);
      if (color) node.style.setProperty("--team-color", color);
      else node.style.removeProperty("--team-color");
      if (src) {
        const img = h("img");
        img.src = src;
        img.alt = p.character?.name ?? "";
        node.append(h("div", "char"));
        node.lastChild.append(img);
      }
    });

    // The score turns like a reel in its clipped box: up for a game won,
    // down for one taken back.
    reel(q(el.card, ".score .text"), side.score, ScoreDigits.build, { clip: q(el.card, ".score") });

    const chip = q(el.chips, ".pronoun");
    text(q(chip, ".text"), isDoubles ? "" : p.pronoun, { emptyOn: chip });
    const crew = q(el.chips, ".crew");
    text(q(crew, ".text"), crewName, { emptyOn: crew, fit: 12 });
  }
})();
