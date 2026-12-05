/**
 * soon.js — /o/bair/soon: SUNBEAR, the Starting Soon TV.
 *
 * The black tape-deck set is one baked plate (plates/soon-tv.png). Under it,
 * on the glass, the screen the dock's card picks (the app's `bair-soon`,
 * lib/bair/soon.js):
 *
 *   - a title card (BairParts.soonSign: STARTING SOON, BE RIGHT BACK or
 *     THANKS FOR WATCHING over the tournament's name), turn about with each
 *     uploaded picture, contain-fitted;
 *   - the credits: the casters, then the dock's "Role: Name, Name" lines,
 *     rolling up the glass;
 *   - with the break video or the room camera on (once OBS has said so:
 *     `shown`), nothing: OBS's source is under the page.
 *
 * The card picks one glass (`glass`: cards, video or room). Changing it is
 * the player TV's channel change (live.js GlassFlip): OBS switches under the
 * black, the next glass comes up, and the channel's number shows for a few
 * seconds once the picture locks, with ROOM or VIDEO. It never shows on a
 * glass that hasn't changed.
 *
 * In the chin's window, over the plate: the venue, the start time (until it
 * passes), and the dock's lines, one at a time, with the clock at the right.
 * Both clocks read in the tournament's timezone when start.gg gives one.
 * The wall nests this whole scene as its SUNBEAR (geometry.js
 * den.nested.soon), where the chin's window is dark unless this is the
 * channel picked.
 */
(function (root) {
  "use strict";

  const G = root.BairGeometry.soon;
  const P = root.BairParts;
  /** A node with a class and its children (text or nodes). */
  const el = (tag, cls, ...kids) => { const n = Overlay.h(tag, cls); n.append(...kids); return n; };
  const $ = (sel) => document.querySelector(sel);
  const still = () => !document.body || document.body.classList.contains("no-animate") || !document.body.animate;

  // Dwells: no tempo.
  const TITLE_MS = 12000;     // a title card between pictures
  const PICTURE_MS = 8000;    // a picture
  const LINE_MS = 7000;       // a line in the chin
  const OSD_MS = 3500;        // the channel's number on the glass
  const ROLL_PX_S = 60;       // the credits' climb

  const g = G.glass;
  const glass = $(".tv-glass");
  Object.assign(glass.style, {
    left: `${g.x}px`, top: `${g.y}px`, width: `${g.w}px`, height: `${g.h}px`,
    clipPath: `path('${P.tube(0, 0, g.w, g.h, g.r, g.w * g.bowX, g.h * g.bowY)}')`,
  });
  const S = G.strip;
  Object.assign($(".sb-strip").style, { left: `${S.x}px`, top: `${S.y}px`, width: `${S.w}px`, height: `${S.h}px` });
  $(".sb-clock").style.width = `${G.clock.w}px`;

  const screen = $(".sb-screen");
  const line = $(".sb-line");
  const clock = $(".sb-clock");
  const osd = $(".tv-osd");
  Object.assign(osd.style, { left: `${G.osd.x}px`, top: `${G.osd.y}px` });
  const flip = new root.BairLive.GlassFlip(glass);

  const state = {};       // tournament, bracket, scoreboard, casters
  let soon = { mode: "auto", glass: "cards", shown: false, lines: [], credits: [], slides: [] };

  // ── Time ───────────────────────────────────────────────────────────────────

  /** A formatter in the tournament's timezone; the PC's when start.gg gave none or one this browser doesn't know. */
  function format(opts) {
    const tz = state.tournament?.timezone;
    if (tz) {
      try { return new Intl.DateTimeFormat("en-US", { ...opts, timeZone: tz }); } catch { /* the PC's, below */ }
    }
    return new Intl.DateTimeFormat("en-US", opts);
  }

  let clockShown = "";
  /** Ticks every second, redraws only when the minute turns (the colon's blink is CSS). */
  function drawClock() {
    const parts = format({ hour: "numeric", minute: "2-digit" }).formatToParts(new Date());
    const of = (type) => parts.find((p) => p.type === type)?.value ?? "";
    const now = `${of("hour")}:${of("minute")} ${of("dayPeriod")}`;
    if (now === clockShown) return;
    clockShown = now;
    clock.replaceChildren(
      el("span", "", of("hour")), el("span", "sb-colon", ":"), el("span", "", of("minute")),
      el("span", "sb-ampm", of("dayPeriod").toUpperCase()),
    );
  }

  /** "7:00 PM", or "SAT 7:00 PM" on another day; null once it's passed. */
  function startTime() {
    const at = Number(state.tournament?.startAt) * 1000;
    if (!at || at <= Date.now()) return null;
    const day = format({ year: "numeric", month: "numeric", day: "numeric" });
    const sameDay = day.format(at) === day.format(Date.now());
    return format({ hour: "numeric", minute: "2-digit", ...(sameDay ? {} : { weekday: "short" }) }).format(at).toUpperCase();
  }

  // ── The chin ───────────────────────────────────────────────────────────────

  const upper = (s) => String(s ?? "").trim().toUpperCase();

  /** Each line the chin runs: { lead, rest }, the lead in gold. */
  function chinLines() {
    const t = state.tournament || {};
    const out = [];
    const place = [upper(t.city), upper(t.addrState)].filter(Boolean).join(", ");
    if (t.online) out.push({ lead: "ONLINE", rest: "" });
    else if (t.venueName || place) out.push({ lead: upper(t.venueName) || place, rest: t.venueName ? place : "" });
    const start = startTime();
    if (start) out.push({ lead: "STARTS", rest: start });
    for (const l of soon.lines) {
      const m = /^([^:]{1,40}):\s*(.+)$/.exec(l);
      out.push(m ? { lead: upper(m[1]), rest: upper(m[2]) } : { lead: "", rest: upper(l) });
    }
    if (!out.length && t.name) out.push({ lead: "", rest: upper(t.name) });
    return out;
  }

  let lineAt = 0;
  function drawLine() {
    const list = chinLines();
    const one = list.length ? list[lineAt % list.length] : { lead: "", rest: "" };
    Overlay.swap(line, `${one.lead}|${one.rest}`, (n) => {
      n.replaceChildren(
        ...(one.lead ? [el("span", "sb-lead", one.lead)] : []),
        ...(one.rest ? [el("span", "sb-rest", one.rest)] : []),
      );
      Overlay.fitText(n, 34);
    }, { motion: "phosphor" });
  }

  // ── The glass ──────────────────────────────────────────────────────────────

  function titleCard() {
    const sign = P.soonSign(state, soon.mode);
    const top = el("div", "sb-top", sign.top);
    const name = el("div", "sb-name", sign.name);
    return {
      key: `title|${sign.top}|${sign.name}`, node: el("div", "sb-title", top, name),
      after: () => { Overlay.fitText(top, 96); Overlay.fitText(name, 32); },
    };
  }

  /** A picture, with `decoded`: it goes on the glass only once it's ready to paint, never mid-swap. */
  function picture(slide) {
    const img = Overlay.h("img");
    img.src = slide.url;
    img.alt = "";
    const decoded = img.decode ? img.decode() : Promise.resolve();
    return { key: `pic|${slide.url}`, node: el("div", "sb-pic", img), decoded };
  }

  /** The casters, then the dock's lines: "Role: Name, Name" groups by role in the order first given; a line with no role stands alone. */
  function creditGroups() {
    const groups = [];
    const casters = (state.casters || []).filter((c) => String(c?.tag ?? "").trim());
    if (casters.length) groups.push({ role: "COMMENTARY", names: casters.map((c) => upper(c.tag)) });
    for (const l of soon.credits) {
      const m = /^([^:]{1,40}):\s*(.+)$/.exec(l);
      if (!m) { groups.push({ role: "", names: [upper(l)] }); continue; }
      const role = upper(m[1]);
      const names = m[2].split(",").map(upper).filter(Boolean);
      const same = groups.find((x) => x.role === role);
      if (same) same.names.push(...names); else groups.push({ role, names });
    }
    return groups;
  }

  let roll = null;
  function credits() {
    const groups = creditGroups();
    const name = upper(state.tournament?.name);
    const col = el("div", "sb-roll",
      ...(name ? [el("div", "sb-roll-head", P.soonSign(state, "credits").name)] : []),
      ...groups.map((x) => el("div", "sb-group",
        ...(x.role ? [el("div", "sb-role", x.role)] : []),
        ...x.names.map((n) => el("div", "sb-credit", n)))));
    const key = `credits|${name}|${JSON.stringify(groups)}`;
    return {
      key, node: el("div", "sb-credits", col),
      after: () => {
        if (roll) roll.cancel();
        roll = null;
        if (still()) return;
        const climb = g.h + col.offsetHeight;
        roll = col.animate([{ transform: `translateY(${g.h}px)` }, { transform: `translateY(${-col.offsetHeight}px)` }],
          { duration: (climb / ROLL_PX_S) * 1000, iterations: Infinity });
      },
    };
  }

  function show(view) {
    Overlay.swap(screen, view.key, (n) => {
      n.replaceChildren(view.node);
      if (view.after) view.after();
    }, { motion: "phosphor" });
  }

  // The cycle: the title card, a picture, the title card, the next picture…
  let cycleTimer = null;
  let cycleRun = 0;       // a picture still decoding when the cycle moves on is dropped
  let picAt = 0;
  let onPicture = false;
  function cycle(restart) {
    clearTimeout(cycleTimer);
    const run = ++cycleRun;
    if (soon.mode === "credits") { onPicture = false; show(credits()); return; }
    if (restart) onPicture = false;
    const slides = soon.slides;
    if (onPicture && slides.length) {
      const view = picture(slides[picAt % slides.length]);
      picAt = (picAt + 1) % slides.length;
      // One that won't decode (a file gone from disk) is skipped: back to the title card.
      view.decoded.then(() => {
        if (run !== cycleRun) return;
        show(view);
        cycleTimer = setTimeout(() => { onPicture = false; cycle(); }, PICTURE_MS);
      }, () => {
        if (run === cycleRun) { onPicture = false; cycle(); }
      });
    } else {
      show(titleCard());
      if (slides.length) cycleTimer = setTimeout(() => { onPicture = true; cycle(); }, TITLE_MS);
    }
  }
  /** What the screen shows changed underneath it: redraw the title card or the credits; a picture waits its turn. */
  function refresh() {
    if (soon.mode === "credits") show(credits());
    else if (!onPicture) show(titleCard());
  }

  // ── The channel's number ───────────────────────────────────────────────────

  let osdTimer = null;
  function showOsd() {
    clearTimeout(osdTimer);
    $(".tv-osd-name").textContent = { room: "ROOM", video: "VIDEO" }[soon.glass] ?? "";
    osd.classList.remove("off");
    osdTimer = setTimeout(() => osd.classList.add("off"), OSD_MS);
  }
  function hideOsd() { clearTimeout(osdTimer); osd.classList.add("off"); }

  // ── The app ────────────────────────────────────────────────────────────────

  let ready = false;
  let seq = null;         // the last glass change seen: null until the first, which draws without a flip
  /** The cards off the glass, so OBS's source shows: only once OBS has said it's on. */
  const drawGlass = () => screen.classList.toggle("off", soon.glass !== "cards" && !!soon.shown);

  const ov = Overlay.connect({ tag: "bair-soon" });
  root.BairLive.picked(ov, "soon", () => {});   // body.away: the chin line and the number fade on the wall (bair.css)
  for (const key of ["tournament", "bracket", "scoreboard", "casters"]) {
    ov.select(key, (v) => {
      state[key] = v;
      if (!ready) return;
      if (key !== "casters" || soon.mode === "credits") refresh();
      if (key === "tournament") drawLine();
    });
  }
  ov.on("bair-soon", (s) => {
    const modeChanged = s.mode !== soon.mode;
    const slidesChanged = JSON.stringify(s.slides) !== JSON.stringify(soon.slides);
    const fresh = seq !== null && s.seq !== seq;
    seq = s.seq;
    soon = s;
    if (fresh && !still()) { hideOsd(); flip.change({ reveal: drawGlass, locked: showOsd }); }
    else if (!flip.covered) drawGlass();   // under the black, the reveal draws it
    if (!ready) return;
    if (modeChanged) cycle(true);
    else if (slidesChanged) { picAt = 0; cycle(true); }
    else refresh();
    drawLine();
  });
  ov.ready.then(() => {
    ready = true;
    cycle(true);
    drawLine();
    setInterval(() => { lineAt += 1; drawLine(); }, LINE_MS);
    drawClock();
    setInterval(drawClock, 1000);
  });

  // For poking at from OBS's devtools.
  root.BairSoon = { state: () => ({ mode: soon.mode, glass: soon.glass, shown: soon.shown, covered: flip.covered, onPicture, lines: chinLines() }) };
})(window);
