/**
 * bracket.js — /o/bair/bracket: the bracket as teal and gold phosphor on the
 * KODIAK set's glass.
 *
 * Bair's own renderer over the shared engine (docs/BAIR.md, decisions 12–14):
 * overlays/bracket/layout.js places every card and connector, cuts the pages
 * and does the Board camera's maths, exactly as for the Hundred Acres page;
 * this draws them its own way. The app's board viewport (layout.VIEWPORT,
 * 1824×912) is scaled evenly into the glass under a slim title line, so the
 * pages the dock shows are the pages on screen.
 *
 * What's up comes from the app (bracketShot), as on the Hundred Acres page:
 *
 *   - **A page** of a view, toured or held: drawn whole, fitted, centred.
 *   - **The Board**: the whole (pruned) view under the dock's camera. A near
 *     move glides; a far jump is a channel flip. Round headers stay on screen
 *     while their side does.
 *   - **Up Next**: every live or ready set in the event, a grid of cards.
 *
 * A page, view or mode change is the CRT's channel flip (the screen card's:
 * the picture rolls away in a burst of static and the next rolls in). A data
 * change (a score, a reported set) redraws in place. `?view=` pins a source
 * to a view, which then tours its own pages.
 */
(function (root) {
  "use strict";

  const { h, icon, fitText, fitGroup, param } = root.Overlay;
  const { play } = root.Overlay.motion;
  const L = root.BracketLayout;
  const { METRICS, VIEWPORT } = L;
  const G = root.BairGeometry.bracket;
  const P = root.BairParts;
  const { at3 } = root.BairLive;

  const VIEW_TITLES = {
    winners: "Winners Bracket",
    losers:  "Losers Bracket",
    top8:    "Top 8",
    top16:   "Top 16",
    full:    "Bracket",
    upnext:  "Up Next",
  };
  const PINNED = VIEW_TITLES[param("view")] ? param("view") : null;
  const STATUS_TEXT = { onstream: "On Stream", live: "Live", ready: "Ready" };

  // A name shrinks no smaller than this share of its size before "…".
  const NAME_FLOOR = 0.6;
  /** The board's viewport, scaled evenly to the glass's board box. */
  const SCALE = G.board.w / VIEWPORT.w;

  // The Motion board's channel change (ms at tempo 3), and the Board camera's glide.
  const OUT_MS = 300, SWAP_AT_MS = 330, IN_MS = 460, STATIC_MS = 780, GLIDE_MS = 1200;
  const EASE_OUT = "cubic-bezier(0.4, 0, 1, 1)", EASE_IN = "cubic-bezier(0.2, 0.8, 0.2, 1)";
  const EASE_GLIDE = "cubic-bezier(0.25, 1, 0.5, 1)";

  const SVG = "http://www.w3.org/2000/svg";
  const $ = (sel) => document.querySelector(sel);
  const screen = $(".kd-screen");
  const picture = $(".kd-picture");
  const viewport = $(".kd-viewport");
  const board = $(".kd-board");
  const dots = $(".kd-dots");
  const snow = $(".kd-static");
  const still = () => !document.body || document.body.classList.contains("no-animate") || !document.body.animate;
  const upper = (s) => String(s ?? "").toUpperCase();
  /** A sponsor prefix, cut at 8 characters: a team name spelled out would push the tag off its card. */
  const shortPrefix = (s) => {
    const ch = Array.from(upper(s).trim());
    return ch.length > 8 ? `${ch.slice(0, 7).join("")}…` : ch.join("");
  };

  // The glass's own box and bowed outline (the plate draws the same path).
  Object.assign(screen.style, {
    left: `${G.glass.x}px`, top: `${G.glass.y}px`, width: `${G.glass.w}px`, height: `${G.glass.h}px`,
    clipPath: `path('${P.tube(0, 0, G.glass.w, G.glass.h, G.glass.r, G.glass.w * G.tube.bowX, G.glass.h * G.tube.bowY)}')`,
  });
  Object.assign(viewport.style, {
    left: `${G.board.x}px`, top: `${G.board.y}px`, width: `${VIEWPORT.w}px`, height: `${VIEWPORT.h}px`,
    transform: `scale(${SCALE})`,
  });

  let feed = null;
  let shot = null;
  let viewName = PINNED || "top8";
  // What's on the glass: its key, the feed it was drawn from, the layout and where the board sits.
  let shown = { key: undefined, feedRef: undefined, lay: null, t: null };
  let flipping = false;
  const local = { page: null, since: 0, holdMs: 0, timer: null }; // a pinned source's own tour

  // ── Cards ──────────────────────────────────────────────────────────────────

  /** @param tag — layout.js's tagOf: { label, loser } or null */
  function entrantRow(set, i, tag, entrants) {
    const slot = set.slots[i];
    const ent = slot.entrantId ? entrants[slot.entrantId] : null;
    const decided = set.state === "done" && set.winner != null;
    const row = h("div", "kd-row" + (!ent ? " empty" : decided ? (set.winner === i ? " win" : " lose") : ""));
    row.appendChild(h("span", "kd-seed", ent ? String(slot.seed ?? "") : ""));
    const charBox = row.appendChild(h("span", "kd-char"));
    const src = ent?.character ? icon(ent.character) : null;
    if (src) {
      const img = charBox.appendChild(document.createElement("img"));
      img.alt = "";
      img.src = src;
    }
    const name = row.appendChild(h("span", "kd-name"));
    if (ent) {
      const solo = ent.players.length === 1 ? ent.players[0] : null;
      if (solo?.prefix?.trim()) name.appendChild(h("span", "kd-prefix", shortPrefix(solo.prefix)));
      name.appendChild(document.createTextNode(upper(solo ? solo.tag : ent.name)));
    } else {
      name.textContent = tag ? `${tag.loser ? "LOSER" : "WINNER"} OF ${upper(tag.label)}` : "TBD";
    }
    if (ent && tag) row.appendChild(h("span", "kd-drop", upper(tag.label)));
    row.appendChild(h("span", "kd-score", scoreLabel(set, i)));
    return row;
  }

  function scoreLabel(set, i) {
    const slot = set.slots[i];
    if (slot.dq) return "DQ";
    if (typeof slot.score === "number" && slot.score >= 0) {
      // A winner-only report reads 0-0 on start.gg; say who won instead.
      const other = set.slots[1 - i].score;
      if (set.state === "done" && slot.score === 0 && (other ?? 0) === 0 && set.winner != null) {
        return set.winner === i ? "W" : "L";
      }
      return String(slot.score);
    }
    if (set.state === "done" && set.winner != null) return set.winner === i ? "W" : "L";
    return "";
  }

  function setCard(set, tags, entrants) {
    const card = h("div", `kd-card ${set.state}` + (set.conditional ? " maybe" : ""));
    card.append(entrantRow(set, 0, tags[0], entrants), entrantRow(set, 1, tags[1], entrants));
    return card;
  }

  function clearBoard(width, height, entrants) {
    board.replaceChildren();
    viewport.querySelector(".kd-placeholder")?.remove();
    board.style.width = `${width}px`;
    board.style.height = `${height}px`;
    board.classList.toggle("no-chars", !Object.values(entrants ?? {}).some((e) => e.character));
  }

  // ── A bracket board ────────────────────────────────────────────────────────

  function draw(lay) {
    clearBoard(lay.width, lay.height, feed.entrants);

    // Connectors under the cards; the lit ones last, over a wider glow.
    const svg = board.appendChild(document.createElementNS(SVG, "svg"));
    svg.setAttribute("class", "kd-links");
    svg.setAttribute("width", lay.width);
    svg.setAttribute("height", lay.height);
    const path = (l, cls) => {
      const p = svg.appendChild(document.createElementNS(SVG, "path"));
      p.setAttribute("d", l.d);
      p.setAttribute("class", cls);
    };
    for (const l of lay.links) if (!l.lit) path(l, "dim");
    for (const l of lay.links) if (l.lit) path(l, "glow");
    for (const l of lay.links) if (l.lit) path(l, "lit");

    const plates = [];
    for (const section of lay.sections) {
      for (const col of section.columns) {
        const head = board.appendChild(h("div", "kd-head"));
        head.style.left = `${col.x}px`;
        head.style.top = `${section.top}px`;
        head.dataset.top = section.top;
        head.dataset.bottom = section.bottom;
        const plate = head.appendChild(h("div", "kd-plate"));
        plate.appendChild(h("span", null, upper(col.name)));
        if (col.setIds.every((id) => feed.sets[id].conditional)) plate.appendChild(h("span", "kd-maybe", "IF NEEDED"));
        plates.push(plate);
      }
    }

    const names = [];
    for (const [id, pos] of Object.entries(lay.cards)) {
      const card = board.appendChild(setCard(feed.sets[id], lay.tags[id] ?? [], feed.entrants));
      card.style.left = `${pos.x}px`;
      card.style.top = `${pos.y}px`;
      names.push(...card.querySelectorAll(".kd-name"));
    }
    // In the document now, so they can be measured; fitted together, so one
    // long tag doesn't leave its card a different size from the rest.
    fitGroup(plates, 12);
    fitGroup(names, Math.round(30 * NAME_FLOOR));
  }

  // ── Up Next ────────────────────────────────────────────────────────────────

  function drawList(rows) {
    const grid = L.layoutList(rows.length);
    const entrants = feed.upNextEntrants ?? {};
    clearBoard(grid.width, grid.height, entrants);
    const names = [], heads = [];
    rows.forEach((row, i) => {
      const item = board.appendChild(h("div", `kd-ucard ${row.status}`));
      item.style.left = `${grid.cells[i].x}px`;
      item.style.top = `${grid.cells[i].y}px`;
      const head = item.appendChild(h("div", "kd-uhead"));
      heads.push(head.appendChild(h("span", "kd-uround", upper([row.round, row.group].filter(Boolean).join(" · ")))));
      head.appendChild(h("span", "kd-chip", upper(STATUS_TEXT[row.status])));
      const card = item.appendChild(setCard(row, [], entrants));
      names.push(...card.querySelectorAll(".kd-name"));
    });
    fitGroup(names, Math.round(30 * NAME_FLOOR));
    fitGroup(heads, 12);
    return grid;
  }

  function placeholder(msg) {
    board.replaceChildren();
    viewport.querySelector(".kd-placeholder")?.remove();
    viewport.appendChild(h("div", "kd-placeholder", msg));
  }

  // ── What's up ──────────────────────────────────────────────────────────────

  const pagesNow = () => feed?.pages?.[viewName] ?? [];

  /** The shot this source shows: the app's, or a pinned source's own tour. */
  function shotNow() {
    const pages = pagesNow();
    if (PINNED) {
      const page = pages.find((p) => p.key === local.page) ?? pages[0] ?? null;
      return { mode: "tour", page, since: local.since, holdMs: local.holdMs, camera: null };
    }
    const s = shot && shot.view === viewName ? shot : null;
    if (s?.mode === "board" && viewName !== "upnext") return { mode: "board", page: null, camera: s.camera };
    const page = pages.find((p) => p.key === s?.page) ?? pages[0] ?? null;
    return { mode: s?.mode === "page" ? "page" : "tour", page, since: s?.since ?? 0, holdMs: s?.holdMs ?? 0, camera: null };
  }

  /** What a picture is: the same key is the same picture, redrawn in place. */
  const keyOf = (s) => (!feed ? "none" : `${feed.phaseGroupId}:${viewName}:${s.mode === "board" ? "board" : s.page?.key ?? "-"}`);

  /** A pinned source turns its own pages, on the same holds as the app's tour. */
  function localTour() {
    clearTimeout(local.timer);
    const pages = pagesNow();
    if (!pages.some((p) => p.key === local.page)) {
      local.page = pages[0]?.key ?? null;
      local.since = Date.now();
      local.holdMs = L.holdMs(pages[0]);
    }
    if (pages.length < 2) return;
    local.timer = setTimeout(() => {
      const i = pages.findIndex((p) => p.key === local.page);
      const next = pagesNow()[(i + 1) % pagesNow().length];
      local.page = next?.key ?? null;
      local.since = Date.now();
      local.holdMs = L.holdMs(next);
      schedule();
    }, Math.max(0, local.since + local.holdMs - Date.now()));
  }

  // ── Placing the board ──────────────────────────────────────────────────────

  const transformAt = (t) => `translate(${t.x}px, ${t.y}px) scale(${t.scale})`;
  const centred = (w, hgt, scale) => ({ scale, x: (VIEWPORT.w - w * scale) / 2, y: (VIEWPORT.h - hgt * scale) / 2 });

  /** Where the board is right now, mid-glide included. */
  function transformOf() {
    const m = /matrix\(([^)]+)\)/.exec(getComputedStyle(board).transform || "");
    if (!m) return null;
    const v = m[1].split(",").map(Number);
    return { scale: v[0], x: v[4], y: v[5] };
  }

  function place(t, { glide = false } = {}) {
    const from = glide && !still() ? transformOf() : null;
    board.getAnimations?.().forEach((a) => a.cancel());
    board.style.transform = transformAt(t);
    board.style.setProperty("--s", String(t.scale * SCALE));
    shown.t = t;
    if (from && Math.hypot(from.x - t.x, from.y - t.y) + Math.abs(from.scale - t.scale) * 1000 > 1) {
      board.animate([{ transform: transformAt(from) }, { transform: transformAt(t) }],
        { duration: at3(GLIDE_MS), easing: EASE_GLIDE });
    }
  }

  /** The Board's round headers stay on screen while their side does. */
  function pinHeaders(t, overview) {
    const topEdge = -t.y / t.scale;
    for (const head of board.querySelectorAll(".kd-head")) {
      const top = Number(head.dataset.top), bottom = Number(head.dataset.bottom);
      const pinned = overview ? top : Math.min(Math.max(top, topEdge), bottom - METRICS.headerH);
      head.style.top = `${Math.max(top, pinned)}px`;
    }
  }

  /** More than about a screen away, or in or out of the Overview: a jump, not a glide. */
  function farJump(a, t) {
    if (!a) return false;
    const dist = Math.hypot((a.x / a.scale) - (t.x / t.scale), (a.y / a.scale) - (t.y / t.scale));
    return dist > VIEWPORT.w || Math.abs(a.scale - t.scale) > 0.3;
  }

  // ── Drawing a shot ─────────────────────────────────────────────────────────

  /** A page, or Up Next, fitted. A shot change alone (the tour's clock) redraws nothing. */
  function paint(s) {
    if (shown.feedRef === feed && feed) return;
    shown.feedRef = feed;
    board.classList.remove("on-board");
    if (!feed) return placeholder("NO BRACKET LOADED");
    if (viewName === "upnext") {
      const rows = (feed.upNext ?? []).filter((r) => s.page?.setIds.includes(r.setId));
      if (rows.length === 0) return placeholder("NO SETS READY");
      const grid = drawList(rows);
      return place(centred(grid.width, grid.height, grid.scale));
    }
    if (!s.page) return placeholder("NO SETS YET");
    const lay = L.layoutPage(feed, s.page);
    draw(lay);
    place(centred(lay.width, lay.height, Math.min(1, VIEWPORT.w / lay.width, VIEWPORT.h / lay.height)));
  }

  /**
   * The Board under the dock's camera: glided to, or flipped to for a long
   * jump. The cards are redrawn only when the data changed, so a camera
   * move keeps them (and the pinned headers slide with it).
   */
  function steer(cam, { fresh = false } = {}) {
    const lay = shown.feedRef === feed && shown.lay ? shown.lay : L.layoutView(feed, L.prunedView(feed, viewName));
    if (!lay.width) {
      shown.feedRef = feed;
      shown.lay = null;
      return placeholder("NO SETS YET");
    }
    const t = L.cameraTransform(lay, cam, VIEWPORT);
    if (!fresh && farJump(shown.t, t) && !still()) {
      channelFlip(() => show(shotNow()));
      return;
    }
    if (shown.feedRef !== feed || !shown.lay || fresh) {
      shown.feedRef = feed;
      shown.lay = lay;
      draw(lay);
      board.classList.add("on-board");
    }
    board.classList.toggle("overview", !!cam?.overview);
    place(t, { glide: !fresh });
    pinHeaders(t, !!cam?.overview);
  }

  /** A whole new picture: the title, the dots and the board from scratch. */
  function show(s) {
    shown = { key: keyOf(s), feedRef: undefined, lay: null, t: null };
    renderTitle();
    renderDots(s);
    if (s.mode === "board" && feed) steer(s.camera, { fresh: true });
    else paint(s);
  }

  function render() {
    if (PINNED) localTour();
    if (flipping) return;            // the swap draws whatever is current by then
    const s = shotNow();
    if (shown.key === keyOf(s)) {
      renderTitle();
      renderDots(s);
      if (s.mode === "board" && feed) steer(s.camera);
      else paint(s);
      return;
    }
    if (shown.key === undefined || still()) return show(s);
    channelFlip(() => show(shotNow()));
  }

  // ── The channel flip ───────────────────────────────────────────────────────

  /** Snow over the glass, the picture jumping inside it. */
  function burst(duration) {
    snow.classList.add("on");
    play(snow, [
      { opacity: 0 }, { opacity: 0.9, offset: 0.18 }, { opacity: 0.75, offset: 0.78 }, { opacity: 0 },
    ], { duration, easing: "ease" });
    setTimeout(() => snow.classList.remove("on"), duration);
  }

  /** The picture rolls away and flares out; at the swap the next is drawn and rolls in. */
  function channelFlip(swapNow) {
    flipping = true;
    burst(at3(STATIC_MS));
    const out = play(picture, [
      { transform: "translateY(0%) skewX(0deg)", filter: "brightness(1) contrast(1)", opacity: 1 },
      { transform: "translateY(12%) skewX(-3deg)", filter: "brightness(1.9) contrast(1.4)", opacity: 0.1 },
    ], { duration: at3(OUT_MS), easing: EASE_OUT, fill: "forwards" });
    setTimeout(() => {
      out.cancel();
      flipping = false;
      swapNow();
      if (still()) return;
      play(picture, [
        { transform: "translateY(-12%) skewX(2deg)", filter: "brightness(1.9)", opacity: 0.2 },
        { transform: "translateY(2%) skewX(0deg)", filter: "brightness(1.1)", opacity: 1, offset: 0.6 },
        { transform: "translateY(0%) skewX(0deg)", filter: "brightness(1)", opacity: 1 },
      ], { duration: at3(IN_MS), easing: EASE_IN });
    }, at3(SWAP_AT_MS));
  }

  // ── The title line and the page dots ───────────────────────────────────────

  function renderTitle() {
    const title = viewName === "full" && feed?.label ? feed.label : VIEW_TITLES[viewName];
    const sub = feed ? [feed.tournamentName, feed.eventName].filter(Boolean).join(" · ") : "";
    const v = $(".kd-view"), s = $(".kd-sub");
    v.textContent = upper(title);
    s.textContent = upper(sub);
    s.classList.toggle("empty", !sub);
    fitText(v, 28);
    fitText(s, 16);
  }

  /** A bar per page, the one up lit — filling over its hold while the tour runs. */
  function renderDots(s) {
    const pages = pagesNow();
    const on = s.mode !== "board" && pages.length > 1;
    dots.classList.toggle("empty", !on);
    if (!on) { dots.replaceChildren(); dots.dataset.sig = ""; return; }
    const sig = `${pages.map((p) => p.key).join(",")}|${s.page?.key}|${s.mode}|${s.since}`;
    if (dots.dataset.sig === sig) return;
    dots.dataset.sig = sig;
    dots.replaceChildren(...pages.map((p) => {
      const dot = h("i", p.key === s.page?.key ? "on" : null);
      if (p.key === s.page?.key) {
        const fill = dot.appendChild(h("b", s.mode === "tour" ? "fill" : "full"));
        if (s.mode === "tour" && s.holdMs > 0) {
          fill.style.animationDuration = `${s.holdMs}ms`;
          fill.style.animationDelay = `${-Math.min(s.holdMs, Math.max(0, Date.now() - s.since))}ms`;
        }
      }
      return dot;
    }));
  }

  // ── Wiring ─────────────────────────────────────────────────────────────────

  // A full state runs every selector back to back; draw once, after all.
  let scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => { scheduled = false; render(); });
  }

  const ov = Overlay.connect({ tag: "bair-bracket" });
  ov.select("bracket", (b) => { feed = b; schedule(); });
  ov.select("bracketShot", (s) => { shot = s; if (!PINNED) schedule(); });
  ov.select("view.bracketView", (v) => {
    if (PINNED || !VIEW_TITLES[v] || v === viewName) return;
    viewName = v;
    schedule();
  });

  // For poking at from OBS's devtools.
  root.BairBracket = { get shown() { return shown; }, get viewName() { return viewName; }, SCALE };
})(window);
