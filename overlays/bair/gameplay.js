/**
 * gameplay.js — /o/bair/gameplay: the gameplay frame, singles or doubles.
 *
 * The tube's bezel around the game and the walnut panel beside it are one
 * baked plate per layout; on each go its live parts. Singles: the screen
 * card, each side's name tapes and sticker stack, the two score knobs, the
 * round's channel window and the maker's badge. Doubles: a team screen per
 * team with its colour on the lip, each team's tapes (two tags and the (L)),
 * a smaller screen card, the knobs, the channel window and the badge; no
 * stickers. Everything comes from the app's state, plus the live game (a
 * sticker goes on when a game starts).
 *
 * The set on the scoreboard picks the layout. A change peels the old
 * layout's tapes, crossfades the panel (the old one fading off the new,
 * which is already whole underneath, so the bezel never dims) and slaps the
 * new tapes on. The app turns the OBS cams over on the same clock
 * (geometry.js LAYOUT_SWAP; lib/bair/gameplay-cams.js).
 *
 * On the wall the labels are off unless this is the channel picked
 * (live.js picked()): the tapes and stickers peel as the camera pulls back
 * and go on again as it pushes in; the channel window and badge fade. The
 * player TV, stacked on it, counts as this channel: going between the two
 * leaves them on.
 */
(function (root) {
  "use strict";

  const GEO = root.BairGeometry;
  const L = root.BairLive;
  const P = root.BairParts;

  const $ = (sel) => document.querySelector(sel);
  const still = () => document.body.classList.contains("no-animate") || !document.body.animate;

  function build(name, G, compact) {
    const el = $(`.bair-layout.${name}`);
    const q = (sel) => el.querySelector(sel);
    const controls = q(".bair-layer.controls");
    return {
      el,
      tapes: G.tapes.map((a) => new L.Tapes(q(".bair-layer.tapes"), a)),
      stickers: (G.stickers ?? []).map((a) => new L.Stickers(q(".bair-layer.stickers"), a)),
      lips: Array.isArray(G.cams) ? G.cams.map((c) => new L.TeamLip(q(".bair-layer.lips"), c)) : [],
      knobs: G.knobs.map((k) => new L.Knob(controls, k)),
      channel: new L.Channel(controls, G.channel),
      badge: new L.Badge(controls, G.badge),
      screen: root.BairScreenCard.mount(q(".bair-screen"), G.card, { compact }),
    };
  }
  const layouts = {
    singles: build("singles", GEO.gameplay, false),
    doubles: build("doubles", GEO.gameplayDoubles, true),
  };
  const all = Object.values(layouts);

  let sb = null;
  let liveGame = false;   // a game is on: its character is a sticker already
  let on = null;          // the layout showing
  let switching = false;  // a layout change is under way: its end draws the latest
  let away = false;       // another channel is picked: no tapes or stickers

  const layoutOf = (s) => (s?.isDoubles ? "doubles" : "singles");

  function drawSets() {
    if (!on || switching || away) return;
    const lay = layouts[on];
    lay.tapes.forEach((t) => t.update(sb));
    lay.stickers.forEach((s) => s.update(sb, liveGame));
  }

  /** Show `name` at once: the first draw, or with nothing animating. */
  function cut(name) {
    for (const [n, lay] of Object.entries(layouts)) {
      lay.el.classList.toggle("off", n !== name);
      lay.el.classList.remove("going");
      lay.el.style.opacity = "";
    }
    on = name;
  }

  function switchTo(name) {
    const from = layouts[on], to = layouts[name];
    if (still() || away) {
      from.tapes.forEach((t) => t.peelOff());
      from.stickers.forEach((s) => s.peelOff());
      cut(name);
      drawSets();
      return;
    }
    switching = true;
    // The tapes and the stickers come off together, the layout fades, and they all go on again together.
    let gone = 0;
    for (const t of from.tapes) gone = Math.max(gone, t.peelOff());
    for (const s of from.stickers) gone = Math.max(gone, s.peelOff());
    const fadeAt = Math.max(gone, L.at3(GEO.LAYOUT_SWAP.peelMs));
    const fade = L.at3(GEO.LAYOUT_SWAP.fadeMs);
    setTimeout(() => {
      to.el.classList.remove("off");
      from.el.classList.add("going");      // on top, fading off the new one
      from.el.style.opacity = "0";
      L.run(from.el, [{ opacity: 1 }, { opacity: 0 }], { duration: fade, easing: Overlay.motion.ease("out") });
      setTimeout(() => {
        on = name;
        from.el.classList.add("off");
        from.el.classList.remove("going");
        from.el.style.opacity = "";
        if (!away) {
          to.tapes.forEach((t) => t.slapOn(sb));
          to.stickers.forEach((s) => s.slapOn(sb, liveGame));
        }
        switching = false;
        const want = layoutOf(sb);
        if (want !== on) switchTo(want);   // flipped back while this one ran
        else drawSets();
      }, fade);
    }, fadeAt);
  }

  const ov = Overlay.connect({ tag: "bair-gameplay" });
  for (const lay of all) lay.screen.connect(ov);
  ov.select("scoreboard", (s) => {
    sb = s;
    for (const lay of all) {
      lay.knobs.forEach((k, i) => k.set(s?.sides?.[i]?.score ?? 0));
      lay.channel.set(s?.round, s?.bestOfLabel);
    }
    layouts.doubles.lips.forEach((lip, i) => lip.set(s?.isDoubles ? s?.sides?.[i]?.color : null));
    const want = layoutOf(s);
    if (on === null) { cut(want); drawSets(); return; }
    if (switching) return;
    if (want !== on) switchTo(want);
    else drawSets();
  });
  L.picked(ov, "gameplay", (picked, animate) => {
    away = !picked;
    if (!on) return;   // the first draw sees `away`
    if (away) {
      for (const lay of all) {
        lay.tapes.forEach((t) => (animate ? t.peelOff() : t.clear()));
        lay.stickers.forEach((s) => (animate ? s.peelOff() : s.clear()));
      }
      return;
    }
    if (switching) return;   // its end puts them on
    const lay = layouts[on];
    lay.tapes.forEach((t) => (animate ? t.slapOn(sb) : t.update(sb)));
    lay.stickers.forEach((s) => (animate ? s.slapOn(sb, liveGame) : s.update(sb, liveGame)));
  });
  // game:start is sticky, so a source loaded mid-game hears it too. Each
  // waits a moment for the scoreboard: the event can land before the state
  // patch that carries the game's characters (or, at the end, the recorded
  // game), and drawing in between would peel a sticker and stick it again.
  let gameTimer = null;
  const afterPatch = (live, wait) => {
    clearTimeout(gameTimer);
    gameTimer = setTimeout(() => { liveGame = live; drawSets(); }, wait);
  };
  ov.on("game:start", () => afterPatch(true, 300));
  ov.on("game:end", () => afterPatch(false, 1500));

  // For poking at from OBS's devtools.
  // The layout showing's parts at the top level (knobs, screen, tapes…), each layout's under `layouts`.
  const api = { layouts, get on() { return on; } };
  for (const key of Object.keys(layouts.singles)) Object.defineProperty(api, key, { get: () => layouts[on ?? "singles"][key] });
  root.BairGameplay = api;
})(window);
