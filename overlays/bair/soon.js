/**
 * soon.js — /o/bair/soon: SHINEY, the Starting Soon TV.
 *
 * The black tape-deck set is one baked plate (plates/soon-tv.png). Under it,
 * on the glass, what the dock's Soon blocks pick (the app's `bair-soon`,
 * lib/bair/soon.js):
 *
 *   - the main screen's row that's up (`screen.at`): the title card
 *     (the bear beside BairParts.soonSign: STARTING SOON, BE RIGHT BACK or
 *     THANKS FOR WATCHING over BAIR NECESSITIES Nº 2, on a lit cream screen),
 *     or an item, its text and picture laid out by soon-fit.js. The app turns
 *     them; the page only draws;
 *   - the credits, rolling up the glass. Where they are is the page's: a jump
 *     (`credits.jump`) puts a row mid-glass and rolls on from it, and with
 *     auto-scroll off they stop there;
 *   - with the break video or the room camera on (once OBS has said so:
 *     `shown`), nothing: OBS's source is under the page.
 *
 * The card picks one glass (`glass`: cards, video or room). Changing it is
 * the player TV's channel change (live.js GlassFlip): OBS switches under the
 * black, the next glass comes up, and the channel's number shows for a few
 * seconds once the picture locks, with ROOM or VIDEO. It never shows on a
 * glass that hasn't changed.
 *
 * In the chin's window, over the plate: the line that's up (`lines.at`), and
 * the clock at the right, in the tournament's timezone when start.gg gives
 * one. The wall nests this whole scene as its SHINEY (geometry.js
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

  const state = {};       // tournament, bracket, scoreboard
  let soon = { mode: "auto", glass: "cards", shown: false, screen: { at: null, items: [] }, lines: { at: null, items: [] }, credits: { auto: true, jump: { id: null, seq: 0 }, items: [] } };
  const rowUp = (list) => list.items.find((i) => i.id === list.at) ?? null;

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

  // ── The chin ───────────────────────────────────────────────────────────────

  const upper = (s) => String(s ?? "").trim().toUpperCase();

  /** The line up, "Sponsor: The Park" with its lead in gold; the event's name with none. */
  function drawLine() {
    const text = rowUp(soon.lines)?.text ?? P.EVENT;
    const m = /^([^:]{1,40}):\s*(.+)$/.exec(text);
    const [lead, rest] = m ? [upper(m[1]), upper(m[2])] : ["", upper(text)];
    Overlay.swap(line, `${lead}|${rest}`, (n) => {
      n.replaceChildren(...(lead ? [el("span", "sb-lead", lead)] : []), el("span", "sb-rest", rest));
      Overlay.fitText(n, 34);
    }, { motion: "phosphor" });
  }

  // ── The glass ──────────────────────────────────────────────────────────────

  function titleCard() {
    const sign = P.soonSign(state, soon.mode);
    // Two lines, broken before the last word: STARTING / SOON, THANKS FOR / WATCHING.
    const cut = sign.top.lastIndexOf(" ");
    const top = el("div", "sb-top", el("span", "", sign.top.slice(0, cut)), " ", el("span", "", sign.top.slice(cut + 1)));
    const name = el("div", "sb-name", sign.name);
    const bear = Overlay.h("img", "sb-bear");
    bear.src = "/o/bair/logo.png";
    bear.alt = "";
    return {
      key: `title|${sign.top}|${sign.name}`, lit: true, img: bear, node: el("div", "sb-title", bear, el("div", "sb-says", top, name)),
      after: () => { Overlay.fitText(top, 96); Overlay.fitText(name, 32); },
    };
  }

  const place = (node, box) => Object.assign(node.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` });

  /** An item: a picture alone fills the glass, text alone is centred, both go side by side. */
  function itemCard({ heading, body, image }) {
    const key = `item|${heading}|${body.join("|")}|${image?.url ?? ""}`;
    const img = image && Overlay.h("img");
    if (img) { img.src = image.url; img.alt = ""; }
    if (!heading && !body.length) return { key, img, node: el("div", "sb-pic", img) };
    const fit = root.BairSoonFit.fit({ heading: upper(heading), body, image });
    const words = el("div", "sb-words");
    place(words, fit.text);
    words.style.gap = `${fit.gap}px`;
    if (heading) {
      const h = el("div", "sb-heading", upper(heading));
      h.style.fontSize = `${fit.heading}px`;
      words.append(h);
    }
    if (body.length) {
      const b = el("div", "sb-body", ...body.map((l) => el("div", "", l)));
      b.style.fontSize = `${fit.body}px`;
      b.style.gap = `${fit.lineGap}px`;
      words.append(b);
    }
    if (!img) return { key, node: el("div", "sb-item", words) };
    const pic = el("div", "sb-beside", img);
    place(pic, fit.picture);
    return { key, img, node: el("div", "sb-item with-pic", pic, words) };
  }

  /** Whether the picture needs the lit screen (soon-fit.js litFor), from a small copy of its pixels. */
  function wantsLit(img) {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, 64, 64);
    return root.BairSoonFit.litFor(ctx.getImageData(0, 0, 64, 64).data);
  }

  // ── The credits ────────────────────────────────────────────────────────────

  let roll = null;        // the climb: from under the glass (time 0) up past its top
  let rollFrom = null;    // the credit it was sent to, kept in this pass though it's skipped
  let held = false;
  const rowY = (row) => row.offsetTop + row.offsetHeight / 2;
  /** How long after the start a point `y` down the roll is at mid-glass. */
  const timeOf = (y) => ((g.h / 2 + y) / ROLL_PX_S) * 1000;

  const creditRows = () => soon.credits.items.filter((c) => !c.skip || c.id === rollFrom);

  function credits() {
    const rows = creditRows();
    const col = el("div", "sb-roll",
      el("div", "sb-roll-head", P.EVENT),
      ...rows.map((c) => {
        const group = el("div", "sb-group", ...(c.role ? [el("div", "sb-role", upper(c.role))] : []), ...c.names.map((n) => el("div", "sb-credit", upper(n))));
        group.dataset.id = c.id;
        return group;
      }));
    return { key: `credits|${soon.credits.jump.seq}|${JSON.stringify(rows.map((c) => [c.id, c.role, c.names]))}`, node: el("div", "sb-credits", col), after: () => runRoll(roll?.currentTime ?? null) };
  }

  /** The credits climbing from `time`; from the row they were sent to when it's null, else from the start. Held, they stop there. */
  function runRoll(time = null) {
    const col = $(".sb-roll");
    if (!col) return;   // still fading over from what was up: credits()'s own `after` runs it
    leaveRoll();
    col.__roll?.cancel();
    held = !soon.credits.auto;
    const groups = [...col.querySelectorAll(".sb-group")];
    const sent = groups.find((n) => n.dataset.id === rollFrom) ?? (held ? groups[0] : null);
    const at = time ?? (sent ? timeOf(rowY(sent)) : 0);
    if (still()) { col.style.transform = sent ? `translateY(${g.h / 2 - rowY(sent)}px)` : ""; return; }
    const climb = g.h + col.offsetHeight;
    roll = col.__roll = col.animate([{ transform: `translateY(${g.h}px)` }, { transform: `translateY(${-col.offsetHeight}px)` }],
      { duration: (climb / ROLL_PX_S) * 1000, fill: "both" });
    roll.currentTime = at;
    if (held) roll.pause();
    // The next pass, from under the glass, without a skipped row that was only shown.
    roll.onfinish = () => {
      rollFrom = null;
      roll = null;
      const view = credits();
      if (view.key === screen.__ovKey) runRoll(); else show(view);
    };
  }

  /** Done with the roll, which climbs on under the fade that takes it off: cancelled, it would jump to its top. */
  function leaveRoll() {
    if (roll) roll.onfinish = null;
    roll = null;
  }

  function show(view) {
    return Overlay.swap(screen, view.key, (n) => {
      n.classList.toggle("lit", !!view.lit);
      n.replaceChildren(view.node);
      if (view.after) view.after();
    }, { motion: "phosphor" });
  }

  let drawing = 0;        // a picture still decoding when the next row comes up is dropped
  /** What the app says is up, on the glass: it's the same swap for a turn, a Show and an edit. */
  function drawScreen() {
    const run = ++drawing;
    if (soon.mode === "credits") {
      if (!show(credits()) && held === soon.credits.auto) runRoll(roll?.currentTime ?? null);   // only the switch changed
      return;
    }
    leaveRoll();
    rollFrom = null;
    const item = rowUp(soon.screen);
    const title = !item || item.id === "title";
    const view = title ? titleCard() : itemCard(item);
    if (!view.img) return show(view);
    // On the glass only once it's ready to paint. One that won't decode leaves the item's text, or the title card.
    const decoded = view.img.decode ? view.img.decode() : Promise.resolve();
    decoded.then(() => (title ? view : { ...view, lit: wantsLit(view.img) }), () => (!title && (item.heading || item.body.length) ? itemCard({ ...item, image: null }) : titleCard()))
      .then((ready) => { if (run === drawing) show(ready); });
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
  for (const key of ["tournament", "bracket", "scoreboard"]) {
    ov.select(key, (v) => {
      state[key] = v;
      if (ready) drawScreen();
    });
  }
  ov.on("bair-soon", (s) => {
    const fresh = seq !== null && s.seq !== seq;
    const first = seq === null;
    const sent = !first && s.credits.jump.seq !== soon.credits.jump.seq;
    seq = s.seq;
    soon = s;
    if (fresh && !still()) { hideOsd(); flip.change({ reveal: drawGlass, locked: showOsd }); }
    else if (!flip.covered) drawGlass();   // under the black, the reveal draws it
    if (sent || (first && !s.credits.auto)) { leaveRoll(); rollFrom = s.credits.jump.id; }
    if (!ready) return;
    drawScreen();
    drawLine();
  });
  ov.ready.then(() => {
    ready = true;
    drawScreen();
    drawLine();
    drawClock();
    setInterval(drawClock, 1000);
  });

  // For poking at from OBS's devtools.
  root.BairSoon = { state: () => ({ mode: soon.mode, glass: soon.glass, shown: soon.shown, covered: flip.covered, at: soon.screen.at, line: soon.lines.at, credit: rollFrom, rolling: !!roll && !held }) };
})(window);
