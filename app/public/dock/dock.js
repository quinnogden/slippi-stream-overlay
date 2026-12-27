/**
 * The dock — the operator's console, at /dock.
 *
 * Two feeds, both on the app's /dock namespace (overlay-client.js):
 *
 *   state   the same state the overlays draw: the scoreboard, the tournament,
 *           the bracket view. Arrives as patches, so a score
 *           or a swap shows here the moment it lands on stream.
 *   status  control-status.js: health, the report/start buttons, the port map,
 *           the clipper. Sent when it changes, and every 5s regardless.
 *
 * Every write is a POST to /api/*; the answer that matters is the state patch
 * that follows, so nothing here updates the scoreboard optimistically.
 *
 * Three rules this file keeps, each a way a console fails on stream:
 *
 *   - A render never throws out. Each one is guarded, and the mirror guards
 *     its selectors, so one bad field can't freeze the whole dock while it
 *     still looks fine.
 *   - Nothing the operator is typing is overwritten by a push. A field that
 *     has focus, or has unsent edits, is left alone until it's committed.
 *   - No innerHTML. Names come from start.gg and from whoever typed them.
 *
 * This file draws every block and answers its keys, by id, wherever the block
 * is; pages.js puts the blocks on pages. Every block folds to its header line
 * (foldable()), keeping a summary there.
 */
(function () {
  "use strict";

  const { h, icon } = window.Overlay;
  const { Blocks } = window;
  const $ = (id) => document.getElementById(id);

  const FOLDS_KEY = "dock.folds";     // { [card key]: 1 } for every folded card
  const WAITING_KEY = "dock.hideWaiting";
  const LIST_MAX = 8;         // rows a list shows before "Show all"; more than this and it has a search
  const LIST_BRIEF = 3;       // and with the block set to Main keys
  const HOLD_MS = 450;        // a long-press on a character opens its costumes
  const SETS_POLL_MS = 90000; // a fallback: the app says when the list changes (sets:changed)
  const STALE_MS = 12000;     // no status for this long = the app has stopped talking

  // ── Plumbing ────────────────────────────────────────────────────────────────

  /** Wrap a renderer so an exception is logged, not thrown into the socket. */
  function guard(name, fn) {
    return function guarded(...args) {
      try {
        return fn.apply(this, args);
      } catch (err) {
        console.error(`[dock] ${name} failed`, err);
        return undefined;
      } finally {
        afterRender();
      }
    };
  }

  /**
   * The proxies and the text fitting, once for everything one push redraws:
   * a scoreboard patch runs about ten renderers, and each pass reads every
   * `.fit` box's width, so per renderer it forced a layout ten times over.
   * A microtask still runs before the frame is painted.
   */
  let afterQueued = false;
  function afterRender() {
    if (afterQueued) return;
    afterQueued = true;
    Promise.resolve().then(() => {
      afterQueued = false;
      syncProxies();
      fitNames();
    });
  }

  /**
   * The scoreboard's keys that belong to another block, and the score line's
   * Report, are proxies: data-proxy names the real key, which a press clicks,
   * so there is one handler and one set of rules. Each proxy shows what its key
   * does now — disabled, gone, lit, next, its title. Run after every guarded render:
   * those are what change them.
   */
  function syncProxies() {
    try {
      document.querySelectorAll("[data-proxy]").forEach((p) => {
        const o = document.getElementById(p.dataset.proxy);
        if (!o) { p.disabled = true; return; } // Bair's channel keys, before the app has said what they are
        if (p.disabled !== o.disabled) p.disabled = o.disabled;
        for (const c of ["gone", "lit", "next"]) p.classList.toggle(c, o.classList.contains(c));
        const pressed = o.getAttribute("aria-pressed");
        if (pressed != null) p.setAttribute("aria-pressed", pressed);
        setTitle(p, o.title || o.dataset.tip || "");
      });
    } catch (err) {
      console.error("[dock] proxies failed", err);
    }
  }

  function wireProxies() {
    document.querySelectorAll("[data-proxy]").forEach((p) => p.addEventListener("click", () => {
      const o = document.getElementById(p.dataset.proxy);
      if (o && !o.disabled) o.click();
    }));
    syncProxies();
  }

  let tab = null; // which Wii's set this dock shows, as the app last said (`tab`)

  /**
   * One request to the app. Never rejects: a failure comes back as
   * { ok: false, error }, which is what every caller shows.
   * A press names the tab it was drawn for, or the Wii whose question it answers,
   * so it never lands on another's set (lib/server/which-setup.js).
   * @param {string} path
   * @param {object} [body] — given = POST
   * @param {string|null} [wii] — that Wii, whichever tab is open
   */
  async function api(path, body, wii) {
    const to = wii || tab;
    try {
      const res = await fetch(path, body === undefined ? undefined : {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(to && { [wii ? "X-Wii" : "X-Tab"]: to }) },
        body: JSON.stringify(body),
      });
      const r = await res.json();
      if (r.undo) r.on = to; // an Undo is for the scoreboard it changed
      return r;
    } catch (err) {
      // fetch throws a TypeError when nothing answers.
      return { ok: false, error: err.name === "TypeError" ? "the app isn't answering" : err.message };
    }
  }

  /**
   * @param {boolean|"note"} ok — "note": it was done, and it isn't good news
   * @param {() => void} [undo] — given: an Undo key beside the message, up for longer and
   *   in a place of its own, so a clip saved a second later doesn't take the way back
   */
  function toast(msg, ok, undo) {
    const t = $(undo ? "toast-undo" : "toast");
    const down = () => { t.className = "toast"; };
    t.replaceChildren(h("span", "", msg));
    if (undo) {
      const b = button("key mini", "Undo");
      b.addEventListener("click", () => { down(); undo(); });
      t.append(b);
    }
    t.className = "toast " + (ok === "note" ? "note" : ok ? "ok" : "err");
    clearTimeout(t._timer);
    t._timer = setTimeout(down, undo ? 8000 : ok ? 3000 : 6000);
  }

  /**
   * POST and toast the outcome — the shape every key here shares. An answer that
   * can be put back (`undo`) gets an Undo key.
   * @param {string|((r: object) => string)|null} okMsg — null: only a failure is toasted
   * @param {string|null} [wii] — as api()'s
   */
  async function act(path, body, okMsg, failLabel, wii) {
    const r = await api(path, body, wii);
    if (!r.ok) toast(`${failLabel}: ${r.error || "no answer from the app"}`, false);
    else if (okMsg != null) toast(typeof okMsg === "function" ? okMsg(r) : okMsg, true, putBack(r));
    return r;
  }

  /** What an answer's Undo key does. */
  const putBack = (r) => (r.undo ? () => act("/api/undo", { id: r.undo }, "Put back as it was", "Couldn't undo that", r.on) : undefined);

  function store(key, value) {
    try {
      if (value === undefined) return localStorage.getItem(key);
      localStorage.setItem(key, value);
    } catch (_) { /* private mode: the choice lasts this session */ }
    return null;
  }

  /**
   * An inline "are you sure", rendered into `slot`. The keyboard goes to it and
   * back to where it was once it's answered; Escape is No.
   * @param {{ html: Node[], yes: string, onYes: Function, tone?: string, other?: string, onOther?: Function, no?: string, onNo?: Function, quiet?: boolean }} o —
   *   html is nodes, not a string; tone: yes's key, red ("arm") unless it's simply what
   *   comes next ("next") or loses nothing (""); other: a second answer between the two;
   *   quiet: nobody here pressed anything, so the keyboard stays where it is
   * @returns {HTMLElement}
   */
  function confirmIn(slot, o) {
    const folded = slot.closest(".card.folded");
    if (folded) setFold(folded, false);
    if (slot.closest(".lines")) pages.closeSheet(); // it would ask from under the block that's open
    const from = document.activeElement;
    const box = h("div", "confirm");
    const msg = h("div", "confirm-msg");
    msg.id = `ask-${++asked}`;
    msg.append(...o.html);
    box.tabIndex = -1;
    box.setAttribute("role", "group");
    box.setAttribute("aria-labelledby", msg.id);
    const row = h("div", "key-row");
    const answer = (then) => {
      const here = box.contains(document.activeElement);
      slot.replaceChildren();
      if (here && from) focusFirst(from, ...sameKey(document, from)); // its list may have been redrawn since
      if (then) then();
    };
    const add = (cls, label, then) => {
      const b = button(cls, label);
      b.addEventListener("click", () => answer(then));
      row.append(b);
    };
    add(`key ${o.tone ?? "arm"}`, o.yes, o.onYes);
    if (o.other) add("key", o.other, o.onOther);
    add("key", o.no || "Cancel", o.onNo);
    box.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      answer(o.onNo);
    });
    box.append(msg, row);
    slot.replaceChildren(box);
    if (!o.quiet) box.focus();
    return box;
  }
  let asked = 0;

  /**
   * Redraw a list, the keyboard staying where it was: on the same node, or on the
   * one with its data-key.
   */
  function redraw(list, ...nodes) {
    const at = list.contains(document.activeElement) ? document.activeElement : null;
    list.replaceChildren(...nodes);
    if (!at) return;
    const again = list.contains(at) ? at : sameKey(list, at)[0];
    if (again) again.focus({ preventScroll: true });
  }
  const sameKey = (within, el) => (el.dataset.key ? [...within.querySelectorAll("[data-key]")].filter((n) => n.dataset.key === el.dataset.key) : []);

  /** Text, with <b> around the parts in `bold` — for confirm messages. */
  function rich(...parts) {
    return parts.map((p) => (typeof p === "string" ? document.createTextNode(p) : h("b", "", p.b)));
  }

  /** A <button> that never submits anything. */
  function button(cls, text) {
    const b = h("button", cls, text);
    b.type = "button";
    return b;
  }

  /** Whether a key is the one that's on. */
  function light(el, on) {
    el.classList.toggle("lit", on);
    el.setAttribute("aria-pressed", String(on));
  }

  /** The first of these that takes the focus: one in a closed pop-up doesn't. */
  const focusFirst = (...els) => els.find((el) => { el.focus(); return document.activeElement === el; });

  /** A hardware key, built rather than written as markup. */
  const key = (label, cls) => button("key" + (cls ? " " + cls : ""), label);

  /** A key that's a drawn icon alone (dock.css .ico-*); `what` is its name and its tooltip. */
  function iconKey(icon, what, cls = "mini") {
    const b = key("", `ico alone ico-${icon} ${cls}`);
    b.setAttribute("aria-label", what);
    b.title = what;
    return b;
  }

  /** A key to the block that settles what's beside it (data-open, for one written in the page). */
  function openKey(label, block) {
    const b = key(label, "mini");
    b.addEventListener("click", () => pages.openBlock(block));
    return b;
  }

  // ── Folding cards ───────────────────────────────────────────────────────────

  let folds = {};
  try { folds = JSON.parse(store(FOLDS_KEY) || "{}") || {}; } catch (_) { folds = {}; }

  /**
   * Make a card fold to its header. The header's label (and its .fold-sum,
   * the line a folded card shows) go into a fold key; the rest of the header
   * stays — badges, a switch — and .open-only parts of it go
   * when folded. Remembered per key in this browser. A card rebuilt with a new
   * header is made foldable again; its state comes back from its key.
   * @param {(open: boolean) => void} [onToggle] — after the operator folds or opens it
   */
  function foldable(card, foldKey, onToggle) {
    const head = card.querySelector(".card-head");
    if (!head || head.querySelector(".fold-btn")) return;
    card.dataset.foldKey = foldKey;
    if (onToggle) card.onFold = onToggle;
    const label = head.querySelector(".label");
    const sum = head.querySelector(".fold-sum");
    const btn = button("fold-btn" + (label ? "" : " bare"));
    btn.append(h("span", "fold-chev"));
    if (label) btn.append(label);
    if (sum) { sum.classList.add("fit"); btn.append(sum); }
    // A named card is a heading to jump between, its fold key inside it (the
    // heading takes no box of its own: dock.css .card-h).
    let top = btn;
    if (label) {
      top = h("h2", "card-h");
      top.setAttribute("aria-label", label.textContent); // not its summary as well
      top.append(btn);
    }
    head.replaceChildren(top, ...Array.from(head.children));
    btn.addEventListener("click", () => {
      setFold(card, !card.classList.contains("folded"));
      if (card.onFold) card.onFold(!card.classList.contains("folded"));
    });
    setFold(card, !!folds[foldKey], true);
  }

  function setFold(card, folded, quiet) {
    card.classList.toggle("folded", folded);
    const btn = card.querySelector(".fold-btn");
    if (btn) btn.setAttribute("aria-expanded", String(!folded));
    if (quiet) return;
    fitNames(); // its summary, or what it holds, comes into view
    const k = card.dataset.foldKey;
    if (!k) return;
    if (folded) folds[k] = 1;
    else delete folds[k];
    store(FOLDS_KEY, JSON.stringify(folds));
  }

  /** A folded card's one line. */
  function setSum(id, text) {
    const el = $(id);
    if (el.textContent !== text) el.textContent = text;
  }

  // ── Tooltips ────────────────────────────────────────────────────────────────
  //
  // Every title="…" is drawn here instead of by the browser: OBS's dock browser
  // cuts its native tooltips off at the dock's edge and through the text. The
  // title moves to data-tip while the pointer is on it (so the native one
  // never shows as well) and back when it leaves, so code reading .title sees
  // what it set. Mouse only: a tap on a phone would leave one standing.

  const TIP_DELAY_MS = 450;
  const tip = { el: null, timer: null };
  let pressedAt = null; // where the pointer last went down

  function tipPlace() {
    const box = $("tip");
    if (!tip.el || !box.classList.contains("on")) return;
    const r = tip.el.getBoundingClientRect();
    const vw = window.innerWidth || 400;
    const vh = window.innerHeight || 600;
    box.style.maxWidth = Math.max(120, Math.min(320, vw - 16)) + "px";
    const b = box.getBoundingClientRect();
    const below = r.bottom + 6;
    const top = below + b.height <= vh - 8 ? below : Math.max(8, r.top - 6 - b.height);
    const left = Math.max(8, Math.min(r.left + r.width / 2 - b.width / 2, vw - b.width - 8));
    box.style.left = Math.round(left) + "px";
    box.style.top = Math.round(top) + "px";
  }

  /** An element's title, which the tooltip holds while the pointer is on it. */
  function setTitle(el, text) {
    if (el === tip.el) el.dataset.tip = text;
    else if (el.title !== text) el.title = text;
  }

  /** @param {...(string|Node)} parts — said beside tip.el */
  function tipShow(...parts) {
    const box = $("tip");
    box.replaceChildren(...parts);
    box.style.left = "0px";
    box.style.top = "0px";
    box.classList.add("on");
    tipPlace();
  }

  function tipHide() {
    clearTimeout(tip.timer);
    const el = tip.el;
    tip.el = null;
    $("tip").classList.remove("on");
    if (!el) return;
    // A render that set a new title meanwhile wins.
    if (!el.getAttribute("title") && el.dataset.tip) el.setAttribute("title", el.dataset.tip);
    delete el.dataset.tip;
  }

  function tooltips() {
    document.addEventListener("pointerover", (e) => {
      if (e.pointerType && e.pointerType !== "mouse") return;
      const at = e.target && e.target.closest ? e.target : null;
      // A field too narrow for what's in it shows that instead: a folder, an address, a long tag.
      const cut = at && at.tagName === "INPUT" && /^(text|url|search)$/.test(at.type) && at !== document.activeElement
        && at.scrollWidth > at.clientWidth ? at.value : "";
      const el = cut ? at : at && at.closest("[title], [data-tip]");
      if (el === tip.el) return;
      tipHide();
      const text = el && (el.getAttribute("title") || "");
      if (!text && !cut) return;
      tip.el = el;
      el.dataset.tip = text;
      el.removeAttribute("title");
      // Brought under a pointer that hasn't moved since it pressed something: nobody is asking about it.
      if (pressedAt && pressedAt.x === e.clientX && pressedAt.y === e.clientY) return;
      tip.timer = setTimeout(() => { if (tip.el === el) tipShow(cut || el.dataset.tip || ""); }, TIP_DELAY_MS);
    });
    document.addEventListener("pointerout", (e) => {
      if (e.pointerType && e.pointerType !== "mouse") return; // a finger lifting: What's this? has just put one up
      if (tip.el && !(e.relatedTarget && tip.el.contains(e.relatedTarget))) tipHide();
    });
    document.addEventListener("pointerdown", (e) => { pressedAt = { x: e.clientX, y: e.clientY }; tipHide(); }, true);
    document.addEventListener("keydown", tipHide, true);
    if (window.addEventListener) {
      window.addEventListener("scroll", tipHide, true);
      window.addEventListener("blur", tipHide);
    }
  }

  // ── What's this? ────────────────────────────────────────────────────────────
  //
  // While it's on, a press says what it would have pressed: the title the
  // pointer would have shown, or what the block is for. Presses are caught on
  // their way down, before any key hears one (a hold on a character included),
  // and read as the finger lifts, so the page still scrolls. What isn't caught:
  // the page keys, to look round with, and the lines under the header, where a
  // report can be counting down.

  const STILL_WORKS = ".lines, #page-keys, #settings-groups";
  let explaining = false;

  function setExplaining(on) {
    explaining = on;
    tipHide();
    document.body.classList.toggle("explaining", on);
    $("explain-line").hidden = !on;
    if (on) $("btn-explain-done").focus();
    else focusFirst($("btn-explain"), $("btn-more"));
  }

  const blockOf = (id) => Blocks.BLOCKS.find((b) => b.id === id);

  /** A control's own words; "" when it's a box of several things, which its title describes. */
  function nameOf(el) {
    const label = el.closest("label");
    const said = el.getAttribute("aria-label") || (label ? label.querySelector("span")?.textContent
      : el.children.length ? "" : el.textContent || el.placeholder);
    return (said || "").trim();
  }

  function explain(target) {
    tipHide();
    let control = null; // pressed, but with no title of its own
    for (let el = target; el && el !== document.body; el = el.parentElement) {
      const block = blockOf(el.dataset.block);
      const title = el.title || el.dataset.tip;
      if (!title && !block) {
        if (!control && /^(BUTTON|INPUT|SELECT|LABEL)$/.test(el.tagName)) control = el;
        continue;
      }
      tip.el = control || (block ? el.querySelector(".card-head") : el);
      const name = nameOf(control || el) || (block && !control ? block.name : "");
      const text = title || (control ? `Part of ${block.name}: ${block.what}` : block.what);
      return tipShow(...(name && !text.startsWith(name) ? [h("b", "", name)] : []), text);
    }
  }

  function catchPresses() {
    for (const type of ["pointerdown", "pointerup", "mousedown", "click", "contextmenu"]) {
      document.addEventListener(type, (e) => {
        if (!explaining || e.target.closest(STILL_WORKS)) return;
        e.stopPropagation();
        if (!type.startsWith("pointer")) e.preventDefault(); // a field's focus, a list opening
        if (type === "pointerup" || (type === "click" && !e.detail)) explain(e.target); // no detail: a key pressed from the keyboard
      }, true);
    }
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && explaining) setExplaining(false); });
  }

  $("btn-explain").addEventListener("click", () => setExplaining(true));
  $("btn-explain-done").addEventListener("click", () => setExplaining(false));

  // ── Text that fits its box ──────────────────────────────────────────────────
  //
  // Text whose length changes (names, the event, the round, links, file
  // names) takes the width its box gives it, on the fonts' width axis: too
  // long, it narrows before anything is cut; with room to spare, it widens.
  // The same dock reads well in OBS's skinny dock and on a wide tablet.
  //
  // Each font has its range, FIT_RANGE, in its wdth: Saira's text from Extra
  // Condensed (62.5), as narrow as the dock's own labels and still read at a
  // glance, to Normal (100); its signs a little either side of their own
  // Extra Condensed; Martian Mono only narrower, to its narrowest. A box can
  // set its own in dock.css (--fit-min / --fit-max; --fit-max: 0 never
  // widens). Past the narrowest, the ellipsis takes over as before, and a
  // name cut short shows in full as its tooltip (a field shows it when
  // clicked into); a box that wraps (a Player list tag) wraps as before.
  //
  // A `fit` element is a field or a box of one line of text; a seed inside it
  // keeps its own width (dock.css). Only a box wider than its text widens: one
  // sized by its text would just push what's beside it. In a `fit-row`, the
  // fit children share one width: boxes sized by their own text, where
  // narrowing one would only hand its room to the other.
  //
  // fitNames() runs after every guarded render, a resize, a page or block
  // opening or folding, and typing. A box whose width and text haven't
  // changed is skipped, and the rest are measured in a few passes for all of
  // them, not one layout a name. Never throws: a name that doesn't fit is
  // only cut.

  const FIT_RANGE = {
    "Dock Text": [62.5, 100],
    "Dock Sign": [56, 75],
    "Dock Mono": [75, 100],
  };
  const FIT_NUDGE = 1.5; // when rounding leaves a name a pixel over

  const fitFaces = {};
  /** Its font's own width (its dock.css @font-face) and its range. Null: nothing to fit. */
  function fitSpec(el) {
    if (el._fitSpec !== undefined) return el._fitSpec;
    const cs = window.getComputedStyle(el);
    const family = cs.fontFamily.split(",")[0].replace(/["']/g, "").trim();
    if (!(family in fitFaces)) {
      let base = null;
      document.fonts.forEach((f) => {
        if (f.family.replace(/["']/g, "") === family) base = parseFloat(f.stretch) || 100;
      });
      fitFaces[family] = base;
    }
    const base = fitFaces[family];
    const range = FIT_RANGE[family];
    let spec = null;
    if (base != null && range) {
      const own = (name, fallback) => {
        const v = parseFloat(cs.getPropertyValue(name));
        return Number.isFinite(v) ? v : fallback;
      };
      const min = Math.min(base, own("--fit-min", range[0]));
      const max = Math.max(base, own("--fit-max", range[1]));
      if (min < base || max > base) spec = { base, min, max };
    }
    el._fitSpec = spec;
    return spec;
  }

  const fitText = (el) => (el.tagName === "INPUT" ? el.value : el.textContent);

  function fitNames(force, again) {
    try {
      const units = [];
      const rows = new Set();
      document.querySelectorAll(".fit").forEach((el) => {
        const row = el.parentElement;
        if (row && row.classList.contains("fit-row")) rows.add(row);
        else units.push({ box: el, els: [el] });
      });
      rows.forEach((row) => units.push({ box: row, els: Array.from(row.children).filter((c) => c.classList.contains("fit")), row: true }));

      const todo = units.filter((u) => {
        u.width = u.box.clientWidth;
        if (!u.width || !u.els.length) return false; // not showing: fitted when it does
        u.spec = fitSpec(u.els[0]);
        if (!u.spec) return false;
        // Kept on each name, not the row: a render that rebuilds them starts over.
        const key = u.width + "|" + u.els.map(fitText).join("\n");
        if (!force && u.els.every((el) => el._fitKey === key)) return false;
        u.els.forEach((el) => { el._fitKey = key; });
        return true;
      });
      if (!todo.length) return;

      const setWdth = (u, wdth) => u.els.forEach((el) => {
        el.style.fontVariationSettings = wdth == null ? "" : `"wdth" ${+wdth.toFixed(2)}`;
      });
      const num = (v) => parseFloat(v) || 0;
      const sides = (cs, border) => num(cs.paddingLeft) + num(cs.paddingRight)
        + (border ? num(cs.borderLeftWidth) + num(cs.borderRightWidth) : 0);
      // The room a unit's text has, less a pixel: widths are read in whole
      // pixels, and a name half a pixel over would still be cut.
      const room = (u) => {
        if (!u.row) return u.box.clientWidth - sides(window.getComputedStyle(u.box)) - 1;
        const cs = window.getComputedStyle(u.box);
        const kids = Array.from(u.box.children).filter((c) => c.offsetParent !== null);
        const others = kids.filter((c) => !u.els.includes(c)).reduce((sum, c) => sum + c.offsetWidth, 0);
        const gap = num(cs.columnGap) * Math.max(0, kids.length - 1);
        const own = u.els.reduce((sum, el) => sum + sides(window.getComputedStyle(el), true), 0);
        return u.box.clientWidth - sides(cs) - others - gap - own - 1;
      };
      // Cut ("clip") or wrapped ("wrap") as it is. (A box sized by its text
      // measures a pixel over its room, which is less a pixel: only this says
      // it's too long.)
      const short = (el) => {
        if (el.scrollWidth > el.clientWidth) return "clip";
        if (el.tagName === "INPUT") return false;
        const cs = window.getComputedStyle(el);
        const line = num(cs.lineHeight);
        return line > 0 && el.clientHeight - num(cs.paddingTop) - num(cs.paddingBottom) > line * 1.5 ? "wrap" : false;
      };
      // What its text takes up. A box's scrollWidth is never less than the box,
      // so a name that fits would read as exactly filling it: `fit-measure`
      // (dock.css) takes the box to nothing, and what's left is the text.
      const measure = (list, on) => list.forEach((u) => u.els.forEach((el) => el.classList.toggle("fit-measure", on)));
      const need = (u) => u.els.reduce((sum, el) => sum + el.scrollWidth, 0);

      // Each at its font's own width: does it fit as it is?
      todo.forEach((u) => setWdth(u, null));
      todo.forEach((u) => { u.room = room(u); u.short = u.row ? false : u.els.map(short).find(Boolean) || false; });
      measure(todo, true);
      todo.forEach((u) => { u.need = need(u); });
      const s = (u) => u.spec;
      // Too long: tried at its narrowest. Room to spare: at its widest.
      const over = todo.filter((u) => (u.row ? u.need > u.room : u.short) && s(u).min < s(u).base);
      // (An empty field keeps its own width: a placeholder isn't a name.)
      const under = todo.filter((u) => !over.includes(u) && !u.short && u.need > 0 && u.need < u.room && s(u).max > s(u).base);
      over.forEach((u) => { u.to = s(u).min; });
      under.forEach((u) => { u.to = s(u).max; });
      const tried = over.concat(under);
      tried.forEach((u) => setWdth(u, u.to));
      tried.forEach((u) => { u.needTo = need(u); });
      // Between: the text's width follows the axis close to a straight line,
      // so the width that just fits is read off the two measured; then
      // checked. Still too long at its narrowest is cut, as before.
      let settle = tried.filter((u) => (u.to < s(u).base ? u.needTo < u.room : u.needTo > u.room) && u.needTo !== u.need);
      settle.forEach((u) => {
        u.wdth = s(u).base + (u.to - s(u).base) * (u.room - u.need) / (u.needTo - u.need);
        setWdth(u, u.wdth);
      });
      for (let i = 0; i < 3 && settle.length; i++) {
        settle = settle.filter((u) => need(u) > u.room);
        settle.forEach((u) => {
          u.wdth = Math.max(s(u).min, u.wdth - FIT_NUDGE);
          setWdth(u, u.wdth);
        });
      }
      // Text that wraps onto more lines even at its narrowest gains nothing
      // by narrowing: its own width.
      over.forEach((u) => { if (u.short === "wrap" && u.needTo >= u.room) setWdth(u, null); });
      measure(todo, false);

      // A name cut short even so shows in full as its tooltip — unless it, or
      // a box around it, has a tooltip of its own (the score line
      // already names both sides in full).
      todo.forEach((u) => u.els.forEach((el) => {
        if (el.tagName === "INPUT") return;
        const cut = el.scrollWidth > el.clientWidth;
        const holder = el.closest("[title], [data-tip]");
        if (holder && !(holder === el && el.dataset.fitTitle === "1")) return;
        const text = cut ? fitText(el).trim() : "";
        if (el === tip.el) el.dataset.tip = text;
        else if (text) el.setAttribute("title", text);
        else el.removeAttribute("title");
        if (text) el.dataset.fitTitle = "1";
        else delete el.dataset.fitTitle;
      }));
      // A box sized by its text that narrowed or widened hands the difference
      // to its neighbours: once more for those, never more than once.
      if (!again && units.some((u) => u.width && u.box.clientWidth !== u.width)) fitNames(false, true);
    } catch (err) {
      console.error("[dock] fitting names failed", err);
    }
  }

  // Typing, and a field left (a pick sets its value from script): just that box.
  for (const type of ["input", "focusout"]) {
    document.addEventListener(type, (e) => {
      if (e.target && e.target.classList && e.target.classList.contains("fit")) fitNames();
    });
  }
  // Until the dock's fonts are in, every box was measured in a fallback font.
  if (document.fonts) {
    document.fonts.ready.then(() => fitNames(true));
    if (document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", () => fitNames(true));
  }

  // ── Autocomplete ────────────────────────────────────────────────────────────

  /**
   * A suggestion list under a text field. One
   * menu (#ac-menu) serves every field, placed under whichever has focus. A
   * list of our own rather than a <datalist>: OBS's dock browser draws those
   * badly, and a player suggestion carries their main's icon.
   *
   * ↑/↓ move, Enter or a tap picks, Escape closes. Enter with nothing
   * highlighted is left to the field — it commits what was typed — unless the
   * text is exactly a suggestion, which starts highlighted. A field's own
   * keydown handler must be added after this one and skip a defaultPrevented
   * key, so Enter on a suggestion doesn't also commit the typed text.
   *
   * @param {HTMLInputElement} input
   * @param {{
   *   source: (text: string) => (object[] | Promise<object[]>), // "" = the field just got focus
   *   label: (item: object) => string,
   *   render?: (item: object) => Node[],
   *   caption?: (items: object[]) => string,
   *   pick: (item: object) => void,
   * }} o
   */
  function autocomplete(input, o) {
    input.setAttribute("autocomplete", "off");
    input.addEventListener("focus", () => acOpen(input, o, ""));
    input.addEventListener("click", () => { if (ac.input !== input) acOpen(input, o, ""); });
    input.addEventListener("input", () => {
      clearTimeout(ac.timer);
      ac.timer = setTimeout(() => acOpen(input, o, input.value), 120);
    });
    input.addEventListener("blur", () => { if (ac.input === input) acClose(); });
    input.addEventListener("keydown", (e) => {
      const open = ac.input === input;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!open) return acOpen(input, o, input.value);
        acMove(e.key === "ArrowDown" ? 1 : -1);
      } else if (e.key === "Enter" && open && ac.active >= 0) {
        e.preventDefault();
        acPick(ac.active);
      } else if (e.key === "Escape" && open) {
        e.preventDefault();
        acClose();
      } else if (e.key === "Tab" && open) {
        acClose();
      }
    });
  }

  const ac = { input: null, o: null, items: [], active: -1, req: 0, timer: null };

  async function acOpen(input, o, text) {
    clearTimeout(ac.timer);
    const req = ++ac.req;
    let items = [];
    try { items = (await o.source(text.trim())) || []; } catch (err) { console.error("[dock] suggestions failed", err); }
    if (req !== ac.req || document.activeElement !== input) return; // typed on, or left the field
    if (!items.length) return acHide(); // not acClose: a lookup for what's being typed may be queued
    const want = text.trim().toLowerCase();
    Object.assign(ac, { input, o, items, active: want ? items.findIndex((it) => o.label(it).toLowerCase() === want) : -1 });
    acRender();
  }

  /** Close the menu and drop any lookup still on its way. */
  function acClose() {
    ac.req++;
    clearTimeout(ac.timer);
    acHide();
  }

  function acHide() {
    Object.assign(ac, { input: null, o: null, items: [], active: -1 });
    $("ac-menu").classList.remove("open");
    $("ac-menu").replaceChildren();
  }

  function acMove(delta) {
    const n = ac.items.length;
    ac.active = ac.active < 0 ? (delta > 0 ? 0 : n - 1) : (ac.active + delta + n) % n;
    acRender();
  }

  function acPick(i) {
    const { items, o } = ac;
    acClose();
    if (o && items[i]) o.pick(items[i]);
  }

  const acRender = guard("autocomplete", () => {
    const menu = $("ac-menu");
    const rows = [];
    const cap = ac.o.caption ? ac.o.caption(ac.items) : "";
    if (cap) rows.push(h("div", "ac-cap", cap));
    ac.items.forEach((it, i) => {
      const row = button("ac-item" + (i === ac.active ? " on" : ""));
      row.tabIndex = -1;
      row.append(...(ac.o.render ? ac.o.render(it) : [h("span", "ac-label", ac.o.label(it))]));
      // mousedown, not click, keeps the focus in the field — a blur would close the menu first.
      row.addEventListener("mousedown", (e) => e.preventDefault());
      row.addEventListener("click", () => acPick(i));
      rows.push(row);
    });
    menu.replaceChildren(...rows);
    menu.classList.add("open");
    acPlace();
    const on = menu.querySelector(".ac-item.on");
    if (on && on.scrollIntoView) on.scrollIntoView({ block: "nearest" });
  });

  /** Under the field, or over it when the dock has no room below. */
  function acPlace() {
    if (!ac.input) return;
    const menu = $("ac-menu");
    const r = ac.input.getBoundingClientRect();
    const vh = window.innerHeight || 600;
    const vw = window.innerWidth || 400;
    const below = vh - r.bottom - 8;
    const above = r.top - 8;
    const up = below < 160 && above > below;
    const width = Math.min(Math.max(r.width, 260), vw - 16);
    menu.style.left = Math.max(8, Math.min(r.left, vw - width - 8)) + "px";
    menu.style.width = width + "px";
    menu.style.maxHeight = Math.max(120, Math.min(300, up ? above : below)) + "px";
    menu.style.top = up ? "auto" : r.bottom + 2 + "px";
    menu.style.bottom = up ? vh - r.top + 2 + "px" : "auto";
  }

  if (window.addEventListener) {
    window.addEventListener("resize", acPlace);
    window.addEventListener("scroll", (e) => { if (e.target !== $("ac-menu")) acPlace(); }, true);
  }

  /** `list` narrowed to `text`: entries starting with it first, then containing it. */
  function narrow(list, text, limit = 40) {
    const q = text.toLowerCase();
    if (!q) return list.slice(0, limit);
    const starts = list.filter((v) => v.toLowerCase().startsWith(q));
    const has = list.filter((v) => !v.toLowerCase().startsWith(q) && v.toLowerCase().includes(q));
    return [...starts, ...has].slice(0, limit);
  }

  // The player list's prefixes and pronouns. Re-read at most every 30s: a
  // save in the Player list adds one rarely, and these are only suggestions.
  let fieldValues = null;
  async function knownValues() {
    if (fieldValues && Date.now() - fieldValues.at < 30000) return fieldValues;
    const r = await api("/api/players/values");
    if (r.ok) fieldValues = { at: Date.now(), prefixes: r.prefixes || [], pronouns: r.pronouns || [] };
    return fieldValues || { prefixes: [], pronouns: [] };
  }

  const COMMON_PRONOUNS = ["he/him", "she/her", "they/them", "he/they", "she/they", "any/all"];
  const textItem = { label: (v) => v };

  /** A field suggesting the player list's prefixes. */
  function prefixSuggest(input, pick) {
    autocomplete(input, {
      ...textItem,
      source: async (text) => narrow((await knownValues()).prefixes, text),
      pick,
    });
  }

  /** A field suggesting pronouns: the common ones, then any others in the player list. */
  function pronounSuggest(input, pick) {
    autocomplete(input, {
      ...textItem,
      source: async (text) => {
        const seen = new Set(COMMON_PRONOUNS);
        const more = (await knownValues()).pronouns.filter((v) => !seen.has(v.toLowerCase()));
        return narrow([...COMMON_PRONOUNS, ...more], text);
      },
      pick,
    });
  }

  /**
   * A suggestion row for a player: main, prefix, tag, pronoun. No seed or
   * team — at OBS-dock width they crowded the names out of the row.
   */
  function playerItem(p) {
    const out = [];
    const url = p.main ? icon(p.main) : null;
    if (url) {
      const img = h("img");
      img.alt = "";
      img.src = url;
      out.push(img);
    } else {
      out.push(h("span", "ac-noimg"));
    }
    const name = h("span", "ac-label");
    if (p.prefix) name.append(h("span", "ac-prefix fit", p.prefix));
    name.append(h("span", "ac-tag", p.tag || "?"));
    out.push(name);
    if (p.pronoun) out.push(h("span", "chip", p.pronoun));
    return out;
  }

  const playerName = (p) => [p.prefix, p.tag].filter(Boolean).join(" ");
  // As the overlay names a side: doubles players by tag alone.
  const sideName = (side) => side.teamName
    || side.players.map((p) => (side.players.length > 1 ? p.tag : playerName(p))).filter(Boolean).join(" / ");

  // ── Live state ──────────────────────────────────────────────────────────────

  let sb = null;           // state.scoreboard
  let status = null;       // the last control status
  let statusAt = 0;
  let gameLive = false;
  let followed = false;    // this game has had its turn to change the page
  let wiis = null;         // every Wii (`setups`): its set, its score, which is on air
  let asks = [];           // what the Wiis in the other tabs are asking (`asks`)
  const several = () => !!wiis && wiis.setups.length > 1;
  const wiiOf = (id) => wiis && wiis.setups.find((w) => w.id === id);
  /** The Wii that has this set on its scoreboard, with more than one of them. */
  const setAt = (setId) => (several() ? wiis.setups.find((w) => w.set && w.set.setId != null && String(w.set.setId) === String(setId)) : undefined);
  let characters = [];     // /api/characters, Melee's select-screen order

  // ── The Scoreboard ──────────────────────────────────────────────────────────

  /** Per side: the nodes the scoreboard updates in place. Rebuilt only when the player count or the mode changes. */
  const sides = [null, null];

  // Melee's team colours, as the app stores them (modes/doubles.js TEAM_COLORS).
  const TEAM_SWATCHES = [["red", "#D32F2F"], ["blue", "#1565C0"], ["green", "#2E7D32"]];
  const sameHex = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

  /**
   * A text field bound to the scoreboard. Commits on change (Enter or leaving
   * the field); Escape puts the saved value back.
   * @param {(value: string) => Promise<object>} commit
   */
  function bindField(input, commit) {
    input.addEventListener("input", () => { input.dataset.dirty = "1"; });
    input.addEventListener("keydown", (e) => {
      if (e.defaultPrevented) return; // the autocomplete took it
      if (e.key === "Enter") input.blur();
      if (e.key === "Escape") {
        delete input.dataset.dirty;
        input.value = input.dataset.saved || "";
        input.blur();
      }
    });
    input.addEventListener("change", async () => {
      if (!input.dataset.dirty) return;
      const r = await commit(input.value.trim());
      delete input.dataset.dirty;
      if (!r.ok) {
        if (!r.cancelled) toast(`Couldn't save that: ${r.error}`, false);
        input.value = input.dataset.saved || "";
      }
    });
    // Left without a change: show whatever the app has now.
    input.addEventListener("blur", () => {
      if (!input.dataset.dirty) input.value = input.dataset.saved || "";
    });
  }

  /** Show `value` unless the operator is busy with the field. */
  function setField(input, value) {
    input.dataset.saved = value;
    if (input.dataset.dirty || input.dataset.sending || document.activeElement === input) return;
    if (input.value !== value) input.value = value;
  }

  /**
   * A suggestion picked into a bound field: shown at once, the field left,
   * and `send` commits it — directly, since a value set from script raises no
   * change event. The field holds the pick until the app answers.
   * @param {() => Promise<object>} send
   */
  async function commitPick(input, value, send) {
    const before = input.dataset.saved || "";
    delete input.dataset.dirty;
    input.dataset.sending = "1";
    input.dataset.saved = value;
    input.value = value;
    input.blur();
    const r = await send();
    delete input.dataset.sending;
    if (!r.ok) {
      if (!r.cancelled) toast(`Couldn't save that: ${r.error}`, false);
      if (input.dataset.saved === value) input.dataset.saved = before;
    }
    if (document.activeElement !== input && !input.dataset.dirty) input.value = input.dataset.saved || "";
  }

  /**
   * Players for a name field: the loaded event's entrants, or the player list
   * (with no event, or `listOnly`). Clicked into empty, it's all of them —
   * by seed, or A–Z — so a name can be picked without typing.
   */
  async function playerSuggestions(text, listOnly) {
    const r = await api("/api/players/suggest?q=" + encodeURIComponent(text) + (listOnly ? "&scope=list" : ""));
    if (!r.ok) return [];
    const total = r.total || 0;
    return (r.players || []).map((p) => ({ ...p, scope: r.scope, total }));
  }

  function playerCaption(items) {
    const first = items[0] || {};
    const name = first.scope === "event" ? "Entered in this event" : "Player list";
    return first.total > items.length && items.length > 12 ? `${name} · ${items.length} of ${first.total} — type to search` : name;
  }

  /**
   * A name change on the scoreboard. A different player unlinks the scoreboard
   * from its start.gg set (the app says `detached`), so say so — Report and the
   * seed have just gone.
   */
  async function editPlayer(path, body) {
    const r = await api(path, body);
    if (r.ok && r.detached) toast("Unlinked from the start.gg set: this one can't be reported", "note", putBack(r));
    return r;
  }

  const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
  /** Which player of which set is in a slot. */
  const inSlot = (b, side, index) => {
    const p = b && b.sides[side].players[index];
    return p ? JSON.stringify([b.setId, p.playerId, p.tag, p.prefix]) : "";
  };
  let renaming = null; // the open question about a name: { side, index, who (inSlot()), drop() }

  /**
   * A tag or team typed over a start.gg set's player: only the operator knows
   * whether that's their name put right or someone else, so it asks.
   * @param {"tag"|"prefix"} field
   */
  function retype(side, index, field, value) {
    const body = { side, index, [field]: value };
    const p = sb.sides[side].players[index] || {};
    const now = playerName({ ...p, [field]: value });
    if (sb.setId == null || !p.tag || !now || sameName(p[field] || "", value)) return editPlayer("/api/player", body);
    if (renaming) renaming.drop();
    return new Promise((done) => {
      const slot = $("name-confirm");
      const settle = (r) => { renaming = null; done(r); };
      const cancel = () => settle({ ok: false, cancelled: true });
      renaming = { side, index, who: inSlot(sb, side, index), drop: () => { slot.replaceChildren(); cancel(); } };
      confirmIn(slot, {
        html: rich("Is ", { b: now }, " still ", { b: playerName(p) }, "? For a different player this stops being start.gg's set, and can't be reported."),
        yes: "Same player",
        tone: "",
        onYes: async () => settle(await editPlayer("/api/player", { ...body, keepLink: true })),
        other: "Different player",
        onOther: async () => settle(await editPlayer("/api/player", body)),
        onNo: cancel,
      });
    });
  }

  /**
   * A Scoreboard tag field's suggestions. A pick puts the whole player in that
   * slot — tag, prefix, pronoun, start.gg id and main — as a set load would.
   */
  function tagSuggest(input, side, index) {
    autocomplete(input, {
      label: (p) => p.tag,
      source: (text) => playerSuggestions(text, false),
      caption: playerCaption,
      render: playerItem,
      pick: (p) => commitPick(input, p.tag, () => {
        if (p.scope === "event" && p.startggPlayerId) return editPlayer("/api/players/assign", { side, index, playerId: p.startggPlayerId });
        if (p.ref != null) return editPlayer("/api/players/assign", { side, index, ref: p.ref, tag: p.tag });
        return editPlayer("/api/player", { side, index, tag: p.tag, prefix: p.prefix || "" });
      }),
    });
  }

  /**
   * One side of the scoreboard. Singles: a character per player. Doubles: the
   * team's colour instead — the overlay shows the colour, not four
   * characters. No prefix either: the overlay shows doubles players by tag
   * alone. The colour dots go on a line under the players, with the seed and
   * team name, so the tags get the column's whole width.
   */
  function buildSide(i, count, doubles) {
    const root = $("side-" + i);
    root.classList.toggle("doubles", doubles);
    root.classList.remove("crew");
    const lChip = button("l-chip", "L");
    lChip.title = "[L] on stream — the side that came from losers. Set automatically in grand finals";
    lChip.addEventListener("click", () => toggleLosers(i));

    const who = h("div", "who");
    const players = [];
    // Singles: seed and team name ride on the prefix line rather than a line
    // of their own. Doubles has no prefix line, so they go on the colour line
    // under both players.
    const seedSub = h("span", "side-sub fit");
    const teamSub = h("span", "side-sub fit");
    for (let n = 0; n < count; n++) {
      const row = h("div", "player");
      const charWrap = h("div", "char-wrap");
      let charBtn = null;
      let img = null;
      if (!doubles) {
        charBtn = button("char empty");
        charBtn.title = "Character";
        img = h("img");
        img.alt = "";
        charBtn.append(img);
        charBtn.addEventListener("click", () => openPicker(i, n));
        charWrap.append(charBtn);
      }
      const port = h("span", "port");
      const who1 = `${i ? "Right" : "Left"} player${count > 1 ? ` ${n + 1}` : ""}`;
      const tag = h("input", "tag fit");
      tag.type = "text";
      tag.setAttribute("aria-label", `${who1}'s tag`);
      tag.placeholder = count > 1 ? `Player ${n + 1}` : "Player";
      tag.spellcheck = false;
      // The suggestions first: their Enter must run before the field's own.
      tagSuggest(tag, i, n);
      bindField(tag, (v) => retype(i, n, "tag", v));
      const names = h("div", "names");
      let prefix = null;
      if (!doubles) {
        prefix = h("input", "prefix fit");
        prefix.type = "text";
        prefix.setAttribute("aria-label", `${who1}'s team`);
        prefix.placeholder = "Team";
        prefix.spellcheck = false;
        prefixSuggest(prefix, (v) => commitPick(prefix, v, () => retype(i, n, "prefix", v)));
        bindField(prefix, (v) => retype(i, n, "prefix", v));
        const preRow = h("div", "pre-row");
        preRow.append(prefix, seedSub, teamSub);
        names.append(preRow);
      }
      names.append(tag);
      charWrap.append(port);
      row.append(charWrap, names);
      who.append(row);
      players.push({ charBtn, img, port, prefix, tag });
    }

    const box = h("div", "score-box");
    const dec = iconKey("minus", "Take a game away", "");
    const score = h("output", "score", "0");
    const inc = iconKey("plus", "Give this side a game", "");
    dec.addEventListener("click", () => bump(i, -1));
    inc.addEventListener("click", () => bump(i, 1));
    box.append(dec, score, inc);

    let swatches = null;
    if (doubles) {
      const group = h("div", "team-colors");
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", "Team colour");
      swatches = TEAM_SWATCHES.map(([name, hex]) => {
        const b = button("swatch " + name);
        b.title = `${name[0].toUpperCase()}${name.slice(1)} team`;
        b.setAttribute("aria-label", b.title);
        b.addEventListener("click", () => setTeamColor(i, name, hex));
        group.append(b);
        return { hex, b };
      });
      const subRow = h("div", "sub-row");
      subRow.append(group, seedSub, teamSub);
      who.append(subRow);
    }
    root.replaceChildren(lChip, who, box);
    sides[i] = { count, doubles, lChip, players, seedSub, teamSub, score, dec, inc, swatches };
    applyKeyHints();
  }

  /**
   * One side of the scoreboard in a crew battle: the crew's name over whoever is
   * in, their character, and the crew's stocks left, whose ± is one stock for
   * the player in (as the score hotkeys are). Names aren't typed here — a tap
   * on them opens the Crew battle block, where the roster is.
   */
  function buildCrewSide(i) {
    const root = $("side-" + i);
    root.classList.remove("doubles");
    root.classList.add("crew");
    const charBtn = button("char empty");
    const img = h("img");
    img.alt = "";
    charBtn.append(img);
    charBtn.addEventListener("click", () => openPicker(i, 0));
    const port = h("span", "port");
    const charWrap = h("div", "char-wrap");
    charWrap.append(charBtn, port);
    const names = button("crew-names");
    names.title = "Open the crew's roster";
    names.addEventListener("click", () => pages.openBlock("crew"));
    const crewName = h("span", "crew-sub fit");
    const inName = h("span", "crew-in fit");
    names.append(crewName, inName);
    const row = h("div", "player");
    row.append(charWrap, names);
    const who = h("div", "who");
    who.append(row);

    const box = h("div", "score-box");
    const decTitle = "Take a stock from the player in";
    const incTitle = "Give the player in a stock back";
    const dec = iconKey("minus", decTitle, "");
    const score = h("output", "score", "0");
    const inc = iconKey("plus", incTitle, "");
    dec.addEventListener("click", () => bump(i, -1));
    inc.addEventListener("click", () => bump(i, 1));
    box.append(dec, score, inc);
    root.replaceChildren(who, box);
    sides[i] = {
      crew: true, count: 1, doubles: false, crewName, inName, score, dec, inc,
      players: [{ charBtn, img, port, prefix: null, tag: null }],
      decTitle, incTitle,
    };
    applyKeyHints();
  }

  function renderCrewSide(i, side, team, stocksEach) {
    const s = sides[i];
    const m = team.members.find((x) => x.status === "active") || null;
    s.crewName.textContent = team.name;
    s.inName.textContent = m ? m.tag : "Nobody in. Tap to pick";
    s.inName.classList.toggle("none", !m);
    const ui = s.players[0];
    const ch = m ? side.players[0] && side.players[0].character : null;
    const url = ch ? icon(ch) : null;
    ui.charBtn.classList.toggle("empty", !url);
    if (url && ui.img.getAttribute("src") !== url) ui.img.src = url;
    ui.charBtn.disabled = !m;
    ui.charBtn.title = !m ? "Send someone in first" : ch ? `${ch.name} — change` : "Pick a character";
    ui.charBtn.setAttribute("aria-label", `${m ? m.tag : team.name}'s character: ${ch ? ch.name : "none"}`);
    s.score.textContent = String(team.total);
    s.dec.disabled = !m;
    s.inc.disabled = !m || m.stocks >= stocksEach;
  }

  const renderStrip = guard("strip", () => {
    if (!sb) return;
    const crew = sb.crew || null;
    $("strip").classList.toggle("crew", !!crew);
    const edited = sb.overrides || {};

    setField($("round"), sb.round || "");
    $("round").classList.toggle("edited", !!edited.round);

    const bo = $("best-of");
    bo.querySelector("option").textContent = edited.bestOf ? "Auto" : `Auto · ${sb.bestOfLabel}`;
    if (document.activeElement !== bo) bo.value = edited.bestOf || "";
    bo.classList.toggle("edited", !!edited.bestOf);

    const anyEdit = !!(edited.round || edited.bestOf || (edited.losers || []).some((l) => l != null));
    $("btn-text-auto").classList.toggle("show", anyEdit);

    const ref = [];
    if (crew) ref.push(`Crew battle · ${crew.stocksEach} stock${crew.stocksEach === 1 ? "" : "s"} each`);
    else if (!sb.setId) ref.push("Manual set");
    else if (sb.isPreview) ref.push("Preview set");
    else ref.push(`Set ${sb.identifier || sb.setId}`);
    if (sb.isReset) ref.push("Reset");
    else if (sb.isGrandFinal) ref.push("Grand final");
    $("set-ref").textContent = ref.join(" · ");

    const doubles = !!sb.isDoubles;
    const mode = $("btn-doubles");
    light(mode, doubles);
    mode.setAttribute("aria-pressed", String(doubles));

    sb.sides.forEach((side, i) => {
      if (crew) {
        if (!sides[i] || !sides[i].crew) buildCrewSide(i);
        return renderCrewSide(i, side, crew.teams[i], crew.stocksEach);
      }
      const count = doubles ? side.players.length : 1;
      if (!sides[i] || sides[i].crew || sides[i].count !== count || sides[i].doubles !== doubles) buildSide(i, count, doubles);
      const s = sides[i];
      s.lChip.classList.toggle("on", !!side.losers);
      s.lChip.classList.toggle("pinned", (edited.losers || [])[i] != null);
      side.players.slice(0, count).forEach((p, n) => {
        const ui = s.players[n];
        if (ui.prefix) setField(ui.prefix, p.prefix || "");
        setField(ui.tag, p.tag || "");
        if (!ui.charBtn) return;
        const url = icon(p.character);
        ui.charBtn.classList.toggle("empty", !url);
        if (url && ui.img.getAttribute("src") !== url) ui.img.src = url;
        ui.charBtn.title = p.character ? `${p.character.name} — change` : "Pick a character";
        ui.charBtn.setAttribute("aria-label", `${playerName(p) || (i ? "Right player" : "Left player")}'s character: ${p.character ? p.character.name : "none"}`);
      });
      (s.swatches || []).forEach((w) => {
        const on = sameHex(side.color, w.hex);
        w.b.classList.toggle("on", on);
        w.b.setAttribute("aria-pressed", String(on));
      });
      // "Seed 20", or "#20" where the word won't fit beside the Team field (fitSeeds).
      if (side.seed != null) s.seedSub.replaceChildren(h("span", "seed-word", "Seed "), h("span", "seed-num", String(side.seed)));
      else s.seedSub.replaceChildren();
      s.seedSub.title = side.seed != null ? `Seed ${side.seed}` : "";
      s.teamSub.textContent = side.teamName || "";
      s.teamSub.title = side.teamName ? `Team name on stream: ${side.teamName}` : "";
      s.score.textContent = String(side.score);
      s.dec.disabled = side.score <= 0;
    });
    fitSeeds();

    $("btn-clear-score").disabled = !sb.sides.some((x) => x.score > 0);
    renderSummary();
    renderPorts();
    renderActions();
    renderSetsMarks();
  });

  /**
   * The score line, for when the Scoreboard isn't in view: both tags and the
   * score. Tags alone — the line is narrow, and a sponsor in front would leave
   * a letter of each — with the full names in its tooltip.
   */
  function renderSummary() {
    const [a, b] = sb.sides;
    const tags = (side) => side.teamName || side.players.map((p) => p.tag).filter(Boolean).join(" / ");
    const sum = $("strip-summary");
    sum.classList.add("fit-row"); // both tags narrow together: each box is its text's width
    // Rebuilt only when it reads differently: new names are measured again.
    const key = [tags(a), a.score, b.score, tags(b)].join("\n");
    if (sum._key !== key) sum.replaceChildren(
      h("span", "sum-name fit", tags(a) || "Left"),
      h("span", "sum-score", `${a.score}–${b.score}`),
      h("span", "sum-name fit", tags(b) || "Right"),
    );
    sum._key = key;
    setTitle(sum, `${sideName(a) || "Left"} ${a.score}–${b.score} ${sideName(b) || "Right"}. Tap to open the scoreboard`);
  }

  $("strip-summary").addEventListener("click", () => pages.openBlock("score"));

  /** Tap a colour to set it; tap the lit one to clear it. */
  function setTeamColor(i, name, hex) {
    if (!sb) return;
    const clear = sameHex(sb.sides[i].color, hex);
    act("/api/side-color", { side: i, color: clear ? null : name }, null, "Colour change failed");
  }

  // Back to singles drops each side's second player, so it asks first if
  // there's a name to lose.
  $("btn-doubles").addEventListener("click", () => {
    if (!sb) return;
    const on = !sb.isDoubles;
    const go = () => act("/api/doubles", { on }, on ? "Doubles — two players a side" : "Singles", "Couldn't switch");
    const partners = on ? [] : sb.sides.map((x) => x.players[1]).filter((p) => p && p.tag).map(playerName);
    if (!partners.length) return go();
    confirmIn($("clear-confirm"), {
      html: rich("Back to singles? ", { b: partners.join(" and ") }, " come off the scoreboard."),
      yes: "Singles",
      onYes: go,
    });
  });

  function bump(side, delta) {
    act("/api/score", { side, delta }, null, "Score change failed");
  }

  function toggleLosers(i) {
    if (!sb) return;
    // Both sides are sent: an omitted entry would arrive as null and clear
    // the other side's override.
    const next = [...((sb.overrides && sb.overrides.losers) || [null, null])];
    next[i] = !sb.sides[i].losers;
    act("/api/set-text", { losers: next }, null, "[L] change failed");
  }

  // Common round and match names, after the loaded bracket's own.
  const ROUND_TERMS = [
    "Winners Round 1", "Winners Round 2", "Winners Round 3", "Winners Quarter-Final", "Winners Semi-Final", "Winners Final",
    "Losers Round 1", "Losers Round 2", "Losers Round 3", "Losers Round 4", "Losers Top 8",
    "Losers Quarter-Final", "Losers Semi-Final", "Losers Final", "Grand Final", "Grand Final Reset",
    "Pools", "Top 8", "Top 16", "Top 32", "Final", "Semi-Final", "Quarter-Final",
    "Friendlies", "Casuals", "Exhibition Match", "Money Match", "Crew Battle", "Round Robin", "Ladder", "Freeplay",
  ];

  function roundOptions() {
    const out = [];
    const seen = new Set();
    const add = (name) => {
      const v = String(name || "").trim();
      if (v && !seen.has(v.toLowerCase())) { seen.add(v.toLowerCase()); out.push(v); }
    };
    ((bracket && bracket.rounds) || []).forEach((r) => add(r.name));
    sets.forEach((s) => add(s.roundName));
    ROUND_TERMS.forEach(add);
    return out;
  }

  autocomplete($("round"), {
    ...textItem,
    source: (text) => narrow(roundOptions(), text, 60),
    pick: (v) => commitPick($("round"), v, () => api("/api/set-text", { round: v })),
  });
  bindField($("round"), (v) => api("/api/set-text", { round: v || null }));

  $("best-of").addEventListener("change", () =>
    act("/api/set-text", { bestOf: $("best-of").value || null }, null, "Best-of change failed"));

  $("btn-text-auto").addEventListener("click", () =>
    act("/api/set-text", { round: null, bestOf: null, losers: [null, null] }, "Set text back to automatic", "Couldn't reset it"));

  // ── Ports (the scoreboard's chips + the Ports block) ───────────────────────────────

  /** How the ports were matched, in words: the app's `method`. */
  const PORT_METHODS = { positional: "Guess", character: "Matched", manual: "Set by hand" };

  const renderPorts = guard("ports", () => {
    const pm = (status && status.portMapping) || { method: null, ports: [] };
    const mapped = !!(pm.ports && pm.ports.length);
    const guess = mapped && pm.method === "positional";

    sides.forEach((s, i) => {
      if (!s) return;
      s.players.forEach((ui, n) => {
        const p = (pm.ports || []).find((x) => x.side === i && x.slot === n);
        ui.port.textContent = p ? `P${p.port + 1}` : "";
        ui.port.className = "port" + (p ? (guess ? " guess" : " set") : "");
        ui.port.title = p ? (guess ? `Port ${p.port + 1} is only a guess: check it` : `Port ${p.port + 1}, ${pm.method === "manual" ? "set by hand" : "matched by character"}`) : "";
      });
    });

    const badge = $("method-badge");
    // The app reports "positional" before any game: there is no guess yet.
    badge.textContent = (mapped && PORT_METHODS[pm.method]) || "—";
    badge.className = "badge" + (mapped && pm.method ? " " + pm.method : "");

    setSum("sum-ports", mapped
      ? pm.ports.map((p) => `P${p.port + 1} ${p.name || (p.side === 0 ? "Left" : "Right")}`).join(" · ")
      : "No game yet");

    renderEarlier(pm.earlier || []);

    const list = $("ports-list");
    if (!pm.ports || !pm.ports.length) {
      list.replaceChildren(h("div", "empty-note", "No game yet — the ports are matched when one starts."));
      return;
    }
    list.replaceChildren(...pm.ports.map((p) => {
      const line = h("div", "port-line");
      const side = h("span", "p-side " + (p.side === 0 ? "l" : "r"), `${p.side === 0 ? "Left" : "Right"}${p.name ? " · " + p.name : ""}`);
      line.append(h("span", "p-port", `Port ${p.port + 1}`), side);
      return line;
    }));
  });

  /**
   * The ports were put right after some games: were those points on the wrong
   * player too? Asked on every dock until one answers.
   * @param {number[]} games — which, by their place in the set
   */
  function renderEarlier(games) {
    const slot = $("earlier-games");
    const at = games.filter((i) => sb && sb.games[i]);
    const says = at.length ? JSON.stringify([sb.setId, at.map((i) => [i, sb.games[i].winnerSide]), sb.sides.map(sideName)]) : "";
    if ((slot.dataset.says || "") === says) return;
    slot.dataset.says = says;
    if (!at.length) return slot.replaceChildren();
    const one = at.length === 1;
    const [had, gets] = one ? [0, 1].map((n) => sideName(sb.sides[n ? 1 - sb.games[at[0]].winnerSide : sb.games[at[0]].winnerSide]) || "the other player") : [];
    const which = one ? `Game ${at[0] + 1}` : `Games ${at.slice(0, -1).map((i) => i + 1).join(", ")} and ${at[at.length - 1] + 1}`;
    confirmIn(slot, {
      html: one ? rich(`${which} went to `, { b: had }, " on the old ports. Should it be ", { b: gets }, "'s?")
        : rich(`${which} were scored on the old ports. Should their winners swap too?`),
      yes: one ? `Give it to ${gets}` : "Swap them",
      tone: "",
      onYes: () => act("/api/earlier-games", { move: true }, one ? `${which} is ${gets}'s` : `${which} swapped`, "Couldn't change that"),
      no: "Leave it",
      onNo: () => act("/api/earlier-games", { move: false }, null, "Couldn't save that"),
      quiet: true,
    });
  }

  // ── The scoreboard's keys: sides, ports, detect, start, report ──────────────────────

  let startBusy = false;

  // Start and Report exist only for a set loaded from start.gg: a manual set
  // has nothing to report to. One that can't be pressed yet stays where it is and
  // says why in its tooltip, so neither moves while a set is played.
  const renderActions = guard("actions", () => {
    const cs = (status && status.currentSet) || {};
    const fromStartgg = !!(sb && sb.setId);
    const start = $("btn-start");
    start.classList.toggle("gone", !fromStartgg);
    if (!startBusy) start.disabled = !cs.canStart;
    setTitle(start, fromStartgg && !cs.canStart && cs.startReason ? `Start is off: ${cs.startReason}` : "Mark this set in progress on start.gg");
    const report = $("btn-report");
    report.classList.toggle("gone", !fromStartgg);
    const sent = hasResult();
    report.disabled = !fromStartgg || !cs.canReport || sent;
    const why = fromStartgg && !cs.canReport ? cs.reason || "" : "";
    setTitle(report, sent ? "start.gg has this result" : why ? `Can't report yet: ${why}` : "Report the result to start.gg (asks first)");
    // An open "Report X wins 2–1?" that no longer reads true goes: Yes would
    // report whatever the scoreboard says then, not what it asked.
    const rc = $("report-confirm");
    if (rc.firstChild && (report.disabled || rc._key !== reportKey())) rc.replaceChildren();
    // Worth a line only when it stops both: no token, or a bracket that hasn't started.
    // A tie stops Report alone, and settles itself.
    $("strip-hint").textContent = why === cs.startReason ? why : "";
    $("btn-add-token").classList.toggle("gone", !fromStartgg || !settingsState || settingsState.fields.STARTGG_TOKEN.set);
    renderNext();
  });

  // What to do now, in a line under the keys, with the key it means in bright
  // green (nextStep() in blocks.js). The line carries that key itself while it's
  // under More keys, or a key to the block it names while that isn't on the page.

  let hands = null;        // hands-off sets, as the app last sent it
  const STEP_KEYS = { start: "btn-start", report: "btn-report" };
  let counting = false;    // Auto-report's countdown is up

  function stepState() {
    const cs = (status && status.currentSet) || {};
    const pm = (status && status.portMapping) || {};
    const row = opsRowNow();
    const [a, b] = sb.sides.map((s) => s.score);
    const { teams } = sb.crew || {};
    const beaten = teams ? teams.findIndex((t) => !t.total) : -1;
    return {
      crew: teams && {
        winner: beaten < 0 ? null : teams[1 - beaten].name,
        empty: teams.filter((t) => !t.members.some((m) => m.status === "active")).map((t) => t.name),
      },
      event: !!eventTitle,
      friendlies: isFriendlies(),
      named: !!sb.setId || sb.sides.some((s) => s.players.some((p) => p.tag)),
      fromStartgg: !!sb.setId,
      canStart: !!cs.canStart,
      canReport: !!cs.canReport,
      auto: !!(setRules && setRules.autoReport) || !!(hands && hands.on),
      hands: hands && hands.on ? hands : null,
      counting,
      // start.gg's word over ours: a TO may have reported it, or taken ours back.
      reported: row ? row.status === "done" : !!sb.reported,
      won: sb.isWon,
      unruled: !sb.bestOfLabel && a !== b,
      live: gameLive,
      guessed: pm.method === "positional" && !!(pm.ports && pm.ports.length),
    };
  }

  const renderNext = guard("next step", () => {
    if (!sb) return;
    const line = $("next-step");
    const step = device.steps ? Blocks.nextStep(stepState()) : { text: "" };
    for (const [name, id] of Object.entries(STEP_KEYS)) $(id).classList.toggle("next", step.press === name);
    const press = step.press && $(STEP_KEYS[step.press]);
    const away = press && $("score-more").contains(press);
    const open = step.open && !pages.isShown(step.open) ? step.open : "";
    // Rebuilt only when it reads differently, so its key isn't swapped out from under a press.
    const says = [step.text, away ? step.press : "", open].join("|");
    if (line.dataset.says === says) return;
    line.dataset.says = says;
    line.hidden = !step.text;
    line.replaceChildren(h("span", "", step.text));
    if (away) {
      const b = key(press.textContent, "mini next");
      b.title = press.title;
      b.addEventListener("click", () => press.click());
      line.append(b);
    }
    if (open) line.append(openKey(blockOf(open).name, open));
  });

  /** What a Report confirm asks about: the set, who's on each side and the score. */
  function reportKey() {
    return sb ? [sb.setId, ...sb.sides.map((s) => `${sideName(s)}:${s.score}`)].join("|") : "";
  }

  /** Whether start.gg has this set's result as the scoreboard has it now. */
  function hasResult() {
    const row = opsRowNow();
    if (!row) return !!(sb && sb.reported) && sb.sides.every((s, i) => s.score === sb.reported[i]);
    return row.status === "done" && sb.sides.every((s) => row.slots.some((x) => x.entrantId === String(s.entrantId) && x.score === s.score));
  }

  $("btn-sides").addEventListener("click", () => act("/api/swap-sides", {}, "Sides switched", "Switch sides failed"));

  // No confirm, as ± has none: the message has an Undo.
  $("btn-clear-score").addEventListener("click", () => {
    const was = sb ? sb.sides.map((x) => x.score).join("–") : "";
    act("/api/clear-score", {}, `Score cleared${was ? ` (was ${was})` : ""}`, "Couldn't clear the score");
  });

  $("btn-clear-set").addEventListener("click", () => {
    const busy = sb && (sb.setId || sb.sides.some((s) => s.score > 0 || s.players.some((p) => p.tag)));
    const clear = () => act("/api/clear-set", {}, "Scoreboard cleared", "Couldn't clear it");
    if (!busy) return clear();
    confirmIn($("clear-confirm"), {
      html: rich("Clear ", { b: sb.sides.map(sideName).map((n) => n || "?").join(" vs ") }, " off the scoreboard? Nothing is reported."),
      yes: "Clear it",
      tone: "",
      onYes: clear,
    });
  });
  $("btn-ports").addEventListener("click", () => act("/api/swap", {}, "Ports swapped", "Swap failed"));
  $("btn-redetect").addEventListener("click", () => act("/api/reresolve", {},
    (r) => (r.method === "positional" ? `Still a guess, check it: ${r.summary}` : `Matched by character: ${r.summary}`),
    "Detect failed"));

  // No confirm: it only moves the set from waiting to in progress, which is
  // what putting it on the scoreboard means anyway, and start.gg refuses it
  // for any other state.
  $("btn-start").addEventListener("click", async () => {
    startBusy = true;
    $("btn-start").disabled = true;
    const r = await act("/api/start-set", {}, "Set started on start.gg", "Couldn't start the set");
    startBusy = false;
    if (r.ok) fetchSets();
  });

  // Two steps, because this publishes to the live bracket.
  $("btn-report").addEventListener("click", () => {
    const cs = status && status.currentSet;
    if (!cs || !cs.canReport || !sb) return;
    const [a, b] = sb.sides.map((s) => s.score);
    const w = sideName(sb.sides[a > b ? 0 : 1]) || "the winner";
    const score = `${Math.max(a, b)}–${Math.min(a, b)}`;
    const early = sb.firstTo && !sb.isWon;
    $("report-confirm")._key = reportKey();
    confirmIn($("report-confirm"), {
      html: early ? rich("Not over yet: ", { b: `${w} ${score}` }, `, first to ${sb.firstTo}. Report anyway?`)
        : rich("Report ", { b: w }, " wins ", { b: score }, " to start.gg?"),
      yes: early ? "Report anyway" : "Report it",
      tone: early ? "arm" : "next",
      onYes: async () => {
        // The reported set leaves the open list, so the next is one tap away.
        const r = await act("/api/report", {}, (x) => `Reported: ${x.winnerName} ${x.score}`, "Report failed");
        if (r.ok) fetchSets();
      },
    });
  });


  // ── Header ──────────────────────────────────────────────────────────────────

  // Hundred Acres or Bair (lib/series.js): each has its own pages, and the
  // body's class hides the other's controls.
  let series = null;   // not said yet
  function setSeries(s) {
    series = s === "bair" ? "bair" : "hundred-acres";
    document.body.classList.toggle("series-bair", series === "bair");
    $("btn-series").textContent = series === "bair" ? "Bair" : "Hundred Acres";
    pages.setSeries(series);
  }
  $("btn-series").addEventListener("click", () => pages.openBlock("theme"));
  $("btn-lights").addEventListener("click", () => pages.openBlock("obs"));

  // ── The Bair channel ────────────────────────────────────────────────────────

  let bair = null;    // the bair_channel snapshot
  let bairAuto = null;  // the bair_auto snapshot: { on }
  let bairTv = null;  // the bair_tv snapshot: { view, seq, error }
  let bairCasters = null;  // the bair_casters snapshot: { room, seq, error }
  let bairReplay = null;  // the bair_replay snapshot: ZAINITH's clip, and how many are banked
  async function changeChannel(c) {
    const r = await act("/api/bair/channel", { channel: c.id }, null, c.label);
    if (r.ok && r.already) toast(`${c.label} is already on air`, true);
  }
  /** The channel row's Follow the game switch (lib/bair/auto-channel.js), after the channels' keys. */
  function autoSwitch() {
    const box = Object.assign(h("input"), { type: "checkbox", id: "bair-auto" });
    box.addEventListener("change", async () => {
      const on = box.checked;
      await act("/api/bair/auto", { on }, (r) => r.warning || (on ? "Player TV to Gameplay and back with each game" : "The channel changes only when you change it"), "Couldn't change that");
      renderBair();   // refused: back to what it is
    });
    const label = h("label", "switch bair-auto");
    label.append(box, h("span", "", "Follow the game"));
    label.dataset.more = "";
    return label;
  }
  const renderBair = guard("bair", () => {
    const s = bair;
    const show = !!(s && s.show);
    $("bair-row").classList.toggle("gone", !show);
    $("bair-none").classList.toggle("gone", show);
    if (!show) return;
    const row = $("bair-keys");
    if (row.children.length !== s.channels.length + 1) {
      row.replaceChildren(...s.channels.map((c) => {
        const b = key(c.label, "mini bair-key");
        b.id = `bair-key-${c.id}`; // the scoreboard's Gameplay and Player TV keys press these
        b.addEventListener("click", () => changeChannel(c));
        return b;
      }), autoSwitch());
    }
    const auto = row.lastElementChild;
    auto.querySelector("input").checked = !!(bairAuto && bairAuto.on);
    auto.title = bairAuto && bairAuto.on
      ? "On: with the Player TV on air, a game starting puts Gameplay on, and its end brings the Player TV back. No other channel is ever left. Turn it off to keep the Player TV up during a game"
      : "Off: the channel changes only when you change it. On, a game starting takes the Player TV to Gameplay and its end brings it back";
    s.channels.forEach((c, i) => {
      const b = row.children[i];
      light(b, s.onAir === c.id && !s.moving);
      b.setAttribute("aria-pressed", String(s.onAir === c.id && !s.moving));
      b.classList.toggle("heading", s.moving && (s.next || s.target) === c.id);
      const gone = !s.ready || (s.missing || []).includes(c.id);
      b.disabled = gone;
      // ZAINITH's key counts its bank in its corner: the clips it will play when it's next on air.
      const banked = c.id === "replay" && bairReplay ? bairReplay.banked : 0;
      let badge = b.querySelector(".kc");
      if (banked && !badge) badge = b.appendChild(h("span", "kc"));
      if (badge) { badge.textContent = banked ? String(banked) : ""; badge.classList.toggle("gone", !banked); }
      const chord = chords[c.action] ? ` (${chords[c.action]})` : "";
      b.title = gone ? (s.problem || "OBS isn't ready")
        : s.moving && s.target === c.id ? `The camera is on its way to ${c.label}`
        : `Put ${c.label} on air${c.id === "den" ? ", the whole wall of TVs" : ""}: ${!s.moves ? "a fade, no wall zoom (OBS has no Bair Move transition)" : c.tilt && c.tilt === s.onAir ? "the camera tilts across to it" : "the camera pulls back to the wall and pushes in"}${chord}${c.id === "replay" ? (banked ? `. ${banked} clip${banked === 1 ? "" : "s"} banked since it was last shown` : ". No clips banked: it plays the last 20") : ""}`;
    });
    $("bair-row").title = s.ready && s.problem ? s.problem : "";
    renderBairTv();
  });

  // What the on-air TV's glass shows, while the player TV, TOSHIBAIR or SHINEY is on air (or the camera is
  // heading for it): the player TV's cameras or the room; the casters' camera or the room; SHINEY's cards,
  // break video or room. Ctrl+Alt+R (bairRoom) puts the room up on whichever it is, and takes it down again.
  const tvName = (side) => {
    const p = sb && sb.sides[side] && sb.sides[side].players[0];
    return (p && p.tag) || (side ? "Right" : "Left");
  };
  const ROOM_TITLE = "The room camera on the glass: the TV changes channel";
  const GLASS_KEYS = {
    playerTv: () => [
      ...[
        { view: "both", action: "bairTvBoth", label: () => "Both", title: "Both cameras on the player TV, split down the middle" },
        { view: "left", action: "bairTvLeft", label: () => tvName(0), title: `${tvName(0)}'s camera on the player TV's whole glass` },
        { view: "right", action: "bairTvRight", label: () => tvName(1), title: `${tvName(1)}'s camera on the player TV's whole glass` },
      ].map((v) => ({ ...v, send: () => act("/api/bair/tv", { view: v.view }, null, v.view === "both" ? "Both cameras" : `${v.label()}'s camera`) })),
      { view: "room", action: "bairRoom", label: () => "Room", title: `${ROOM_TITLE}. The players' cameras come back after it`,
        send: () => act("/api/bair/tv", { view: "room" }, null, "Room camera") },
    ],
    casters: () => [
      { view: "casters", label: () => "Casters", title: "The casters' camera on their TV, their names on the tape",
        send: () => act("/api/bair/casters-tv", { room: false }, null, "Casters' camera") },
      { view: "room", action: "bairRoom", label: () => "Room", title: `${ROOM_TITLE}; the casters' names peel off until it comes down`,
        send: () => act("/api/bair/casters-tv", { room: true }, null, "Room camera") },
    ],
    soon: () => SOON_GLASSES.map((g) => ({ view: g.glass, action: g.glass === "room" ? "bairRoom" : null, label: () => g.label, title: g.title,
      send: () => act("/api/bair/soon", { glass: g.glass }, null, g.label) })),
  };
  /** The on-air TV's glass: { tv, view (what it shows), error (why the room or video isn't showing) }. */
  function glassNow() {
    const s = bair;
    if (!s || !s.show) return null;
    const tv = s.moving && s.target ? s.target : s.onAir;
    if (tv === "playerTv") return { tv, view: bairTv ? bairTv.view : "both", error: bairTv && bairTv.error };
    if (tv === "casters") return { tv, view: bairCasters && bairCasters.room ? "room" : "casters", error: bairCasters && bairCasters.error };
    if (tv === "soon") return { tv, view: soon ? soon.glass : "cards", error: soon && soon.error };
    return null;
  }
  function renderBairTv() {
    const now = glassNow();
    const hide = !now || (now.tv === "soon" && pages.isShown("soontv")); // Soon: on the TV has the same keys
    $("bair-tv-row").classList.toggle("gone", hide);
    if (hide) return;
    const row = $("bair-tv-keys");
    const views = GLASS_KEYS[now.tv]();
    if (row.dataset.tv !== now.tv) {
      row.dataset.tv = now.tv;
      row.replaceChildren(...views.map((v) => {
        const b = key("", "mini bair-key");
        b.addEventListener("click", () => { const w = GLASS_KEYS[row.dataset.tv]().find((x) => x.view === v.view); if (w) w.send(); });
        return b;
      }));
    }
    views.forEach((v, i) => {
      const b = row.children[i];
      const name = v.label();
      if (b.textContent !== name) b.textContent = name;
      const lit = now.view === v.view;
      light(b, lit);
      b.classList.toggle("soon-fail", lit && !!now.error);
      b.setAttribute("aria-pressed", String(lit));
      const chord = v.action && chords[v.action] ? ` (${chords[v.action]}${v.view === "room" ? ", again to go back" : ""})` : "";
      b.title = lit && now.error ? `${now.error}. The glass stays as it was until OBS shows it` : v.title + chord;
    });
  }
  const renderBairTvGuarded = guard("bair-tv", renderBairTv);

  // ── SHINEY, the Starting Soon TV (Bair only) ────────────────

  let soon = null;  // the bair_soon snapshot
  const SOON_TITLES = [
    { mode: "auto", label: "Auto", title: "STARTING SOON until the event's first set is under way, then BE RIGHT BACK" },
    { mode: "soon", label: "Starting soon", title: "STARTING SOON, whatever the bracket says" },
    { mode: "brb", label: "Be right back", title: "BE RIGHT BACK" },
    { mode: "thanks", label: "Thanks", title: "THANKS FOR WATCHING" },
  ];
  const SOON_GLASSES = [
    { glass: "cards", label: "Cards", title: "The main screen's items on the glass" },
    { glass: "video", label: "Video", title: "The break video on the glass instead of the cards" },
    { glass: "room", label: "Room", title: "The room camera on the glass instead of the cards" },
  ];
  // The Soon block's own row: the credits take the cards' place, so they're a pick beside them.
  const SOON_ON_TV = [
    { ...SOON_GLASSES[0], send: () => ({ glass: "cards", ...(soon.mode === "credits" ? { mode: soon.title } : {}) }) },
    { glass: "credits", label: "Credits", title: "Roll the credits instead of the cards", send: () => ({ glass: "cards", mode: "credits" }) },
    ...SOON_GLASSES.slice(1).map((g) => ({ ...g, send: () => ({ glass: g.glass }) })),
  ];
  /** SHINEY is on the program: its own channel, or small on the wall. */
  const soonLive = () => !!bair && !bair.moving && (bair.onAir === "soon" || bair.onAir === "den");
  /** A row's badge: what's up is only "on now" while viewers can see it. */
  function markSoonRow(row, up) {
    const live = up && soonLive();
    row.classList.toggle("now", up);
    row.classList.toggle("live", live);
    const badge = row.querySelector(".soon-now");
    if (badge) badge.textContent = live ? "On now" : "Up next";
  }
  const soonOnTv = () => (soon.glass !== "cards" ? soon.glass : soon.mode === "credits" ? "credits" : "cards");

  /** A row of keys, built once; `lit` says which one is on. */
  function soonKeys(id, list, lit, press) {
    const seg = $(id);
    if (!seg.children.length) {
      seg.replaceChildren(...list.map((o) => {
        const b = key(o.label, "mini");
        b.title = o.title;
        b.addEventListener("click", () => press(o));
        return b;
      }));
    }
    list.forEach((o, i) => {
      light(seg.children[i], lit(o));
    });
    return seg;
  }

  const renderSoonTv = guard("soon-tv", () => {
    if (!soon) return;
    const up = soonOnTv();
    const air = $("soon-air");
    air.classList.toggle("on", soonLive());
    air.textContent = !bair || !bair.ready ? "OBS isn't ready, so this isn't on air."
      : !soonLive() ? "Off air. This comes up when you switch to Soon."
      : bair.onAir === "den" ? "On air, small on the Den's wall." : "On air now. Changes show at once.";
    // Picked and refused: the cards stay up, and the card says why.
    const failed = soon.glass !== "cards" && !soon.shown && !!soon.error;
    const tv = soonKeys("soon-on-tv", SOON_ON_TV, (o) => o.glass === up, (o) => act("/api/bair/soon", o.send(), null, o.label));
    SOON_ON_TV.forEach((o, i) => {
      tv.children[i].classList.toggle("soon-fail", failed && o.glass === up);
      if (o.glass === "room") tv.children[i].title = o.title + (chords.bairRoom ? ` (${chords.bairRoom} while SHINEY is on air)` : "");
    });
    soonKeys("soon-titles", SOON_TITLES, (o) => o.mode === soon.title, (o) => act("/api/bair/soon", { mode: o.mode }, null, o.label));
    const why = $("soon-why");
    why.textContent = failed ? `${soon.error}. The cards stay up until OBS shows it.` : "";
    why.classList.toggle("gone", !failed);
    const pick = SOON_ON_TV.find((o) => o.glass === up);
    setSum("sum-soon-tv", failed ? `${pick.label} not shown` : up === "cards" ? `Cards, title: ${SOON_TITLES.find((t) => t.mode === soon.title).label}` : `${pick.label} on`);
  });

  // The three lists. Each row's face, and the form that edits it.
  const SOON_LISTS = {
    screen: {
      noun: "item",
      face: (i) => (i.id === "title"
        ? { name: "Title card", sub: SOON_TITLES.find((t) => t.mode === soon.title).label }
        : { name: i.heading || i.body[0] || i.image.name, sub: i.heading ? i.body.join(" / ") : i.body.slice(1).join(" / "), picture: i.image && i.image.url }),
      now: (i) => soonOnTv() === "cards" && soon.screen.at === i.id,
    },
    lines: { noun: "line", face: (i) => ({ name: i.text }), now: (i) => soon.lines.at === i.id },
    credits: { noun: "credit", face: (i) => ({ name: i.names.join(", "), sub: i.role }), now: () => false },
  };
  const soonEdits = {};   // list → the open form: { id (null: a new row), node, dirty, gone(on) }
  let soonDrag = null;    // the list a row is being dragged in: its rows are left alone

  function soonRow(list, item) {
    const { noun, face } = SOON_LISTS[list];
    const { name, sub, picture } = face(item);
    const row = h("div", "soon-row");
    row.dataset.id = item.id;
    row.classList.toggle("skipped", !!item.skip);

    const grip = key("", "mini soon-grip");
    grip.title = "Drag to reorder (or move it from Edit)";
    grip.tabIndex = -1;   // the pointer's; the keyboard moves a row from its form
    grip.setAttribute("aria-label", `Drag ${name} to reorder`);
    grip.addEventListener("pointerdown", (e) => soonDragStart(e, list, row));
    row.append(grip);
    if (picture) {
      const img = h("img");
      img.src = picture;
      img.alt = "";
      row.append(img);
    }
    const text = h("div", "soon-text");
    const line = h("div", "soon-name");
    line.append(h("span", "s-name", name), h("span", "badge ok soon-now"));
    text.append(line);
    const notes = [sub, item.seconds ? `${item.seconds} s` : ""].filter(Boolean).join(", ");
    if (notes) text.append(h("div", "soon-sub", notes));
    text.title = notes ? `${name}: ${notes}` : name;   // both can be cut
    row.append(text);

    const keys = h("div", "soon-keys");
    const show = key("Show", "mini");
    show.title = `Show this ${noun} now`;
    show.addEventListener("click", () => act("/api/bair/soon/item/show", { list, id: item.id }, null, "Show"));
    const skip = key("Skip", "mini quiet" + (item.skip ? " lit" : ""));
    skip.title = item.skip ? "Skipped by auto-scroll: press to put it back" : "Leave it out of auto-scroll for now";
    skip.setAttribute("aria-pressed", String(!!item.skip));
    skip.addEventListener("click", () => act("/api/bair/soon/item/skip", { list, id: item.id, skip: !item.skip }, null, "Skip"));
    const edit = key("Edit", "mini quiet");
    edit.addEventListener("click", () => soonOpen(list, item));
    keys.append(show, skip, edit);
    for (const b of [...keys.children]) b.setAttribute("aria-label", `${b.title || b.textContent}: ${name}`);
    row.append(keys);
    return row;
  }

  /** The new order, drawn at once so a dropped row stays where it was dropped; put back if the app refuses it. */
  async function soonOrder(list, ids) {
    const before = soon[list].items;
    const after = ids.map((id) => before.find((i) => i.id === id));
    soon[list].items = after;
    renderSoonList(list);
    const r = await act("/api/bair/soon/order", { list, ids }, null, "Reorder");
    if (!r.ok && soon[list].items === after) { soon[list].items = before; renderSoonList(list); }
  }

  /** A row follows the finger; the ones it passes move out of its way, and the order goes once, when it's let go. */
  function soonDragStart(e, list, row) {
    if (soonDrag || (e.button !== undefined && e.button !== 0)) return;
    e.preventDefault();
    const rows = [...$(`soon-${list}-rows`).children].filter((r) => r.dataset.id);
    const boxes = rows.map((r) => r.getBoundingClientRect());
    const from = rows.indexOf(row);
    const step = boxes[from].height + (boxes.length > 1 ? Math.max(0, boxes[1].top - boxes[0].bottom) : 0);
    const middle = boxes[from].top + boxes[from].height / 2;
    const scroller = row.closest(".page, .sheet-card");
    const startY = e.clientY, scrolled = scroller.scrollTop;
    let to = from;
    soonDrag = list;
    row.classList.add("dragging");
    const move = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      const by = ev.clientY - startY + scroller.scrollTop - scrolled;
      to = boxes.filter((b, i) => i !== from && b.top + b.height / 2 < middle + by).length;
      rows.forEach((r, i) => {
        const shift = i === from ? by : i > from && i <= to ? -step : i < from && i >= to ? step : 0;
        r.style.translate = shift ? `0 ${shift}px` : "";
      });
    };
    const end = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      for (const [type, fn] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]]) document.removeEventListener(type, fn);
      soonDrag = null;
      row.classList.remove("dragging");
      rows.forEach((r) => { r.style.translate = ""; });
      const ids = rows.map((r) => r.dataset.id);
      // The list may have changed under the drag (another dock): then it's just redrawn.
      const same = soon[list].items.length === ids.length && soon[list].items.every((i, n) => i.id === ids[n]);
      if (ev.type === "pointerup" && to !== from && same) {
        ids.splice(to, 0, ...ids.splice(from, 1));
        soonOrder(list, ids);
      } else renderSoonList(list);
    };
    for (const [type, fn] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]]) document.addEventListener(type, fn);
  }

  // ── A row's form ──

  /** Open the form on a row (null: a new one). One at a time in a list; a changed one isn't dropped for another. */
  function soonOpen(list, item) {
    if (soonEdits[list] && soonEdits[list].dirty) return toast(`Save or cancel the ${SOON_LISTS[list].noun} you're editing first`, false);
    soonEdits[list] = soonForm(list, item);
    renderSoonList(list);
    const first = soonEdits[list].node.querySelector("input, textarea");
    if (first) first.focus();
  }

  function soonClose(list) {
    delete soonEdits[list];
    renderSoonList(list);
  }

  function soonForm(list, item) {
    const node = h("div", "soon-form");
    const form = { id: item ? item.id : null, node, dirty: false };
    const field = (label, tag, value, opts = {}) => {
      const wrap = h("label", "field");
      const input = h(tag);
      if (tag === "input") input.type = opts.type || "text";
      for (const [k, v] of Object.entries(opts)) if (k !== "type") input.setAttribute(k, String(v));
      input.spellcheck = false;
      input.value = value;
      wrap.append(h("span", null, label), input);
      node.append(wrap);
      return input;
    };
    const title = item && item.id === "title";
    const text = (v) => (v === null || v === undefined ? "" : String(v));
    const linesOf = (area) => area.value.split("\n").map((l) => l.trim()).filter(Boolean);
    let read;               // the form as the app takes it
    let image = item && item.image ? item.image : null;
    const note = h("div", "soon-why gone");
    note.setAttribute("role", "status");

    if (title) {
      node.append(h("div", "hint", "What the title card says is picked in Soon: on the TV."));
      read = () => ({});
    } else if (list === "screen") {
      const heading = field("Heading", "input", text(item && item.heading), { maxlength: 80 });
      const body = field("Text, up to 6 lines", "textarea", item ? item.body.join("\n") : "", { rows: 4 });
      const wrap = h("div", "field");
      const slot = h("div", "soon-picture");
      wrap.append(h("span", null, "Picture"), slot);
      node.append(wrap);
      const drawPicture = () => {
        const choose = key(image ? "Change picture" : "Add a picture", "mini");
        choose.addEventListener("click", () => soonPick(false, async (files) => {
          choose.disabled = true;
          const up = await soonUpload(files[0]);
          choose.disabled = false;
          if (!up.ok) return toast(`${files[0].name}: ${up.error}`, false);
          image = up.picture;
          changed();
          drawPicture();
        }));
        slot.replaceChildren();
        if (image) {
          const img = h("img");
          img.src = image.url;
          img.alt = image.name;
          const drop = key("Remove picture", "mini");
          drop.addEventListener("click", () => { image = null; changed(); drawPicture(); });
          slot.append(img, choose, drop);
        } else slot.append(choose);
      };
      drawPicture();
      read = () => ({ heading: heading.value, body: linesOf(body), image });
    } else if (list === "lines") {
      const line = field("Line", "input", text(item && item.text), { maxlength: 120, placeholder: "Sponsor: The Park" });
      read = () => ({ text: line.value });
    } else {
      const role = field("Role (optional)", "input", text(item && item.role), { maxlength: 40, placeholder: "Commentary" });
      const names = field("Names, one per line", "textarea", item ? item.names.join("\n") : "", { rows: 3 });
      read = () => ({ role: role.value, names: linesOf(names) });
    }
    const seconds = list === "credits" ? null
      : field("Seconds (blank: the list's)", "input", text(item && item.seconds), { type: "number", min: 3, max: 300, placeholder: soon[list].seconds });

    // Its place in the list, moved at once and not part of the draft: the drag handle's work, by keyboard.
    if (item) {
      const row = h("div", "soon-place"), where = h("span");
      const mover = (label, by) => {
        const b = key(label, "mini");
        b.addEventListener("click", () => {
          const ids = soon[list].items.map((i) => i.id), at = ids.indexOf(item.id);
          if (at < 0 || !ids[at + by]) return;
          [ids[at], ids[at + by]] = [ids[at + by], ids[at]];
          soonOrder(list, ids);
        });
        return b;
      };
      const upKey = mover("Move up", -1), downKey = mover("Move down", 1);
      form.place = () => {
        const { items } = soon[list], at = items.findIndex((i) => i.id === item.id);
        const held = document.activeElement;
        where.textContent = at < 0 ? "" : `${at + 1} of ${items.length} in the list`;
        upKey.disabled = at <= 0;
        downKey.disabled = at < 0 || at === items.length - 1;
        // At an end the key just pressed goes off: the other one takes the focus it would drop.
        if (held === upKey && upKey.disabled) downKey.focus();
        else if (held === downKey && downKey.disabled) upKey.focus();
      };
      row.append(where, upKey, downKey);
      node.append(row);
    }

    const say = (msg) => { note.textContent = msg; note.classList.toggle("gone", !msg); };
    function check() {
      if (form.orphan) return say("Deleted on another dock. Save adds it back.");
      if (list !== "screen" || title) return;
      const v = read();
      const fits = window.BairSoonFit.fit({ heading: v.heading.trim(), body: v.body, image: v.image }).fits;
      say(fits ? "" : `Too long for the screen${v.image ? " beside a picture" : ""}: shorten it, or split it into two items.`);
    }
    function changed() { form.dirty = true; check(); }
    form.gone = (on) => { if (form.orphan !== on) { form.orphan = on; check(); } };

    const save = async () => {
      const id = form.id && !form.orphan ? { id: form.id } : {};
      const r = await act("/api/bair/soon/item", { list, ...id, ...read(), ...(seconds ? { seconds: seconds.value } : {}) }, (x) => x.warning || "Saved", "Save");
      if (r.ok && soonEdits[list] === form) soonClose(list);
    };
    node.addEventListener("input", changed);
    node.addEventListener("keydown", (e) => {
      if (e.key === "Escape") soonClose(list);
      else if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); save(); }
    });
    const keys = h("div", "key-row");
    const go = key("Save", "go");
    go.addEventListener("click", save);
    const cancel = key("Cancel");
    cancel.addEventListener("click", () => soonClose(list));
    keys.append(go, cancel);
    const ask = h("div");
    if (item && !title) {
      const del = key("Delete");
      const { name } = SOON_LISTS[list].face(item);
      del.addEventListener("click", () => confirmIn(ask, {
        html: rich("Delete ", { b: name }, item.image ? "? Its picture is deleted from the app too." : "?"),
        yes: "Delete",
        onYes: async () => {
          const r = await act("/api/bair/soon/item/remove", { list, id: item.id }, `Deleted ${name}`, "Delete");
          if (r.ok) soonClose(list);
        },
      }));
      keys.append(del);
    }
    node.append(note, ask, keys);
    return form;
  }

  // ── The lists ──

  function renderSoonList(list) {
    if (!soon || soonDrag === list) return;
    const { items, auto, seconds } = soon[list];
    const spec = SOON_LISTS[list];
    const box = $(`soon-${list}-rows`);
    const edit = soonEdits[list];
    if (edit) edit.gone(!!edit.id && !items.some((i) => i.id === edit.id));

    // A row is rebuilt only when it changed, and an open form is never moved
    // or rebuilt: the rest go round it, so a push can't take its focus.
    const have = new Map([...box.children].map((n) => [n.dataset.id, n]));
    const want = items.map((item) => {
      if (edit && edit.id === item.id) return edit.node;
      const sig = JSON.stringify([item, item.id === "title" ? soon.title : ""]);
      const old = have.get(item.id);
      if (old && old._sig === sig) return old;
      const row = soonRow(list, item);
      row._sig = sig;
      return row;
    });
    if (edit && !want.includes(edit.node)) want.push(edit.node);
    let at = box.firstChild;
    for (const node of want) {
      if (edit && node === edit.node && node.parentNode === box) {
        while (at !== node) { const next = at.nextSibling; at.remove(); at = next; }
      }
      if (node === at) at = at.nextSibling;
      else box.insertBefore(node, at);
    }
    while (at) { const next = at.nextSibling; at.remove(); at = next; }
    for (const row of box.children) {
      const item = items.find((i) => i.id === row.dataset.id);
      if (item) markSoonRow(row, spec.now(item));
    }
    if (edit && edit.place) edit.place();

    $(`soon-${list}-auto`).checked = auto;
    const every = $(`soon-${list}-seconds`);
    if (every && document.activeElement !== every) every.value = String(seconds);
    const skipped = items.filter((i) => i.skip).length;
    setSum(`sum-soon-${list}`, `${items.length} ${spec.noun}${items.length === 1 ? "" : "s"}${skipped ? `, ${skipped} skipped` : ""}${auto ? "" : ", holding"}`);
  }
  for (const list of Object.keys(SOON_LISTS)) {
    $(`soon-${list}-auto`).addEventListener("change", async (e) => {
      const r = await act("/api/bair/soon/list", { list, auto: e.target.checked }, null, "Couldn't change that");
      if (!r.ok) renderSoon();
    });
    $(`btn-soon-${list}-add`).addEventListener("click", () => soonOpen(list, null));
    const every = $(`soon-${list}-seconds`);
    if (every) every.addEventListener("change", async () => {
      const r = await act("/api/bair/soon/list", { list, seconds: every.value }, null, "Seconds");
      if (!r.ok) every.value = String(soon[list].seconds);
    });
  }

  // ── The break video ──

  let soonVideos = null;   // GET /api/bair/soon/videos
  async function fetchSoonVideos() {
    soonVideos = await api("/api/bair/soon/videos");
    renderSoonVideo();
  }
  const soonVideoFind = finder($("soon-video-find"), { noun: "video", draw: () => renderSoonVideo() });
  const renderSoonVideo = guard("soon-video", () => {
    if (!soon) return;
    const { file, loop } = soon.video;
    $("soon-video-loop").checked = loop;
    setSum("sum-soon-video", `${file || "The file set in OBS"}${loop ? ", looping" : ", once"}`);
    if (!soonVideos) return;
    const up = soon.glass === "video";
    const { rows, foot } = soonVideoFind.sift(soonVideos.files || [], (name) => name, { keep: (name) => name === file });
    $("soon-videos").replaceChildren(...rows.map((name) => {
      const row = h("div", "soon-row");
      const pick = h("label", "soon-text soon-video");
      const radio = h("input");
      radio.type = "radio";
      radio.name = "soon-video";
      radio.checked = name === file;
      radio.addEventListener("change", async () => {
        const r = await act("/api/bair/soon/video", { file: name }, null, "Video");
        if (!r.ok) renderSoonVideo();
      });
      const label = h("span", "s-name", name);
      label.title = name;
      pick.append(radio, label, h("span", "badge ok soon-now"));
      const keys = h("div", "soon-keys");
      const show = key("Show", "mini");
      show.title = "Play it now, from the start";
      show.setAttribute("aria-label", `Show ${name}`);
      show.addEventListener("click", () => act("/api/bair/soon/video", { file: name, show: true }, null, "Video"));
      keys.append(show);
      row.append(pick, keys);
      markSoonRow(row, up && soon.shown && name === file);
      return row;
    }), ...foot);
    const note = $("soon-video-note");
    const { folder, files, error } = soonVideos;
    note.textContent = error ? `${error}. Check the Bair video folder.`
      : !folder ? "Set a Bair video folder to pick a video here. Until then, Video plays the file set in OBS."
      : !files.length ? `No videos in ${folder} (mp4, mov, mkv, webm or m4v).`
      : !file ? "None picked yet: Video plays the file set in OBS."
      : !files.includes(file) ? `${file} isn't in ${folder} any more: pick another.` : "";
    note.classList.toggle("gone", !note.textContent);
    $("btn-soon-folder").classList.toggle("gone", !!folder && !error);
  });
  $("soon-video-loop").addEventListener("change", async (e) => {
    const r = await act("/api/bair/soon/video", { loop: e.target.checked }, null, "Loop");
    if (!r.ok) renderSoonVideo();
  });
  $("btn-soon-videos").addEventListener("click", fetchSoonVideos);

  const renderSoonLists = guard("soon", () => Object.keys(SOON_LISTS).forEach(renderSoonList));
  const renderSoon = () => { renderSoonTv(); renderSoonLists(); renderSoonVideo(); };

  // ── Its pictures ──

  /**
   * A picture bigger than the glass needs (1920×1080) drawn down to fit, in its
   * own format (a PNG keeps its transparency), so OBS's browser source never
   * holds a phone photo's full 6000×4000. Drawn from an <img>, which turns a
   * phone photo the way its EXIF says. A GIF (it may move) and anything that
   * won't decode or draw go up as they are; the app still checks the bytes.
   */
  async function fitPicture(file) {
    const as = { blob: file, shrunk: false };
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return as;
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const scale = Math.min(1, 1920 / img.naturalWidth, 1080 / img.naturalHeight);
      if (scale >= 1) return as;
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const g = canvas.getContext("2d");
      g.imageSmoothingQuality = "high";
      g.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((res) => canvas.toBlob(res, file.type, 0.92));
      return blob && blob.type === file.type ? { blob, shrunk: true } : as;
    } catch (_) {
      return as;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  let soonPicked = null;   // what the file picker's answer goes to
  function soonPick(multiple, then) {
    soonPicked = then;
    $("soon-file").multiple = multiple;
    $("soon-file").click();
  }
  $("soon-file").addEventListener("change", () => {
    const files = Array.from($("soon-file").files || []);
    $("soon-file").value = "";
    if (files.length && soonPicked) soonPicked(files);
  });
  /** One picture to the app: { ok, picture, shrunk } or { ok: false, error }. */
  async function soonUpload(file) {
    try {
      const fit = await fitPicture(file);
      const res = await fetch("/api/bair/soon/picture", {
        method: "POST",
        headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) },
        body: fit.blob,
      });
      // Past the app's limit express answers 413 before the route, with no JSON; anything else without JSON says its status.
      if (res.status === 413) return { ok: false, error: "Too big: up to 15 MB" };
      const r = await res.json().catch(() => ({ ok: false, error: `the app answered ${res.status}` }));
      return { ...r, shrunk: fit.shrunk };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  }
  // Several at once, each an item of its own; one refused doesn't stop the rest, and the toast counts both.
  $("btn-soon-pictures").addEventListener("click", () => soonPick(true, async (files) => {
    const refused = [];
    let added = 0, shrunk = 0;
    for (const file of files) {
      const up = await soonUpload(file);
      const r = up.ok ? await api("/api/bair/soon/item", { list: "screen", image: up.picture }) : up;
      if (r.ok) { added += 1; if (up.shrunk) shrunk += 1; }
      else refused.push(`${file.name}: ${r.error || "no answer from the app"}`);
    }
    const fitted = shrunk ? ` (${shrunk === added ? (added === 1 ? "shrunk" : "all shrunk") : `${shrunk} shrunk`} to fit 1920×1080)` : "";
    if (!refused.length) toast((added === 1 ? `Added ${files[0].name}` : `Added ${added} pictures`) + fitted, true);
    else {
      const head = added ? `Added ${added}, refused ${refused.length}` : refused.length > 1 ? `Refused all ${refused.length}` : null;
      toast([head, ...refused].filter(Boolean).join(" · "), false);
    }
  }));

  const renderLamp = guard("lamp", () => {
    $("lamp").classList.toggle("on", gameLive);
    renderNext();
  });

  const renderHealth = guard("health", () => {
    const s = status || {};
    const gg = $("led-startgg");
    const ggState = s.startgg && s.startgg.state;
    gg.className = "led " + (s.startgg && s.startgg.ok ? "up" : ggState === "error" ? "down" : "warn");
    gg.title = (s.startgg && s.startgg.error) || (ggState === "none" ? "No event loaded yet" : "");
    const sl = $("led-slippi");
    sl.className = "led " + (s.slippi ? "up" : "down");
    sl.title = (s.slippiDetail && s.slippiDetail.detail) || "";
    // OBS's four lights (lib/obs-health.js): a light's title lists its problems.
    const oh = s.obsHealth;
    const leds = { obs: $("led-obs"), live: $("led-live"), rec: $("led-rec"), audio: $("led-audio") };
    const quiet = {
      obs: oh && oh.connected ? "Connected to OBS" : (oh && oh.error) || "Not connected to OBS",
      live: oh && oh.stream.active ? `Streaming · ${oh.stream.kbps} kbps` : "Not streaming",
      rec: oh && oh.record.active ? "Recording" : "Not recording",
      audio: "OBS's audio: no problems",
    };
    for (const [key, el] of Object.entries(leds)) {
      const light = oh ? oh.lights[key] : "off";
      el.className = "led " + light;
      const said = oh ? oh.issues.filter((i) => i.light === key && i.level !== "note").map((i) => i.text) : [];
      el.title = said.join("\n") || quiet[key];
    }
  });

  // ── OBS's problems ──────────────────────────────────────────────────────────
  // Under the header on every page: each error and warning with its fix. One can
  // be hidden until it clears; if it comes back, so does its line.

  const hiddenAlerts = new Set();
  let alertsKey = "";

  // Each fix a problem can carry (lib/obs-health.js).
  const OBS_FIXES = {
    "refresh-source": (f) => act("/api/obs/refresh-source", { inputName: f.input }, `Refreshed "${f.input}" in OBS`, "Couldn't refresh it"),
    "restart-input": (f) => act("/api/obs/restart-input", { inputName: f.input }, `Restarted "${f.input}": give it a few seconds`, "Couldn't restart it"),
    "restart-player": (f) => act("/api/setups/player/restart", { id: f.input }, "Its player is starting again: up to 20 seconds, late in a game", "Couldn't start its player"),
    "show-source": (f) => act("/api/obs/show-source", { scene: f.scene, source: f.input }, `"${f.input}" is showing again`, "Couldn't show it"),
    "bair-channel": (f) => act("/api/bair/channel", { channel: f.input }, null, "Couldn't change the channel"),
    "bair-on": () => act("/api/theme", { pack: "bair" }, "The app is on Bair Necessities", "Couldn't switch"),
    "on-air": (f) => putOnAir(f.input, { sure: true, camera: wiis?.camera !== false }),
    "open-block": (f) => pages.openBlock(f.input),
  };
  async function obsFix(fix) {
    if (OBS_FIXES[fix.action]) await OBS_FIXES[fix.action](fix);
  }

  /** One problem's line: its text, its fix, and (in the bar) a key that hides it. */
  function issueRow(i, cls, hide) {
    const row = h("div", `${cls} ${i.level}`);
    row.append(h("span", "issue-text", i.text));
    if (i.fix) {
      const b = h("button", "key mini", i.fix.label);
      b.type = "button";
      b.addEventListener("click", () => obsFix(i.fix));
      row.append(b);
    }
    if (hide) {
      const x = iconKey("off", "Hide this until it clears", "mini ghost");
      x.addEventListener("click", hide);
      row.append(x);
    }
    return row;
  }

  const renderAlerts = guard("alerts", () => {
    const all = ((status && status.obsHealth && status.obsHealth.issues) || []).concat(wiiIssues());
    const now = new Set(all.map((i) => i.id));
    for (const id of hiddenAlerts) if (!now.has(id)) hiddenAlerts.delete(id);
    const shown = all.filter((i) => i.level !== "note" && !hiddenAlerts.has(i.id));
    // Rebuilt only when what it says changed, so a fix key isn't swapped out
    // from under a press by the 2s status.
    const key = JSON.stringify(shown);
    if (key === alertsKey) return;
    alertsKey = key;
    $("alerts").replaceChildren(...shown.map((i) => issueRow(i, "alert", () => {
      hiddenAlerts.add(i.id);
      alertsKey = "";
      renderAlerts();
    })));
  });

  let eventTitle = ""; // "<tournament> — <event>", from state.tournament

  function renderTournament(t) {
    loadedTournament = t || {};
    if (tours) renderTournaments();
    eventTitle = [t && t.name, t && t.eventName].filter(Boolean).join(" — ");
    $("event-name").textContent = eventTitle || "No event loaded";
    setSum("sum-event", eventTitle || "No event loaded");
    renderBracketHint();
    renderNext();
  }

  /**
   * The line under Singles / Doubles, unless a switch is running
   * or left a message. Also drawn when a switch ends: its tournament patch
   * lands mid-switch, and a re-press of the loaded event sends none.
   */
  function renderBracketHint() {
    if (bracketBusy || bracketMsg) return;
    $("bracket-hint").textContent = eventTitle ? `Loaded: ${eventTitle}` : "No event loaded: press Singles or Doubles.";
  }

  // ── Fitting to the window ───────────────────────────────────────────────────

  // dock.css shapes a block from its own width (container queries) and
  // pages.js the columns; what's measured here is the names and the seeds. A
  // frame after a resize, never inside the observer's callback, so a change of
  // height they cause can't loop it.
  /** Each side's seed in full, or short ("#20") when the full one would be cut off: the number always shows. */
  function fitSeeds() {
    document.querySelectorAll(".pre-row .side-sub").forEach((el) => {
      el.classList.remove("short");
      if (el.scrollWidth > el.clientWidth + 1) el.classList.add("short");
    });
  }
  /** Room for a block kept in view, so a field tabbed to doesn't stop behind it. */
  function clearPinned() {
    const pinned = document.querySelector("#cols .pinned");
    const covers = pinned && $("cols").children.length === 1 && window.getComputedStyle(pinned).position === "sticky";
    $("page").style.scrollPaddingTop = covers ? `${pinned.offsetHeight}px` : "";
  }
  let fitQueued = false;
  function queueFit() {
    if (fitQueued) return;
    fitQueued = true;
    requestAnimationFrame(() => { fitQueued = false; fitNames(); fitSeeds(); clearPinned(); });
  }
  // The pack's accent as "r, g, b" for dock.css's washes (--d-accent-rgb).
  // Once is enough: a theme switch doesn't reload the dock's stylesheets.
  guard("accent", () => {
    const accent = window.getComputedStyle(document.documentElement).getPropertyValue("--text-color").trim();
    if (!accent) return;
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = accent;
    const rgb = (window.getComputedStyle(probe).color.match(/[\d.]+/g) || []).slice(0, 3);
    probe.remove();
    if (rgb.length === 3) document.documentElement.style.setProperty("--d-accent-rgb", rgb.join(", "));
  })();
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(queueFit);
    for (const id of ["strip", "cols", "head", "block-slot"]) ro.observe($(id));
    new ResizeObserver(() => {
      const strip = $("strip");
      strip.style.setProperty("--away", `${strip.classList.contains("folded") ? 0 : Math.max(0, $($("off-air").hidden ? "side-0" : "off-air").offsetTop - 8)}px`);
    }).observe($("strip"));
  }

  // ── Long lists ──────────────────────────────────────────────────────────────

  /** Whether a block is set to Main keys where it is: a list in it is then its first few, with no search. */
  const isBrief = (id) => document.querySelector(`[data-block="${id}"]`).classList.contains("short");

  /**
   * A list's search bar, and the rows of it to show. The bar is there only for
   * a list longer than LIST_MAX, or while it has text: a list that shrinks
   * under a search would otherwise stay filtered by something nobody can see.
   * It shows the first LIST_MAX rows, all of them after Show all. Every word
   * typed has to match, in any order.
   * @param {HTMLInputElement} input — in its .find box
   * @param {{ noun: string, draw: () => void }} o — draw: the list's renderer
   */
  function finder(input, { noun, draw }) {
    const box = input.parentElement;
    const clearKey = button("find-clear");
    input.setAttribute("aria-label", input.placeholder.replace("…", ""));
    clearKey.title = "Clear the search";
    clearKey.setAttribute("aria-label", "Clear the search");
    box.append(clearKey);
    let all = false;
    const text = () => input.value.trim();

    function redraw() {
      clearKey.hidden = !input.value;
      draw();
    }
    function clear() {
      input.value = "";
      all = false;
      redraw();
    }
    clearKey.hidden = true;
    clearKey.addEventListener("click", () => { clear(); input.focus(); });
    input.addEventListener("input", () => { all = false; redraw(); });
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !input.value) return;
      e.preventDefault(); // the first Escape empties it, and only the next closes what it's in
      e.stopPropagation();
      clear();
    });

    /**
     * The rows to show of those found, and what goes under them.
     * @param {{ keep?: (row) => boolean, total?: number }} [o] — keep: a row that
     *   stays whatever its place (it's open); total: when there are more than were passed
     */
    function cut(found, { keep = () => false, total = found.length } = {}) {
      if (!found.length && text()) return { rows: [], foot: [h("div", "empty-note", `No ${noun} matches “${text()}”.`)] };
      const rows = all ? found : found.filter((r, i) => i < LIST_MAX || keep(r));
      if (rows.length === total && total <= LIST_MAX) return { rows, foot: [] };
      const more = button("linkish list-more", all ? "Show fewer" : `Show all ${total}`);
      more.addEventListener("click", () => {
        const list = more.parentElement;
        all = !all;
        draw();
        list.querySelector(".list-more")?.focus(); // the redraw replaced the one pressed
      });
      return { rows, foot: rows.length < total || all ? [more] : [] };
    }

    return {
      text,
      clear,
      cut,
      get all() { return all; },
      bar(total) { box.classList.toggle("gone", total <= LIST_MAX && !text()); },
      /** @param {{ whole?: boolean, keep?: (row) => boolean }} [o] — whole: every match, however many */
      sift(rows, wordsOf, { whole, keep } = {}) {
        this.bar(rows.length);
        const found = text() ? rows.filter((r) => Blocks.matches(wordsOf(r), text())) : rows;
        return whole && found.length ? { rows: found, foot: [] } : cut(found, { keep });
      },
    };
  }

  // ── Up next ─────────────────────────────────────────────────────────────────

  let sets = [];
  let setsError = null;
  let showFinished = false;
  let hideWaiting = store(WAITING_KEY) === "1"; // client-side only: the list is fetched whole either way
  let setsReq = 0;

  /** @param {boolean} [fromStartgg] — re-read start.gg first (the refresh key) */
  async function fetchSets(fromStartgg) {
    const req = ++setsReq;
    if (!sets.length && !setsError) $("sets-list").replaceChildren(h("div", "empty-note", "Loading…"));
    const q = [showFinished ? "finished=1" : "", fromStartgg ? "refresh=1" : ""].filter(Boolean).join("&");
    const r = await api("/api/sets" + (q ? "?" + q : ""));
    if (req !== setsReq) return; // a newer fetch is on its way
    setsError = r.ok ? null : (r.error || "unknown error");
    if (r.ok) sets = r.data || [];
    $("sets-stamp").textContent = r.ok
      ? `${sets.length} ${showFinished ? "sets" : "open"} · ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
      : "";
    renderSets();
  }

  let pendingLoad = null; // { set, from, says, slot }: the set waiting on "replace the set in progress?", asked under its row in that list
  let drawnLiveId;        // the set in the open tab the list was last drawn with

  const setWords = (s) => [s.names[0], s.names[1], s.roundName, s.phase].filter(Boolean).join(" ");
  const setsFind = finder($("set-filter"), { noun: "set", draw: () => renderSets() });

  const renderSets = guard("sets", () => {
    const list = $("sets-list");
    drawnLiveId = sb ? sb.setId : null;

    // The on-air set stays even if start.gg has it waiting — it's the one being played.
    const isOnAir = (s) => (drawnLiveId != null && String(s.setId) === String(drawnLiveId)) || !!setAt(s.setId);
    // A set a TO put on our stream on start.gg leads the ready sets.
    const ourStream = ops && ops.stream ? ops.stream.id : null;
    const queued = (s) => ourStream != null && s.streamId === ourStream;
    const ordered = ourStream == null ? sets
      : [...sets].sort((a, b) => (a.status === "playable" && b.status === "playable" ? Number(queued(b)) - Number(queued(a)) : 0));
    const waiting = ordered.filter((s) => s.status === "waiting" && !isOnAir(s)).length;
    const shown = hideWaiting ? ordered.filter((s) => s.status !== "waiting" || isOnAir(s)) : ordered;
    $("btn-toggle-waiting").textContent = hideWaiting
      ? (waiting ? `Show waiting (${waiting})` : "Show waiting")
      : "Hide waiting";

    const ready = sets.filter((s) => s.status === "playable" && !isOnAir(s));
    const next = ready[0];
    setSum("sum-sets", setsError ? "Couldn't load sets"
      : !sets.length ? "No open sets"
      : next ? `${ready.length} ready · next ${next.names[0] || "TBD"} vs ${next.names[1] || "TBD"}`
      : `${sets.length} ${showFinished ? "sets" : "open"} · none ready`);

    if (setsError) return list.replaceChildren(h("div", "empty-note", eventTitle ? `Couldn't load sets: ${setsError}` : setsError));
    if (!sets.length) {
      return list.replaceChildren(h("div", "empty-note", showFinished
        ? "No sets in this event yet."
        : "No open sets — the bracket may be finished. Try Show finished."));
    }
    if (!shown.length) {
      return list.replaceChildren(h("div", "empty-note",
        "Every open set is waiting on an earlier one. Tap Show waiting to see them."));
    }
    const { rows, foot } = isBrief("upnext") ? { rows: shown.slice(0, LIST_BRIEF), foot: [] }
      : setsFind.sift(shown, setWords, { keep: (s) => isAsking(s, "sets") });

    const out = [];
    for (const set of rows) out.push(...setRow(set, { onAir: isOnAir(set), queued: queued(set), from: "sets" }));
    redraw(list, ...out, ...foot);
  });

  /** Whether a set's row, in that list, has the "replace the set in progress?" question under it. */
  const isAsking = (set, from) => !!pendingLoad && pendingLoad.set.setId === set.setId && pendingLoad.from === from;

  /**
   * What putting another set on the scoreboard would lose there, as a question's
   * words: a score or a crew battle nobody has reported, or the set of the game
   * that's on. Null when there's nothing to lose.
   */
  function loadLoses() {
    if (!sb || hasResult()) return null;
    const score = sb.sides.map((s) => s.score).join("–");
    if (isUnnamed()) return rich("Hands-off is asking whose games these are (", { b: score }, "). Is it this set?");
    if (sb.crew) return rich("A crew battle is on the scoreboard (", { b: `${score} stocks` }, "). Loading this set ends it.");
    if (sb.sides.some((s) => s.score > 0)) return rich("The set on the scoreboard is at ", { b: score }, ". Loading this replaces it.");
    const names = sb.sides.map(sideName);
    return gameLive && names.some(Boolean)
      ? rich("There's a game on, for ", { b: names.map((n) => n || "?").join(" vs ") }, ". Loading this puts it on this set instead.") : null;
  }

  /** That question under a set's row. The same nodes through every redraw, until it reads differently. */
  function loadAsk() {
    const p = pendingLoad;
    const says = loadLoses();
    if (!says) { // reported meanwhile, or taken down
      pendingLoad = null;
      return [];
    }
    const text = says.map((n) => n.textContent).join("");
    if (p.says !== text) {
      p.says = text;
      p.slot = h("div");
      confirmIn(p.slot, {
        html: says,
        ...(isUnnamed() ? { yes: "Yes, this one", onYes: () => { pendingLoad = null; nameIt(p.set.setId); }, other: "No, start it at 0–0", onOther: () => loadSet(p.set) }
          : { yes: sb.crew ? "End it and load" : "Load anyway", onYes: () => loadSet(p.set) }),
        tone: "",
        onNo: () => { pendingLoad = null; },
        quiet: true, // not in the page yet: requestLoad() takes the keyboard to it
      });
    }
    return [p.slot];
  }

  /**
   * One set in Up next, where a tap loads it, or in Every set, a list to read
   * with a Load key on each; and the "replace the set in progress?" question
   * under it while it's waiting on one.
   * @param {{ onAir: boolean, queued?: boolean, from: "sets"|"browse", phase?: boolean }} o —
   *   onAir: it's on a scoreboard, this tab's or another Wii's; from: which list
   */
  function setRow(set, o) {
    const cls = `set-row ${set.status}` + (o.onAir ? " air" : "");
    const tap = o.from === "sets";
    const row = tap ? button(cls) : h("div", cls);

    const meta = h("div", "set-meta");
    meta.append(h("span", "round-name", set.roundName || `Set ${set.identifier}`));
    if (set.phase && o.phase !== false) meta.append(h("span", "phase", set.phase));
    const at = o.onAir && setAt(set.setId);
    if (at && !onStream().includes(at.id)) meta.append(h("span", "chip called", `On ${at.name}`));
    else if (o.onAir) meta.append(h("span", "chip air", "On air"));
    else if (set.status === "playable") meta.append(h("span", "chip ready", "Ready"));
    else if (set.status === "live") meta.append(h("span", "chip", "In progress"));
    else if (set.status === "waiting") meta.append(h("span", "chip", "Waiting"));
    else if (set.status === "done") meta.append(h("span", "chip", "Done"));
    if (o.queued) meta.append(h("span", "chip stream", "On stream"));

    const players = h("div", "set-players");
    const side = (n) => {
      const p = h("span", `p p${n + 1} fit`, set.names[n] || "TBD");
      if (set.seeds[n] != null) p.append(" ", h("span", "seed", `(${set.seeds[n]})`));
      return p;
    };
    const t1 = Math.max(0, Number(set.scores && set.scores[0]) || 0);
    const t2 = Math.max(0, Number(set.scores && set.scores[1]) || 0);
    players.append(side(0), h("span", "sc", t1 || t2 ? `${t1}–${t2}` : "vs"), side(1));

    row.append(meta, players);
    if (tap && o.onAir) row.disabled = true;
    else if (!o.onAir) {
      const load = tap ? row : key("Load", "mini");
      load.dataset.key = `${o.from}:${set.setId}`;
      load.addEventListener("click", () => requestLoad(set, o.from));
      if (!tap) {
        load.title = "Put this set on the scoreboard";
        row.append(load);
      }
    }
    return isAsking(set, o.from) ? [row, ...loadAsk()] : [row];
  }

  /** The lists' ON AIR rows follow the scoreboard without a refetch. */
  function renderSetsMarks() {
    if ((sb ? sb.setId : null) !== drawnLiveId) renderSets();
    if ((sb ? sb.setId : null) !== browseLiveId) renderBrowse();
  }
  let drawnOn = "";
  /** And the rows of the sets on the other Wiis. */
  function renderSetsOn() {
    const now = several() ? JSON.stringify([onStream(), wiis.setups.map((w) => [w.name, w.set && w.set.setId])]) : "";
    if (now === drawnOn) return;
    drawnOn = now;
    renderSets();
    renderBrowse();
  }

  /** One press loads, unless that loses something (loadLoses()). */
  function requestLoad(set, from) {
    if (!loadLoses()) return loadSet(set);
    pendingLoad = { set, from };
    renderSets();
    renderBrowse();
    const box = pendingLoad.slot && pendingLoad.slot.querySelector(".confirm");
    if (box) box.focus();
  }

  async function loadSet(set) {
    pendingLoad = null;
    const r = await act("/api/load-set", { setId: set.setId },
      (x) => `Loaded ${set.roundName || "set"}` + (x.warning ? ` — ${x.warning}` : ""), "Load failed");
    if (r.ok) { fetchSets(); if (browse) fetchBrowse(); }
  }

  $("btn-refresh-sets").addEventListener("click", () => fetchSets(true));
  $("btn-toggle-finished").addEventListener("click", () => {
    showFinished = !showFinished;
    $("btn-toggle-finished").textContent = showFinished ? "Hide finished" : "Show finished";
    fetchSets();
  });
  $("btn-toggle-waiting").addEventListener("click", () => {
    hideWaiting = !hideWaiting;
    store(WAITING_KEY, hideWaiting ? "1" : "0");
    renderSets();
  });

  // ── Tonight's event ─────────────────────────────────────────────────────────

  // No confirm on the event switch: it keeps the set on the scoreboard, its
  // score and its set id, so a misclick costs one re-read of start.gg.
  let bracketBusy = false;
  let bracketMsg = null;
  const BRACKET_KEYS = ["btn-bracket-singles", "btn-bracket-doubles", "btn-bracket-url"];

  /**
   * Every way of choosing the event: a Singles/Doubles key, a pasted URL, Your
   * tournaments. Resolves to the app's reply.
   */
  async function switchBracket(route, body, busyText, fallbackName) {
    bracketMsg = null;
    bracketBusy = true;
    BRACKET_KEYS.forEach((id) => { $(id).disabled = true; });
    syncProxies(); // not a render: the folded card's Singles / Doubles go off with them
    $("bracket-hint").textContent = busyText;
    const r = await api(route, body);
    bracketBusy = false;
    BRACKET_KEYS.forEach((id) => { $(id).disabled = false; });
    syncProxies();
    if (!r.ok) {
      bracketMsg = r.error; // stays up: it's usually a config fix or a wrong link
      $("bracket-hint").textContent = r.error;
      // `choose`: Your tournaments lists the events instead.
      if (!r.choose) toast(`Bracket switch failed: ${r.error}`, false);
      return r;
    }
    if (r.warning) {
      bracketMsg = r.warning;
      $("bracket-hint").textContent = r.warning;
    } else {
      renderBracketHint();
    }
    const what = (r.tournamentName ? r.tournamentName + " — " : "") + (r.eventName || fallbackName);
    toast(r.refreshed ? `${what} was already loaded — re-read it` : `Loaded ${what}`, true);
    fetchSets();
    return r;
  }
  ["btn-bracket-singles", "btn-bracket-doubles"].forEach((id) => $(id).addEventListener("click", () => {
    const kind = $(id).dataset.kind;
    switchBracket("/api/bracket", { kind }, "Finding this week's tournament on start.gg…", kind);
  }));

  async function loadBracketUrl() {
    const input = $("bracket-url");
    const url = input.value.trim();
    if (!url) return input.focus();
    if ((await switchBracket("/api/bracket-url", { url }, "Loading that event from start.gg…", "event")).ok) input.value = "";
  }
  $("btn-bracket-url").addEventListener("click", loadBracketUrl);
  $("bracket-url").addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.defaultPrevented || $("btn-bracket-url").disabled) return;
    e.preventDefault();
    loadBracketUrl();
  });

  // ── Your tournaments ──
  // GET /api/tournaments: the start.gg token's account, else the LuckyStats
  // login's. Picking one makes Singles / Doubles look in it (state.tournament
  // .picked) until Back to the short link. Read when the block is first
  // shown, on its refresh key, and when the login changes.

  let tours = null;           // the last GET /api/tournaments reply
  let toursReq = 0;
  let tourOpen = null;        // the tournament whose events are showing
  const tourEvents = {};      // slug → GET /api/tournaments/:slug/events reply, or { loading: true }
  let loadedTournament = {};  // state.tournament

  const bareSlug = (slug) => String(slug || "").replace(/^tournament\//, "");
  const sameEventSlug = (a, b) => !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase();

  async function fetchTournaments() {
    const req = ++toursReq;
    $("btn-tournaments-refresh").disabled = true;
    const r = await api("/api/tournaments");
    if (req !== toursReq) return;
    $("btn-tournaments-refresh").disabled = false;
    tours = r;
    renderTournaments();
  }
  $("btn-tournaments-refresh").addEventListener("click", () => {
    for (const k of Object.keys(tourEvents)) delete tourEvents[k];
    fetchTournaments();
  });

  async function openTournament(slug) {
    tourOpen = tourOpen === slug ? null : slug;
    if (tourOpen && !(tourEvents[slug] && tourEvents[slug].ok)) {
      tourEvents[slug] = { loading: true };
      renderTournaments();
      tourEvents[slug] = await api(`/api/tournaments/${encodeURIComponent(slug)}/events`);
    }
    renderTournaments();
  }

  /** slug null: back to the short link. No eventSlug: the app picks by the buttons' keywords. */
  async function pickTournament(slug, eventSlug) {
    if (bracketBusy) return;
    const r = await switchBracket("/api/tournament", { slug, eventSlug },
      slug ? "Loading that tournament from start.gg…" : "Back to the short link — finding this week's tournament…", "event");
    if (r.choose) {
      tourEvents[slug] = { ok: true, events: r.events || [] };
      tourOpen = slug;
    }
    renderTournaments();
  }

  /** "Sat 6 Dec · Online", in the dock's own locale. */
  function tourWhen(t) {
    const d = new Date(t.startAt * 1000);
    const day = d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
    const now = Date.now() / 1000;
    const on = t.startAt <= now && now <= (t.endAt || t.startAt);
    return [on ? "On now" : day, t.online ? "Online" : t.city].filter(Boolean).join(" · ");
  }

  const KIND_NAMES = { singles: "Singles", doubles: "Doubles" };

  const tourFind = finder($("tour-search"), { noun: "tournament", draw: () => renderTournaments() });
  const renderTournaments = guard("tournaments", () => {
    const t = loadedTournament;
    const picked = t.picked || "";

    const using = $("tour-using");
    if (picked) {
      const back = key("Back to the short link", "mini ghost");
      back.title = `Singles and Doubles follow ${(tours && tours.shortLink) || "the series' short link"} again: this week's tournament`;
      back.disabled = bracketBusy;
      back.addEventListener("click", () => pickTournament(null));
      const text = h("span", "tour-using-text");
      text.append(...rich("Singles and Doubles look in ", { b: t.name || picked }, "."));
      using.replaceChildren(text, back);
    } else {
      using.replaceChildren(h("span", "tour-using-text", "Singles and Doubles follow the series' short link: this week's tournament."));
    }

    const list = $("tour-list");
    if (!tours) {
      setSum("sum-tournaments", picked ? `Using ${t.name || picked}` : "");
      return list.replaceChildren(h("div", "empty-note", "Loading…"));
    }
    if (!tours.ok) {
      setSum("sum-tournaments", tours.signIn ? "Not logged in" : "Couldn't list them");
      const out = [h("div", "empty-note", tours.error || "Couldn't list your tournaments")];
      if (tours.signIn) {
        const chips = h("div", "chips");
        chips.append(openKey("Log in", "accounts"));
        out.push(chips);
      }
      return list.replaceChildren(...out);
    }
    const all = tours.tournaments || [];
    setSum("sum-tournaments", picked ? `Using ${t.name || picked}` : `${all.length} tournament${all.length === 1 ? "" : "s"}`);
    if (!all.length) {
      return list.replaceChildren(h("div", "empty-note", "Nothing of yours coming up or in the last 30 days."));
    }

    const { rows, foot } = tourFind.sift(all, (x) => [x.name, x.city, bareSlug(x.slug)].filter(Boolean).join(" "),
      { keep: (x) => bareSlug(x.slug) === tourOpen });
    const out = [];
    let group = null;
    for (const tour of rows) {
      const g = tour.upcoming ? "Coming up" : "Last 30 days";
      if (g !== group) { group = g; out.push(h("div", "tour-group", g)); }
      const slug = bareSlug(tour.slug);
      const open = tourOpen === slug;
      const row = button("tour-row" + (slug === picked ? " picked" : "") + (open ? " open" : ""));
      row.setAttribute("aria-expanded", String(open));
      const head = h("span", "tour-line");
      head.append(h("span", "tour-name fit", tour.name || slug));
      if (slug === picked) head.append(h("span", "chip ready", "In use"));
      row.append(head, h("span", "tour-when", tourWhen(tour)));
      row.addEventListener("click", () => openTournament(slug));
      out.push(row);
      if (open) out.push(tourEventsBox(slug));
    }
    list.replaceChildren(...out, ...foot);
  });

  /** An open tournament's events, and Use it. */
  function tourEventsBox(slug) {
    const box = h("div", "tour-events");
    const ev = tourEvents[slug];
    if (!ev || ev.loading || !ev.ok) {
      box.append(h("div", "empty-note", !ev || ev.loading ? "Reading its events…" : ev.error || "Couldn't read its events"));
      return box;
    }

    const use = key("Use it", "mini go");
    const kinds = ev.events.filter((e) => e.kind).map((e) => KIND_NAMES[e.kind]);
    use.title = kinds.length
      ? `Singles and Doubles look in this tournament from now on (${kinds.join(" and ")} found by keyword)`
      : "Neither button's keywords match an event here: tap the event to load instead";
    use.disabled = bracketBusy || !kinds.length;
    use.addEventListener("click", () => pickTournament(slug));
    const keys = h("div", "chips");
    keys.append(use);
    box.append(keys);

    for (const e of ev.events) {
      const row = button("tour-event");
      const line = h("span", "tour-line");
      line.append(h("span", "tour-name fit", e.name || e.slug));
      if (e.kind) line.append(h("span", "chip", KIND_NAMES[e.kind]));
      if (sameEventSlug(e.slug, loadedTournament.eventSlug)) line.append(h("span", "chip ready", "Loaded"));
      row.append(line);
      if (e.numEntrants) row.append(h("span", "tour-when", `${e.numEntrants} entrant${e.numEntrants === 1 ? "" : "s"}`));
      row.title = "Load this event, and point Singles and Doubles at this tournament";
      row.disabled = bracketBusy;
      row.addEventListener("click", () => pickTournament(slug, e.slug));
      box.append(row);
    }
    return box;
  }

  // ── Every set ──
  // The loaded event's sets, finished included, pool by pool in the bracket's
  // order (state.bracket.groups), ready first within each.

  let browse = null;           // the last GET /api/sets?finished=1 reply
  let browseReq = 0;
  let browseLiveId;            // the on-air set it was last drawn with
  const browseOpen = new Set(); // pools opened by hand

  async function fetchBrowse(fromStartgg) {
    const req = ++browseReq;
    $("btn-browse-refresh").disabled = true;
    const r = await api("/api/sets?finished=1" + (fromStartgg ? "&refresh=1" : ""));
    if (req !== browseReq) return;
    $("btn-browse-refresh").disabled = false;
    browse = r;
    renderBrowse();
  }
  $("btn-browse-refresh").addEventListener("click", () => fetchBrowse(true));

  const browseFind = finder($("browse-filter"), { noun: "set", draw: () => renderBrowse() });
  const renderBrowse = guard("browse", () => {
    const list = $("browse-list");
    browseLiveId = sb ? sb.setId : null;
    if (!browse) { setSum("sum-browse", ""); return list.replaceChildren(h("div", "empty-note", "Loading…")); }
    if (!browse.ok) {
      setSum("sum-browse", "No event");
      return list.replaceChildren(h("div", "empty-note", browse.error || "Couldn't load the sets"));
    }
    const sets = browse.data || [];
    const ready = sets.filter((s) => s.status === "playable").length;
    setSum("sum-browse", `${sets.length} sets · ${ready} ready`);
    if (!sets.length) return list.replaceChildren(h("div", "empty-note", "No sets in this event yet."));

    // Several pools: folded heads, and an opened one shows all its sets. One
    // pool, or a search, is a list like any other.
    const pools = new Set(sets.map((s) => String(s.phaseGroupId))).size;
    const searching = !!browseFind.text();
    const { rows: found, foot } = browseFind.sift(sets, setWords,
      { whole: !searching && pools > 1, keep: (s) => isAsking(s, "browse") });

    const byGroup = new Map();
    for (const s of found) {
      const id = String(s.phaseGroupId);
      if (!byGroup.has(id)) byGroup.set(id, []);
      byGroup.get(id).push(s);
    }
    const known = ((bracket && bracket.groups) || []).map((g) => String(g.id));
    const order = [...known.filter((id) => byGroup.has(id)), ...[...byGroup.keys()].filter((id) => !known.includes(id))];
    const label = (id) => {
      const g = ((bracket && bracket.groups) || []).find((x) => String(x.id) === id);
      return (g && g.label) || byGroup.get(id)[0].phase || "Bracket";
    };

    const out = [];
    for (const id of order) {
      const rows = byGroup.get(id);
      const live = rows.some((s) => (browseLiveId != null && String(s.setId) === String(browseLiveId)) || setAt(s.setId));
      // A search opens every pool with a match; one pool is always open.
      const open = searching || pools === 1 || browseOpen.has(id);
      const head = button("browse-group" + (open ? " open" : ""));
      head.setAttribute("aria-expanded", String(open));
      const inPool = searching ? rows : sets.filter((s) => String(s.phaseGroupId) === id); // not only the rows shown
      const n = inPool.filter((s) => s.status === "playable").length;
      head.append(h("span", "tour-name fit", label(id)), h("span", "tour-when",
        [live ? "On air" : null, n ? `${n} ready` : null, `${inPool.length} set${inPool.length === 1 ? "" : "s"}`].filter(Boolean).join(" · ")));
      if (!searching && pools > 1) {
        head.addEventListener("click", () => {
          if (browseOpen.has(id)) browseOpen.delete(id); else browseOpen.add(id);
          renderBrowse();
        });
      } else head.disabled = true;
      out.push(head);
      if (!open) continue;
      const ourStream = ops && ops.stream ? ops.stream.id : null;
      for (const s of rows) {
        out.push(...setRow(s, {
          onAir: (browseLiveId != null && String(s.setId) === String(browseLiveId)) || !!setAt(s.setId),
          queued: ourStream != null && s.streamId === ourStream,
          from: "browse", phase: false,
        }));
      }
    }
    redraw(list, ...out, ...foot);
  });

  let view = null;
  let bracket = null;
  let shot = null;
  const VIEW_NAMES = { winners: "Winners", losers: "Losers", top8: "Top 8", top16: "Top 16", full: "Full", upnext: "Up Next" };

  const renderBracketTab = guard("bracket", () => {
    document.querySelectorAll("#bracket-views .key").forEach((b) =>
      light(b, !!view && b.dataset.view === view.bracketView));

    const sel = $("bracket-group");
    const groups = (bracket && bracket.groups) || [];
    const want = ["", ...groups.map((g) => g.id)].join("|");
    if (sel.dataset.ids !== want) {
      const follow = h("option", "", "Follow the set on air");
      follow.value = "";
      sel.replaceChildren(follow, ...groups.map((g) => {
        const o = h("option", "", g.label || g.id);
        o.value = g.id;
        return o;
      }));
      sel.dataset.ids = want;
    }
    if (document.activeElement !== sel) sel.value = (view && view.bracketPhaseGroupId) || "";
    sel.disabled = !groups.length;

    $("bracket-view-hint").textContent = bracket
      ? `On stream: ${VIEW_NAMES[view && view.bracketView] || "?"} · ${bracket.label || "bracket"}` + (bracket.preview ? " (preview)" : "")
      : "No bracket yet — load an event.";
  });

  document.querySelectorAll("#bracket-views .key").forEach((b) => b.addEventListener("click", () =>
    act("/api/bracket-view", { view: b.dataset.view }, null, "View switch failed")));

  // What the overlay is pointed at: the page tour, a held page, or the Board
  // (the classic bracket, steered). The minimap is the Board's, drawn with the
  // overlay's own layout.js, so a tap lands where the overlay will look.
  const BL = window.BracketLayout;
  const camera = (body) => act("/api/bracket-camera", body, null, "Bracket camera");
  let boardFor = null; // { bracket, view, lay }

  function boardLayout() {
    const v = view && view.bracketView;
    if (!bracket || !BL || !v || v === "upnext") return null;
    if (!boardFor || boardFor.bracket !== bracket || boardFor.view !== v) {
      boardFor = { bracket, view: v, lay: BL.layoutView(bracket, BL.prunedView(bracket, v)) };
    }
    return boardFor.lay.width ? boardFor.lay : null;
  }

  const renderCamera = guard("bracket-camera", () => {
    const v = view && view.bracketView;
    const pages = (bracket && bracket.pages && bracket.pages[v]) || [];
    const s = shot && shot.view === v ? shot : null;
    const mode = (s && s.mode) || "tour";
    light($("btn-cam-auto"), mode === "tour");
    ["btn-cam-auto", "btn-cam-prev", "btn-cam-next", "btn-cam-live"].forEach((id) => { $(id).disabled = !pages.length; });

    const strip = $("bracket-pages");
    const want = pages.map((p) => `${p.key}=${p.short}`).join("|");
    if (strip.dataset.keys !== want) {
      strip.replaceChildren(...pages.map((p) => {
        const b = h("button", "key mini", p.short);
        b.type = "button";
        b.dataset.page = p.key;
        b.title = p.label || p.short;
        b.addEventListener("click", () => camera({ action: "page", page: p.key }));
        return b;
      }));
      strip.dataset.keys = want;
    }
    strip.querySelectorAll(".key").forEach((b) =>
      light(b, mode !== "board" && !!s && b.dataset.page === s.page));

    const at = s ? pages.findIndex((p) => p.key === s.page) : -1;
    $("bracket-shot-hint").textContent = !bracket ? ""
      : mode === "board" ? (s.camera && s.camera.overview ? "Board · Overview" : "Board · steered")
      : pages.length === 0 ? "nothing to show yet"
      : `${mode === "tour" ? "Touring" : "Held"} · page ${at + 1} of ${pages.length}`;
    setSum("sum-bracket", !bracket ? "No bracket yet"
      : [VIEW_NAMES[v] || "?", mode === "board" ? "Board"
        : pages.length ? `${mode === "tour" ? "touring" : "held"} ${at + 1}/${pages.length}` : ""].filter(Boolean).join(" · "));

    const lay = boardLayout();
    document.querySelectorAll("#bracket-dpad .key").forEach((b) => { b.disabled = !lay; });
    light($("btn-cam-overview"), mode === "board" && !!(s.camera && s.camera.overview));
    drawCamMap(lay, s, pages[at]);
  });

  /** Every card of the Board, and a box for what's on stream: the camera, or the page up. */
  function drawCamMap(lay, s, page) {
    const map = $("bracket-minimap");
    if (!lay) { map.replaceChildren(); map.dataset.sig = ""; return; }
    const M = BL.METRICS;
    const SVGNS = "http://www.w3.org/2000/svg";
    const el = (tag, attrs) => {
      const n = document.createElementNS(SVGNS, tag);
      for (const [k, val] of Object.entries(attrs)) n.setAttribute(k, val);
      return n;
    };
    const sig = `${lay.width}x${lay.height}:${bracket.phaseGroupId}:${Object.keys(lay.cards).length}`;
    let svg = map.querySelector("svg");
    if (!svg || map.dataset.sig !== sig) {
      svg = el("svg", { viewBox: `0 0 ${lay.width} ${lay.height}`, preserveAspectRatio: "xMidYMid meet" });
      for (const [id, c] of Object.entries(lay.cards)) {
        svg.appendChild(el("rect", { x: c.x, y: c.y, width: M.cardW, height: M.rowH * 2, rx: 10,
          class: `m-card ${bracket.sets[id] ? bracket.sets[id].state : ""}` }));
      }
      svg.appendChild(el("rect", { class: "m-box" }));
      map.replaceChildren(svg);
      map.dataset.sig = sig;
    }
    const box = svg.querySelector(".m-box");
    let r = null;
    if (s && s.mode === "board") {
      const t = BL.cameraTransform(lay, s.camera, BL.VIEWPORT);
      r = { x: -t.x / t.scale, y: -t.y / t.scale, w: BL.VIEWPORT.w / t.scale, h: BL.VIEWPORT.h / t.scale };
    } else if (page) {
      const cs = page.setIds.map((id) => lay.cards[id]).filter(Boolean);
      if (cs.length) {
        const x0 = Math.min(...cs.map((c) => c.x)), y0 = Math.min(...cs.map((c) => c.y));
        r = { x: x0, y: y0, w: Math.max(...cs.map((c) => c.x + M.cardW)) - x0, h: Math.max(...cs.map((c) => c.y + M.rowH * 2)) - y0 };
      }
    }
    box.setAttribute("visibility", r ? "visible" : "hidden");
    if (r) ["x", "y"].concat(["width", "height"]).forEach((k, i) => box.setAttribute(k, [r.x, r.y, r.w, r.h][i]));
  }

  // A tap on the map frames that spot (board pixels, through the SVG's own fit).
  $("bracket-minimap").addEventListener("click", (e) => {
    const lay = boardLayout();
    const svg = $("bracket-minimap").querySelector("svg");
    if (!lay || !svg || !svg.getBoundingClientRect) return;
    const rect = svg.getBoundingClientRect();
    const k = Math.min(rect.width / lay.width, rect.height / lay.height);
    if (!k) return;
    const cx = (e.clientX - rect.left - (rect.width - lay.width * k) / 2) / k;
    const cy = (e.clientY - rect.top - (rect.height - lay.height * k) / 2) / k;
    camera({ action: "goto", cx, cy });
  });

  $("btn-cam-auto").addEventListener("click", () => camera({ action: "auto" }));
  $("btn-cam-prev").addEventListener("click", () => camera({ action: "prev" }));
  $("btn-cam-next").addEventListener("click", () => camera({ action: "next" }));
  $("btn-cam-live").addEventListener("click", () => camera({ action: "live" }));
  $("btn-cam-overview").addEventListener("click", () => camera({ action: "overview" }));
  document.querySelectorAll("#bracket-dpad [data-pan]").forEach((b) =>
    b.addEventListener("click", () => camera({ action: "pan", dir: b.dataset.pan })));
  document.querySelectorAll("#bracket-dpad [data-zoom]").forEach((b) =>
    b.addEventListener("click", () => camera({ action: "zoom", dir: b.dataset.zoom })));

  $("bracket-group").addEventListener("change", () =>
    act("/api/bracket-view", { phaseGroupId: $("bracket-group").value || null }, null, "Group switch failed"));

  // ── Run the bracket ──
  // Every press is a POST to /api/bracket-ops/action; the card redraws from the
  // `bracket-ops` event that follows (lib/event/bracket-ops.js), which already
  // shows the press over start.gg's lagging lists.

  let ops = null;           // the bracket_ops snapshot
  let opsOpen = null;       // the set whose keys are open
  let opsDraft = null;      // { setId, scores: { [entrantId]: n } } — the report form
  let opsBusy = null;       // the set a press is out for
  let opsAsk = null;        // { setId, status, where, box } — an open confirm, kept through redraws
  let opsWaiting = false;
  let opsRecent = false;
  const OPS_STATUS = { live: "In progress", called: "Called", ready: "Ready", waiting: "Waiting", done: "Done" };
  const OPS_VERB = { call: "Call", start: "Start", stream: "Stream", report: "Report", reset: "Reset" };

  /** How long ago a start.gg timestamp (seconds) was, short; "" past 6 hours (a clock that's off). */
  function ago(sec) {
    if (!sec) return "";
    const m = Math.max(0, Math.floor((Date.now() / 1000 - sec) / 60));
    if (m > 360) return "";
    return m < 1 ? "just now" : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
  }

  const opsName = (slot) => slot.name || "TBD";

  /**
   * A confirm on the card. Every bracket-ops push (and the 30s age tick)
   * rebuilds the rows, so the open one is kept here and shown again in its
   * slot: else "Reset it?" vanishes under the operator's finger. It goes once
   * answered, or when the set's status moves (the question no longer stands).
   */
  function opsConfirm(slot, r, where, o) {
    const box = h("div");
    opsAsk = { setId: r.setId, status: r.status, where, box };
    slot.replaceChildren(box);
    confirmIn(box, { ...o, onYes: () => { opsAsk = null; o.onYes(); }, onNo: () => { opsAsk = null; } });
  }
  function showOpsAsk(slot, r, where) {
    const a = opsAsk;
    if (!a || a.setId !== r.setId || a.where !== where) return;
    if (a.status !== r.status) { opsAsk = null; return; }
    slot.replaceChildren(a.box);
  }

  async function opsPress(action, r, extra, okMsg) {
    opsBusy = r.setId;
    renderOps();
    const res = await act("/api/bracket-ops/action", { action, setId: r.setId, ...(extra || {}) },
      (x) => (x.queued ? `${OPS_VERB[action]}: waits for the bracket to start on start.gg` : okMsg), `${OPS_VERB[action]} failed`);
    opsBusy = null;
    if (res.ok) {
      opsDraft = null;
      if (action === "report" || action === "reset") opsOpen = null;
      fetchSets();
    }
    renderOps();
  }

  /** One set's row: its status, the round, the players; tapped, its keys. */
  function opsRow(r, slot) {
    const open = opsOpen === r.setId;
    const row = button(`set-row ops-row ${r.status === "ready" ? "playable" : r.status}` + (r.onAir ? " air" : "") + (open ? " open" : ""));
    const meta = h("div", "set-meta");
    if (r.callOrder) meta.append(h("span", "chip order", `#${r.callOrder}`));
    meta.append(h("span", "round-name", r.round || `Set ${r.identifier}`));
    if (r.identifier) meta.append(h("span", "phase", r.identifier));
    if (r.group) meta.append(h("span", "phase", r.group));
    if (r.onAir) meta.append(h("span", "chip air", "On air"));
    meta.append(h("span", "chip" + (r.status === "ready" ? " ready" : r.status === "live" ? " live" : r.status === "called" ? " called" : ""),
      r.status === "live" && ago(r.startedAt) ? `${OPS_STATUS.live} · ${ago(r.startedAt)}` : OPS_STATUS[r.status]));
    if (r.station != null) meta.append(h("span", "chip", `Station ${r.station}`));
    if (r.onStream) meta.append(h("span", "chip stream", "On stream"));
    if (r.preview) meta.append(h("span", "chip", "Preview"));

    const players = h("div", "set-players");
    const side = (n) => {
      const s = r.slots[n];
      const p = h("span", `p p${n + 1} fit` + (r.winner === n ? " won" : ""), opsName(s));
      if (s.seed != null) p.append(" ", h("span", "seed", `(${s.seed})`));
      return p;
    };
    const [a, b] = r.slots.map((s) => s.score);
    const dq = r.slots.some((s) => s.dq);
    const score = dq ? "DQ" : (a != null || b != null) && (a || b || r.status === "done") ? `${Math.max(0, a || 0)}–${Math.max(0, b || 0)}` : "vs";
    players.append(side(0), h("span", "sc", score), side(1));
    row.append(meta, players);
    row.setAttribute("aria-expanded", String(open));
    row.dataset.key = `ops:${r.setId}`;
    row.addEventListener("click", () => {
      opsOpen = open ? null : r.setId;
      opsAsk = null;
      if (!opsOpen || (opsDraft && opsDraft.setId !== opsOpen)) opsDraft = null;
      renderOps();
    });
    slot.push(row);
    if (open) slot.push(opsKeys(r));
  }

  /** The open set's keys: what start.gg allows for it now. */
  function opsKeys(r) {
    const box = h("div", "ops-actions");
    if (!ops.enabled) {
      box.append(h("div", "hint", "Without a start.gg token the bracket can only be read here."), openKey("Add a start.gg token", "accounts"));
      return box;
    }
    const busy = opsBusy === r.setId;
    const confirm = h("div");
    const row = h("div", "key-row");
    const add = (label, cls, fn, title) => {
      const k = key(label, cls);
      k.disabled = busy;
      k.dataset.key = `ops:${r.setId}:${label}`;
      if (title) k.title = title;
      k.addEventListener("click", fn);
      row.append(k);
      return k;
    };
    const vs = r.slots.map(opsName).join(" vs ");

    if (r.status === "done") {
      add("Reset…", "arm", () => opsConfirm(confirm, r, "keys", {
        html: rich("Take back ", { b: vs }, " on start.gg? The set goes back to not started. start.gg refuses if a later set has been played."),
        yes: "Reset it",
        onYes: () => opsPress("reset", r, null, `Reset ${vs}`),
      }), "Undo the reported result on start.gg");
    } else {
      if (r.status === "ready") add("Call", "", () => opsPress("call", r, null, `Called ${vs}`), "Call the set to its station");
      if (r.status === "ready" || r.status === "called") {
        add("Start", "go", () => {
          if (!r.preview) return opsPress("start", r, null, `Started ${vs}`);
          opsConfirm(confirm, r, "keys", {
            html: rich("The bracket hasn't started. Starting ", { b: vs }, " starts the ", { b: "whole bracket" }, " on start.gg — it reads as empty for a minute while it rebuilds."),
            yes: "Start the bracket",
            onYes: () => opsPress("start", r, null, `Started ${vs} — start.gg is starting the bracket`),
          });
        }, "Mark it in progress on start.gg");
      }
      if (!r.onStream && r.status !== "waiting") {
        if (streamUnpicked()) add("On stream…", "", () => pages.openBlock("ourstream"), "Pick which stream on start.gg is ours first");
        else add("On stream", "", () => opsPress("stream", r, null, `${vs} is on stream on start.gg`), `Put it on ${ops.stream ? ops.stream.name : "our stream"} on start.gg`);
      }
      if (r.status !== "waiting" && !r.onAir) {
        add("Report…", "", () => {
          opsDraft = opsDraft && opsDraft.setId === r.setId ? null
            : { setId: r.setId, scores: Object.fromEntries(r.slots.map((s) => [s.entrantId, 0])) };
          if (opsAsk && opsAsk.where === "dq") opsAsk = null;
          renderOps();
        }, "Report a result played off stream, or a DQ");
      }
      if (!r.onAir && r.status !== "waiting") {
        add("Load", "", () => {
          const loses = loadLoses();
          const go = () => loadSet({ setId: r.setId, roundName: r.round });
          if (!loses) return go();
          opsConfirm(confirm, r, "keys", { html: loses, yes: "Load anyway", tone: "", onYes: go });
        }, "Put it on the scoreboard");
      }
    }
    if (!row.children.length) box.append(h("div", "hint", r.onAir ? "On the scoreboard: Start and Report are there." : "Waiting on an earlier set."));
    else box.append(row);
    if (opsDraft && opsDraft.setId === r.setId) box.append(opsReportForm(r, busy));
    showOpsAsk(confirm, r, "keys");
    box.append(confirm);
    return box;
  }

  /** Report from the card: a score per player (± or typed), or a DQ. */
  function opsReportForm(r, busy) {
    const form = h("div", "ops-report");
    const scores = opsDraft.scores;
    r.slots.forEach((s) => {
      const line = h("div", "ops-score");
      const minus = iconKey("minus", `Take a game from ${opsName(s)}`);
      const plus = iconKey("plus", `Give ${opsName(s)} a game`);
      const n = h("span", "n", String(scores[s.entrantId] || 0));
      const dq = key("DQ", "mini ghost");
      minus.disabled = busy || !(scores[s.entrantId] > 0);
      plus.disabled = busy || scores[s.entrantId] >= 9;
      dq.disabled = busy;
      dq.title = `${opsName(s)} was disqualified`;
      minus.addEventListener("click", () => { scores[s.entrantId]--; renderOps(); });
      plus.addEventListener("click", () => { scores[s.entrantId]++; renderOps(); });
      dq.addEventListener("click", () => opsConfirm(form.querySelector(".ops-dq-confirm"), r, "dq", {
        html: rich("Report a DQ: ", { b: opsName(s) }, " is out, ", { b: opsName(r.slots.find((x) => x !== s)) }, " goes on."),
        yes: "Report DQ",
        onYes: () => opsPress("report", r, { dq: s.entrantId }, `Reported: ${opsName(s)} DQ`),
      }));
      line.append(h("span", "who fit", opsName(s)), minus, n, plus, dq);
      form.append(line);
    });
    const [a, b] = r.slots.map((s) => scores[s.entrantId] || 0);
    const w = a > b ? r.slots[0] : r.slots[1];
    const send = key(a === b ? "Pick a winner" : `Report ${opsName(w)} ${Math.max(a, b)}–${Math.min(a, b)}`, "arm wide");
    send.disabled = busy || a === b;
    send.addEventListener("click", () => opsPress("report", r, { scores: { ...scores } },
      `Reported: ${opsName(w)} ${Math.max(a, b)}–${Math.min(a, b)}`));
    const dqConfirm = h("div", "ops-dq-confirm");
    showOpsAsk(dqConfirm, r, "dq");
    form.append(send, dqConfirm);
    return form;
  }

  /** start.gg has streams for this tournament and the app can't tell which is ours: nothing can go on it until it's picked. */
  const streamUnpicked = () => !ops.stream && ops.streams.length > 0;

  const opsFind = finder($("ops-filter"), { noun: "set", draw: () => renderOps() });
  const opsWords = (r) => [r.slots[0].name, r.slots[1].name, r.round, r.identifier, r.group].filter(Boolean).join(" ");
  const renderOps = guard("bracket-ops", () => {
    const o = ops;
    $("ops-rebuilding").classList.toggle("gone", !(o && o.rebuilding));
    if (!o) return $("ops-list").replaceChildren(h("div", "empty-note", "Loading…"));

    // Settings: the switch, and which stream is ours.
    const mark = $("ops-mark");
    if (document.activeElement !== mark) mark.checked = !!o.settings.markOnStream;
    const sel = $("ops-stream");
    const want = ["", ...o.streams.map((s) => s.name)].join("|");
    if (sel.dataset.names !== want) {
      const auto = h("option", "", o.streams.length === 1 ? `${o.streams[0].name} (the only one)` : o.streams.length ? "Pick one…" : "None on start.gg");
      auto.value = "";
      sel.replaceChildren(auto, ...o.streams.map((s) => { const op = h("option", "", `${s.name}${s.source ? ` · ${s.source.toLowerCase()}` : ""}`); op.value = s.name; return op; }));
      sel.dataset.names = want;
    }
    if (document.activeElement !== sel) {
      const named = o.streams.some((s) => s.name.toLowerCase() === String(o.settings.streamName || "").toLowerCase());
      sel.value = named ? o.streams.find((s) => s.name.toLowerCase() === o.settings.streamName.toLowerCase()).name : "";
    }
    sel.disabled = o.streams.length < 2;

    const count = (st) => o.sets.filter((r) => r.status === st).length;
    setSum("sum-ops", !o.event ? "No event loaded"
      : [`${count("live")} playing`, `${count("ready")} ready`, count("called") ? `${count("called")} called` : "",
        o.queue.length ? `${o.queue.length} waiting on start.gg` : "", o.enabled ? "" : "read-only"].filter(Boolean).join(" · "));

    const waiting = count("waiting");
    $("btn-ops-waiting").textContent = opsWaiting ? "Hide waiting" : waiting ? `Show waiting (${waiting})` : "Show waiting";
    $("btn-ops-recent").textContent = opsRecent ? "Hide recent results" : `Recent results${o.recent.length ? ` (${o.recent.length})` : ""}`;

    const listed = o.sets.filter((r) => opsWaiting || r.status !== "waiting");
    const { rows: shown, foot } = opsFind.sift(listed, opsWords, { keep: (r) => r.setId === opsOpen });
    const out = [];
    if (!o.event) out.push(h("div", "empty-note", "No event loaded: press Singles or Doubles in Tonight's event."));
    else if (!listed.length) out.push(h("div", "empty-note", "Nothing to call or play right now."));
    else for (const r of shown) opsRow(r, out);
    redraw($("ops-list"), ...out, ...foot);

    $("ops-recent").classList.toggle("gone", !opsRecent);
    if (opsRecent) {
      const done = [];
      const rec = o.recent.filter((r) => Blocks.matches(opsWords(r), opsFind.text()));
      if (!rec.length) done.push(h("div", "empty-note", o.recent.length ? `No result matches “${opsFind.text()}”.` : "No results yet."));
      for (const r of rec) opsRow(r, done);
      redraw($("ops-recent"), ...done);
    }
    renderStreamMark();
  });

  /** The set on the scoreboard as start.gg's bracket has it. */
  const opsRowNow = () => (sb && sb.setId && ops ? ops.sets.concat(ops.recent).find((r) => r.setId === String(sb.setId)) : null);

  /** The scoreboard's chip: whether start.gg has the set on air on our stream. A tap puts it there. */
  const renderStreamMark = guard("stream-mark", () => {
    const el = $("stream-mark");
    const id = sb && sb.setId != null ? String(sb.setId) : null;
    const o = ops;
    const row = opsRowNow();
    const mark = o && o.lastMark && o.lastMark.setId === id ? o.lastMark : null;
    let cls = "";
    let text = "";
    let title = "";
    if (id && o && o.enabled && !(sb && sb.crew)) {
      const name = (o.stream && o.stream.name) || "our stream";
      if (row && row.onStream) { cls = "ok"; text = "On stream"; title = `start.gg has this set on ${name}`; }
      else if (mark && mark.queued) { cls = "warn"; text = "Stream: waits"; title = `Goes on ${name} once the bracket starts on start.gg`; }
      else if (streamUnpicked() && o.settings.markOnStream) { cls = "warn"; text = "Not on stream"; title = "Tap to pick which stream on start.gg is ours"; }
      else if (mark && !mark.ok) { cls = "err"; text = "Not on stream"; title = `${mark.error || "start.gg refused"} — tap to try again`; }
      else if (row && row.status !== "done" && !sb.isPreview && o.settings.markOnStream) { cls = "warn"; text = "Not on stream"; title = `Tap to put it on ${name} on start.gg`; }
    }
    el.className = "badge stream-mark" + (cls ? ` ${cls}` : "") + (text ? "" : " gone");
    if (el.textContent !== text) el.textContent = text;
    setTitle(el, title);
  });

  $("stream-mark").addEventListener("click", () => {
    if (!sb || sb.setId == null || $("stream-mark").classList.contains("ok")) return;
    if (streamUnpicked()) return pages.openBlock("ourstream");
    act("/api/bracket-ops/action", { action: "stream", setId: sb.setId }, "On stream on start.gg", "Couldn't put it on stream");
  });
  $("ops-mark").addEventListener("change", () => act("/api/bracket-ops/settings", { markOnStream: $("ops-mark").checked },
    $("ops-mark").checked ? "Loaded sets go on our start.gg stream" : "Loaded sets are left off start.gg's stream", "Couldn't save that"));
  $("ops-stream").addEventListener("change", () => act("/api/bracket-ops/settings", { streamName: $("ops-stream").value },
    null, "Couldn't save that"));
  $("btn-ops-waiting").addEventListener("click", () => { opsWaiting = !opsWaiting; renderOps(); });
  $("btn-ops-recent").addEventListener("click", () => { opsRecent = !opsRecent; renderOps(); });
  // "In progress · 12m" ages while nothing else changes.
  setInterval(() => { if (ops && pages.isShown("ops")) renderOps(); }, 30000);

  // ── Casters ─────────────────────────────────────────────────────────────────

  // Edited as a draft and sent whole with Put on stream: the casters' cards
  // are on the broadcast, so a half-typed tag must never reach them, and a
  // push (another dock, a restart) must never undo what's being typed.
  const MAX_CASTERS = 4;
  const CASTER_FIELDS = [
    { key: "tag",     placeholder: "Tag" },
    { key: "prefix",  placeholder: "Team" },
    { key: "pronoun", placeholder: "Pronouns" },
    { key: "twitter", placeholder: "@handle" },
  ];
  let casters = [];       // what's on stream (state.casters)
  let casterDraft = null; // the form's rows once touched; null = showing what's on stream

  const blankCaster = () => ({ tag: "", prefix: "", pronoun: "", twitter: "" });
  const casterList = (list) => (list || []).map((c) => ({ ...blankCaster(), ...c }));
  const sameCasters = (a, b) => JSON.stringify(casterList(a)) === JSON.stringify(casterList(b));

  function draft() {
    if (!casterDraft) casterDraft = casterList(casters);
    return casterDraft;
  }

  /** Whether the operator is in one of the caster fields right now. */
  function typingCaster() {
    const a = document.activeElement;
    return !!(a && a.parentElement && a.parentElement.classList.contains("c-fields"));
  }

  const renderCasters = guard("casters", () => {
    const rows = casterDraft || casters;
    $("casters-list").replaceChildren(...(rows.length
      ? rows.map(casterRow)
      : [h("div", "empty-note", "Nobody on the mic. Add a caster.")]));
    $("btn-caster-add").disabled = rows.length >= MAX_CASTERS;
    renderCastersDirty();
  });

  function renderCastersDirty() {
    const dirty = !!casterDraft && !sameCasters(casterDraft, casters);
    $("casters-card").classList.toggle("dirty", dirty);
    $("btn-casters-save").disabled = !dirty;
    $("btn-casters-save").classList.toggle("next", dirty);
    $("btn-casters-revert").disabled = !dirty;
    const live = casters.filter((c) => c.tag).length;
    $("casters-stamp").textContent = dirty ? "Not on stream yet" : live ? `${live} on stream` : "";
    const tags = (casterDraft || casters).map((c) => String(c.tag || "").trim()).filter(Boolean);
    setSum("sum-casters", tags.length ? tags.join(" · ") : "Nobody on the mic");
  }

  function casterRow(c, i) {
    const row = h("div", "caster-row");
    const fields = h("div", "c-fields");
    for (const f of CASTER_FIELDS) {
      const input = h("input", "c-" + f.key + " fit");
      input.type = "text";
      input.placeholder = f.placeholder;
      input.setAttribute("aria-label", `Caster ${i + 1}: ${f.placeholder}`);
      input.spellcheck = false;
      input.value = c[f.key] || "";
      input.addEventListener("input", () => {
        draft()[i][f.key] = input.value;
        renderCastersDirty();
      });
      const set = (v) => {
        draft()[i][f.key] = v;
        input.value = v;
        renderCastersDirty();
      };
      if (f.key === "tag") {
        casterSuggest(input, i);
        input.addEventListener("change", () => fillCaster(i));
      }
      if (f.key === "prefix") prefixSuggest(input, set);
      if (f.key === "pronoun") pronounSuggest(input, set);
      fields.append(input);
    }
    const ops = h("div", "c-ops");
    const up = iconKey("up", "Up a seat — caster 1 is ?i=0");
    up.disabled = i === 0;
    up.addEventListener("click", () => {
      const d = draft();
      [d[i - 1], d[i]] = [d[i], d[i - 1]];
      renderCasters();
    });
    const del = iconKey("off", "Take this caster off");
    del.addEventListener("click", () => {
      draft().splice(i, 1);
      renderCasters();
    });
    ops.append(up, del);
    row.append(h("span", "c-num", String(i + 1)), fields, ops);
    return row;
  }

  /** The input of caster row i's field, or null. */
  function casterInput(i, k) {
    const row = $("casters-list").querySelectorAll(".caster-row")[i];
    return (row && row.querySelector(".c-" + k)) || null;
  }

  /**
   * The tag field suggests from the whole player list (casters aren't
   * entrants), all of it on a click into the field. A pick is that person:
   * every field is theirs, blanks included, so nothing is left over from
   * whoever the row held before.
   */
  function casterSuggest(input, i) {
    autocomplete(input, {
      label: (p) => p.tag,
      source: (text) => playerSuggestions(text, true),
      caption: playerCaption,
      render: playerItem,
      pick: (p) => {
        const c = draft()[i];
        if (!c) return;
        for (const f of CASTER_FIELDS) {
          c[f.key] = p[f.key] || "";
          const el = casterInput(i, f.key);
          if (el && el.value !== c[f.key]) el.value = c[f.key];
        }
        renderCastersDirty();
      },
    });
  }

  /** A tag typed out in full that's in the player list fills the fields left blank. */
  async function fillCaster(i) {
    const c = casterDraft && casterDraft[i];
    const tag = c ? c.tag.trim() : "";
    if (!tag) return;
    const r = await api("/api/players?q=" + encodeURIComponent(tag));
    const hit = r.ok && (r.players || []).find((p) => p.tag.toLowerCase() === tag.toLowerCase());
    if (!hit || !casterDraft || casterDraft[i] !== c) return; // saved, reverted or moved meanwhile
    c.tag = hit.tag;
    for (const k of ["prefix", "pronoun", "twitter"]) {
      if (!c[k] && hit[k]) c[k] = hit[k];
    }
    // Into that row's fields in place: a redraw would take the focus, and
    // Enter commits a tag without leaving the field.
    for (const f of CASTER_FIELDS) {
      const input = casterInput(i, f.key);
      if (input && input.value !== c[f.key]) input.value = c[f.key];
    }
    renderCastersDirty();
  }

  $("btn-caster-add").addEventListener("click", () => {
    const d = draft();
    if (d.length >= MAX_CASTERS) return;
    d.push(blankCaster());
    renderCasters();
    const tags = $("casters-list").querySelectorAll(".c-tag");
    if (tags.length) tags[tags.length - 1].focus();
  });

  $("btn-casters-save").addEventListener("click", async () => {
    const list = casterList(casterDraft || casters).map((c) => ({
      tag: c.tag.trim(), prefix: c.prefix.trim(), pronoun: c.pronoun.trim(), twitter: c.twitter.trim(),
    }));
    const r = await act("/api/casters", { casters: list }, "Casters on stream", "Couldn't update the casters");
    if (!r.ok) return;
    casters = r.casters || list;
    casterDraft = null;
    renderCasters();
  });

  $("btn-casters-revert").addEventListener("click", () => {
    casterDraft = null;
    renderCasters();
  });

  /** state.casters arrived: drawn unless the operator has edits of their own. */
  function onCasters(list) {
    const prev = casters;
    casters = Array.isArray(list) ? list : [];
    // A draft that was never really changed follows the push.
    if (casterDraft && sameCasters(casterDraft, prev) && !typingCaster()) casterDraft = null;
    if (casterDraft) renderCastersDirty();
    else renderCasters();
  }

  // ── Crew battle ───────────────────────────────────────────────────────────────
  //
  // Before a battle, the two crews are a draft kept in this browser, so a
  // refresh doesn't lose ten typed tags, and loaded from or saved to the app's
  // saved crews; Start sends them whole. During one, the rosters are the
  // app's and every change goes at once — who's in, ± a stock, a tag fixed, a
  // member added, moved or taken off. Those rows are rebuilt only when the
  // members change, so a push never takes the focus from a tag being typed.

  const CREW_DRAFT_KEY = "dock.crewDraft";
  const MAX_CREW = 10;
  const SIDE_NAMES = ["Left", "Right"];

  const blankMember = () => ({ tag: "", prefix: "", pronoun: "", ref: null });
  const blankCrew = () => ({ name: "", members: [blankMember()] });

  function loadCrewDraft() {
    try {
      const d = JSON.parse(store(CREW_DRAFT_KEY) || "null");
      if (d && Array.isArray(d.teams) && d.teams.length === 2) {
        return {
          stocksEach: Number(d.stocksEach) || 4,
          teams: d.teams.map((t) => ({
            name: String((t && t.name) || ""),
            members: ((t && t.members) || []).slice(0, MAX_CREW).map((m) => ({ ...blankMember(), ...m, tag: String((m && m.tag) || "") })),
          })),
        };
      }
    } catch (_) { /* an unreadable copy: start blank */ }
    return { stocksEach: 4, teams: [blankCrew(), blankCrew()] };
  }

  const crewDraft = loadCrewDraft();
  const saveCrewDraft = () => store(CREW_DRAFT_KEY, JSON.stringify(crewDraft));

  /** A draft crew's members as the app takes them: blank rows dropped. */
  const draftMembers = (team) => team.members.filter((m) => m.tag.trim())
    .map((m) => ({ tag: m.tag.trim(), prefix: m.prefix || "", pronoun: m.pronoun || "", ref: m.ref }));

  /** A member's tag field: suggests from the whole player list (crews aren't entrants). */
  function memberSuggest(input, pick) {
    autocomplete(input, {
      label: (p) => p.tag,
      source: (text) => playerSuggestions(text, true),
      caption: playerCaption,
      render: playerItem,
      pick,
    });
  }

  const renderCrewTab = guard("crew", () => {
    const live = !!(sb && sb.crew);
    $("crew-setup").hidden = live;
    $("crew-live").hidden = !live;
    if (live) renderRosters();
    else renderCrewStartSum();
  });

  // ── Crew battle: the draft ──

  let savedCrews = null;   // /api/crews, A–Z; null until first read
  let savedSelects = [];   // the draft cards' saved-crew pickers, refilled when the list changes

  async function fetchSavedCrews() {
    const r = await api("/api/crews");
    if (!r.ok) return toast(`Couldn't read the saved crews: ${r.error}`, false);
    setSavedCrews(r.crews);
  }

  function setSavedCrews(list) {
    savedCrews = list || [];
    savedSelects.forEach(fillSavedSelect);
  }

  function fillSavedSelect(picker) {
    const { sel, find } = picker;
    const was = sel.value;
    const list = savedCrews || [];
    find.bar(list.length);
    const found = list.filter((c) => Blocks.matches(c.name, find.text()));
    const opt = (value, label) => {
      const o = h("option", "", label);
      o.value = value;
      return o;
    };
    sel.replaceChildren(
      opt("", !savedCrews ? "Saved crews…" : !list.length ? "No saved crews yet"
        : found.length ? `Saved crews (${found.length})…` : `No crew matches “${find.text()}”`),
      ...found.map((c) => opt(c.name, `${c.name} · ${c.members.length}`)));
    // One left after a search is the one meant.
    sel.value = found.some((c) => c.name === was) ? was : find.text() && found.length === 1 ? found[0].name : "";
    picker.refresh();
  }

  /** The draft's two crews, rebuilt whole — on a load, an add, a move or a removal, never on a push. */
  const renderCrewDraft = guard("crew draft", () => {
    savedSelects = [];
    $("crew-draft").replaceChildren(...crewDraft.teams.map(draftCard));
    $("crew-stocks").value = String(crewDraft.stocksEach);
    renderCrewStartSum();
  });

  /** The block's folded line with no battle on: what Start would put on. */
  function renderCrewStartSum() {
    if (sb && sb.crew) return;
    const [a, b] = crewDraft.teams.map((t, i) => t.name.trim() || `${SIDE_NAMES[i]} crew`);
    setSum("sum-crew", `${a} vs ${b} · ${crewDraft.stocksEach} stock${crewDraft.stocksEach === 1 ? "" : "s"} each`);
  }

  function draftCard(team, i) {
    const card = h("div", `card crew-card s${i}`);
    const head = h("div", "card-head");
    const count = draftMembers(team).length;
    const sum = h("span", "fold-sum", team.name.trim() || "No name yet");
    head.append(h("span", "label", `${SIDE_NAMES[i]} crew`), sum, h("span", "card-meta", count ? `${count} player${count === 1 ? "" : "s"}` : ""));

    const name = h("input", "crew-name-in fit");
    name.type = "text";
    name.placeholder = "Crew name";
    name.spellcheck = false;
    name.maxLength = 40;
    name.value = team.name;
    name.addEventListener("input", () => {
      team.name = name.value;
      saveCrewDraft();
      sum.textContent = team.name.trim() || "No name yet";
      renderCrewStartSum();
    });

    const list = h("div", "crew-members");
    team.members.forEach((m, n) => list.append(draftRow(team, m, n)));
    const add = key("+ Member", "ghost wide mini");
    add.disabled = team.members.length >= MAX_CREW;
    add.addEventListener("click", () => {
      team.members.push(blankMember());
      saveCrewDraft();
      renderCrewDraft();
      const tags = $("crew-draft").querySelectorAll(`.crew-card.s${i} .cm-tag`);
      if (tags.length) tags[tags.length - 1].focus();
    });
    card.append(head, name, savedRow(i), list, add);
    foldable(card, `crew.draft.${i}`);
    return card;
  }

  function draftRow(team, m, n) {
    const row = h("div", "cm-row");
    const tag = h("input", "cm-tag fit");
    tag.type = "text";
    tag.placeholder = "Tag";
    tag.spellcheck = false;
    tag.value = m.tag;
    memberSuggest(tag, (p) => {
      Object.assign(m, { tag: p.tag, prefix: p.prefix || "", pronoun: p.pronoun || "", ref: p.ref != null ? p.ref : null });
      tag.value = p.tag;
      saveCrewDraft();
    });
    // Typed over, it's no longer the player picked: the app looks the name up.
    tag.addEventListener("input", () => {
      Object.assign(m, { tag: tag.value, prefix: "", pronoun: "", ref: null });
      saveCrewDraft();
    });
    const up = iconKey("up", "Up one — the side panel lists them in this order");
    up.disabled = n === 0;
    up.addEventListener("click", () => {
      [team.members[n - 1], team.members[n]] = [team.members[n], team.members[n - 1]];
      saveCrewDraft();
      renderCrewDraft();
    });
    const del = iconKey("off", "Take off the crew");
    del.addEventListener("click", () => {
      team.members.splice(n, 1);
      if (!team.members.length) team.members.push(blankMember());
      saveCrewDraft();
      renderCrewDraft();
    });
    const ops = h("div", "c-ops");
    ops.append(up, del);
    row.append(h("span", "c-num", String(n + 1)), tag, ops);
    return row;
  }

  /** A side's saved-crew picker: Load into the draft, delete, and Save the draft under its name. */
  function savedRow(i) {
    const sel = h("select", "crew-saved-sel");
    sel.title = "A saved crew";
    const load = key("Load", "mini");
    load.title = "Put this saved crew in the draft, in place of what's here";
    const del = iconKey("off", "Delete this saved crew");
    const save = key("Save", "mini");
    save.title = "Save this crew under its name — replaces a saved crew of the same name";
    const search = h("input");
    search.type = "search";
    search.placeholder = "Find a saved crew…";
    search.spellcheck = false;
    const findBox = h("div", "find gone");
    findBox.append(search);
    const picker = {
      sel,
      find: finder(search, { noun: "crew", draw: () => fillSavedSelect(picker) }),
      refresh: () => { load.disabled = !sel.value; del.disabled = !sel.value; },
    };
    sel.addEventListener("change", picker.refresh);
    savedSelects.push(picker);
    fillSavedSelect(picker);

    load.addEventListener("click", () => {
      const c = (savedCrews || []).find((x) => x.name === sel.value);
      if (!c) return;
      crewDraft.teams[i] = { name: c.name, members: c.members.map((m) => ({ ...blankMember(), ...m })) };
      saveCrewDraft();
      renderCrewDraft();
      toast(`${c.name} is the ${SIDE_NAMES[i].toLowerCase()} crew`, true);
    });

    const confirmSlot = h("div");
    del.addEventListener("click", () => {
      const name = sel.value;
      if (!name) return;
      confirmIn(confirmSlot, {
        html: rich("Delete the saved crew ", { b: name }, "? The draft keeps what's in it."),
        yes: "Delete",
        onYes: async () => {
          const r = await act("/api/crews/delete", { name }, `Deleted ${name}`, "Couldn't delete it");
          if (r.ok) setSavedCrews(r.crews);
        },
      });
    });

    save.addEventListener("click", async () => {
      const team = crewDraft.teams[i];
      const body = { name: team.name.trim(), members: draftMembers(team) };
      const r = await act("/api/crews/save", body, (x) => `${x.replaced ? "Updated" : "Saved"} ${body.name}`, "Couldn't save the crew");
      if (r.ok) setSavedCrews(r.crews);
    });

    const row = h("div", "crew-saved-row");
    row.append(sel, load, del, save);
    const wrap = h("div", "crew-saved");
    wrap.append(findBox, row, confirmSlot);
    return wrap;
  }

  $("crew-stocks").addEventListener("change", () => {
    crewDraft.stocksEach = Number($("crew-stocks").value) || 4;
    saveCrewDraft();
    renderCrewStartSum();
  });

  // Over a set with games, it asks first: starting replaces it, unreported.
  $("btn-crew-start").addEventListener("click", () => {
    const body = {
      stocksEach: crewDraft.stocksEach,
      teams: crewDraft.teams.map((t) => ({ name: t.name.trim(), members: draftMembers(t) })),
    };
    const go = () => act("/api/crew/start", body, "Crew battle on — send a player in from each crew", "Couldn't start it");
    if (!sb || !sb.sides.some((s) => s.score > 0)) return go();
    confirmIn($("crew-start-confirm"), {
      html: rich("The set on the scoreboard is at ", { b: sb.sides.map((s) => s.score).join("–") },
        ". Starting the crew battle replaces it — nothing is reported."),
      yes: "Start anyway",
      onYes: go,
    });
  });

  // ── Crew battle: the battle ──

  const rosterUi = [null, null]; // per side: { key, card, nameIn, left, rows, add }

  const memberBody = (m) => ({ id: m.id, tag: m.tag, prefix: m.prefix, pronoun: m.pronoun });

  /** A roster edit, built on the roster as the app has it now. */
  function sendRoster(i, { name, members }) {
    const team = sb && sb.crew ? sb.crew.teams[i] : null;
    if (!team) return Promise.resolve({ ok: false, error: "No crew battle on the scoreboard" });
    return api("/api/crew/roster", { side: i, name: name != null ? name : team.name, members: members || team.members.map(memberBody) });
  }

  /** The roster with member n changed (or, with a function, rearranged), toasting a refusal. */
  async function rosterChange(i, change, failLabel) {
    const team = sb && sb.crew ? sb.crew.teams[i] : null;
    if (!team) return { ok: false };
    const r = await sendRoster(i, { members: change(team.members.map(memberBody)) });
    if (!r.ok && failLabel) toast(`${failLabel}: ${r.error}`, false);
    return r;
  }

  function renderRosters() {
    const crew = sb.crew;
    setSum("sum-crew", crew.teams.map((t) => `${t.name} ${t.total}`).join(" – "));
    crew.teams.forEach((team, i) => {
      const k = team.members.map((m) => m.id).join(",");
      if (!rosterUi[i] || rosterUi[i].key !== k) buildRoster(i, team, k);
      const ui = rosterUi[i];
      setField(ui.nameIn, team.name);
      ui.left.textContent = `${team.total} stock${team.total === 1 ? "" : "s"} left`;
      const isIn = team.members.find((m) => m.status === "active");
      ui.sum.textContent = `${team.name || SIDE_NAMES[i]} · ${isIn ? `in: ${isIn.tag}` : "nobody in"}`;
      ui.add.disabled = team.members.length >= MAX_CREW;
      team.members.forEach((m, n) => {
        const r = ui.rows[n];
        r.row.className = "cm-row live " + m.status;
        setField(r.tag, m.tag);
        const isIn = m.status === "active";
        light(r.inBtn, isIn);
        r.inBtn.disabled = m.status === "out";
        r.inBtn.title = isIn ? `${m.tag} is in — tap to take them out of the game` : m.status === "out" ? `${m.tag} is out` : `Send ${m.tag} in`;
        r.stocks.textContent = String(m.stocks);
        r.dec.disabled = m.stocks <= 0;
        r.inc.disabled = m.stocks >= crew.stocksEach;
        r.del.disabled = m.played || isIn || m.stocks !== crew.stocksEach;
        r.del.title = r.del.disabled ? "Has played — stays on the roster" : "Take off the crew";
      });
    });
  }

  function buildRoster(i, team, k) {
    const head = h("div", "card-head");
    const nameIn = h("input", "crew-name-in fit");
    nameIn.type = "text";
    nameIn.placeholder = "Crew name";
    nameIn.spellcheck = false;
    nameIn.maxLength = 40;
    bindField(nameIn, (v) => sendRoster(i, { name: v }));
    nameIn.classList.add("open-only");
    const left = h("span", "card-meta crew-left");
    const sum = h("span", "fold-sum");
    head.append(sum, nameIn, left);

    const list = h("div", "crew-members");
    const rows = team.members.map((m, n) => {
      const r = liveRow(i, n);
      list.append(r.row);
      return r;
    });

    // A new member: picked from the suggestions, or typed and Enter.
    const add = h("input", "cm-add fit");
    add.type = "text";
    add.placeholder = "+ Add a member";
    add.spellcheck = false;
    const addMember = async (fields) => {
      add.value = "";
      const r = await rosterChange(i, (ms) => [...ms, fields], "Couldn't add them");
      if (!r.ok) add.value = fields.tag;
    };
    memberSuggest(add, (p) => addMember({ tag: p.tag, prefix: p.prefix || "", pronoun: p.pronoun || "", ref: p.ref }));
    add.addEventListener("keydown", (e) => {
      if (e.defaultPrevented || e.key !== "Enter" || !add.value.trim()) return;
      addMember({ tag: add.value.trim(), prefix: "", pronoun: "" });
    });

    // Each side keeps its card, so a rebuild of one never moves the other
    // (and the focus with it).
    let card = rosterUi[i] && rosterUi[i].card;
    if (!card) {
      card = h("div", `card crew-card live s${i}`);
      $("crew-rosters").append(card);
    }
    card.replaceChildren(head, list, add);
    foldable(card, `crew.live.${i}`);
    rosterUi[i] = { key: k, card, nameIn, left, sum, rows, add };
  }

  /** Member n of side i's row. Its keys read the member when pressed — the row outlives a push. */
  function liveRow(i, n) {
    const cur = () => (sb && sb.crew ? sb.crew.teams[i].members[n] : null);
    const row = h("div", "cm-row live");

    const inBtn = key("In", "mini cm-in");
    inBtn.addEventListener("click", () => {
      const m = cur();
      if (m) act("/api/crew/pick", { side: i, id: m.status === "active" ? null : m.id }, null, "Couldn't send them in");
    });

    const tag = h("input", "cm-tag fit");
    tag.type = "text";
    tag.placeholder = "Tag";
    tag.spellcheck = false;
    // A pick is that player; a typed change is someone the app looks up,
    // unless it only fixes the capitalisation.
    const setMember = (fields) => rosterChange(i, (ms) => ms.map((x, j) => (j === n ? { ...x, ...fields } : x)));
    memberSuggest(tag, (p) => commitPick(tag, p.tag, () =>
      setMember({ tag: p.tag, prefix: p.prefix || "", pronoun: p.pronoun || "", ref: p.ref })));
    bindField(tag, (v) => {
      const m = cur();
      const same = !!m && m.tag.toLowerCase() === v.toLowerCase();
      return setMember(same ? { tag: v } : { tag: v, prefix: "", pronoun: "" });
    });

    const dec = iconKey("minus", "Take a stock away");
    const stocks = h("output", "cm-stocks", "");
    const inc = iconKey("plus", "Give a stock back");
    const stock = (delta) => {
      const m = cur();
      if (m) act("/api/crew/stock", { side: i, id: m.id, delta }, null, "Stock change failed");
    };
    dec.addEventListener("click", () => stock(-1));
    inc.addEventListener("click", () => stock(1));
    const box = h("div", "cm-stock-box");
    box.append(dec, stocks, inc);

    const up = iconKey("up", "Up one — the side panel lists them in this order");
    up.disabled = n === 0;
    up.addEventListener("click", () => rosterChange(i, (ms) => {
      [ms[n - 1], ms[n]] = [ms[n], ms[n - 1]];
      return ms;
    }, "Couldn't move them"));
    const del = iconKey("off", "Take off the crew");
    del.addEventListener("click", () => rosterChange(i, (ms) => ms.filter((_, j) => j !== n), "Couldn't take them off"));
    const ops = h("div", "c-ops");
    ops.append(up, del);

    row.append(inBtn, tag, box, ops);
    return { row, inBtn, tag, stocks, dec, inc, del };
  }

  $("btn-crew-end").addEventListener("click", () => {
    if (!sb || !sb.crew) return;
    confirmIn($("crew-end-confirm"), {
      html: rich("End the crew battle at ", { b: sb.crew.teams.map((t) => `${t.name} ${t.total}`).join(" – ") }, "? The scoreboard goes blank."),
      yes: "End it",
      onYes: () => act("/api/crew/end", {}, "Crew battle over — the scoreboard is blank", "Couldn't end it"),
    });
  });

  $("btn-crew").addEventListener("click", () => pages.openBlock("crew"));

  // ── Player list ─────────────────────────────────────────────────────────────

  let players = [];          // the last /api/players answer
  let playersMeta = null;    // { total, file }
  let playersError = null;
  let playersFetched = false;
  let playersReq = 0;
  let editingRef = null;     // the player whose editor is open

  // The app searches: the list is every player it has ever met. Typing waits a moment.
  const playerFind = finder($("player-search"), { noun: "player", draw: () => {
    clearTimeout(fetchPlayers.timer);
    fetchPlayers.timer = setTimeout(fetchPlayers, 150);
  } });

  /** The search's matches; with no search the players on the scoreboard, or after Show all everyone. */
  async function fetchPlayers() {
    const req = ++playersReq;
    const q = playerFind.text();
    const r = await api("/api/players" + (q ? "?q=" + encodeURIComponent(q) : playerFind.all ? "?all=1" : ""));
    if (req !== playersReq) return;
    playersFetched = true;
    playersError = r.ok ? null : (r.error || "no answer from the app");
    if (r.ok) {
      players = r.players || [];
      playersMeta = { total: r.total, file: r.file };
    }
    renderPlayers();
  }

  const renderPlayers = guard("players", () => {
    const list = $("players-list");
    const total = playersMeta ? playersMeta.total : 0;
    playerFind.bar(total);
    $("players-stamp").textContent = playersMeta ? `${total} in the list` : "";
    if (playersError) return list.replaceChildren(h("div", "empty-note", `Couldn't read the player list: ${playersError}`));
    const q = playerFind.text();
    const { rows, foot } = playerFind.cut(players, { keep: (p) => p.ref === editingRef, total: q ? players.length : total });
    const cap = q ? [] : !total ? [h("div", "empty-note", "Everyone in a set loaded from start.gg is added here by itself.")]
      : playerFind.all ? [] : [h("div", "list-cap", players.length ? "On the scoreboard" : "Nobody in the list is on the scoreboard")];
    list.replaceChildren(...cap, ...rows.map(playerRow), ...foot);
  });

  function playerRow(p) {
    const open = editingRef === p.ref;
    const row = h("div", "pl-row" + (p.onAir ? " air" : "") + (open ? " open" : ""));

    const charBtn = mainButton(p);
    charBtn.addEventListener("click", () => openMainPicker(p));

    const name = button("pl-name");
    name.title = open ? "Close" : "Edit";
    if (p.prefix) name.append(h("span", "pl-prefix fit", p.prefix));
    name.append(h("span", "pl-tag fit", p.tag || "?"));
    if (p.pronoun) name.append(h("span", "chip", p.pronoun));
    if (p.onAir) name.append(h("span", "chip air", "On air"));
    name.addEventListener("click", () => {
      editingRef = open ? null : p.ref;
      renderPlayers();
    });

    row.append(charBtn, name, otherCharacters(p));
    if (open) row.append(playerEditor(p));
    return row;
  }

  function playerEditor(p) {
    const box = h("div", "pl-edit");
    const fields = {};
    for (const [k, label, placeholder] of [["prefix", "Team", ""], ["pronoun", "Pronouns", "they/them"], ["twitter", "Twitter", "@handle"]]) {
      const f = h("label", "field");
      const input = h("input", "fit");
      input.type = "text";
      input.spellcheck = false;
      input.placeholder = placeholder;
      input.value = p[k] || "";
      const set = (v) => { input.value = v; };
      if (k === "prefix") prefixSuggest(input, set);
      if (k === "pronoun") pronounSuggest(input, set);
      input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.defaultPrevented) save(); });
      fields[k] = input;
      f.append(h("span", "", label), input);
      box.append(f);
    }
    async function save() {
      const body = { ref: p.ref, tag: p.tag };
      for (const k of Object.keys(fields)) body[k] = fields[k].value.trim();
      const r = await act("/api/players/update", body,
        `${p.tag} saved` + (p.onAir ? " — on stream now" : ""), "Couldn't save");
      if (!r.ok) return;
      editingRef = null;
      replacePlayer(r.player);
    }
    const keys = h("div", "key-row");
    const ok = key("Save", "go");
    ok.addEventListener("click", save);
    const cancel = key("Cancel");
    cancel.addEventListener("click", () => { editingRef = null; renderPlayers(); });
    keys.append(ok, cancel);
    box.append(keys);
    return box;
  }

  function replacePlayer(entry) {
    if (!entry) return;
    players = players.map((x) => (x.ref === entry.ref ? entry : x));
    renderPlayers();
    replaceRosterEntry(entry);
  }

  const setsText = (n) => `${n} set${n === 1 ? "" : "s"}`;
  /** How a player is known on a character: "Fox, 12 sets, pinned". */
  const knownAs = (c) => [c.name, c.sets ? setsText(c.sets) : "not seen yet", c.pinned && "pinned"].filter(Boolean).join(", ");

  /** The other characters a player is known on, with their sets. */
  function otherCharacters(p) {
    const box = h("div", "pl-chars");
    for (const c of (p.characters || []).slice(1, 5)) {
      const one = h("span");
      one.title = knownAs(c);
      const i = h("img");
      i.alt = c.name;
      i.src = icon(c);
      one.append(i, String(c.sets || ""));
      box.append(one);
    }
    return box;
  }

  /** The character a player's sets open on, as a button: the pinned one, else the one they've played most. */
  function mainButton(p) {
    const b = button("char" + (p.main ? "" : " empty"));
    b.title = p.main ? `${knownAs(p.characters[0])} — their characters` : "Set the character their sets open on";
    const img = h("img");
    img.alt = "";
    if (p.main) img.src = icon(p.main);
    b.append(img);
    return b;
  }

  /** Pin, unpin, add or remove a character. p from either list: a roster row says how to find it (findAs), a list entry is { ref, tag }. */
  async function changeCharacter(p, op, c) {
    const r = await act("/api/players/character", { ...(p.findAs || { ref: p.ref, tag: p.tag }), op, codename: c.codename, skin: c.skin },
      ({ player }) => (player.main ? `${p.tag}'s sets open on ${player.main.name}` : `${p.tag} has no character now`), "Couldn't change that");
    if (r.ok) replacePlayer(r.player);
    return r;
  }

  // Fill in characters (lib/players/fill-mains.js): the app does it, and says how it goes.
  let filling = null;        // the `players-fill` event: { running, step, result, at }
  let filledAt = null;       // null until the first one: a run from before this page isn't news

  const FILL_WHAT = "Look up everyone with no character on LuckyStats, and set the one they main. Nobody who has one is changed";
  const renderFill = guard("players-fill", () => {
    const b = $("btn-players-fill");
    const field = settingsState && settingsState.fields && settingsState.fields.LUCKYSTATS_KEY;
    const keyless = !!field && !field.set;
    const running = !!(filling && filling.running);
    b.disabled = running || keyless;
    b.title = keyless ? "It needs the LuckyStats ratings key: Settings, Accounts and folders" : running ? "It's running" : FILL_WHAT;
    const box = $("players-fill");
    if (running) return box.replaceChildren(document.createTextNode(`${filling.step}…`));
    const r = filling && filling.result;
    if (!r) return box.replaceChildren();
    const lines = [];
    const say = (...parts) => { const d = h("div"); d.append(...rich(...parts)); lines.push(d); };
    if (r.error) say({ b: "It stopped early: " }, `${r.error}. Press it again to carry on.`);
    if (!r.asked) say("Everyone on the list has a character.");
    else say({ b: `${r.filled.length} of ${r.asked}` }, " filled in", r.filled.length ? `: ${r.filled.map((f) => `${f.tag} (${f.name})`).join(", ")}.` : ".");
    if (r.shared.length) say({ b: `${r.shared.length} skipped` }, `, their tag fits more than one player: ${r.shared.join(", ")}.`);
    const none = r.noMain.length + r.unknown.length;
    if (none) say(`${none} with no main on LuckyStats.`);
    if (r.notFound.length) say(`${r.notFound.length} not in the loaded event's tournament or the 20 before it.`);
    box.replaceChildren(...lines);
  });

  $("btn-players-fill").addEventListener("click", () => act("/api/players/fill", {}, null, "Couldn't fill them in"));

  // ── Event roster ──

  let roster = [];           // the last /api/players/event answer's players
  let rosterEvent = null;    // its event's name, or null with none loaded
  let rosterError = null;
  let rosterFetched = false;
  let rosterReq = 0;

  /** Read each time the block comes into view, and on a new event: a main set elsewhere or a bracket refresh may have changed it. */
  async function fetchRoster() {
    const req = ++rosterReq;
    const r = await api("/api/players/event");
    if (req !== rosterReq) return;
    rosterFetched = true;
    rosterError = r.ok ? null : (r.error || "no answer from the app");
    if (r.ok) {
      rosterEvent = r.event;
      // An entrant is found by start.gg id (added to the list if new); one
      // without is a list record, matched by tag.
      roster = (r.players || []).map((p) => ({
        ...p,
        findAs: p.startggPlayerId ? { playerId: p.startggPlayerId } : p.ref != null ? { ref: p.ref, tag: p.tag } : null,
      }));
    }
    renderRoster();
  }

  /** A main set from either list, onto the roster row of the same player. */
  function replaceRosterEntry(entry) {
    const same = (x) => (x.startggPlayerId && x.startggPlayerId === entry.startggPlayerId) || (x.ref != null && x.ref === entry.ref);
    if (!roster.some(same)) return;
    roster = roster.map((x) => (same(x)
      ? { ...x, ref: entry.ref, main: entry.main, characters: entry.characters }
      : x));
    renderRoster();
  }

  const rosterFind = finder($("roster-search"), { noun: "player", draw: () => renderRoster() });
  const renderRoster = guard("roster", () => {
    const list = $("roster-list");
    const missingOnly = $("roster-missing").checked;
    const done = roster.filter((p) => p.main).length;
    $("roster-stamp").textContent = roster.length ? `${done}/${roster.length} with a main` : "";
    if (rosterError) return list.replaceChildren(h("div", "empty-note", `Couldn't read the roster: ${rosterError}`));
    if (!roster.length) {
      return list.replaceChildren(h("div", "empty-note", rosterEvent
        ? `No players read from ${rosterEvent} yet.`
        : "No event loaded. Load this week's in Tonight's event, and its players are listed here."));
    }
    const shown = missingOnly ? roster.filter((p) => !p.main) : roster;
    const { rows, foot } = rosterFind.sift(shown, playerName);
    if (!shown.length && !foot.length) return list.replaceChildren(h("div", "empty-note", "Everyone in the event has a main."));
    list.replaceChildren(...rows.map(rosterRow), ...foot);
  });

  function rosterRow(p) {
    const row = h("div", "pl-row roster-row" + (p.onAir ? " air" : ""));
    const charBtn = mainButton(p);

    const name = button("pl-name");
    if (p.prefix) name.append(h("span", "pl-prefix fit", p.prefix));
    name.append(h("span", "pl-tag fit", p.tag || "?"));
    if (p.onAir) name.append(h("span", "chip air", "On air"));

    if (p.findAs) {
      name.title = charBtn.title;
      for (const b of [charBtn, name]) b.addEventListener("click", () => openMainPicker(p));
    } else {
      charBtn.disabled = name.disabled = true;
      charBtn.title = name.title = "No start.gg id and not in the player list — set their main once their set has loaded";
    }

    row.append(charBtn, name, otherCharacters(p), h("span", "pl-seed", p.seed != null ? `#${p.seed}` : ""));
    return row;
  }

  $("roster-missing").addEventListener("change", renderRoster);

  // ── Clips ───────────────────────────────────────────────────────────────────

  // The form is built from this list, so its ids can't drift from the code
  // that reads them. Keys match clipper-settings.js, which validates and
  // clamps every value; min/max here only shape the spinners. `card: "obs"`
  // puts a field on OBS connection (the connection the clipper shares), which
  // saves its own fields. Watch, Expect a recording and Game audio are
  // controls of their own, and apply at once. The grades are combo-score.js's
  // GRADES, loosest first. `rule` shows a field only under that rule set
  // (clipRule: the combo score, or the old limits); a check with `on`/`off`
  // stores one of two strings rather than a boolean.
  const CLIP_FIELDS = [
    { key: "clipRule",            label: "Use the old limits",        type: "check", on: "limits", off: "score", full: true },
    { key: "clipGrade",           label: "Clip combos from",          type: "select", options: ["Solid", "Decent", "Cool", "Sick", "Hype"], rule: "score" },
    { key: "minMoves",            label: "Min hits",                  type: "number", min: 1, max: 50, rule: "limits" },
    { key: "minDamage",           label: "Min damage %",              type: "number", min: 0, max: 999, rule: "limits" },
    { key: "comboWindowSec",      label: "Within last (s, 0 = off)",  type: "number", min: 0, max: 120, rule: "limits" },
    { key: "maxComboDurationSec", label: "Max combo (s, 0 = off)",    type: "number", min: 0, max: 480, rule: "limits" },
    { key: "requireKill",         label: "Only combos that kill",     type: "check", rule: "limits" },
    { key: "cooldownSec",         label: "Cooldown (s)",              type: "number", min: 0, max: 600 },
    { key: "saveDelayMs",         label: "Save delay (ms)",           type: "number", min: 0, max: 60000, step: 100 },
    { key: "maxClipsPerGame",     label: "Max clips a game (0 = ∞)",  type: "number", min: 0, max: 100 },
    { key: "autoStartBuffer",     label: "Start the feed's buffer",   type: "check" },
    { key: "notifySidePanel",     label: "Toast on the side panel",   type: "check", full: true },
    { key: "obsUrl",              label: "OBS WebSocket URL",         type: "text", full: true, placeholder: "ws://127.0.0.1:4455", card: "obs" },
    { key: "obsPassword",         label: "OBS WebSocket password",    type: "password", full: true, placeholder: "(blank if auth is off)", card: "obs" },
    { key: "breakScene",          label: "Break scene (Hundred Acres: plays the clips)", type: "text", full: true, placeholder: "the OBS scene holding \"Clip Feed · Break\"" },
  ];
  const clipInput = {};
  const clipLabel = {};
  /** Show only the fields of the rule set the toggle picks. */
  function showClipRule() {
    const box = clipInput.clipRule;
    const rule = box.checked ? "limits" : "score";
    for (const f of CLIP_FIELDS) if (f.rule) clipLabel[f.key].classList.toggle("gone", f.rule !== rule);
  }
  // Per card: typed into and not saved yet, so a push doesn't overwrite it.
  const dirty = { clipper: false, obs: false };
  const cardOf = (f) => f.card || "clipper";

  (function buildClipFields() {
    const build = (card) => CLIP_FIELDS.filter((f) => cardOf(f) === card).map((f) => {
      const label = h("label", "field" + (f.type === "check" ? " check" : "") + (f.full ? " full" : ""));
      const input = h(f.type === "select" ? "select" : "input", f.type === "text" ? "fit" : null);
      if (f.type === "select") {
        input.append(...f.options.map((name) => { const o = h("option", "", name); o.value = name; return o; }));
      } else {
        input.type = f.type === "check" ? "checkbox" : f.type;
      }
      input.id = "clip-" + f.key;
      if (f.type === "number") {
        input.min = String(f.min);
        input.max = String(f.max);
        input.step = String(f.step || 1);
      }
      if (f.placeholder) input.placeholder = f.placeholder;
      input.addEventListener(f.type === "check" || f.type === "select" ? "change" : "input", () => {
        dirty[cardOf(f)] = true;
        if (f.key === "clipRule") showClipRule();
      });
      clipInput[f.key] = input;
      clipLabel[f.key] = label;
      if (f.type === "check") label.append(input, h("span", "", f.label));
      else label.append(h("span", "", f.label), input);
      return label;
    });
    $("clip-fields").replaceChildren(...build("clipper"));
    $("obs-fields").replaceChildren(...build("obs"));
    showClipRule();
  })();

  function clipperStatusText(c) {
    // Conversions only exist in 2-player games (slippi-js), so say so rather
    // than leave the operator waiting for clips that can't come.
    if (!c.settings || !c.settings.enabled) return "Off. Turn it on to save an OBS clip when a combo lands. Singles only — doubles has no combo data.";
    if (!c.obs || !c.obs.connected) return (c.obs && c.obs.lastError) || "Connecting to OBS…";
    if (c.obs.bufferActive === false) return `OBS connected, but the clip feed isn't recording: ${c.obs.feedProblem || "its buffer is off"}.`;
    if (c.obs.feedProblem) return `The clip feed is recording, but ${c.obs.feedProblem}.`;
    return "OBS connected, the clip feed recording." + (c.clipsThisGame ? ` ${c.clipsThisGame} clip(s) this game.` : "");
  }

  const clipFind = finder($("clip-find"), { noun: "clip", draw: () => renderClipper(status && status.clipper) });
  const renderClipper = guard("clipper", (c) => {
    if (!c) return;
    const s = c.settings || {};
    $("clip-enabled").checked = !!s.enabled;
    for (const f of CLIP_FIELDS) {
      if (dirty[cardOf(f)]) continue;
      const input = clipInput[f.key];
      if (f.type === "check") input.checked = f.on ? s[f.key] === f.on : !!s[f.key];
      else input.value = s[f.key] == null ? "" : String(s[f.key]);
    }
    showClipRule();
    $("clip-status").textContent = clipperStatusText(c);
    setSum("sum-clipper", !s.enabled ? "Off"
      : !c.obs || !c.obs.connected ? "OBS not connected"
      : c.obs.bufferActive === false ? "Clip feed not recording"
      : "Feed recording" + (c.clipsThisGame ? ` · ${c.clipsThisGame} this game` : ""));

    const clips = c.recentClips || [];
    const last = clips[0];
    setSum("sum-clips", !last ? "None yet tonight"
      : `${clips.length} · last ${last.ok ? last.playerName || "clip" : "failed"} at ${new Date(last.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
    // Every status (every 2s with OBS on) carries the list: rebuilt only when it changed.
    const list = $("clip-list");
    const clipWords = (c) => [c.playerName, c.grade, c.file, c.error].filter(Boolean).join(" ");
    const { rows, foot } = isBrief("clips") ? { rows: clips.slice(0, LIST_BRIEF), foot: [] } : clipFind.sift(clips, clipWords);
    const key = JSON.stringify([rows, foot.map((n) => n.textContent)]);
    if (list._key === key) return;
    list._key = key;
    if (!clips.length) {
      list.replaceChildren(h("div", "empty-note", "No clips yet tonight."));
      return;
    }
    list.replaceChildren(...rows.map((clip) => {
      const when = new Date(clip.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const what = clip.ok
        ? (clip.playerName || "Clip") + (clip.grade ? ` · ${clip.grade} ${clip.score}` : "") + (clip.moveCount ? ` · ${clip.moveCount} moves, ${clip.damage}%` : "") + (clip.file ? ` · ${clip.file}` : "")
        : (clip.error || "Save failed");
      const row = h("div", "clip-row" + (clip.ok ? "" : " failed"));
      row.append(h("span", "what fit", what), h("span", "when", when));
      return row;
    }), ...foot);
  });

  /** One card's fields, as the settings route takes them (a partial save). */
  function collectClipper(card) {
    const out = {};
    for (const f of CLIP_FIELDS) {
      if (cardOf(f) !== card) continue;
      const input = clipInput[f.key];
      out[f.key] = f.type === "check" ? (f.on ? (input.checked ? f.on : f.off) : input.checked) : f.type === "number" ? Number(input.value) : input.value;
    }
    return out;
  }

  // The master switch applies at once — it's the one control reached for
  // mid-set, and a Save step would leave it looking on while it's off.
  $("clip-enabled").addEventListener("change", () => {
    const enabled = $("clip-enabled").checked;
    act("/api/clipper/toggle", { enabled }, enabled ? "Combo clipper on" : "Combo clipper off", "Couldn't change it");
  });

  $("btn-clip-save").addEventListener("click", async () => {
    const r = await api("/api/clipper/settings", collectClipper("clipper"));
    dirty.clipper = false;
    // ok:false can mean only the disk write failed — the settings are live
    // either way, so the message has to say which.
    toast(r.ok ? "Clipper settings saved" : (r.error || "Save failed"), r.ok);
    if (r.settings) renderClipper({ ...((status && status.clipper) || {}), settings: r.settings });
  });

  $("btn-clip-test").addEventListener("click", async () => {
    $("clip-hint").textContent = "Asking OBS to save the clip feed's buffer…";
    const r = await api("/api/clipper/save", {});
    $("clip-hint").textContent = r.ok
      ? "Saved" + (r.clip && r.clip.file ? `: ${r.clip.file}` : " (Source Record reported no path)")
      : (r.error || "Save failed");
    toast(r.ok ? "Clip saved" : `Clip not saved: ${r.error}`, r.ok);
  });

  // ── Clip playback ───────────────────────────────────────────────────────────
  // What the clips' media source plays (the clip_tv snapshot): the queue (the
  // clips since the last showing) on the break scene or ZAINITH, the last 20
  // off air (while that's switched on). Back and Next step through the list playing; the speed is the clip's own.

  let clipTv = null;
  const renderClipQueue = guard("clip-queue", () => {
    const q = clipTv;
    const keys = ["btn-clipq-back", "btn-clipq-next", "btn-clipq-slower", "btn-clipq-normal", "btn-clipq-faster"];
    $("clipq-loop").checked = !!q && q.loop;
    $("clipq-loop").disabled = !q;
    $("btn-clipq-clear").disabled = !q || !q.queued;
    $("btn-clipq-clear-recent").disabled = !q || !q.recent;
    if (!q || !q.ready) {
      $("clipq-status").textContent = q ? "Clips can't play yet: OBS on this PC has no clip feed. It's set up once (docs/CLIP-FEED.md)." : "Waiting for the app…";
      $("clipq-now").textContent = "";
      setSum("sum-clip-queue", q ? "No clip source" : "");
      for (const id of keys) $(id).disabled = true;
      return;
    }
    const queue = q.queued ? `${q.queued} in the queue${q.banked && q.banked !== q.queued ? `, ${q.banked} not shown yet` : ""}` : "The queue is empty";
    const at = q.index ? `clip ${q.index} of ${q.count}` : "finishing a cleared clip";
    const list = q.playing === "bank" ? `playing the queue: ${at}`
      : q.playing === "recent" ? (q.count ? `playing the last ${q.count}: ${at}` : at)
      : q.shown || q.loop ? "no clips to play" : "nothing plays until the clips are on air";
    const speed = q.speed !== 100 ? `, ${q.speed}% speed` : "";
    $("clipq-status").textContent = `${q.shown ? "On air" : "Off air"}, ${list}${speed}\n${queue}`
      + (q.dumpOnSave ? ". The next clip saved starts a new queue" : "");
    const c = q.clip, now = $("clipq-now");
    const names = c ? c.sides.map((x) => x.tag || "?").join(" vs ") : "";
    now.textContent = c ? [names, c.combo != null && "combo", `saved ${shortTime(c.savedAt)}`].filter(Boolean).join(", ") : "";
    now.title = c ? c.file : "";
    setSum("sum-clip-queue", `${q.queued || "none"} queued${q.playing ? ` · ${q.index || "–"}/${q.count}` : ""}${speed}`);
    for (const id of ["btn-clipq-back", "btn-clipq-next"]) $(id).disabled = !q.count;
    for (const id of ["btn-clipq-slower", "btn-clipq-normal", "btn-clipq-faster"]) $(id).disabled = !q.playing;
    $("btn-clipq-slower").disabled ||= q.speed <= 25;
    $("btn-clipq-faster").disabled ||= q.speed >= 200;
    light($("btn-clipq-normal"), q.speed === 100);
    $("btn-clipq-normal").textContent = q.speed === 100 ? "1×" : `${q.speed}% → 1×`;
  });

  const clipAct = (route, body, what) => act(route, body, null, what).then((r) => { if (r.ok) { clipTv = { ...clipTv, ...r }; delete clipTv.ok; renderClipQueue(); } });
  $("btn-clipq-back").addEventListener("click", () => clipAct("/api/clips/step", { by: -1 }, "Couldn't go back"));
  $("btn-clipq-next").addEventListener("click", () => clipAct("/api/clips/step", { by: 1 }, "Couldn't go on"));
  $("btn-clipq-slower").addEventListener("click", () => clipAct("/api/clips/speed", { speed: "slower" }, "Couldn't slow it down"));
  $("btn-clipq-normal").addEventListener("click", () => clipAct("/api/clips/speed", { speed: "normal" }, "Couldn't change the speed"));
  $("btn-clipq-faster").addEventListener("click", () => clipAct("/api/clips/speed", { speed: "faster" }, "Couldn't speed it up"));

  // A clear is done at once and can be taken back for UNDO_MS, longer while the pointer or the focus is on the row.
  const UNDO_MS = 8000;
  const undoRows = {};   // list → its row
  function dropUndo(list) {
    if (undoRows[list]) undoRows[list].remove();
    delete undoRows[list];
  }
  async function clearClips(list, name) {
    const r = await act("/api/clips/clear", { list }, null, "Couldn't clear it");
    if (!r.ok || !r.cleared) return;
    dropUndo(list);
    const row = undoRows[list] = h("div", "clipq-undo", `${name} cleared (${r.cleared} clip${r.cleared === 1 ? "" : "s"})`);
    const undo = key("Undo", "mini");
    undo.setAttribute("aria-label", `Undo: put the ${name.toLowerCase()} back`);
    undo.addEventListener("click", async () => {
      const held = document.activeElement === undo;
      dropUndo(list);
      await clipAct("/api/clips/clear/undo", { list }, "Couldn't undo it");
      if (held) $(list === "queue" ? "btn-clipq-clear" : "btn-clipq-clear-recent").focus();
    });
    row.append(undo);
    $("clipq-undos").append(row);
    const expire = () => setTimeout(() => {
      if (undoRows[list] !== row) return;
      if (row.matches(":hover, :focus-within")) expire(); else dropUndo(list);
    }, UNDO_MS);
    expire();
  }
  $("btn-clipq-clear").addEventListener("click", () => clearClips("queue", "Queue"));
  $("btn-clipq-clear-recent").addEventListener("click", () => clearClips("recent", "Last 20"));
  $("clipq-loop").addEventListener("change", async () => {
    const r = await act("/api/clips/loop", { on: $("clipq-loop").checked }, null, "Couldn't change it");
    if (r.ok) clipTv = { ...clipTv, loop: r.loop };
    renderClipQueue();
  });

  // ── OBS ──────────────────────────────────────────────────────────────────────
  // The connection (shared with the clipper) and its health: what OBS is doing,
  // every check that's failing, and a level bar per audio input.

  /** -60 dB (and below) → an empty bar, 0 dB → a full one. */
  const meterPct = (db) => Math.max(0, Math.min(100, Math.round(((db + 60) / 60) * 100)));

  function obsStatusText(oh, s) {
    if (!oh.monitor && !s.enabled) return "Off. Turn on Watch to check the stream, the recording, the audio and the overlays.";
    if (!oh.connected) return oh.error || "Connecting to OBS…";
    const parts = [oh.stream.active
      ? `Streaming · ${oh.stream.kbps} kbps` + (oh.stream.dropPct ? ` · ${oh.stream.dropPct}% dropped` : "")
      : "Not streaming"];
    parts.push(oh.record.active ? (oh.record.paused ? "Recording paused" : "Recording") : "Not recording");
    if (oh.fps.now != null) parts.push(`${oh.fps.now} fps`);
    if (oh.sources) parts.push(`${oh.sources} overlay${oh.sources === 1 ? "" : "s"} in OBS`);
    if (!oh.monitor) parts.push("Watch is off, so nothing is checked");
    return parts.join(" · ");
  }

  let gameAudioKey = "";

  const renderObs = guard("obs", (oh) => {
    if (!oh) return;
    const s = (status && status.clipper && status.clipper.settings) || {};
    $("obs-monitor").checked = !!s.obsMonitor;
    $("obs-expect-rec").checked = !!s.obsExpectRecording;
    $("obs-status").textContent = obsStatusText(oh, s);

    const checking = oh.monitor && oh.connected;
    const worst = oh.issues.find((i) => i.level !== "note");
    setSum("sum-obs", !oh.monitor && !s.enabled ? "Off"
      : !oh.connected ? "Not connected"
      : worst ? worst.text
      : oh.stream.active ? `Streaming · ${oh.stream.kbps} kbps` : "Connected · not streaming");

    // A status comes every 2s with OBS on (the meters move): the checks are
    // rebuilt only when they change, and the audio rows only when the inputs
    // do — each row's level, colour and tag are set in place.
    const checks = $("obs-checks");
    const checksKey = checking ? JSON.stringify(oh.issues) : "";
    if (checks._key !== checksKey) {
      checks._key = checksKey;
      checks.replaceChildren(...(!checking ? []
        : oh.issues.length ? oh.issues.map((i) => issueRow(i, "obs-check"))
        : [h("div", "obs-check ok", "No problems found.")]));
    }

    const audio = $("obs-audio");
    const inputs = checking ? oh.inputs : [];
    const audioKey = checking ? JSON.stringify(inputs.map((i) => i.name)) : "";
    if (audio._key !== audioKey) {
      audio._key = audioKey;
      audio._rows = [];
      audio.replaceChildren(...(!checking ? [] : inputs.length ? inputs.map((i) => {
        const row = h("div", "obs-input");
        const bar = h("span", "obs-meter");
        const fill = h("i");
        const tag = h("span", "obs-input-tag");
        bar.append(fill);
        row.append(h("span", "obs-input-name fit", i.name), bar, tag);
        audio._rows.push({ row, fill, tag });
        return row;
      }) : [h("div", "empty-note", "No audio inputs in OBS's mixer.")]));
    }
    inputs.forEach((i, n) => {
      const r = audio._rows[n];
      r.row.classList.toggle("away", !i.inMix);
      r.row.classList.toggle("game", !!i.game);
      r.fill.classList.toggle("hot", i.db >= -3);
      r.fill.style.width = `${i.inMix && !i.muted ? meterPct(i.db) : 0}%`;
      const tag = i.muted ? "Muted" : i.silenced ? "Volume 0" : !i.inMix ? "Not on air" : i.game ? "Game" : "";
      if (r.tag.textContent !== tag) r.tag.textContent = tag;
    });

    // The game-audio pick: Auto (the guess by name) or any input OBS has shown.
    // Left alone while it's open, or the list would close under the pointer.
    const sel = $("obs-game-audio");
    const cur = s.obsGameAudio || "";
    const names = oh.inputs.map((i) => i.name);
    if (cur && !names.includes(cur)) names.push(cur);
    names.sort((a, b) => a.localeCompare(b));
    const guess = oh.gameAudioGuess;
    const key = JSON.stringify([names, cur, guess]);
    if (key !== gameAudioKey && document.activeElement !== sel) {
      gameAudioKey = key;
      const auto = h("option", "", guess ? `Auto: ${guess}` : "Auto: none found by name");
      auto.value = "";
      sel.replaceChildren(auto, ...names.map((n) => { const o = h("option", "", n); o.value = n; return o; }));
      sel.value = cur;
    }
  });

  $("obs-monitor").addEventListener("change", () => {
    const on = $("obs-monitor").checked;
    act("/api/clipper/settings", { obsMonitor: on }, on ? "Watching OBS" : "Not watching OBS", "Couldn't change it");
  });
  $("obs-expect-rec").addEventListener("change", () => {
    const on = $("obs-expect-rec").checked;
    act("/api/clipper/settings", { obsExpectRecording: on }, on ? "A stream without a recording is flagged" : "The recording isn't checked", "Couldn't change it");
  });
  $("btn-obs-reload").addEventListener("click", () => {
    act("/api/obs/reload-overlays", {}, "Every overlay in OBS is reloading", "Couldn't reload them");
  });
  $("btn-obs-close").addEventListener("click", () => {
    confirmIn($("obs-close-confirm"), {
      html: rich("Close OBS on the stream PC? It takes a few seconds."),
      yes: "Close OBS",
      onYes: async () => {
        const btn = $("btn-obs-close");
        btn.disabled = true;
        btn.textContent = "Closing…";
        await act("/api/obs/close", {}, "OBS closed", "OBS didn't close");
        btn.disabled = false;
        btn.textContent = "Close OBS";
      },
    });
  });
  $("obs-game-audio").addEventListener("change", () => {
    const v = $("obs-game-audio").value;
    gameAudioKey = "";
    act("/api/clipper/settings", { obsGameAudio: v }, v ? `Game audio: ${v}` : "Game audio: guessed by name", "Couldn't change it");
  });
  $("btn-obs-save").addEventListener("click", async () => {
    const r = await api("/api/clipper/settings", collectClipper("obs"));
    dirty.obs = false;
    toast(r.ok ? "OBS connection saved" : (r.error || "Save failed"), r.ok);
  });

  // ── Stream sets ─────────────────────────────────────────────────────────────
  // Every stream set the app kept (lib/replays/), its games and their files,
  // and its LuckyStats upload. Fed by the `replays` event, which the app sends
  // on every change; nothing here is typed into, so a push can redraw it all.

  let replays = null;       // the last `replays` picture
  let attachFor = null;     // { setId, index } — the game whose file picker is open
  let replayFiles = null;   // /api/replays/files, while the picker is open

  const UPLOAD_BADGE = {
    queued: ["Queued", ""], uploading: ["Uploading", "warn"], staged: ["Uploaded", "ok"],
    retry: ["Retrying", "warn"], failed: ["Failed", "err"], blocked: ["Can't upload", "err"], cancelled: ["Canceled", ""],
  };

  const shortTime = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  /** The line under a set's names: what's wrong with it, or where its upload is. */
  function uploadLine(set, upload) {
    const u = set.upload;
    if (set.problem) return { text: set.problem, err: true };
    if (!u) {
      if (!upload.enabled) return { text: set.reported ? "Reported" : "Not reported here" };
      if (set.reported) return { text: "Reported — not uploaded" };
      // Reported on start.gg instead (a TO): it uploads by itself once start.gg agrees.
      const sg = set.startgg;
      if (sg && sg.verdict === "mismatch") {
        const s = set.entrantIds.map((id) => (sg.scores && id != null ? sg.scores[id] : null));
        const said = s.every((v) => v != null) ? `${s[0]}–${s[1]}` : "a different winner";
        return { text: `start.gg was reported ${said}, the replays say ${set.score[0]}–${set.score[1]} — fix the games, or Upload anyway`, err: true };
      }
      if (sg && sg.verdict === "dq") return { text: "Reported on start.gg as a DQ — nothing to upload" };
      if (sg && sg.error) return { text: `Waiting for start.gg to show it reported (${sg.error})` };
      return { text: "Not reported here — it uploads by itself once start.gg shows it reported" };
    }
    if (u.state === "uploading") {
      const pct = u.totalBytes ? Math.round((u.sentBytes / u.totalBytes) * 100) : 0;
      return { text: `Uploading… ${pct}%` };
    }
    if (u.state === "staged") {
      const r = u.remote;
      const extra = r && r.analytics && r.analytics.state ? ` · analytics ${String(r.analytics.state).replace(/_/g, " ")}` : "";
      return { text: `Uploaded${u.revision ? ` (revision ${u.revision})` : ""} at ${shortTime(u.stagedAt)} — waits for the tournament to finish${extra}` };
    }
    if (u.state === "retry") return { text: `${u.error || "Failed"} — trying again${u.nextTryAt ? ` at ${shortTime(u.nextTryAt)}` : ""}`, err: true };
    if (u.state === "failed" || u.state === "blocked") return { text: u.error || "Failed", err: true };
    if (u.state === "cancelled") return { text: "Upload canceled" };
    return { text: "Queued for upload" };
  }

  /** One game's two sides of character icons, the winner's outlined. */
  function gameChars(g) {
    const wrap = h("span", "chars");
    [0, 1].forEach((side) => {
      if (side === 1) wrap.append(h("span", "vs", "vs"));
      const list = (g.characters && g.characters[side]) || [];
      if (!list.some(Boolean)) wrap.append(h("span", "vs", side === g.winnerSide ? "W" : "?"));
      list.forEach((c) => {
        if (!c) return;
        const img = h("img", g.winnerSide === side ? "win" : "");
        img.src = icon(c);
        img.alt = c.name || "";
        img.title = (c.name || "") + (g.winnerSide === side ? " — won" : "");
        wrap.append(img);
      });
    });
    return wrap;
  }

  /** Zelda/Sheik players in a game: [{ side, slot }]. */
  function zeldaSheik(g) {
    const out = [];
    (g.players || []).forEach((list, side) => (list || []).forEach((p, slot) => {
      if (p && (p.characterId === 18 || p.characterId === 19)) out.push({ side, slot });
    }));
    return out;
  }

  const replayGame = (setId, index, body, okMsg) =>
    act("/api/replays/game", { setId, index, ...body }, okMsg, "Couldn't change the game");

  async function openAttach(setId, index) {
    attachFor = { setId, index };
    replayFiles = null;
    renderReplays();
    const r = await api(`/api/replays/files?setId=${encodeURIComponent(setId)}`);
    replayFiles = r.ok ? r.files : [];
    renderReplays();
  }

  function closeAttach() {
    attachFor = null;
    replayFiles = null;
    renderReplays();
  }

  function attachPicker(set) {
    const box = h("div", "replay-files");
    if (!replayFiles) {
      box.append(h("div", "empty-note", "Reading the Slippi folder…"));
    } else if (!replayFiles.length) {
      box.append(h("div", "empty-note", "No replays in the Slippi folder."));
    } else {
      replayFiles.forEach((f) => {
        const row = h("div", "clip-row" + (f.usedBy ? " used" : ""));
        row.append(h("span", "what fit", [f.on, f.name].filter(Boolean).join(" · ") + (f.usedBy ? ` — in ${f.usedBy}` : "")), h("span", "when", shortTime(f.mtimeMs)));
        row.title = f.usedBy ? "Already in another game" : "Use this replay for the game";
        row.addEventListener("click", async () => {
          const r = await replayGame(set.setId, attachFor.index, { op: "attach", file: f.name, wii: f.wii }, "Replay attached");
          if (r.ok) closeAttach();
        });
        box.append(row);
      });
    }
    const cancel = key("Cancel", "ghost mini");
    cancel.addEventListener("click", closeAttach);
    box.append(cancel);
    return box;
  }

  /** One game's correction keys — only for a set that's off the scoreboard. */
  function gameTools(set, g, i) {
    const tools = h("span", "tools");
    const flip = key("Winner", "ghost mini ico ico-sides");
    flip.title = "The other side won this game";
    flip.addEventListener("click", () => replayGame(set.setId, i, { op: "winner" }, "Winner changed"));
    tools.append(flip);
    if ((g.characters || []).some((list) => (list || []).some(Boolean))) {
      const ports = key("Ports", "ghost mini ico ico-ports");
      ports.title = "The characters are on the wrong names — swap which player played which (the winner stays: press Winner if the point went the wrong way too)";
      ports.addEventListener("click", () => replayGame(set.setId, i, { op: "ports" }, "Ports swapped"));
      tools.append(ports);
    }
    zeldaSheik(g).forEach(({ side, slot }) => {
      const zs = key("Zelda/Sheik", "ghost mini ico ico-sides");
      zs.title = "Slippi records the character a game started on — swap it";
      zs.addEventListener("click", () => replayGame(set.setId, i, { op: "zelda-sheik", side, slot }, "Character swapped"));
      tools.append(zs);
    });
    if (!g.file) {
      const at = key("Attach…", "ghost mini");
      at.title = "Pick this game's replay from the Slippi folder";
      at.addEventListener("click", () => openAttach(set.setId, i));
      tools.append(at);
    }
    const rm = iconKey("off", "Take this game out of the set (a handwarmer that counted)", "ghost mini");
    rm.addEventListener("click", () => replayGame(set.setId, i, { op: "remove" }, "Game removed"));
    tools.append(rm);
    return tools;
  }

  function replayCard(set, upload) {
    const card = h("div", "card replay-set" + (set.onScoreboard ? " live" : ""));
    const head = h("div", "card-head");
    const [badgeText, badgeCls] = set.problem ? ["Incomplete", "warn"]
      : set.upload ? (UPLOAD_BADGE[set.upload.state] || [set.upload.state, ""]) : [set.reported ? "Reported" : "Kept", ""];
    head.append(h("span", "label fit", [set.round, set.tournament].filter(Boolean).join(" · ") || `Set ${set.setId}`),
      h("span", "fold-sum", `${set.sides[0].name || "?"} ${set.score[0]}–${set.score[1]} ${set.sides[1].name || "?"}`),
      h("span", "badge " + badgeCls, badgeText));
    card.append(head);

    const who = h("div", "replay-who fit");
    who.append(h("b", "", set.sides[0].name || "?"), document.createTextNode(` ${set.score[0]}–${set.score[1]} `), h("b", "", set.sides[1].name || "?"));
    if (set.onScoreboard) who.append(document.createTextNode(" · on the scoreboard"));
    card.append(who);

    const line = uploadLine(set, upload);
    card.append(h("div", "replay-state" + (line.err ? " err" : ""), line.text));
    if (set.archive && set.archive.dir) card.append(h("div", "replay-state", `Archived: ${set.archive.dir}`));
    else if (set.archive && set.archive.error) card.append(h("div", "replay-state err", set.archive.error));

    const games = h("div", "replay-games");
    set.games.forEach((g, i) => {
      const row = h("div", "replay-game");
      row.append(h("span", "num", `G${i + 1}`), gameChars(g),
        h("span", "file fit" + (g.file ? "" : " missing"), g.file || (g.manual ? "scored by hand — no replay" : "no replay")));
      if (!set.onScoreboard) row.append(gameTools(set, g, i));
      games.append(row);
      if (attachFor && attachFor.setId === set.setId && attachFor.index === i) games.append(attachPicker(set));
    });
    card.append(games);

    const keys = h("div", "key-row");
    const u = set.upload;
    if (upload.enabled && !set.problem && !(u && (u.state === "uploading" || u.state === "queued"))) {
      const up = key(u && u.state === "staged" ? "Re-upload" : "Upload", u ? "" : "go");
      up.title = u && u.state === "staged" ? "Send it again — only a changed set becomes a new revision" : "Upload this set's replays to LuckyStats";
      up.addEventListener("click", () => act("/api/replays/upload", { setId: set.setId }, "Upload queued", "Couldn't queue it"));
      keys.append(up);
    }
    if (u && ["staged", "uploading", "retry", "queued", "failed"].includes(u.state)) {
      const cancel = key("Cancel upload", "ghost mini");
      cancel.title = "Withdraw this set from LuckyStats (before the tournament is finished)";
      cancel.addEventListener("click", () => act("/api/replays/cancel", { setId: set.setId }, "Upload canceled", "Couldn't cancel it"));
      keys.append(cancel);
    }
    if (u && u.state === "staged") {
      const ref = iconKey("again", "Ask LuckyStats how this set's import is going", "ghost mini");
      ref.addEventListener("click", () => act("/api/replays/refresh", { setId: set.setId }, null, "Couldn't read it"));
      keys.append(ref);
    }
    card.append(keys);
    if (hands && hands.undo.includes(set.setId)) {
      const slot = h("div");
      const b = wrongKey(() => takeBack(set.setId, vs(set.sides.map((s) => s.name)), slot));
      b.title = "The app named this set wrong: take the result back (asks first)";
      keys.append(b);
      card.append(slot);
    }
    if (!set.onScoreboard) {
      const slot = h("div");
      const forget = key("Forget", "ghost mini");
      forget.title = "Take this set off the list (its files stay where they are)";
      forget.addEventListener("click", () => confirmIn(slot, {
        html: rich("Forget ", { b: `${set.sides[0].name} vs ${set.sides[1].name}` }, "? It won't upload, and its replays stay in the Slippi folder."),
        yes: "Forget it",
        onYes: () => act("/api/replays/forget", { setId: set.setId }, "Set forgotten", "Couldn't forget it"),
      }));
      keys.append(forget);
      card.append(slot);
    }
    foldable(card, `replay.${set.setId}`);
    return card;
  }

  const replaysFind = finder($("replays-find"), { noun: "set", draw: () => renderReplays() });
  const renderReplays = guard("replays", () => {
    const r = replays;
    if (!r) return;
    const up = r.upload || {};
    const conn = up.connection;
    const badge = $("replays-badge");
    if (!up.enabled) {
      badge.textContent = "Off";
      badge.className = "badge";
      $("replays-status").textContent = "Not logged in to LuckyStats, so stream sets aren't sent there."
        + (r.archive ? ` Sets are still copied to ${r.archive}.` : "");
    } else if (conn && !conn.ok) {
      badge.textContent = "Key refused";
      badge.className = "badge err";
      $("replays-status").textContent = conn.error || "LuckyStats refused the key";
    } else {
      badge.textContent = conn ? "Connected" : "Checking";
      badge.className = "badge " + (conn ? "ok" : "");
      $("replays-status").textContent = "Reported stream sets upload by themselves." + (r.archive ? ` Copies go to ${r.archive}.` : "");
    }
    const c = r.collection;
    $("replays-collection").textContent = c
      ? `This tournament on LuckyStats: ${c.status || "collecting"}`
        + (c.totalUploadedSets != null ? ` · ${c.totalUploadedSets} set(s) from every uploader` : "")
        + (c.inFlightUploads ? ` · ${c.inFlightUploads} in flight` : "")
      : "";
    $("btn-replays-login").classList.toggle("gone", up.enabled && !(conn && !conn.ok));
    $("btn-replays-check").disabled = !up.enabled;
    $("btn-replays-status").disabled = !up.enabled || !c;
    $("btn-replays-finish").disabled = !up.enabled || !c;
    $("btn-replays-reopen").disabled = !up.enabled || !c;

    const count = (states) => r.sets.filter((s) => s.upload && states.includes(s.upload.state)).length;
    const parts = [`${r.sets.length} set${r.sets.length === 1 ? "" : "s"}`];
    const staged = count(["staged"]);
    const moving = count(["queued", "uploading", "retry"]);
    const broken = count(["failed", "blocked"]) + r.sets.filter((s) => s.problem).length;
    if (staged) parts.push(`${staged} uploaded`);
    if (moving) parts.push(`${moving} uploading`);
    if (broken) parts.push(`${broken} need a look`);
    setSum("sum-replays", parts.join(" · "));

    const list = $("replays-list");
    if (!r.sets.length) {
      list.replaceChildren(h("div", "empty-note", r.cleared
        ? `Tournament finished — its ${r.cleared} set${r.cleared === 1 ? " is" : "s are"} off the list. A late set still lands here.`
        : "No stream sets for this tournament yet. A start.gg set lands here when it's reported, or when the next set is loaded."));
      return;
    }
    const { rows, foot } = replaysFind.sift(r.sets, (s) => [s.sides[0].name, s.sides[1].name, s.round, s.tournament].filter(Boolean).join(" "),
      { keep: (s) => !!attachFor && attachFor.setId === s.setId });
    list.replaceChildren(...rows.map((set) => replayCard(set, up)), ...foot);
  });

  $("btn-replays-check").addEventListener("click", () => act("/api/replays/connection", {}, "LuckyStats accepted the key", "Key check failed"));
  $("btn-replays-status").addEventListener("click", () => act("/api/replays/collection", { action: "status" }, null, "Couldn't read the status"));
  $("btn-replays-reopen").addEventListener("click", () =>
    act("/api/replays/collection", { action: "reopen" }, "Reopened — late sets are welcome again", "Couldn't reopen"));
  $("btn-replays-finish").addEventListener("click", () => {
    const pending = replays ? replays.sets.filter((s) => s.upload && ["queued", "uploading", "retry"].includes(s.upload.state)).length : 0;
    confirmIn($("replays-confirm"), {
      html: rich("Finish the tournament on LuckyStats? It imports the latest upload of ",
        { b: "every set from every uploader" }, ", and this tournament's sets leave the list here. Reopen takes late sets afterwards.",
        pending ? ` ${pending} set(s) here are still uploading — LuckyStats will refuse until they're done.` : ""),
      yes: "Finish it",
      onYes: () => act("/api/replays/collection", { action: "complete" }, "Tournament finished — LuckyStats is importing", "Couldn't finish it"),
    });
  });

  // ── Settings ───────────────────────────────────────────────────────────────

  let setup = null; // /api/setup
  let chords = {};  // action → chord, while the hotkeys are global

  async function fetchSetup() {
    const r = await api("/api/setup");
    if (!r.ok) {
      $("setup-overlays").replaceChildren(h("div", "empty-note", `Couldn't read the setup: ${r.error}`));
      return;
    }
    setup = r;
    renderSetup();
  }

  /** A url to paste somewhere else, with a Copy key. */
  function copyRow(name, url, meta, note) {
    const row = h("div", "url-row");
    const head = h("div", "u-head");
    head.append(h("span", "u-name", name));
    if (meta) head.append(h("span", "u-meta", meta));
    const line = h("div", "u-line");
    const input = h("input", "u-url fit");
    input.type = "text";
    input.readOnly = true;
    input.value = url;
    input.setAttribute("aria-label", name);
    const btn = key("Copy", "mini");
    btn.setAttribute("aria-label", `Copy ${name}`);
    btn.addEventListener("click", () => copy(input));
    line.append(input, btn);
    row.append(head, line);
    if (note) row.append(h("div", "u-note", note));
    return row;
  }

  /** The clipboard API needs a secure origin, which a phone on the LAN isn't. */
  function copy(input) {
    const fallback = () => {
      input.focus();
      input.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch (_) { /* unsupported */ }
      toast(ok ? "Copied" : "Selected — press Ctrl+C", true);
    };
    const clip = typeof navigator !== "undefined" && navigator.clipboard;
    if (clip && window.isSecureContext) clip.writeText(input.value).then(() => toast("Copied", true), fallback);
    else fallback();
  }

  function keycaps(chord) {
    const caps = h("span", "keycaps");
    chord.split("+").forEach((k) => caps.append(h("kbd", "", k)));
    return caps;
  }

  const HOTKEY_HINTS = {
    global: "Work from any window — and still reach it, so Dolphin and OBS see the keys too. A held key fires once. Change them with HOTKEYS in config.local.js.",
    terminal: "The global listener (uiohook-napi) didn't load: these keys only work typed into the app's own console window.",
    none: "The global listener (uiohook-napi) didn't load and the app has no console: use the scoreboard's keys.",
  };

  /** "hundred-acres" → "Hundred Acres": a pack is named by its folder. */
  const packName = (pack) => pack.split(/[-_]+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

  // The packs, then Bair Necessities: a series of its own (lib/series.js), not a pack.
  const BAIR = { id: "bair", name: "Bair Necessities" };
  function renderThemes() {
    const sel = $("theme-pack");
    const packs = setup.themes || [];
    // A theme.css pointing at a pack that isn't there still shows what it says.
    const list = setup.theme && !packs.includes(setup.theme) ? [setup.theme, ...packs] : packs;
    const want = [...list, BAIR.id].join("|");
    if (sel.dataset.ids !== want) {
      sel.replaceChildren(...list.map((p) => {
        const o = h("option", "", packName(p));
        o.value = p;
        return o;
      }), Object.assign(h("option", "", BAIR.name), { value: BAIR.id }));
      sel.dataset.ids = want;
    }
    sel.value = series === "bair" ? BAIR.id : setup.theme || "";
    sel.disabled = false;
    setSum("sum-theme", series === "bair" ? BAIR.name : setup.theme ? packName(setup.theme) : "—");
  }

  $("theme-pack").addEventListener("change", async () => {
    const sel = $("theme-pack");
    const pack = sel.value;
    const wasPack = setup.theme;
    sel.disabled = true;
    const r = await api("/api/theme", { pack });
    if (r.ok) {
      setup.theme = r.pack;
      setSeries(r.series);
      toast(r.series === "bair" ? "Bair Necessities on: its keys and hotkeys are live"
        : r.pack !== wasPack ? `Theme: ${packName(r.pack)} — the overlays are reloading` : "Hundred Acres on: Bair's keys and hotkeys are off", true);
      if (r.warning) toast(r.warning, false);
    } else {
      toast(`Theme switch failed: ${r.error}`, false);
    }
    renderThemes();
  });

  // The stats popup's art packs: one click downloads every one that's missing
  // or behind the release; the card polls while it runs.
  let art = null; // /api/art-packs
  let artPoll = null;
  const mb = (n) => `${Math.round(n / 1e6)} MB`;

  async function fetchArt() {
    clearTimeout(artPoll);
    const wasRunning = !!(art && art.job && art.job.running);
    const r = await api("/api/art-packs");
    if (!r.ok) {
      // Mid-download, one missed answer (the app restarting, a phone's Wi-Fi) mustn't freeze the bar: ask again.
      if (wasRunning) { artPoll = setTimeout(fetchArt, 3000); return; }
      $("art-packs").replaceChildren(h("div", "empty-note", `Couldn't read the art packs: ${r.error}`));
      return;
    }
    art = r;
    renderArt();
    const job = r.job;
    if (job && job.running) artPoll = setTimeout(fetchArt, 1000);
    else if (wasRunning && job) {
      const failed = job.failed || [];
      toast(failed.length ? `Art packs: ${failed.map((f) => `${f.id} failed (${f.error})`).join("; ")}` : `Art packs: ${job.done.length} downloaded`, !failed.length);
      fetchStatsCatalog();
    }
  }

  const renderArt = guard("art", () => {
    if (!art) return;
    const job = art.job && art.job.running ? art.job : null;
    const packs = art.packs || [];
    $("art-packs").replaceChildren(...packs.map((p) => {
      let state;
      if (job && job.pack === p.id) state = job.step === "unpacking" ? "Unpacking…" : "Downloading…";
      else if (job && job.ids.includes(p.id) && !job.done.includes(p.id)) state = "Waiting";
      else if (p.current) state = "Up to date";
      else if (p.installed) state = p.latest ? `Update: ${p.latest}` : "Installed";
      else state = "Not downloaded";
      const row = h("div", "url-row art-row");
      const head = h("div", "u-head");
      head.append(h("span", "u-name", p.name), h("span", "u-meta", [p.size ? mb(p.size) : "", state].filter(Boolean).join(" · ")));
      row.append(head);
      const note = [p.kind === "stages" ? "Stage pictures for every game's stage" : p.description, p.credits].filter(Boolean).join(" — ");
      if (note) row.append(h("div", "u-note", note));
      row.classList.toggle("have", !!p.installed);
      return row;
    }));
    const missing = packs.filter((p) => !p.current && p.latest).length;
    const have = packs.filter((p) => p.installed).length;
    const btn = $("btn-art-download");
    btn.disabled = !!job || (!missing && !art.manifestError && packs.every((p) => p.latest));
    btn.textContent = job ? `Downloading ${Math.floor((100 * job.received) / Math.max(1, job.total))}%` : have && missing ? `Update ${missing}` : missing ? "Download all" : "All downloaded";
    btn.classList.toggle("done", !job && btn.disabled);
    $("art-progress").classList.toggle("gone", !job);
    $("art-bar").style.width = job ? `${Math.min(100, (100 * job.received) / Math.max(1, job.total))}%` : "0";
    const total = packs.reduce((t, p) => t + (p.current ? 0 : p.size || 0), 0);
    setSum("sum-art", job ? `Downloading ${mb(job.received)} of ${mb(job.total)}`
      : `${have} of ${packs.length} installed` + (missing && total ? ` · ${mb(total)} to download` : "")
        + (art.manifestError ? " · GitHub unreachable" : ""));
  });

  $("btn-art-download").addEventListener("click", async () => {
    const btn = $("btn-art-download");
    btn.disabled = true;
    const r = await api("/api/art-packs/download", {});
    if (!r.ok) {
      toast(`Art packs: ${r.error}`, false);
      btn.disabled = false;
      return;
    }
    if (r.upToDate) toast("Art packs are up to date", true);
    art = r;
    renderArt();
    if (r.job && r.job.running) artPoll = setTimeout(fetchArt, 1000);
  });

  const renderSetup = guard("setup", () => {
    if (!setup) return;
    renderThemes();
    $("setup-overlays").replaceChildren(...(setup.overlays || []).map((o) =>
      copyRow(o.name, (setup.base || "") + o.path, o.size, o.note)));
    const n = (setup.overlays || []).length;
    setSum("sum-sources", `${n} page${n === 1 ? "" : "s"} · ${setup.base || ""}/o/…`);

    const hk = setup.hotkeys || {};
    const mode = hk.mode || "none";
    $("hotkeys-mode").textContent = mode === "global" ? "Global" : mode === "terminal" ? "Console only" : "Off";
    $("hotkeys-mode").className = "badge " + (mode === "global" ? "ok" : "warn");
    const bindings = hk.bindings || [];
    setSum("sum-hotkeys", `${bindings.length} bound` + ((hk.errors || []).length ? ` · ${hk.errors.length} not` : ""));
    $("setup-hotkeys").replaceChildren(...(bindings.length ? bindings.map((b) => {
      const row = h("div", "hk-row");
      row.append(h("span", "hk-label", b.label), keycaps(b.chord));
      return row;
    }) : [h("div", "empty-note", "No hotkeys bound.")]));
    $("hotkeys-hint").replaceChildren(document.createTextNode(HOTKEY_HINTS[mode] || ""),
      ...(hk.errors || []).map((e) => h("div", "hk-err", e)));
    chords = {};
    if (mode === "global") for (const b of bindings) chords[b.action] = b.chord;
    applyKeyHints();

    const lan = setup.lan || [];
    setSum("sum-lan", lan.length ? lan[0].url : "No network address");
    $("setup-lan").replaceChildren(...(lan.length
      ? lan.map((a) => copyRow(a.name + (a.tailscale ? " · Tailscale" : ""), a.url))
      : [h("div", "empty-note", "No network address — this machine isn't on a network.")]));

    const fact = (k, v, fix) => {
      const row = h("div", "fact");
      row.append(h("span", "k", k), h("span", "v fit", v));
      if (fix) row.append(openKey(fix, "accounts"));
      return row;
    };
    const gg = setup.startgg || {};
    const pl = setup.players || {};
    setSum("sum-machine", `${pl.count == null ? "?" : pl.count} player${pl.count === 1 ? "" : "s"} · ${gg.token ? "start.gg token set" : "no start.gg token"}`);
    $("setup-files").replaceChildren(
      fact("Players", `${pl.file || "?"} · ${pl.count == null ? "?" : pl.count} players`),
      fact("Slippi", setup.slippiFolder || "No folder set", !setup.slippiFolder && "Set the folder"),
      fact("start.gg", (gg.token ? "Token set — Start and Report work" : "No token — reads only")
        + (gg.shortLink ? ` · start.gg/${gg.shortLink}` : ""), !gg.token && "Add a token"),
    );
  });

  // ── Wii network ─────────────────────────────────────────────────────
  //
  // Which setup the Wii is on today and the address to give its slot there
  // (lib/console/wii-network.js). The app only listens for the Wii, so this
  // card never gets in the Slippi Launcher's way.

  let wiiNet = null; // the `wii-network` event / GET /api/wii-network
  const WII_MODES = { direct: "Direct cable", switch: "Through a switch" };
  const WII_LEVELS = { error: "error", warn: "warn", ok: "ok", info: "note" };

  async function fetchWiiNet() {
    const r = await api("/api/wii-network");
    if (r.ok) { wiiNet = r; renderWiiNet(); }
  }

  async function wiiAct(path, body) {
    const r = await act(path, body, null, "Wii network");
    if (r.ok) { wiiNet = r; renderWiiNet(); }
  }

  const renderWiiNet = guard("wii-net", () => {
    if (!wiiNet) return;
    const v = wiiNet;
    const fact = (k, val) => {
      const row = h("div", "fact");
      row.append(h("span", "k", k), h("span", "v fit", val));
      return row;
    };
    $("wii-mode").querySelectorAll(".key").forEach((b) => light(b, b.dataset.value === v.mode));

    const choices = v.choices || [];
    $("wii-adapter-field").classList.toggle("gone", choices.length < 2);
    const sel = $("wii-adapter");
    if (document.activeElement !== sel) {
      sel.replaceChildren(...choices.map((name) => {
        const o = h("option", null, name);
        o.value = name;
        return o;
      }));
      if (v.network) sel.value = v.network.name;
    }

    const n = v.network;
    $("wii-pc").replaceChildren(...(n
      ? [fact("This PC", `${n.name} · ${n.address}` + (n.gateway ? ` · router ${n.gateway}` : "")),
        fact("In use", `${n.devices} other device${n.devices === 1 ? "" : "s"} answered the scan`)]
      : v.scannedAt == null ? [h("div", "empty-note", v.scanning ? "Scanning this PC's network…" : "Not scanned yet.")] : []));

    const s = v.settings;
    const slot = $("wii-slot");
    slot.replaceChildren(...(s ? [
      h("div", "wii-slot-head", `Set the Wii's ${v.mode === "direct" ? "direct cable" : "switch"} slot to`),
      ...[["IP Address", s.address], ["Subnet Mask", s.mask], ["Gateway", s.gateway], ["Primary DNS", s.dns1], ["Secondary DNS", s.dns2]]
        .filter(([, val]) => val)
        .map(([k, val]) => {
          const row = h("div", "wii-slot-row");
          row.append(h("span", "k", k), h("span", "v", val));
          return row;
        }),
    ] : []));
    slot.classList.toggle("gone", !s);

    $("wii-notes").replaceChildren(...(v.notes || []).map((note) => {
      const row = h("div", "obs-check " + (WII_LEVELS[note.level] || "note"));
      row.append(h("span", "issue-text", note.text));
      return row;
    }));

    const time = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    $("wii-heard").replaceChildren(
      ...(v.wiis || []).slice(0, 4).map((w) => fact(w.nick || "Wii",
        `${w.ip} · ${w.heard ? "announcing, nothing connected" : `quiet since ${time(w.seenAt)}: connected, or off`}`)),
      ...((v.launcher || []).length ? [fact("Launcher", v.launcher.map((c) => c.ip).join(", "))] : []),
    );

    $("btn-wii-scan").disabled = !!v.scanning;
    $("btn-wii-scan").textContent = v.scanning ? "Scanning…" : "Scan";
    $("btn-wii-another").disabled = !!v.scanning || !s;

    const fix = (v.notes || []).filter((x) => x.level === "error" || x.level === "warn").length;
    setSum("sum-wii", `${WII_MODES[v.mode] || v.mode} · ${s ? `Wii ${s.address}` : "no address"}` + (fix ? ` · ${fix} to fix` : ""));
  });

  $("wii-mode").addEventListener("click", (e) => {
    const b = e.target.closest(".key[data-value]");
    if (b && !(wiiNet && wiiNet.mode === b.dataset.value)) wiiAct("/api/wii-network/mode", { mode: b.dataset.value });
  });
  $("wii-adapter").addEventListener("change", (e) => wiiAct("/api/wii-network/adapter", { name: e.target.value }));
  $("btn-wii-scan").addEventListener("click", () => {
    $("btn-wii-scan").disabled = true;
    $("btn-wii-scan").textContent = "Scanning…";
    wiiAct("/api/wii-network/scan", {});
  });
  $("btn-wii-another").addEventListener("click", () => wiiAct("/api/wii-network/another", {}));

  // ── Wiis ────────────────────────────────────────────────────────────
  //
  // The app's own link to the Wiis (lib/console/wii-link.js): off, or each
  // Wii's connection and the setup its games go to.

  let wiiLink = null; // the `wii-link` event / GET /api/wii-link
  const WII_STATES = { connected: "Connected", connecting: "Connecting…", waiting: "Trying again", off: "Not connected" };

  async function fetchWiiLink() {
    const r = await api("/api/wii-link");
    if (r.ok) { wiiLink = r; renderWiiLink(); }
  }

  /** With the link on, the Wii that is this setup, or undefined. */
  const linkOf = (w) => (wiiLink?.wiis || []).find((l) => l.setup === w.id);
  /** With the link on, why a setup's games aren't coming in, or null. */
  function unlinked(w) {
    if (!wiiLink?.enabled) return null;
    const l = linkOf(w);
    if (!l) return `No Wii called ${w.nick || "that"} in Settings, Wii, Wiis`;
    return l.state === "connected" ? null : l.reason || (l.state === "off" ? "Let go: press Connect in Settings, Wii, Wiis" : WII_STATES[l.state]);
  }

  async function linkAct(path, body, said = null) {
    const r = await act(path, body, said, "Wiis");
    if (r.ok) { wiiLink = r; renderWiiLink(); }
    return r;
  }

  const renderWiiLink = guard("wii-link", () => {
    if (!wiiLink) return;
    const v = wiiLink;
    const on = !!v.enabled;
    $("wii-link-on").checked = on;
    $("wii-link-status").textContent = on
      ? "The app connects to the Wiis. The Slippi Launcher isn't needed: keep it closed, or it takes them."
      : "Off: the Slippi Launcher connects to the Wiis.";

    const key = (label, path, body, opts = {}) => {
      const b = h("button", "key mini" + (opts.ghost ? " ghost" : ""), label);
      b.type = "button";
      if (opts.title) b.title = opts.title;
      b.disabled = !!opts.disabled;
      b.addEventListener("click", opts.press || (() => linkAct(path, body, opts.said)));
      return b;
    };
    const row = (name, line, level, keys, setup = null) => {
      const r = h("div", "wii-row" + (level ? " " + level : ""));
      const text = h("div", "wii-row-text");
      const head = h("span", "wii-name fit", name);
      if (setup) head.append(" ", h("span", "chip", setup));
      text.append(head, h("span", "wii-line", line));
      const k = h("div", "wii-row-keys");
      k.append(...keys);
      r.append(text, k);
      return r;
    };
    const ago = (ms) => { const s = Math.round((Date.now() - ms) / 1000); return s < 90 ? `${s}s` : `${Math.round(s / 60)} min`; };

    const rows = (v.wiis || []).map((w) => {
      const live = w.state !== "off";
      const bits = [`${w.ip}${w.port !== 51441 ? `:${w.port}` : ""}`, WII_STATES[w.state] || w.state];
      if (w.reason) bits.push(w.reason);
      if (w.state === "connected" && w.version) bits.push(`Nintendont ${w.version}`);
      if (w.game) bits.push(`in a game, ${ago(w.game.since)}`);
      if (w.relay) bits.push(w.relay.error || `relay :${w.relay.port}${w.relay.clients ? ` (${w.relay.clients} reading)` : ""}`);
      const level = w.state === "connected" ? "ok" : w.state === "waiting" ? "warn" : "";
      if (on && !w.setup) bits.push("saving replays only");
      const name = w.nick || w.ip;
      const setup = w.setup && (((wiis && wiis.setups) || []).find((s) => s.id === w.setup)?.name || w.setup);
      const room = !!wiis && !wiis.blocked && wiis.room > 0;
      return row(name, bits.join(" · "), level, [
        ...(on && !w.setup && w.state === "connected" ? [
          key("Use for Main", "/api/wii-link/main", { key: w.key }, { said: `${name} is Main from its next game`, title: "Main's scoreboard follows this Wii, from its next game" }),
          ...(room ? [key("Add as a side", null, null, { title: "Give this Wii a tab, a scoreboard and hands-off of its own",
            press: () => sideAct("/api/setups/add", { folder: w.folder }, `${name} added. It has a tab at the top now`, `Couldn't add ${name}`) })] : []),
        ] : []),
        live
          ? key("Disconnect", "/api/wii-link/disconnect", { key: w.key }, { ghost: true, disabled: !on, title: "Let this Wii go, and leave it until Connect" })
          : key("Connect", "/api/wii-link/connect", { key: w.key }, { disabled: !on }),
        key("Forget", "/api/wii-link/forget", { key: w.key }, { ghost: true, title: "Disconnect and forget this Wii. Its replays stay." }),
      ], setup);
    });
    const fresh = (v.fresh || []).map((w) => row(w.nick || "Wii", `${w.ip} · announcing, nothing connected`, "", [
      key("Connect", "/api/wii-link/connect", { mac: w.mac }, { disabled: !on }),
    ]));
    $("wii-list").replaceChildren(...rows, ...fresh,
      ...(rows.length + fresh.length ? [] : [h("div", "empty-note", "No Wiis yet. A Wii running Slippi Nintendont on this network shows here when it's heard.")]));

    $("wii-link-notes").replaceChildren(...(v.notes || []).map((note) => {
      const r = h("div", "obs-check " + (WII_LEVELS[note.level] || "note"));
      r.append(h("span", "issue-text", note.text));
      return r;
    }));
    $("btn-wii-add").disabled = !on;
    $("wii-relay").checked = !!v.relay?.on;
    $("wii-relay-lan").checked = !!v.relay?.lan;
    $("wii-relay-lan").disabled = !v.relay?.on;

    const linked = (v.wiis || []).filter((w) => w.state === "connected").length;
    setSum("sum-wiis", on ? `${linked} of ${(v.wiis || []).length} connected` : "Off");
  });

  $("wii-link-on").addEventListener("change", (e) => linkAct("/api/wii-link/enabled", { on: e.target.checked }));
  $("wii-relay").addEventListener("change", (e) => linkAct("/api/wii-link/relay", { on: e.target.checked }));
  $("wii-relay-lan").addEventListener("change", (e) => linkAct("/api/wii-link/relay", { lan: e.target.checked }));
  const addWii = async () => {
    const [ip, port] = $("wii-add-ip").value.trim().split(":");
    if (!ip) return;
    const r = await linkAct("/api/wii-link/connect", { ip, port: port || undefined });
    if (r.ok) $("wii-add-ip").value = "";
  };
  $("btn-wii-add").addEventListener("click", addWii);
  $("wii-add-ip").addEventListener("keydown", (e) => { if (e.key === "Enter") addWii(); });

  // The header's Wii light, only with the link on: green with every setup's Wii
  // connected; red when one on stream isn't, amber when another isn't.
  const renderWiiLed = guard("wii-led", () => {
    const el = $("led-wii");
    if (!wiiLink?.enabled) { el.className = "led off"; return; }
    const lines = [];
    let light = "up";
    for (const w of (wiis && wiis.setups) || []) {
      const why = unlinked(w);
      lines.push(`${w.name}: ${why || "Connected"}`);
      if (why && light !== "down") light = onStream().includes(w.id) ? "down" : "warn";
    }
    el.className = "led " + light;
    el.title = lines.join("\n");
  });

  // ── Accounts and folders ──────────────────────────────────────────────
  //
  // The keys and folders saved from here (lib/settings.js). A key goes one
  // way: typed, saved, and from then on only "set, ends in …". A row's input
  // is built once and never rewritten under the operator's fingers; pushes
  // only touch its status line.

  const SETTING_ROWS = [
    { key: "STARTGG_TOKEN", name: "start.gg token", kind: "secret",
      note: "start.gg → Developer settings → Personal access tokens. Start, Report, the bracket's keys and the stats need one. Without it, a LuckyStats login lists your tournaments." },
    { key: "SLP_FOLDER", name: "Slippi replays", kind: "folder", launcher: true,
      note: "Where Slippi writes the stream console's games (its mirror folder). A change is followed at once; a game in progress finishes where it started." },
    { key: "REPLAY_ARCHIVE_FOLDER", name: "Replay archive", kind: "folder",
      note: "Each stream set's replays and context.json are copied here, one folder per set. Clear it for no copy." },
    { key: "BAIR_VIDEO_FOLDER", name: "Bair video folder", kind: "folder",
      note: "The break videos listed for Bair's Starting Soon TV. They stay where they are." },
    { key: "LUCKYSTATS_KEY", name: "LuckyStats ratings key", kind: "secret",
      note: "The side panel's Lucky Rank, Elo and win chance (luckystats.gg → Account → API)." },
    { key: "LUCKYSTATS_UPLOAD_KEY", name: "LuckyStats upload key", kind: "secret", pattern: /^l7u_[0-9a-f]{64}$/,
      note: "Uploads stream sets when you're not logged in (Account → App uploads; starts l7u_)." },
  ];
  let settingsState = null; // the `settings` event / GET /api/settings
  const settingRows = {};   // key → { input, meta, clear, chips }

  function buildSettingRows() {
    $("settings-fields").replaceChildren(...SETTING_ROWS.map((spec) => {
      const row = h("div", "url-row setting-row");
      const head = h("div", "u-head");
      const meta = h("span", "u-meta", "");
      head.append(h("span", "u-name", spec.name), meta);
      const input = h("input", "u-url");
      input.setAttribute("aria-label", spec.name);
      input.type = spec.kind === "secret" ? "password" : "text";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.placeholder = spec.kind === "secret" ? "Paste to replace" : "C:\\…";
      const save = key("Save", "mini go");
      const clear = key("Clear", "mini ghost");
      clear.title = "Forget the value saved here: config.local.js's applies again";
      const line = h("div", "u-line");
      line.append(input, save, clear);
      row.append(head, line);
      const chips = h("div", "chips gone");
      if (spec.launcher) {
        const find = key("Find in Slippi Launcher", "mini ghost");
        find.title = "Read Slippi Launcher's own settings for its replay folders";
        find.addEventListener("click", () => launcherFolders(spec, find));
        const tools = h("div", "chips");
        tools.append(find);
        row.append(tools);
      }
      row.append(chips, h("div", "u-note", spec.note));

      const commit = async () => {
        const value = input.value.trim();
        if (!value) return toast(`${spec.name}: type a value, or press Clear`, false);
        if (spec.pattern && !spec.pattern.test(value)) return toast(`${spec.name}: that doesn't look like one — check you copied all of it`, false);
        save.disabled = true;
        const r = await act("/api/settings", { values: { [spec.key]: value } }, `${spec.name} saved`, `Couldn't save ${spec.name}`);
        save.disabled = false;
        if (!r.ok) return;
        delete input.dataset.dirty;
        if (spec.kind === "secret") input.value = "";
        settingsState = r;
        renderSettings();
      };
      save.addEventListener("click", commit);
      input.addEventListener("input", () => { input.dataset.dirty = "1"; });
      input.addEventListener("keydown", (e) => {
        if (e.defaultPrevented) return;
        if (e.key === "Enter") { e.preventDefault(); commit(); }
        if (e.key === "Escape") { delete input.dataset.dirty; input.value = ""; renderSettings(); input.blur(); }
      });
      clear.addEventListener("click", async () => {
        const r = await act("/api/settings", { values: { [spec.key]: null } }, `${spec.name}: back to config.local.js's`, `Couldn't clear ${spec.name}`);
        if (!r.ok) return;
        delete input.dataset.dirty;
        input.value = "";
        settingsState = r;
        renderSettings();
      });
      settingRows[spec.key] = { input, meta, clear, chips, save };
      return row;
    }));
  }

  const folderKey = (p) => String(p).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const samePath = (a, b) => folderKey(a) === folderKey(b);

  async function launcherFolders(spec, btn) {
    btn.disabled = true;
    const r = await api("/api/settings/launcher");
    btn.disabled = false;
    const { chips, input } = settingRows[spec.key];
    if (!r.ok) {
      chips.replaceChildren(h("span", "u-note", r.error || "Couldn't read Slippi Launcher's settings"));
      chips.classList.remove("gone");
      return;
    }
    const current = (settingsState && settingsState.fields[spec.key].value) || "";
    const list = (r.folders || []).slice(0, 6);
    chips.replaceChildren(...(list.length ? list.map((f) => {
      const b = key(f.label, "mini" + (samePath(f.path, current) ? " ghost" : ""));
      b.title = f.path + (f.newestMs ? ` — newest replay ${new Date(f.newestMs).toLocaleString()}` : " — no replays yet");
      b.addEventListener("click", () => { input.value = f.path; input.dataset.dirty = "1"; settingRows[spec.key].save.click(); });
      return b;
    }) : [h("span", "u-note", "Slippi Launcher has no replay folder on this PC yet.")]));
    chips.classList.remove("gone");
  }

  const renderSettings = guard("settings", () => {
    if (!settingsState || !settingsState.fields) return;
    if (!settingRows.SLP_FOLDER) buildSettingRows();
    const where = (f) => (f.source === "dock" ? "saved here" : f.source === "config" ? "config file" : "");
    for (const spec of SETTING_ROWS) {
      const f = settingsState.fields[spec.key];
      const row = settingRows[spec.key];
      if (!f || !row) continue;
      let text, cls;
      if (spec.kind === "secret") {
        text = f.set ? `…${f.last4} · ${where(f)}` : "Not set";
        cls = f.set ? "ok" : "";
      } else {
        text = f.value ? (f.exists ? where(f) : "Not found on this PC") : "Not set";
        cls = f.value && !f.exists ? "warn" : "";
        // The folder itself is the input's value, unless it's being edited.
        if (!row.input.dataset.dirty && document.activeElement !== row.input) row.input.value = f.value || "";
      }
      row.meta.textContent = text;
      row.meta.title = f.source === "config" ? "From config.local.js (or config.js)" : f.source === "dock" ? "Saved on this card" : "";
      row.meta.className = "u-meta" + (cls ? " " + cls : "");
      row.clear.classList.toggle("gone", f.source !== "dock");
    }
    const fx = settingsState.fields;
    const folder = fx.SLP_FOLDER;
    setSum("sum-accounts", [
      folder && folder.value && !folder.exists ? "Slippi folder missing" : null,
      fx.STARTGG_TOKEN.set ? "start.gg token" : null,
      settingsState.uploadsVia === "login" ? "LuckyStats login" : fx.LUCKYSTATS_UPLOAD_KEY.set ? "upload key" : null,
    ].filter(Boolean).join(" · ") || "Nothing set");
    $("settings-hint").textContent = settingsState.error
      ? settingsState.error
      : "Saved in app/data/settings.json, which git ignores, and used at once — no restart. A key is never shown again once saved; Clear goes back to config.local.js's.";
    $("settings-hint").classList.toggle("warn", !!settingsState.error);
    renderAccount();
  });

  // ── LuckyStats login (settings_state.account, lib/luckystats-account.js) ──
  // The browser login Lucky Stats Live uses: the app opens luckystats.gg in
  // this PC's browser and hears the answer on 127.0.0.1, so "Open the login"
  // is only offered to a dock on that PC.

  const onThisPc = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  // Set here, not in the markup: tests/dock-static.test.js holds the page to loading nothing off the app.
  $("account-settings").href = "https://luckystats.gg/account?tab=link";
  let accountWasIn;

  function renderAccount() {
    const a = settingsState && settingsState.account;
    if (!a) return;
    const login = a.login || {};
    const waiting = login.state === "waiting" || login.state === "connecting";
    const sg = a.startgg;
    let meta = "Not logged in", cls = "";
    if (waiting) meta = login.state === "connecting" ? "Connecting…" : "Waiting for the browser…";
    else if (a.loggedIn) { meta = `Logged in · …${a.last4}`; cls = "ok"; }
    $("account-meta").textContent = meta;
    $("account-meta").className = "u-meta" + (cls ? " " + cls : "");

    $("btn-account-login").classList.toggle("gone", waiting || a.loggedIn);
    $("btn-account-cancel").classList.toggle("gone", !waiting);
    $("btn-account-logout").classList.toggle("gone", waiting || !a.loggedIn);
    $("btn-account-check").classList.toggle("gone", waiting || !a.loggedIn);
    $("account-settings").classList.toggle("gone", !a.loggedIn || !sg || !!sg.connected);
    const open = $("account-open");
    open.classList.toggle("gone", !(waiting && login.url && onThisPc));
    if (login.url) open.href = login.url;

    let note;
    if (waiting) {
      note = login.message || (onThisPc
        ? "Approve it in the browser that opened. Nothing there? Open the login."
        : "Approve it in the browser on the stream PC: the login comes back to that PC only.");
    } else if (login.message && (login.state === "failed" || login.state === "cancelled")) {
      note = login.message;
    } else if (a.loggedIn) {
      note = !sg ? "Checking whether start.gg is linked…"
        : sg.connected ? `start.gg linked${sg.handle ? ` as ${sg.handle}` : ""}. Stream sets upload with this login, and your tournaments are listed when there's no start.gg token.`
        : sg.error ? `Couldn't ask LuckyStats about start.gg: ${sg.error}`
        : "start.gg isn't linked to this LuckyStats account: link it there, then Check start.gg link.";
    } else {
      note = "Log in with your browser, like Lucky Stats Live. It uploads stream sets without an upload key, and lists your start.gg tournaments when there's no start.gg token.";
    }
    $("account-note").textContent = note;
    $("account-note").classList.toggle("warn", login.state === "failed" || (a.loggedIn && !!sg && !sg.connected));

    // A login or logout changes what Your tournaments can list.
    const isIn = !!(a.loggedIn && sg && sg.connected);
    if (accountWasIn !== undefined && isIn !== accountWasIn && tours) fetchTournaments();
    accountWasIn = isIn;
  }

  // The app opens this PC's browser itself; Open the login is there if it didn't.
  $("btn-account-login").addEventListener("click", async () => {
    $("btn-account-login").disabled = true;
    await act("/api/luckystats/login", {}, null, "Couldn't start the login");
    $("btn-account-login").disabled = false;
  });
  $("btn-account-cancel").addEventListener("click", () => act("/api/luckystats/login/cancel", {}, "Login cancelled", "Couldn't cancel"));
  $("btn-account-logout").addEventListener("click", () => {
    confirmIn($("account-confirm"), {
      html: rich("Log out of LuckyStats? Stream sets then upload only with an upload key."),
      yes: "Log out",
      onYes: () => act("/api/luckystats/logout", {}, "Logged out of LuckyStats", "Couldn't log out"),
    });
  });
  $("btn-account-check").addEventListener("click", async () => {
    $("btn-account-check").disabled = true;
    const r = await act("/api/luckystats/startgg", {}, (x) => x.startgg && x.startgg.connected ? "start.gg is linked" : "start.gg isn't linked yet", "Check failed");
    $("btn-account-check").disabled = false;
    if (r.ok && settingsState && settingsState.account) { settingsState.account.startgg = r.startgg; renderAccount(); }
  });

  /** The bound chords, on the keys they press (titles only — the keys stay clean). */
  function applyKeyHints() {
    const hint = (base, action) => base + (chords[action] ? ` (${chords[action]})` : "");
    for (const [id, action] of [["btn-ports", "swapPorts"], ["btn-sides", "switchSides"], ["btn-clear-score", "clearScore"],
      ["btn-clipq-back", "clipBack"], ["btn-clipq-next", "clipNext"], ["btn-clipq-slower", "clipSlower"], ["btn-clipq-faster", "clipFaster"], ["btn-clipq-normal", "clipNormal"]]) {
      const k = $(id);
      if (!k.dataset.base) k.dataset.base = k.title;
      k.title = hint(k.dataset.base, action);
    }
    sides.forEach((s, i) => {
      if (!s) return;
      s.inc.title = hint(s.incTitle || "Give this side a game", i === 0 ? "leftPlus" : "rightPlus");
      s.dec.title = hint(s.decTitle || "Take a game away", i === 0 ? "leftMinus" : "rightMinus");
    });
  }

  // ── The character picker ────────────────────────────────────────────────────

  /**
   * Who the picker is choosing for, and which character's costumes it shows:
   * a player on the scoreboard ({ side, index }), or a player-list or roster entry
   * whose characters are being changed ({ main: entry }).
   */
  let picking = null; // { side, index, main, costumesFor: codename|null }

  /** The character the picker marks as current. */
  function pickingCurrent() {
    if (!picking) return null;
    if (picking.main) return picking.main.main || null;
    const p = sb ? sb.sides[picking.side].players[picking.index] : null;
    return (p && p.character) || null;
  }

  /**
   * Tap = onTap; hold (or right-click) = onHold. A hold doesn't also tap.
   */
  function bindPress(el, onTap, onHold) {
    let timer = null;
    let held = false;
    const cancel = () => { clearTimeout(timer); el.classList.remove("holding"); };
    el.addEventListener("pointerdown", () => {
      held = false;
      cancel();
      el.classList.add("holding");
      timer = setTimeout(() => { held = true; el.classList.remove("holding"); onHold(); }, HOLD_MS);
    });
    el.addEventListener("pointerup", cancel);
    el.addEventListener("pointerleave", cancel);
    el.addEventListener("pointercancel", cancel);
    el.addEventListener("click", () => {
      if (held) { held = false; return; }
      onTap();
    });
    el.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      cancel();
      held = false;
      onHold();
    });
  }

  function tile(character, skin, title) {
    const b = button("tile");
    b.title = title;
    const img = h("img");
    img.alt = "";
    img.src = icon({ codename: character.codename, skin });
    b.append(img);
    return b;
  }

  /** The 26 characters, built once /api/characters answers, then "None" in the last slot. */
  function buildGrid() {
    const none = $("picker-none");
    $("picker-grid").replaceChildren(...characters.map((c) => {
      const b = tile(c, 0, c.name);
      b.dataset.codename = c.codename;
      bindPress(b,
        () => {
          const cur = pickingCurrent();
          pick(c.codename, cur && cur.codename === c.codename ? cur.skin : 0);
        },
        () => { picking.costumesFor = c.codename; renderPicker(); });
      return b;
    }), none);
  }

  const renderPicker = guard("picker", () => {
    if (!picking) return;
    // Theirs are taken off in the list above the grid: no "No character".
    $("picker-none").style.display = picking.main ? "none" : "";
    $("picker-pin-row").style.display = picking.main ? "" : "none";
    redraw($("picker-known"), ...(picking.main ? picking.main.characters.map(knownRow) : []));
    if (picking.main) {
      $("picker-title").textContent = "Characters";
      $("picker-who").textContent = `${playerName(picking.main) || "?"} — their sets open on the first`;
    } else {
      const p = sb ? sb.sides[picking.side].players[picking.index] : null;
      const where = `${picking.side === 0 ? "Left" : "Right"}${sb && sb.isDoubles ? ` · player ${picking.index + 1}` : ""}`;
      $("picker-title").textContent = "Character";
      $("picker-who").textContent = `${(p && playerName(p)) || "Unnamed player"} — ${where}`;
    }
    const cur = pickingCurrent();
    $("picker-none").classList.toggle("current", !picking.main && !cur);

    document.querySelectorAll("#picker-grid .tile[data-codename]").forEach((b) =>
      b.classList.toggle("current", !!cur && b.dataset.codename === cur.codename));

    // Costumes: of the character just held, else of the one shown now.
    const forCode = picking.costumesFor || (cur && cur.codename);
    const c = characters.find((x) => x.codename === forCode);
    if (!c || c.skins < 2) return $("picker-costumes").replaceChildren();
    const row = [];
    for (let skin = 0; skin < c.skins; skin++) {
      const b = tile(c, skin, `${c.name}, costume ${skin + 1}`);
      if (cur && cur.codename === c.codename && Number(cur.skin) === skin) b.classList.add("current");
      b.addEventListener("click", () => pick(c.codename, skin));
      row.push(b);
    }
    $("picker-costumes").replaceChildren(...row);
  });

  /** One of a player's characters in the picker: how many sets, Pin and Remove. */
  function knownRow(c) {
    const row = h("div", "known-row");
    const i = h("img");
    i.alt = "";
    i.src = icon(c);
    const pin = key(c.pinned ? "Unpin" : "Pin", "mini");
    pin.title = c.pinned ? "Open their sets on the one they've played most" : "Always open their sets on this one";
    pin.dataset.key = `pin-${c.codename}`;
    light(pin, c.pinned);
    pin.addEventListener("click", () => change(c.pinned ? "unpin" : "pin", c));
    const off = iconKey("off", `Take ${c.name} off ${picking.main.tag}`);
    off.addEventListener("click", () => {
      if (!c.sets) return change("remove", c);
      confirmIn($("picker-ask"), {
        html: rich("Take ", { b: c.name }, ` off ${picking.main.tag}? The ${setsText(c.sets)} counted on it ${c.sets === 1 ? "goes" : "go"} too.`),
        yes: "Take it off",
        onYes: () => change("remove", c),
      });
    });
    row.append(i, h("span", "", c.name), h("span", "sets", c.sets ? setsText(c.sets) : "not seen yet"), pin, off);
    return row;
  }

  /** Change the picker's player, who stays open in it. */
  async function change(op, c) {
    const who = picking.main;
    const r = await changeCharacter(who, op, c);
    if (r.ok && picking && picking.main === who) {
      picking.main = { ...who, main: r.player.main, characters: r.player.characters };
      renderPicker();
    }
    return r;
  }

  let pickerFrom = null; // what had the focus before it opened

  function showPicker(who) {
    picking = who;
    pickerFrom = document.activeElement;
    renderPicker();
    $("picker").classList.add("open");
    for (const id of ["dock", "block-sheet"]) $(id).inert = true;
    ($("picker-grid").querySelector(".tile.current") || $("picker-close")).focus();
  }

  function openPicker(side, index) {
    if (sb) showPicker({ side, index, main: null, costumesFor: null });
  }

  /** The picker, on a player-list or roster entry's characters. */
  function openMainPicker(entry) {
    $("picker-pin").checked = true;
    showPicker({ main: entry, costumesFor: null });
  }

  function closePicker() {
    if (!picking) return;
    picking = null;
    $("picker-ask").replaceChildren();
    $("picker").classList.remove("open");
    $("block-sheet").inert = false;
    $("dock").inert = $("block-sheet").classList.contains("open");
    if (pickerFrom) pickerFrom.focus();
  }

  /** Set the character (null = none) or pin it to the player, and close. One only added leaves it open for the next. */
  async function pick(codename, skin) {
    if (!picking) return;
    if (picking.main) {
      const pin = $("picker-pin").checked;
      const r = await change(pin ? "pin" : "add", { codename, skin });
      if (r.ok && pin) closePicker();
      return;
    }
    const { side, index } = picking;
    const r = await api("/api/character", { side, index, codename, skin });
    if (!r.ok) return toast(`Couldn't set the character: ${r.error}`, false);
    closePicker();
  }

  $("picker-close").addEventListener("click", closePicker);
  $("picker-none").addEventListener("click", () => pick(null));
  $("picker").addEventListener("click", (e) => { if (e.target === $("picker")) closePicker(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && picking) closePicker(); });

  api("/api/characters").then((r) => {
    if (!r.ok) return toast(`Couldn't load the characters: ${r.error}`, false);
    characters = r.characters || [];
    buildGrid();
    renderPicker();
  });

  // ── Stats popup ─────────────────────────────────────────────────────────────
  // The set stats popup (/o/set-stats): Show / Hide (also the scoreboard's Stats
  // key and the global hotkey), the layout (or Auto: one ticked in Stats layouts
  // for where the set is, a different one at each show), the look — each
  // layout's best fit, or a style and portraits picked by hand, which Save makes the drawn layout's best fit — which reading it
  // shows, and the automatic show after each game. All of it switches live.
  // Fed by three state sections: statsConfig, statsShot and setStats.

  let statsCfg = null;
  let statsShot = null;
  let statsData = null;
  let statsCatalog = null; // { layouts, styles, packs, stagePacks } from /api/set-stats
  const statsSet = (body) => act("/api/set-stats/config", body, null, "Stats popup");
  const statsShow = (action) => act("/api/set-stats/show", { action }, null, "Stats popup");
  const nameIn = (list, id) => ((list || []).find((x) => x.id === id) || {}).name || id || "";
  const STYLE_TIPS = {
    auto: "Each layout's own style: the one saved for it, else the recommended one",
    random: "A different style at each show",
  };
  /** A portrait pack's name; "random" is random poses (layouts.js randomPair). */
  const statsPackName = (id) => (id === "random" ? "Random poses" : nameIn(statsCatalog && statsCatalog.packs, id));

  /**
   * The portrait choices: only what's downloaded (Art packs), and
   * Random poses only with a full-body pack among them (it never draws a bust).
   */
  function statsPackItems() {
    const packs = (statsCatalog && statsCatalog.packs) || [];
    if (!packs.length) return [["", "None downloaded"]];
    const random = packs.some((p) => !p.cut) ? [["random", "Random poses", "A different pose each side at each show: full-body renders only, the two from one set of renders"]] : [];
    return [...random, ...packs.map((p) => [p.id, p.name, p.credits || ""])];
  }
  /** A <select>'s options, from [id, name, title]; a pick goes straight to the config. */
  function statsOptions(sel, items) {
    sel.replaceChildren(...items.map(([id, name, title]) => {
      const o = h("option", null, name);
      o.value = id;
      if (title) o.title = title;
      return o;
    }));
  }
  /** Set a <select> without fighting the operator: not while it has the focus. */
  function statsPick(sel, v) { if (document.activeElement !== sel && v != null && sel.value !== v) sel.value = v; }

  function fetchStatsCatalog() {
    api("/api/set-stats").then((r) => {
      if (!r.ok) return;
      statsCatalog = r;
      statsOptions($("stats-layout"), [["auto", "Auto", "One of the layouts ticked in Stats layouts, picked at each show"], ...r.layouts.map((l) => [l.id, l.name, l.note])]);
      // "Best fit" here: each layout's own style (saved, else recommended) under the portraits picked by hand.
      statsOptions($("stats-style"), r.styles.map((s) => [s.id, s.name, STYLE_TIPS[s.id] || ""]));
      statsOptions($("stats-pack"), statsPackItems());
      buildStatsTable();
      renderStats();
    });
  }
  for (const [id, key] of [["stats-layout", "layout"], ["stats-mode", "mode"], ["stats-style", "style"], ["stats-pack", "pack"]]) {
    $(id).addEventListener("change", (e) => { if (e.target.value) statsSet({ [key]: e.target.value }); e.target.blur(); });
  }

  /** The layout the combo row is about: the one picked, or under Auto the one up now (null before the first show). */
  function statsLayout(cfg) {
    if (cfg.layout !== "auto") return cfg.layout;
    return (statsShot && statsShot.layout) || null;
  }
  /** What the overlay draws for one layout (the same rule as layouts.js bestFit): picked by hand, else its saved combo, else its own pick. */
  function statsBestFit(cfg, layout) {
    const L = ((statsCatalog && statsCatalog.layouts) || []).find((l) => l.id === layout) || { id: layout, style: "plain", packs: [] };
    const fav = cfg.combos && cfg.combos[layout];
    const style = cfg.style && cfg.style !== "auto" ? cfg.style : fav ? fav.style : L.style;
    const order = cfg.pack && cfg.pack !== "auto" ? [cfg.pack] : fav ? [fav.pack, ...L.packs] : L.packs;
    const packs = (statsCatalog && statsCatalog.packs) || [];
    // "random" is a pick of its own (random poses), drawable with any full-body pack.
    const pack = order[0] === "random" && packs.some((p) => !p.cut) ? "random" : order.find((id) => id !== "random" && packs.some((p) => p.id === id)) || (packs[0] && packs[0].id) || null;
    // The recommended pack as drawn: the layout's first downloaded one, else whatever is downloaded.
    const recPack = (L.packs || []).find((id) => packs.some((p) => p.id === id)) || (packs[0] && packs[0].id) || null;
    return { style, pack, fav, own: L, recPack };
  }
  const statsManual = (cfg) => !(cfg.style === "auto" && cfg.pack === "auto");

  function renderCombo(cfg, layout, fit) {
    const packName = statsPackName;
    const styleName = (id) => nameIn(statsCatalog && statsCatalog.styles, id);
    const save = $("btn-stats-save-combo");
    const forget = $("btn-stats-forget-combo");
    if (!layout) {
      $("stats-combo").textContent = statsManual(cfg) ? "Auto: every layout in this look" : "Auto: each layout in its best fit";
      save.classList.add("gone");
      forget.classList.add("gone");
      return;
    }
    const L = fit.own, fav = fit.fav;
    const best = fav ? `${packName(fav.pack)} · ${styleName(fav.style)}` : `${packName(fit.recPack) || "—"} · ${styleName(L.style)}`;
    $("stats-combo").textContent = `${L.name || layout}: ${best}${fav ? " (saved)" : ""}`;
    $("stats-combo").title = fav ? "Saved as this layout's best fit" : "This layout's recommended look";
    // Save: what's picked by hand becomes this layout's best fit (not when it already is).
    const same = fav ? fav.style === fit.style && fav.pack === fit.pack : fit.style === L.style && fit.pack === fit.recPack;
    save.classList.toggle("gone", !statsManual(cfg));
    save.disabled = !fit.pack || same;
    save.title = fit.pack ? `Make ${packName(fit.pack)} · ${styleName(fit.style)} ${L.name || layout}'s best fit` : "No portraits downloaded";
    forget.classList.toggle("gone", !fav);
    forget.title = fav ? `Forget it: back to ${L.name || layout}'s recommended look` : "";
  }
  $("stats-look").addEventListener("click", (e) => {
    const b = e.target.closest(".key");
    if (!b) return;
    const cfg = statsCfg || {};
    if (b.dataset.value === "fit") return statsSet({ style: "auto", pack: "auto" });
    if (statsManual(cfg)) return undefined;
    // Manual starts from what's on screen now.
    const fit = statsBestFit(cfg, statsLayout(cfg) || "spotlight");
    return statsSet(fit.pack ? { style: fit.style, pack: fit.pack } : { style: fit.style });
  });
  $("btn-stats-save-combo").addEventListener("click", () => {
    const cfg = statsCfg || {};
    const layout = statsLayout(cfg);
    const fit = layout && statsBestFit(cfg, layout);
    if (!fit || !fit.pack) return;
    statsSet({ combos: Object.assign({}, cfg.combos, { [layout]: { style: fit.style, pack: fit.pack } }), style: "auto", pack: "auto" });
  });
  $("btn-stats-forget-combo").addEventListener("click", () => {
    const cfg = statsCfg || {};
    const layout = statsLayout(cfg);
    if (!layout) return;
    const combos = Object.assign({}, cfg.combos);
    delete combos[layout];
    statsSet({ combos });
  });

  // ── Stats layouts ──
  // A row per layout: its look — the combo saved for it (starred; Stats look's
  // Save writes the same one) or its recommended one — with a Style and a
  // Portraits pick that save its combo (the recommended look again drops it),
  // and the phases Auto draws it in: Mid-set (the set still on) and Over (the
  // set won), each a random pick among the ticked, never one twice running.
  const statsRows = new Map(); // layout id → its row's controls

  /** A layout's own look, whatever the card's Look: its saved combo, else its recommended one, as drawn. */
  const statsRowLook = (cfg, id) => statsBestFit(Object.assign({}, cfg, { style: "auto", pack: "auto" }), id);
  const statsAllIds = () => ((statsCatalog && statsCatalog.layouts) || []).map((l) => l.id);

  function buildStatsTable() {
    const styles = ((statsCatalog && statsCatalog.styles) || []).filter((x) => x.id !== "auto");
    const th = (text, cls, tip) => { const e = h("span", "th" + (cls ? " " + cls : ""), text); if (tip) e.title = tip; return e; };
    const cells = [th("Layout"), th("Style"), th("Portraits"),
      th("Mid-set", "tick", "Auto draws one of these while the set is on"), th("Over", "tick", "Auto draws one of these once the set is won")];
    statsRows.clear();
    for (const L of (statsCatalog && statsCatalog.layouts) || []) {
      const name = h("span", "lname");
      const star = h("span", "star ico ico-star gone");
      const reset = button("linkish ico alone ico-undo gone");
      reset.setAttribute("aria-label", `Back to ${L.name}'s recommended look`);
      name.append(h("b", "fit", L.name), star, reset);
      const style = h("select");
      style.setAttribute("aria-label", `${L.name} style`);
      statsOptions(style, styles.map((x) => [x.id, x.name, STYLE_TIPS[x.id] || ""]));
      const pack = h("select");
      pack.setAttribute("aria-label", `${L.name} portraits`);
      statsOptions(pack, statsPackItems());
      const tick = (phase) => {
        const box = h("input");
        box.type = "checkbox";
        const wrap = h("label", "tick");
        wrap.title = `${L.name} ${phase === "mid" ? "while the set is on" : "once the set is won"}, under Auto`;
        box.setAttribute("aria-label", wrap.title);
        wrap.append(box);
        box.addEventListener("change", () => statsPool(phase, L.id, box.checked));
        return { box, wrap };
      };
      const mid = tick("mid"), over = tick("over");
      style.addEventListener("change", () => { statsSaveRow(L.id, { style: style.value }); style.blur(); });
      pack.addEventListener("change", () => { if (pack.value) statsSaveRow(L.id, { pack: pack.value }); pack.blur(); });
      reset.addEventListener("click", () => {
        const combos = Object.assign({}, (statsCfg || {}).combos);
        delete combos[L.id];
        statsSet({ combos });
      });
      statsRows.set(L.id, { L, name, star, reset, style, pack, mid: mid.box, over: over.box });
      cells.push(name, style, pack, mid.wrap, over.wrap);
    }
    $("stats-table").replaceChildren(...cells);
  }

  /** A row's Style or Portraits picked: its combo, or none if that's its recommended look again. */
  function statsSaveRow(id, change) {
    const cfg = statsCfg || {};
    const fit = statsRowLook(cfg, id);
    const style = change.style || fit.style;
    const pack = change.pack || fit.pack || (fit.own.packs || [])[0];
    const combos = Object.assign({}, cfg.combos);
    if (style === fit.own.style && pack === fit.recPack) delete combos[id];
    else combos[id] = { style, pack };
    statsSet({ combos });
  }

  /** A Mid-set or Over tick: the phase's pool with or without the layout (never empty). */
  function statsPool(phase, id, on) {
    const cfg = statsCfg || {};
    const ids = statsAllIds();
    const pool = new Set((cfg.pools && cfg.pools[phase]) || ids);
    if (on) pool.add(id);
    else pool.delete(id);
    const list = ids.filter((x) => pool.has(x));
    if (!list.length) { toast(`Keep at least one layout ticked for ${phase === "mid" ? "mid-set" : "the set over"}`, false); return renderStats(); }
    return statsSet({ pools: { [phase]: list } });
  }

  function renderStatsTable(cfg, shot) {
    const auto = cfg.layout === "auto";
    const ids = statsAllIds();
    const pools = cfg.pools || {};
    const packs = (statsCatalog && statsCatalog.packs) || [];
    const styleName = (id) => nameIn(statsCatalog && statsCatalog.styles, id);
    for (const [id, r] of statsRows) {
      const fit = statsRowLook(cfg, id);
      const rec = `${styleName(fit.own.style)} · ${statsPackName(fit.recPack) || "no portraits"}`;
      statsPick(r.style, fit.style);
      statsPick(r.pack, fit.pack || "");
      r.pack.disabled = !packs.length;
      r.star.classList.toggle("gone", !fit.fav);
      r.reset.classList.toggle("gone", !fit.fav);
      r.reset.title = `Back to ${r.L.name}'s recommended look: ${rec}`;
      r.name.title = `${r.L.note}. ${fit.fav ? "Saved look" : "Its recommended look"}: ${fit.fav ? `${styleName(fit.style)} · ${statsPackName(fit.pack)}` : rec}`;
      r.name.classList.toggle("on", !!shot.shown && shot.layout === id);
      r.mid.checked = (pools.mid || ids).includes(id);
      r.over.checked = (pools.over || ids).includes(id);
    }
    $("stats-table").classList.toggle("dim", !auto);
    const notes = [];
    if (!auto) notes.push(`${nameIn(statsCatalog && statsCatalog.layouts, cfg.layout)} is picked by hand: the ticks pick the layout under Auto.`);
    else notes.push("Auto draws a ticked layout at each show, a different one each time it can.");
    if (statsManual(cfg)) notes.push("The Look is Manual, so every layout draws the card's style and portraits; these looks are Best fit's.");
    $("stats-table-hint").textContent = notes.join(" ");
    $("btn-stats-use-auto").classList.toggle("gone", auto);
    const n = (phase) => (pools[phase] || ids).length;
    const saved = Object.keys(cfg.combos || {}).length;
    setSum("sum-stats-table", [auto ? "Auto" : "Auto off", `mid-set ${n("mid")}`, `over ${n("over")}`, saved ? `${saved} saved` : ""].filter(Boolean).join(" · "));
  }
  $("btn-stats-use-auto").addEventListener("click", () => statsSet({ layout: "auto" }));

  const secs = (ms) => Math.max(0, Math.ceil(ms / 1000));
  const renderStats = guard("stats", () => {
    const cfg = statsCfg || {};
    const shot = statsShot || {};
    const d = statsData;
    const layouts = (statsCatalog && statsCatalog.layouts) || [];
    const layout = statsLayout(cfg);
    const fit = statsBestFit(cfg, layout || "spotlight");
    const manual = statsManual(cfg);

    statsPick($("stats-layout"), cfg.layout);
    statsPick($("stats-mode"), cfg.mode);
    $("stats-look").querySelectorAll(".key").forEach((b) => light(b, b.dataset.value === (manual ? "manual" : "fit")));
    $("stats-manual").classList.toggle("gone", !manual);
    statsPick($("stats-style"), cfg.style === "auto" ? "auto" : fit.style);
    statsPick($("stats-pack"), fit.pack || "");
    renderCombo(cfg, layout, fit);
    renderStatsTable(cfg, shot);

    const auto = $("stats-auto");
    if (document.activeElement !== auto) auto.checked = !!cfg.auto;
    for (const [id, key] of [["stats-delay", "delaySec"], ["stats-hold", "holdSec"]]) {
      const el = $(id);
      if (document.activeElement !== el && cfg[key] != null) el.value = String(cfg[key]);
      el.disabled = !cfg.auto;
    }

    const available = !!(d && d.available);
    const pending = shot.pendingAt && !shot.shown ? secs(shot.pendingAt - Date.now()) : null;
    let line;
    if (!d) line = "Waiting for the app…";
    else if (!available) line = d.reason || "No stats yet";
    else if (shot.shown) line = `On: ${shot.mode === "set" ? (d.over ? "wrap-up" : "the set so far") : `game ${d.games[d.games.length - 1].n}`}${cfg.layout === "auto" && shot.layout ? ` · ${nameIn(layouts, shot.layout)}` : ""}${shot.auto ? " · auto" : ""}`;
    else if (pending != null) line = `Up in ${pending}s`;
    else line = "Down";
    if (available) {
      const missing = d.total - d.counted;
      line += ` · ${d.counted}/${d.total} games${missing ? ` (${missing} no replay)` : ""}`;
    }
    const status = $("stats-status");
    status.textContent = line;
    status.classList.toggle("live", !!shot.shown);

    $("btn-stats-show").disabled = !available;
    light($("btn-stats-show"), !!shot.shown);
    $("btn-stats-hide").disabled = !shot.shown && pending == null;

    const strip = $("btn-stats");
    strip.disabled = !available && !shot.shown;
    light(strip, !!shot.shown);
    strip.setAttribute("aria-pressed", String(!!shot.shown));
    strip.textContent = pending != null ? `Stats ${pending}s` : "Stats";
    strip.title = shot.shown ? "Take the stats popup down" : available ? "Put the stats popup on stream" : (d && d.reason) || "No stats yet";

    const packs = (statsCatalog && statsCatalog.packs) || [];
    const sum = [cfg.layout === "auto" ? "Auto" : nameIn(layouts, cfg.layout),
      manual ? [fit.pack && statsPackName(fit.pack), cfg.style === "auto" ? "best-fit style" : nameIn(statsCatalog && statsCatalog.styles, fit.style)].filter(Boolean).join(" · ") : "best fit",
      cfg.auto ? `by itself after ${cfg.delaySec}s` : "by hand"].filter(Boolean).join(" · ");
    $("sum-stats").textContent = shot.shown ? `On · ${sum}` : sum;
    const sets = (statsCatalog && statsCatalog.stagePacks) || [];
    const noArt = series !== "bair" && !!statsCatalog && !packs.length && !sets.length;
    $("stats-source").textContent = noArt ? "No portraits or stage pictures yet" : "";
    $("btn-stats-art").classList.toggle("gone", !noArt);
  });

  $("btn-stats-show").addEventListener("click", () => statsShow("show"));
  $("btn-stats-hide").addEventListener("click", () => statsShow("hide"));
  $("btn-stats").addEventListener("click", () => statsShow("toggle"));
  $("btn-stats-refresh").addEventListener("click", () => act("/api/set-stats/refresh", {}, "Reading the replays again", "Re-read"));
  $("stats-auto").addEventListener("change", (e) => statsSet({ auto: e.target.checked }));
  for (const [id, key, hi] of [["stats-delay", "delaySec", 120], ["stats-hold", "holdSec", 600]]) {
    const el = $(id);
    el.addEventListener("change", () => {
      const v = Math.round(Number(el.value));
      if (!Number.isFinite(v) || v < 0 || v > hi) { toast(`${key === "delaySec" ? "Wait" : "Hold"} is 0–${hi} seconds`, false); return renderStats(); }
      statsSet({ [key]: v });
    });
    el.addEventListener("keydown", (e) => { if (e.key === "Enter") el.blur(); });
  }
  // The countdown to an automatic show.
  setInterval(() => { if (statsShot && statsShot.pendingAt && !statsShot.shown) renderStats(); }, 500);
  fetchStatsCatalog();

  // ── Best-of rule ────────────────────────────────────────────────────────────
  // The Best-of rules block: per kind (singles, doubles), the format before
  // the switch, where the switch is, and the format after (state.setRules,
  // POST /api/set-rules), plus Auto-report. The Scoreboard's Auto follows the kind
  // on the scoreboard; an override picked on the scoreboard still wins.

  let setRules = null;
  const ruleSelects = () => [...document.querySelectorAll(".format-rule select")];
  const kindOf = (el) => el.closest(".format-rule").dataset.kind;
  const ruleText = (r) => (r.topN ? `${r.defaultLabel} → ${r.topLabel} at ${r.topN === 2 ? "GF" : `top ${r.topN}`}` : `${r.defaultLabel} throughout`);
  const renderRules = guard("rules", () => {
    if (!setRules) return;
    for (const el of ruleSelects()) {
      const rule = setRules[kindOf(el)];
      if (document.activeElement !== el) el.value = String(rule[el.dataset.key]);
      if (el.dataset.key === "topLabel") el.disabled = !rule.topN;
    }
    const auto = $("rule-auto-report");
    if (document.activeElement !== auto) auto.checked = !!setRules.autoReport;
    $("sum-format").textContent = `Singles ${ruleText(setRules.singles)}; doubles ${ruleText(setRules.doubles)}`
      + (setRules.autoReport ? "; auto-report" : "");
    let now = "No set on the scoreboard";
    if (sb && sb.crew) now = "Crew battle — no best-of";
    else if (sb && (sb.setId || sb.sides.some((s) => s.players.some((p) => p.tag)))) {
      const kind = sb.isDoubles ? "doubles" : "singles";
      const edited = sb.overrides && sb.overrides.bestOf;
      now = edited
        ? `This set: ${sb.bestOfLabel || "no best-of"} — picked on the scoreboard, so the ${kind} rule doesn't apply`
        : `This set (${kind}): ${sb.bestOfLabel || "—"}`;
    }
    $("rule-now").textContent = now;
  });
  for (const el of ruleSelects()) {
    el.addEventListener("change", (e) => {
      const key = el.dataset.key;
      const v = key === "topN" ? Number(e.target.value) : e.target.value;
      act("/api/set-rules", { [kindOf(el)]: { [key]: v } }, null, "Best-of rule").then((r) => { if (!r.ok) renderRules(); });
    });
  }
  $("rule-auto-report").addEventListener("change", (e) => {
    act("/api/set-rules", { autoReport: e.target.checked }, e.target.checked ? "Auto-report on" : "Auto-report off", "Auto-report")
      .then((r) => { if (!r.ok) renderRules(); });
  });

  // The auto-report's countdown (lib/server/auto-report.js): under the header,
  // with Report now and Cancel. Its outcome is toasted when it lands.
  const endsAt = {};             // each countdown's end: by the Wii it's for, "" for the open tab's
  const heard = {};              // when each Wii's report and hands-off last said something

  /** Whether that Wii has just said this. The first thing heard from one is old news. */
  function isNews(wii, kind, said) {
    const k = `${wii}:${kind}`;
    const was = heard[k];
    heard[k] = (said && said.at) || 0;
    return was !== undefined && !!said && said.at !== was;
  }

  const tickAll = () => document.querySelectorAll("[data-ends]").forEach((el) => {
    el.textContent = `${Math.max(0, Math.ceil((endsAt[el.dataset.ends] - Date.now()) / 1000))}s`;
  });
  setInterval(tickAll, 250);

  /** The countdown's line. `w`: the other Wii it's for (wiis.setups' row), or null for the open tab's. */
  function countdown(p, w = null) {
    const id = w && w.id;
    const box = h("div", "confirm");
    const msg = h("div", "confirm-msg");
    const secs = h("b", "", "");
    secs.dataset.ends = id || "";
    msg.append(...rich(...(w ? [{ b: w.name }, ": reporting "] : ["Reporting "]), { b: p.winner }, " wins ", { b: p.score }, " to start.gg in "), secs);
    const row = h("div", "key-row");
    const now = button("key arm", "Report now");
    const no = button("key", "Cancel");
    now.addEventListener("click", async () => {
      now.disabled = no.disabled = true;
      const r = await act("/api/auto-report/now", {}, null, "Report failed", id);
      if (r.ok) fetchSets();
    });
    no.addEventListener("click", () => act("/api/auto-report/cancel", {}, "Not reported", "Couldn't cancel", id));
    row.append(now, no);
    box.append(msg, row);
    return box;
  }

  const renderAutoReport = guard("auto-report", (a) => {
    const slot = $("auto-report");
    if (isNews(tab, "report", a && a.last)) toast(a.last.text, a.last.ok);
    const p = a && a.pending;
    counting = !!p;
    renderNext();
    if (!p) return slot.replaceChildren();
    if (!slot.firstChild) { closePicker(); pages.closeSheet(); } // five seconds to stop it: nothing may be over it
    endsAt[""] = Date.now() + p.ms;
    slot.replaceChildren(countdown(p));
    tickAll();
  });

  // ── Hands-off sets ──────────────────────────────────────────────────────────
  // The app naming, reporting and clearing sets by itself (lib/hands-off/). What it
  // asks goes under the header, on every page; games still without a name are the
  // Waiting for a name block's. Another Wii's question is there too, whichever tab
  // is open: `wii` is whose it is, null for the open tab's.

  let choosing = null;       // a set being picked by hand: { id: the waiting one's, or null for the scoreboard's, wii, sets, text }
  let whoWas = null;         // the app needs to know who was who: { id, wii, setId, ask }

  /** The scoreboard has games nobody has named yet. */
  const isUnnamed = () => !!hands && hands.state === "unsure" && sb.sides.some((s) => s.score > 0);

  const vs = (names) => names.map((n) => n || "?").join(" vs ");

  const redrawAsks = () => { renderHands(); renderWiiLines(); };

  /** Tell the app which set the games are. `id`: a waiting one's; `left`: who was on the left, once it's asked. */
  async function nameIt(setId, id = null, left = null, wii = null) {
    const r = await api("/api/hands-off/name", { setId, id, left }, wii);
    choosing = null;
    whoWas = r.need === "left" ? { id, wii, setId, ask: r.ask } : null;
    if (r.ok) toast(r.text || "Named", true);
    else if (!whoWas) toast(`Couldn't name it: ${r.error || "no answer from the app"}`, false);
    redrawAsks();
  }

  async function openChooser(id, wii = null) {
    whoWas = null;
    const mine = choosing = { id, wii, sets: null, text: "" };
    redrawAsks();
    const r = await api("/api/sets?finished=1");
    if (choosing !== mine) return;
    choosing.sets = r.ok ? (r.data || []).filter((s) => s.status !== "waiting") : [];
    redrawAsks();
  }

  function closeChooser() {
    choosing = whoWas = null;
    redrawAsks();
  }

  const backKey = () => {
    const b = key("Back", "ghost mini");
    b.title = "Back to the sets it could be";
    b.addEventListener("click", closeChooser);
    return b;
  };

  /** The keys for the sets it could be, and a way to any other. */
  function setKeys(options, id, wii = null) {
    const row = h("div", "hands-sets");
    options.slice(0, LIST_MAX).forEach((o) => {
      const b = key("", "hands-set");
      b.dataset.key = `hands:${wii || ""}:${id || ""}:${o.setId}`;
      b.title = o.done ? "start.gg already has this set's result: only the games are kept" : "These games are this set";
      b.append(h("span", "fit", vs(o.names)), h("span", "hands-round", o.round + (o.done ? " · has a result" : "")));
      b.addEventListener("click", () => nameIt(o.setId, id, null, wii));
      row.append(b);
    });
    return row;
  }

  /** Any set in the event, to search: the ones already played last. */
  function chooser() {
    const box = h("div", "choosing");
    if (!choosing.sets) {
      box.append(h("div", "empty-note", "Loading…"), backKey());
      return box;
    }
    const input = h("input", "");
    input.type = "search";
    input.placeholder = "Find a player or round…";
    input.setAttribute("aria-label", "Find the set");
    input.dataset.key = "hands-find"; // redrawn under someone typing, it keeps the keyboard
    input.value = choosing.text;
    const list = h("div", "");
    const { id, wii } = choosing;
    const draw = () => {
      const found = choosing.sets.filter((s) => !choosing.text || Blocks.matches(setWords(s), choosing.text))
        .sort((a, b) => Number(a.status === "done") - Number(b.status === "done"));
      list.replaceChildren(found.length
        ? setKeys(found.map((s) => ({ setId: s.setId, names: s.names, round: s.roundName, done: s.status === "done" })), id, wii)
        : h("div", "empty-note", "No set matches."),
        ...(found.length > LIST_MAX ? [h("div", "hint", `${found.length - LIST_MAX} more: type a name to find one.`)] : []));
    };
    input.addEventListener("input", () => { choosing.text = input.value.trim(); draw(); });
    draw();
    box.append(input, list, backKey());
    return box;
  }

  /** The characters don't say who (or which team) had which port. */
  function whoAsk() {
    const { id, wii, setId, ask } = whoWas;
    const box = h("div", "choosing");
    box.append(h("div", "confirm-msg", `Who played ${ask.character} on port ${ask.port + 1}?`));
    const row = h("div", "key-row");
    ask.players.forEach((p) => {
      const b = key(p.tag || "?");
      b.title = `${p.tag} was on port ${ask.port + 1}`;
      b.addEventListener("click", () => nameIt(setId, id, p.entrantId, wii));
      row.append(b);
    });
    row.append(backKey());
    box.append(row);
    return box;
  }

  const isAt = (open, id, wii) => !!open && open.id === id && open.wii === wii;
  const asksFor = (id, wii = null) => (isAt(whoWas, id, wii) ? whoAsk() : isAt(choosing, id, wii) ? chooser() : null);

  /** A redraw only when it reads differently: a push mustn't take a half-typed search, or a key from under a thumb. */
  function drawWhen(slot, says, build) {
    const text = JSON.stringify(says);
    if (slot.dataset.says === text) return;
    slot.dataset.says = text;
    redraw(slot, ...build());
  }
  const asking = (id, wii = null) => (isAt(whoWas, id, wii) ? ["who", whoWas.setId] : isAt(choosing, id, wii) ? ["choose", !!choosing.sets] : null);

  function another(id, wii = null) {
    const b = key("Another set…");
    b.title = "Any set in the event, one with a result included";
    b.addEventListener("click", () => openChooser(id, wii));
    return b;
  }

  /** Each side's character (a team's two) either side of the score. */
  function charPair(chars, score) {
    const at = h("span", "chars hands-chars");
    const one = (c) => {
      if (!c) return h("span", "vs", "?");
      const img = h("img", "win");
      img.src = icon(c);
      img.alt = c.name || "";
      img.title = c.name || "";
      return img;
    };
    const pics = (x) => (Array.isArray(x) ? x : [x]).map(one);
    at.append(...pics(chars && chars[0]), h("b", "hands-score", `${score[0]}–${score[1]}`), ...pics(chars && chars[1]));
    return at;
  }

  /**
   * What hands-off is asking, or that it's skipping friendlies: `says`, which is
   * null with nothing to ask, and `draw`.
   * @param {object} x — a Wii's hands-off, as the app last sent it
   * @param {object|null} [w] — the other Wii it is (wiis.setups' row); null: the open tab's
   */
  function askOf(x, w = null) {
    const q = x.question;
    const wii = w && w.id;
    const skipping = x.state === "friendly";
    const picking = q && q.kind === "which" && asking(null, wii);
    const draw = () => {
      const box = h("div", "confirm hands-ask");
      const msg = h("div", "confirm-msg");
      const row = h("div", "key-row");
      if (w) msg.append(...rich({ b: w.name }, ": "));
      const add = (label, title, path, body, failed, cls = "key") => {
        const b = button(cls, label);
        b.title = title;
        b.addEventListener("click", () => act(path, body, null, failed, wii));
        row.append(b);
      };
      if (skipping) {
        const n = x.skipped;
        msg.append(...rich("Friendlies: ", { b: n ? `${n} game${n === 1 ? "" : "s"} not scored` : "not scored" }, "."));
        add("It's a set", "These games count after all, the ones not scored included", "/api/hands-off/its-a-set", {}, "Couldn't score them");
        box.classList.add("quiet");
      } else if (q.kind === "still") {
        msg.append(...rich("Two others seem to be playing. Is it still ", { b: vs(q.names) }, "?"));
        add("Yes, same set", "The games since count for this set", "/api/hands-off/still", { yes: true }, "Couldn't save that");
        add("No, a new one", "This set waits under Waiting for a name, unreported, and the new games get their own", "/api/hands-off/still", { yes: false }, "Couldn't save that");
      } else {
        const inside = asksFor(null, wii);
        if (inside) {
          if (w) box.append(msg);
          box.append(inside);
          return [box];
        }
        msg.append("Which set is this? ", charPair(q.chars, q.score), q.over ? " The games are over." : "");
        if (!q.options.length) msg.append(h("div", "hint", q.early ? "The bracket hasn't started on start.gg yet. The sets it could be show here once it has." : "No open set fits these characters."));
        box.append(msg, setKeys(q.options, null, wii));
        row.append(another(null, wii));
        add("Friendlies", "Not a set: these games are dropped, and more from the same two aren't scored", "/api/hands-off/friendlies", {}, "Couldn't drop them");
        box.append(row);
        return [box];
      }
      box.append(msg, row);
      return [box];
    };
    return { says: q || skipping ? picking || [q, skipping && x.skipped] : null, draw };
  }

  function renderAsk() {
    const { says, draw } = askOf(hands);
    drawWhen($("hands-off-ask"), says, () => (says ? draw() : []));
  }

  function takeBack(setId, names, slot) {
    confirmIn(slot, {
      html: rich("Take back ", { b: names }, "? The result comes off start.gg, its upload is canceled, and its games go to Waiting for a name."),
      yes: "Take it back",
      onYes: () => act("/api/hands-off/wrong-set", { setId }, null, "Couldn't take it back"),
    });
  }

  function wrongKey(press) {
    const b = key("Wrong set", "mini");
    b.addEventListener("click", press);
    return b;
  }

  function renderHandsLine() {
    const line = $("hands-line");
    const n = hands.waiting.length;
    const away = n && !pages.isShown("waiting");
    const { named } = hands;
    const back = !!sb && !!sb.setId && hands.undo.includes(sb.setId);
    const says = hands.retrying ? `Not reported yet: ${hands.retrying.error}`
      : hands.hold ? `Not reported by itself: ${hands.hold}`
      : isFriendlies() ? ""
      : back ? "Reported by hands-off" : named ? (sb && sb.byApp ? "Named by the app" : "Named by hand") : hands.on ? "Hands-off is on" : "";
    line.hidden = !says && !away;
    const why = named && !back ? hands.because : null;
    drawWhen(line, [says, why, named, back, away && n, sb && sb.setId], () => {
      const out = [h("span", "", says)];
      if (why) out[0].append(h("small", "hands-why", why));
      if (back) {
        const b = wrongKey(() => takeBack(sb.setId, vs(sb.sides.map(sideName)), $("clear-confirm")));
        b.title = "The app reported the wrong set: take the result back (asks first)";
        out.push(b);
      } else if (named) {
        const b = wrongKey(() => act("/api/hands-off/wrong-set", { setId: sb.setId }, "The name is off. Say which set it is at the top", "Couldn't take the name off"));
        b.title = "It isn't this set: the name comes off, and the games stay";
        out.push(b);
      }
      if (away) out.push(openKey(`${n} waiting for a name`, "waiting"));
      return out;
    });
  }

  function waitingRow(w) {
    const row = h("div", "waiting-row");
    const head = h("div", "waiting-head");
    head.append(charPair(w.chars, w.score), h("span", "fit waiting-who", w.names ? vs(w.names) : ""), h("span", "when", shortTime(w.at)));
    row.append(head);
    if (w.error) row.append(h("div", "replay-state" + (w.ready ? " err" : ""), w.ready ? `Not reported yet: ${w.error}` : w.error));
    if (w.elsewhere) row.append(h("div", "replay-state", "From another event: load that one to name it."));
    const inside = asksFor(w.id);
    if (inside) {
      row.append(inside);
      return row;
    }
    if (!w.elsewhere) row.append(setKeys(w.options, w.id));
    const slot = h("div");
    const keys = h("div", "key-row");
    if (!w.elsewhere) keys.append(another(w.id));
    const drop = key("Drop it", "ghost mini");
    drop.title = "Not a set: take these games off the list (asks first)";
    drop.addEventListener("click", () => confirmIn(slot, {
      html: rich("Drop these games? ", { b: "Nothing is reported" }, ", and the replays stay in the Slippi folder."),
      yes: "Drop them",
      onYes: () => act("/api/hands-off/friendlies", { id: w.id }, "Dropped", "Couldn't drop them"),
    }));
    keys.append(drop);
    row.append(keys, slot);
    return row;
  }

  function renderWaiting() {
    const { waiting } = hands;
    setSum("sum-waiting", waiting.length ? `${waiting.length} waiting` : "None");
    drawWhen($("waiting-list"), waiting.map((w) => [w, asking(w.id)]), () => (waiting.length ? waiting.map(waitingRow)
      : [h("div", "empty-note", hands.on ? "None. A set hands-off can't name lands here." : "None. Hands-off is off.")]));
  }

  const renderHands = guard("hands-off", () => {
    if (!hands || !sb) return;
    const { on, blocked, down, noUpload } = hands;
    const k = $("btn-hands-off");
    light(k, on);
    k.disabled = !on && !!blocked;
    setTitle(k, on ? "Hands-off is on: the app names, reports and clears sets by itself. Press to turn it off"
      : blocked ? `Hands-off is off: ${blocked}` : "For when nobody is here: the app works out which set is being played, reports it and waits for the next");
    const box = $("rule-hands-off");
    box.checked = on;
    box.disabled = k.disabled;
    setTitle($("hands-off-field"), k.title || k.dataset.tip || "");
    $("hands-off-note").textContent = !on && blocked ? `${blocked}.` : down ? `${down}.` : on && noUpload ? "Not logged in to LuckyStats, so nothing uploads." : "";
    renderAsk();
    renderHandsLine();
    renderWaiting();
    renderNext();
  });

  async function setHands(on) {
    const r = await act("/api/hands-off", { on }, on ? (hands.noUpload ? "Hands-off on. Not logged in to LuckyStats, so nothing uploads" : "Hands-off on") : "Hands-off off", "Hands-off");
    if (!r.ok) renderHands();
  }
  $("btn-hands-off").addEventListener("click", () => setHands(!hands.on));
  $("rule-hands-off").addEventListener("change", (e) => setHands(e.target.checked));

  /** Hands-off leaves every game alone until the operator says the tournament has started: one key for every Wii. */
  function renderBegin() {
    const { loaded = false, started = false, running = false } = (wiis && wiis.tournament) || {};
    const waits = loaded && !started && wiis.setups.some((w) => w.handsOff && w.tracking);
    const box = $("rule-begun");
    box.checked = started;
    box.disabled = !loaded;
    drawWhen($("begin-ask"), waits ? [running] : null, () => {
      if (!waits) return [];
      const line = h("div", "confirm hands-ask" + (running ? "" : " quiet"));
      const msg = h("div", "confirm-msg");
      msg.append(...(running ? rich({ b: "The bracket is running on start.gg" }, ", but hands-off is still waiting: no game is scored until you press Start tournament.")
        : rich({ b: "Before the tournament" }, ": hands-off leaves games alone. Press Start tournament when matches are called.")));
      const row = h("div", "key-row");
      const yes = button("key next", "Start tournament");
      yes.title = "From now on every game is a match, on every Wii with hands-off on. A game being played counts";
      yes.addEventListener("click", () => setBegun(true));
      row.append(yes);
      line.append(msg, row);
      return [line];
    });
  }
  async function setBegun(started) {
    const r = await act("/api/hands-off/tournament", { started }, started ? "Tournament started: every game is a match now" : "Not started: hands-off leaves games alone", "Start tournament");
    if (!r.ok) renderBegin();
  }
  $("rule-begun").addEventListener("change", (e) => setBegun(e.target.checked));

  // ── The Wiis ────────────────────────────────────────────────────────────────
  // Each Wii has its own scoreboard (lib/setups/). The tabs under the header say what
  // each is doing and pick the one this dock changes; what another one asks goes in the
  // lines, answered from any tab. With Main alone there's none of it.

  /** The other tab's countdown, question or unreported set, one line a Wii. */
  const renderWiiLines = guard("other Wiis", () => {
    const slot = $("wii-asks");
    const others = several() ? wiis.setups.filter((w) => w.id !== tab) : [];
    const had = new Map([...slot.children].map((n) => [n.dataset.wii, n]));
    if ([...had.keys()].join() !== others.map((w) => w.id).join()) {
      slot.replaceChildren(...others.map((w) => {
        const line = had.get(w.id) || h("div");
        line.dataset.wii = w.id;
        return line;
      }));
    }
    others.forEach((w, i) => {
      const { says, draw } = wiiLine(w);
      drawWhen(slot.children[i], says && [w.name, says], () => (says ? draw() : []));
    });
    tickAll();
  });

  const NOT_REPORTED_MS = 3000; // a report on its way isn't one that's missing
  const wonAt = new Map();      // set id → when it was first seen won, with nothing reporting it

  /** What a Wii that isn't open has to say: { says: null } for nothing. */
  function wiiLine(w) {
    const { handsOff: x, autoReport: a } = asks.find((s) => s.id === w.id) || {};
    if (a && a.pending) {
      const { ms, ...p } = a.pending;
      return { says: p, draw: () => [countdown(p, w)] };
    }
    const ask = x ? askOf(x, w) : { says: null };
    if (ask.says) return ask;

    const s = w.set;
    const row = s && s.setId && ops ? ops.sets.concat(ops.recent).find((r) => r.setId === String(s.setId)) : null;
    if (!s || !s.won || s.reported || !s.reportable || (row && row.status === "done")) return { says: null };
    if (!wonAt.has(s.setId)) {
      wonAt.set(s.setId, Date.now());
      setTimeout(renderWiiLines, NOT_REPORTED_MS + 50);
    }
    if (Date.now() - wonAt.get(s.setId) < NOT_REPORTED_MS) return { says: null };
    const why = x && x.on ? (x.retrying && x.retrying.error) || x.hold || "" : "";
    return {
      says: ["won", s, why],
      draw: () => {
        const l = s.score[0] > s.score[1] ? 0 : 1;
        const box = h("div", "confirm");
        const msg = h("div", "confirm-msg");
        msg.append(...rich({ b: w.name }, ": ", { b: `${s.names[l] || "?"} beat ${s.names[1 - l] || "?"} ${s.score[l]}–${s.score[1 - l]}` }, ` isn't reported yet${why ? ` (${why})` : ""}. Report it to start.gg?`));
        const keys = h("div", "key-row");
        const yes = button("key next", "Report it");
        yes.addEventListener("click", async () => {
          yes.disabled = true;
          const r = await act("/api/report", { setId: s.setId }, (y) => `Reported: ${y.winnerName} ${y.score}`, "Report failed", w.id);
          yes.disabled = false;
          if (r.ok) fetchSets();
        });
        const see = button("key", `Open ${w.name}`);
        see.title = `${w.name}'s tab, to look at its games first`;
        see.addEventListener("click", () => openTab(w.id));
        keys.append(yes, see);
        box.append(msg, keys);
        return [box];
      },
    };
  }

  /** A Wii whose player can't stay up, and one that's on the network with nothing connected to it, for the lines under the header. */
  function wiiIssues() {
    const down = ((wiis && wiis.setups) || []).filter((w) => w.player && w.player.why)
      .map((w) => ({ id: `player:${w.id}`, level: onStream().includes(w.id) ? "error" : "warn", text: `${w.name}'s player can't run: ${w.player.why}. Until it does, use the Slippi mirror (Settings, Wii, Side setups)`, fix: { label: "Try again", action: "restart-player", input: w.id } }));
    const taken = !wiiLink?.enabled ? [] : ((wiis && wiis.setups) || []).filter((w) => /^Another program/.test(linkOf(w)?.reason || "") && linkOf(w).state !== "off")
      .map((w) => ({ id: `taken:${w.id}`, level: onStream().includes(w.id) ? "error" : "warn", text: `Another program has ${w.name}'s Wii, so its games aren't followed. Quit the Slippi Launcher` }));
    if (!several()) return down.concat(taken);
    return down.concat(taken,wiis.setups.filter((w) => w.unconnected && (w.tracking || onStream().includes(w.id)))
      .map((w) => ({ id: `wii:${w.id}`, level: "warn", text: `${w.name} is on the network and nothing is connected to it, so its games ${w.tracking ? "aren't followed" : "can't be shown"}. In ${wiiLink?.enabled ? "Settings, Wii, Wiis" : "the Slippi Launcher's console page"}, press Connect on ${w.nick}` })));
  }

  async function openTab(id) {
    const r = await api("/api/setups/open", { id });
    if (!r.ok) toast(`Couldn't open it: ${r.error || "no answer from the app"}`, false);
  }

  const tabNodes = new Map(); // setup id → its tab's nodes, changed in place: a push never takes one from under a thumb

  function buildTab(w) {
    const b = button("wii-tab");
    const top = h("span", "wii-tab-top");
    const ui = { b, name: h("span", "wii-tab-name fit"), air: h("span", "chip air", "On air"), say: h("span", "wii-tab-say"), left: h("span", "fit"), score: h("b", ""), right: h("span", "fit") };
    top.append(h("i", "wii-dot"), ui.name, ui.air, ui.say);
    const set = h("span", "wii-tab-set");
    set.append(ui.left, ui.score, ui.right);
    b.append(top, set);
    b.addEventListener("click", () => { if (w.id !== tab) openTab(w.id); });
    return ui;
  }

  // ── Which Wii is on stream ──
  // A key each (lib/setups/on-air.js), and one more for a side without the player
  // camera. One press at a time: while OBS is changing, they wait.

  const airNodes = new Map(); // setup id → { b, bare }: its key, and the one with no camera (null for Main)
  /** Every Wii viewers see, the big one first. */
  const onStream = () => (wiis ? [wiis.onAir, ...(wiis.beside || [])] : []);

  async function putOnAir(id, { sure = false, camera = true } = {}) {
    const w = wiiOf(id);
    const wasAuto = autoOn();
    const r = await api("/api/setups/on-air", { id, sure, camera });
    const on = `on stream${camera ? "" : " with no player camera"}`;
    if (r.ok) return toast((r.already ? `${w.name} is already ${on}` : r.warning ? `${w.name} is ${on}, but ${r.warning}` : `${w.name} is ${on}`) + (wasAuto ? ". Auto is off now" : ""), !r.warning);
    if (!r.confirm) return toast(`Couldn't change it: ${r.error || "no answer from the app"}`, false);
    confirmIn($("air-confirm"), {
      html: rich({ b: w.name }, `: ${r.error}. Put it on anyway?`),
      yes: "Put it on", onYes: () => putOnAir(id, { sure: true, camera }),
    });
  }

  function renderAir(rows) {
    const row = $("air-row");
    row.hidden = !rows.length;
    if ([...airNodes.keys()].join() !== rows.map((w) => w.id).join()) {
      airNodes.clear();
      row.replaceChildren(h("span", "air-label", "On stream"));
      for (const w of rows) {
        const b = button("key air-key");
        b.addEventListener("click", () => putOnAir(w.id));
        const bare = w.id === "main" ? null : button("key air-key air-bare", "No cam");
        bare?.addEventListener("click", () => putOnAir(w.id, { camera: false }));
        airNodes.set(w.id, { b, bare });
        const pair = h("span", "air-one");
        pair.append(b, ...(bare ? [bare] : []));
        row.append(pair);
      }
      row.append(severalKey, autoKey);
    }
    const auto = wiis.auto || {};
    autoKey.hidden = !wiis.auto;
    light(autoKey, !!auto.overlay);
    setTitle(autoKey, auto.overlay ? "The Wiis with a set being played go on stream by themselves. Press to stop, or put a Wii on yourself"
      : "Let the app put the Wiis with a set being played on stream: one alone, or several together. Friendlies setups and closed mirrors are left out");
    const note = $("air-note");
    note.hidden = !rows.length || !auto.overlay || !auto.note;
    if (!note.hidden && note.textContent !== `Auto: ${auto.note}`) note.textContent = `Auto: ${auto.note}`;
    const { changing } = wiis.air || {};
    const many = onStream().length > 1;
    for (const w of rows) {
      const { b, bare } = airNodes.get(w.id);
      const up = !many && w.id === wiis.onAir;
      const on = up && wiis.camera !== false;
      const asks = w.mirror === false ? ". Its mirror is closed, so this asks first" : "";
      if (b.textContent !== w.name) b.textContent = w.name;
      light(b, on);
      b.classList.toggle("busy", changing === w.id);
      b.disabled = !!changing;
      setTitle(b, changing ? "OBS is changing which Wii is on stream"
        : on ? `Viewers see ${w.name}: its game, its sound and its set`
        : up ? `Bring the player camera back beside ${w.name}'s game`
        : many ? `Show viewers ${w.name} by itself${asks}`
        : `Show viewers ${w.name}: OBS goes to its game and its sound, the overlays to its set, and the dock to its tab${asks}`);
      if (!bare) continue;
      light(bare, up && !on);
      bare.disabled = !!changing;
      bare.setAttribute("aria-label", `${w.name}, no player camera`);
      setTitle(bare, changing ? "OBS is changing which Wii is on stream"
        : up && !on ? `Viewers see ${w.name} with no player camera: the side panel fills its place`
        : up ? "Take the player camera off: the side panel fills its place"
        : `Show viewers ${w.name} with no player camera, for a Wii in another room: the side panel fills its place${asks}`);
    }
  }

  $("btn-air-this").addEventListener("click", () => putOnAir(tab));

  // ── What changes by itself (lib/setups/scene-switcher.js) ──
  const autoOn = () => !!(wiis && wiis.auto && wiis.auto.overlay);
  const setAuto = (o, said) => act("/api/setups/auto", o, said, "Couldn't change it");
  const autoKey = button("key air-auto", "Auto");
  autoKey.addEventListener("click", () => setAuto({ overlay: !autoOn() }, autoOn() ? "Auto overlay off: what's on stream stays" : "Auto overlay on"));
  for (const [id, what] of [["scenes-cam", "playerCam"], ["scenes-overlay", "overlay"]]) {
    $(id).addEventListener("change", async (e) => {
      const on = e.target.checked;
      const r = await setAuto({ [what]: on }, `${what === "overlay" ? "Auto overlay" : "Player camera between games"} ${on ? "on" : "off"}`);
      if (!r.ok) e.target.checked = !on;
    });
  }
  const renderScenes = guard("scene switcher", () => {
    const a = wiis && wiis.auto;
    if (!a) return;
    $("scenes-cam").checked = a.playerCam;
    $("scenes-overlay").checked = a.overlay;
    setSum("sum-scenes", [a.playerCam && "Player camera", a.overlay && "Auto overlay"].filter(Boolean).join(", ") || "Off");
    $("scenes-note").textContent = a.playerCam && a.plugin ? "Advanced Scene Switcher is running in OBS, so the player camera is left to it. Take the plugin out and this takes over."
      : a.overlay && a.note ? `Auto overlay: ${a.note}` : a.overlay && !several() ? "Auto overlay starts once there's more than one Wii." : "";
  });

  // Several at once: one big game with the others small beside it. Picked first and
  // put on together; from then on a press changes what's on stream there and then.
  let lineUp = null; // [big, ...small] being picked, or null
  const severalKey = button("key air-key", "Several");
  const airMany = new Map(); // setup id → { shown, big }
  const airGo = button("key mini go", "Show them");
  const airDrop = button("key mini", "Cancel");

  async function putSeveral([id, ...beside]) {
    const r = await api("/api/setups/on-air", { id, beside });
    if (!r.ok) return toast(`Couldn't change it: ${r.error || "no answer from the app"}`, false);
    lineUp = null;
    renderWiis();
    if (r.warning) return toast(`They're on stream, but ${r.warning}`, false);
    toast(`${[id, ...beside].map((x) => wiiOf(x).name).join(", ")} on stream, ${wiiOf(id).name} big`);
  }
  /** A press on the line: what's being picked, or what's on stream. */
  function pickSeveral(list) {
    if (!lineUp) return putSeveral(list);
    lineUp = list;
    renderWiis();
  }
  severalKey.addEventListener("click", () => {
    if (onStream().length > 1) return;
    lineUp = lineUp ? null : [wiis.onAir, ...wiis.setups.map((w) => w.id).filter((id) => id !== wiis.onAir)];
    renderWiis();
  });
  airGo.addEventListener("click", () => putSeveral(lineUp));
  airDrop.addEventListener("click", () => { lineUp = null; renderWiis(); severalKey.focus(); });

  function renderSeveral(rows) {
    const line = $("air-several");
    const many = onStream().length > 1;
    if (many || !rows.length) lineUp = null;
    if (lineUp) lineUp = lineUp.filter((id) => wiiOf(id));
    if (lineUp && lineUp.length < 2) lineUp = null;
    const { changing } = wiis.air || {};
    light(severalKey, many);
    severalKey.setAttribute("aria-expanded", String(many || !!lineUp));
    severalKey.classList.toggle("open", !!lineUp);
    severalKey.disabled = !!changing;
    setTitle(severalKey, many ? "Several Wiis are on stream: change them on the line below, or press a Wii to show it by itself"
      : lineUp ? "Close this without changing the stream"
      : "Show viewers two to four Wiis at once: one big game with its sound, the others small beside it. Pick them first");
    line.hidden = !many && !lineUp;
    if ([...airMany.keys()].join() !== rows.map((w) => w.id).join()) {
      airMany.clear();
      line.replaceChildren();
      for (const w of rows) {
        const ui = { shown: button("key mini"), big: button("key mini air-big", "Big") };
        const pair = h("span", "air-pair");
        const now = () => lineUp || onStream();
        ui.shown.addEventListener("click", () => pickSeveral(now().includes(w.id) ? now().filter((id) => id !== w.id) : [...now(), w.id]));
        // The two trade places, so the rest stay where viewers last saw them.
        ui.big.addEventListener("click", () => {
          const list = now();
          if (list[0] === w.id) return;
          pickSeveral(list.includes(w.id) ? list.map((id) => (id === w.id ? list[0] : id === list[0] ? w.id : id)) : [w.id, ...list]);
        });
        pair.append(ui.shown, ui.big);
        airMany.set(w.id, ui);
        line.append(pair);
      }
      line.append(airGo, airDrop);
    }
    if (line.hidden) return;
    const list = lineUp || onStream();
    for (const w of rows) {
      const { shown, big } = airMany.get(w.id);
      const on = list.includes(w.id), isBig = list[0] === w.id;
      const card = w.mirror === false ? " Its mirror is closed, so it has a score card in place of its game." : "";
      if (shown.textContent !== w.name) shown.textContent = w.name;
      light(shown, on);
      light(big, isBig);
      shown.disabled = !!changing || (on && (isBig || list.length < 3));
      big.disabled = !!changing;
      setTitle(shown, !on ? `Show ${w.name} as well, small.${card}`
        : isBig ? `${w.name} is the big one: make another one big first to take it off.${card}`
        : list.length < 3 ? "Several needs at least two: press a Wii above to show it by itself"
        : `Take ${w.name} off.${card}`);
      setTitle(big, isBig ? `${w.name} is the big one: its sound is heard, and the dock's other overlays follow it` : `Make ${w.name} the big one, with its sound`);
    }
    airGo.hidden = airDrop.hidden = !lineUp;
    airGo.disabled = !!changing;
    setTitle(airGo, "Put these on stream together");
    setTitle(airDrop, "Close this without changing the stream");
  }

  /** What a tab says beside its name: the one thing worth knowing about that Wii now. */
  function tabSays(w) {
    if (!w.tracking) return ["Friendlies", "Its games aren't scored, named or reported"];
    if (w.missing) return ["No folder", `Its folder isn't there: ${w.folder || "none set"}`];
    const why = unlinked(w);
    if (why) return ["Not connected", why];
    if (w.unconnected && !wiiLink?.enabled) return ["Not connected", "It's on the network and nothing is connected to it: press Connect in the Slippi Launcher"];
    if (w.waiting) return [`${w.waiting} to name`, "Sets waiting for a name, under Waiting for a name on its tab"];
    if (w.player && w.player.on) {
      return w.player.why ? ["Player down", `Our own player can't run: ${w.player.why}`]
        : w.player.up ? ["Player ready", "Our own player shows its games: no mirror is needed"] : ["Player starting", "Our own player is starting"];
    }
    if (w.mirror === true) return ["Mirror open", "The Slippi Launcher's mirror of it is open"];
    if (w.mirror === false) return ["Mirror closed", "Its score is kept without a mirror. It needs one to go on stream"];
    return ["", ""];
  }

  const renderWiis = guard("Wiis", () => {
    renderScenes();
    renderBegin();
    const bar = $("wii-tabs");
    const rows = several() ? wiis.setups : [];
    bar.hidden = !rows.length;
    if ([...tabNodes.keys()].join() !== rows.map((w) => w.id).join()) {
      tabNodes.clear();
      rows.forEach((w) => tabNodes.set(w.id, buildTab(w)));
      bar.replaceChildren(...[...tabNodes.values()].map((ui) => ui.b));
    }
    for (const w of rows) {
      const ui = tabNodes.get(w.id);
      const put = (el, text) => { if (el.textContent !== text) el.textContent = text; };
      const [say, why] = tabSays(w);
      const s = w.set;
      const none = !s || !s.names.some(Boolean);
      light(ui.b, w.id === tab);
      ui.b.classList.toggle("live", w.live);
      ui.air.classList.toggle("gone", !onStream().includes(w.id));
      put(ui.name, w.name);
      put(ui.say, say);
      put(ui.left, none ? (s ? "No name yet" : w.tracking ? "No set" : "Just the picture") : s.names[0] || "?");
      put(ui.score, s ? `${s.score[0]}–${s.score[1]}` : "");
      put(ui.right, none ? "" : s.names[1] || "?");
      setTitle(ui.b, `${w.name}${w.live ? ", in a game" : ""}. ${why ? `${why}. ` : ""}${w.id === tab ? "The dock, the hotkeys and the Stream Deck change this one" : "Press to change this one from the dock, the hotkeys and the Stream Deck"}`);
    }

    renderAir(rows);
    renderSeveral(rows);
    const open = rows.find((w) => w.id === tab);
    const off = !!open && !onStream().includes(open.id);
    $("strip").classList.toggle("off-air", off);
    $("off-air").hidden = !off;
    $("score-off").hidden = !off;
    if (off) {
      $("off-air-text").textContent = `${open.name} isn't on stream${open.tracking ? ": this is its own set" : ""}.`;
      $("btn-off-friendlies").hidden = !open.tracking; // the line under this one has the way back
      $("btn-air-this").disabled = !!(wiis.air && wiis.air.changing);
      setTitle($("btn-air-this"), `Show viewers ${open.name}'s game and this set`);
      $("score-off").textContent = `${open.name}, off air`;
    }
    const now = wiiOf(tab);
    const key = $("btn-friendlies");
    key.classList.toggle("gone", !now);
    $("friendlies-line").hidden = !isFriendlies();
    if (now) {
      light(key, !now.tracking);
      setTitle(key, now.tracking ? `Make ${now.name} a friendlies setup: nothing is scored, named or reported, and it can still go on stream`
        : `${now.name} is a friendlies setup. Press to follow its games again`);
      $("friendlies-text").textContent = `${now.name}'s games aren't scored, named or reported. It can still go on stream.`;
    }
    renderSetsOn();
    renderWiiLines();
    renderAlerts();
    renderSides();
  });

  /** The open tab's Wii is a friendlies setup. */
  const isFriendlies = () => { const w = wiiOf(tab); return !!w && !w.tracking; };

  /** A Wii made a friendlies setup, or a tournament one again. It asks in `slot` when that takes a set off its scoreboard. */
  async function setFriendlies(w, on, slot, sure = false) {
    const r = await api("/api/setups/update", { id: w.id, tracking: !on, sure });
    if (r.ok) toast(on ? `${w.name} is a friendlies setup` : `Following ${w.name}'s games again, from its next one`, true);
    else if (r.confirm) {
      confirmIn(slot, {
        html: rich({ b: r.error }, ". It comes off for friendlies."),
        yes: "Friendlies", onYes: () => setFriendlies(w, on, slot, true), onNo: () => renderWiis(),
      });
    } else toast(`Couldn't change that: ${r.error || "no answer from the app"}`, false);
    return r;
  }
  /** Our own player, or the mirror. Asks first when the picture on stream would go black. */
  async function setPlayer(w, on, slot, sure = false) {
    const r = await api("/api/setups/update", { id: w.id, player: on, sure });
    if (r.ok) toast(on ? `${w.name}'s games are drawn by our own player` : `${w.name}'s games are drawn by the Slippi mirror`, true);
    else if (r.confirm) {
      confirmIn(slot, {
        html: rich({ b: r.error }, "."),
        yes: on ? "New player" : "Slippi mirror", onYes: () => setPlayer(w, on, slot, true), onNo: () => renderSides(),
      });
    } else toast(`Couldn't change that: ${r.error || "no answer from the app"}`, false);
    return r;
  }
  $("btn-friendlies").addEventListener("click", () => setFriendlies(wiiOf(tab), !isFriendlies(), $("clear-confirm")));
  $("btn-sets-again").addEventListener("click", () => setFriendlies(wiiOf(tab), false, $("clear-confirm")));

  /**
   * Another tab is open, from here or from another dock: what was half typed or half
   * asked here was about the last one's set, and would land on this one's.
   */
  function turnTo(id) {
    const was = tab;
    tab = id;
    if (!was || was === id) return;
    for (const input of document.querySelectorAll("[data-saved]")) {
      delete input.dataset.dirty;
      delete input.dataset.sending;
      if (document.activeElement === input) input.blur();
    }
    if (renaming) renaming.drop();
    closePicker();
    pendingLoad = choosing = whoWas = null;
    for (const slot of ["report-confirm", "clear-confirm", "earlier-games"]) {
      $(slot).replaceChildren();
      delete $(slot).dataset.says;
    }
    renderAutoReport(null);
    if (status) status = { ...status, currentSet: null, portMapping: null }; // the last tab's, until the app says this one's
    followed = true; // a game already on over there isn't one starting
    renderWiis();
  }

  // ── Side setups ──
  // Settings, Wii: the Wiis beside Main (lib/setups/manage.js).

  let folders = null; // the Wiis connected with no setup, and the Launcher's, once asked for

  async function sideAct(path, body, ok, failed) {
    const r = await act(path, body, ok, failed);
    if (r.ok) folders = null;
    return r;
  }

  async function findFolders() {
    const r = await api("/api/settings/launcher");
    const linked = wiiLink?.enabled ? wiiLink.wiis.filter((w) => !w.setup && w.state === "connected").map((w) => ({ path: w.folder, label: `${w.nick || w.ip} (connected)`, newestMs: null })) : [];
    folders = linked.concat(((r.ok && r.folders) || []).filter((f) => !linked.some((l) => samePath(l.path, f.path))));
    if (!r.ok && !linked.length) toast(r.error || "Couldn't read the Slippi Launcher's settings", false);
    renderSides();
  }

  /** One field of a Wii's row: sent when it's left, put back by Escape or a refusal. */
  function sideField(w, name, label, value, send, attrs = {}) {
    const wrap = h("label", "field");
    const input = h("input", "");
    Object.assign(input, { type: "text", spellcheck: false, autocomplete: "off", ...attrs });
    input.dataset.key = `side:${w.id}:${name}`;
    input.value = value;
    input.dataset.was = value;
    const back = () => { input.value = input.dataset.was; };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") input.blur();
      if (e.key === "Escape") { back(); input.blur(); }
    });
    input.addEventListener("change", async () => {
      const v = input.value.trim();
      if (v === input.dataset.was) return;
      const r = await sideAct("/api/setups/update", { id: w.id, ...send(v) }, `${w.name}: ${label.toLowerCase()} saved`, `Couldn't save the ${label.toLowerCase()}`);
      if (r.ok) input.dataset.was = v;
      else back();
    });
    wrap.append(h("span", "", label), input);
    return wrap;
  }
  const stationOf = (v) => ({ station: v === "" ? null : Number.isInteger(Number(v)) ? Number(v) : v }); // the app says what's wrong with the rest

  function sideRow(w) {
    const row = h("div", "side-row");
    const main = w.id === "main";
    const head = h("div", "side-row-head");
    head.append(h("span", "wii-name fit", w.name));
    if (onStream().includes(w.id)) head.append(h("span", "chip air", "On air"));
    const asks = h("div");
    const flip = (name, label, title, checked, press) => {
      const wrap = h("label", "switch");
      const box = Object.assign(h("input"), { type: "checkbox", checked });
      box.dataset.key = `side:${w.id}:${name}`;
      box.addEventListener("change", async () => {
        const r = await press(box.checked);
        if (!r.ok) box.checked = !box.checked;
      });
      wrap.append(box, h("span", "", label));
      wrap.title = title;
      return wrap;
    };
    const flips = h("span", "side-flips");
    flips.append(
      flip("hands", "Hands-off", w.tracking ? `The app names, reports and clears ${w.name}'s sets by itself` : `Waits while ${w.name} is a friendlies setup`, w.handsOff,
        (on) => act("/api/hands-off", { on }, `Hands-off ${on ? "on" : "off"} for ${w.name}`, "Hands-off", w.id)),
      flip("friendlies", "Friendlies", `Nothing on ${w.name} is scored, named or reported, and it can still go on stream`, !w.tracking,
        (on) => setFriendlies(w, on, asks)));
    if (w.player) {
      flips.append(flip("player", "New player", w.player.on ? `Our own player draws ${w.name}'s games. Off: back to the Slippi Launcher's mirror, which has to be open` : `Draw ${w.name}'s games with our own player, in place of the Slippi Launcher's mirror`, w.player.on,
        (on) => setPlayer(w, on, asks)));
    }
    head.append(flips);
    row.append(head, asks, h("div", "wii-line", [w.folder || "No folder", w.missing && "not there", w.nick && `nickname ${w.nick}`].filter(Boolean).join(" · ")));
    const fields = h("div", "side-fields");
    if (!main) fields.append(sideField(w, "name", "Name", w.name, (name) => ({ name }), { maxLength: 20 }));
    const station = sideField(w, "station", "Station", w.station ? String(w.station) : "", stationOf, { inputMode: "numeric", maxLength: 3, placeholder: "None" });
    station.title = "Its station number on start.gg, if you use them: a set assigned there is tried first";
    fields.append(station);
    if (!main) {
      fields.append(sideField(w, "folder", "Folder", w.folder || "", (folder) => ({ folder })));
      const slot = h("div");
      const off = key("Remove", "ghost mini");
      off.title = `Take ${w.name} off the app. Its replays stay in its folder`;
      off.addEventListener("click", () => removeSide(w, slot));
      row.append(fields, off, slot);
    } else row.append(fields);
    return row;
  }

  /** Always asks: with what's on its scoreboard, when something is. */
  function removeSide(w, slot) {
    const go = () => sideAct("/api/setups/remove", { id: w.id, sure: true }, `${w.name} removed. Its replays are still in its folder`, `Couldn't remove ${w.name}`);
    const { set } = wiiOf(w.id) || w; // as it is now, not when the row was drawn
    const s = set && !set.reported ? set : null;
    const on = s && (s.names.some(Boolean) ? vs(s.names) : "Games with no name");
    confirmIn(slot, {
      html: on ? rich({ b: on }, ` ${s.names.some(Boolean) ? "is" : "are"} on its scoreboard, not reported. Remove `, { b: w.name }, " anyway? Its replays stay.")
        : rich("Remove ", { b: w.name }, "? Its replays stay in its folder."),
      yes: "Remove it",
      onYes: go,
    });
  }

  const renderSides = guard("side setups", () => {
    if (!wiis) return;
    const { blocked, room, aside } = wiis;
    const n = wiis.setups.length;
    setSum("sum-sides", aside.length ? `${aside.join(", ")} set aside` : n > 1 ? `${n} Wiis` : "Main only");
    // The names and scores change all night; the rows only when what they hold does.
    const kept = wiis.setups.map(({ id, name, folder, nick, station, tracking, handsOff, missing, player }) => ({ id, name, folder, nick, station, tracking, handsOff, missing, player: player && player.on }));
    const list = $("sides-list");
    if (!list.contains(document.activeElement) && !list.querySelector(".confirm")) drawWhen(list, [kept, onStream()], () => wiis.setups.map(sideRow));

    const why = blocked || (room ? "" : "That's all four: Main and three more.");
    $("sides-note").textContent = [aside.length ? `${aside.join(" and ")} ${aside.length > 1 ? "come" : "comes"} back when this is cleared.` : "", why,
      !wiiLink?.enabled && wiis.setups.some((w) => w.player) && "New player draws a Wii's games by itself: it needs Connect in the Slippi Launcher, not Mirror."].filter(Boolean).join(" ");
    $("side-add").classList.toggle("gone", !!why);
    const free = folders && folders.filter((f) => !wiis.setups.some((w) => w.folder && samePath(w.folder, f.path)));
    drawWhen($("side-folders"), free, () => (!free ? [] : free.length ? free.slice(0, 8).map((f) => {
      const b = key(f.label, "mini");
      b.dataset.key = `side-folder:${f.path}`;
      b.title = f.path + (f.newestMs ? `, newest replay ${new Date(f.newestMs).toLocaleString()}` : ", no replays yet");
      b.addEventListener("click", () => { $("side-folder").value = f.path; $("side-name").focus(); });
      return b;
    }) : [h("span", "u-note", "No other Wii's folder on this PC. Connect the Wii first, under Wiis.")]));
  });

  $("sides-list").addEventListener("focusout", () => setTimeout(renderSides)); // what changed while it was being typed in
  $("btn-side-find").addEventListener("click", findFolders);
  $("btn-side-add").addEventListener("click", async () => {
    const folder = $("side-folder").value.trim();
    if (!folder) return toast("Pick its folder first", false);
    $("btn-side-add").disabled = true;
    const name = $("side-name").value.trim();
    const r = await sideAct("/api/setups/add", { folder, ...(name && { name }), ...stationOf($("side-station").value.trim()) }, "Added. It has a tab at the top now", "Couldn't add it");
    $("btn-side-add").disabled = false;
    if (r.ok) for (const id of ["side-folder", "side-name", "side-station"]) $(id).value = "";
    renderSides();
  });

  // ── This device ─────────────────────────────────────────────────────────────
  // How the dock is on this screen: kept in this browser, never in the layout.

  const DEVICE_KEY = "dock.device";
  const device = { roomy: !!window.matchMedia?.("(pointer: coarse)").matches, steps: true, follow: false, locked: false };
  try { Object.assign(device, JSON.parse(store(DEVICE_KEY))); } catch (_) { /* unreadable: as it starts */ }

  function setDevice(change) {
    Object.assign(device, change);
    store(DEVICE_KEY, JSON.stringify(device));
    renderDevice();
    renderNext();
    queueFit();
  }

  function renderDevice() {
    document.body.classList.toggle("roomy", device.roomy);
    for (const b of $("device-size").children) {
      const on = (b.dataset.value === "roomy") === device.roomy;
      light(b, on);
      b.setAttribute("aria-pressed", String(on));
    }
    for (const name of ["steps", "follow", "locked"]) $(`device-${name}`).checked = device[name];
    for (const c of ["ico", "ico-lock"]) $("btn-edit").classList.toggle(c, device.locked);
  }

  $("device-size").addEventListener("click", (e) => {
    const b = e.target.closest(".key");
    if (b) setDevice({ roomy: b.dataset.value === "roomy" });
  });
  for (const name of ["steps", "follow", "locked"]) {
    $(`device-${name}`).addEventListener("change", (e) => setDevice({ [name]: e.target.checked }));
  }

  // ── The pages ───────────────────────────────────────────────────────────────

  // Read when looked at: none of these is pushed, or not all of it.
  const onShown = {
    upnext: () => renderSets(),
    clips: () => renderClipper(status && status.clipper),
    tournaments: () => { if (!tours) fetchTournaments(); },
    sets: () => { if (!browse) fetchBrowse(); },
    ops: () => { if (ops) renderOps(); },
    roster: () => fetchRoster(),
    players: () => { if (!playersFetched) fetchPlayers(); },
    crew: () => { if (!savedCrews) fetchSavedCrews(); },
    soonvideo: () => fetchSoonVideos(),
    art: () => fetchArt(),
    wiinet: () => fetchWiiNet(),
    wiis: () => fetchWiiLink(),
    sides: () => renderSides(),
    theme: () => fetchSetup(),
    sources: () => fetchSetup(),
    hotkeys: () => fetchSetup(),
    phone: () => fetchSetup(),
    machine: () => fetchSetup(),
  };
  const pages = window.DockPages({ guard, api, act, toast, confirmIn, store, button, finder, focusFirst, setFold, fitNames, onShown, device,
    onPlaced: () => { renderNext(); renderHands(); renderBairTvGuarded(); }, // which keys and blocks are in sight
    isFolded: (card) => !!folds[card.dataset.foldKey] });

  // ── Wiring ──────────────────────────────────────────────────────────────────

  const ov = window.Overlay.connect({ tag: "dock", namespace: "/dock" });

  // Said before anything of that tab's, so what follows is drawn for it.
  ov.on("tab", (t) => turnTo(t.id));
  ov.on("setups", (v) => { wiis = v; renderWiis(); renderWiiLink(); renderWiiLed(); });
  ov.on("asks", (list) => {
    asks = list;
    for (const { id, name, handsOff, autoReport } of list) {
      for (const [kind, said] of [["hands", handsOff && handsOff.said], ["report", autoReport && autoReport.last]]) {
        if (isNews(id, kind, said)) toast(`${name}: ${said.text}`, said.ok);
      }
      if (autoReport && autoReport.pending) endsAt[id] = Date.now() + autoReport.pending.ms;
    }
    const open = choosing || whoWas;
    const theirs = open && open.wii && list.find((s) => s.id === open.wii);
    if (open && open.wii && !(theirs && theirs.handsOff && ["unsure", "naming"].includes(theirs.handsOff.state))) choosing = whoWas = null;
    renderWiiLines();
  });

  let onAirKey = null;
  ov.select("scoreboard", (now) => {
    // It asked about someone who isn't there now: another set, or the sides switched.
    if (renaming && inSlot(now, renaming.side, renaming.index) !== renaming.who) renaming.drop();
    sb = now;
    renderStrip();
    renderStreamMark();
    renderBairTvGuarded();
    renderRules();
    renderPicker();
    renderCrewTab();
    renderHands();
    // The Player list with no search lists who's on the scoreboard; it follows
    // a new set, unless a player is open in the editor.
    const who = sb ? sb.sides.map((s) => s.players.map((p) => `${p.playerId}:${p.tag}`).join(",")).join("|") : "";
    if (who !== onAirKey) {
      onAirKey = who;
      if (playersFetched && editingRef == null && !playerFind.text() && !playerFind.all) fetchPlayers();
    }
  });

  ov.select("casters", onCasters);

  let eventSlug;
  ov.select("tournament", (t) => {
    renderTournament(t || {});
    // A different event is a different set list.
    const slug = (t && t.eventSlug) || "";
    if (eventSlug !== undefined && slug !== eventSlug) {
      fetchSets();
      if (browse) { browseOpen.clear(); fetchBrowse(); }
      if (rosterFetched) fetchRoster();
    }
    eventSlug = slug;
  });

  ov.select("view", (v) => { view = v; renderBracketTab(); renderCamera(); });
  ov.select("bracket", (b) => { bracket = b; renderBracketTab(); renderCamera(); });
  ov.select("bracketShot", (s) => { shot = s; renderCamera(); });
  ov.select("statsConfig", (c) => { statsCfg = c; renderStats(); });
  ov.select("statsShot", (s) => { statsShot = s; renderStats(); });
  ov.select("setStats", (d) => { statsData = d; renderStats(); });
  ov.select("setRules", (r) => { setRules = r; renderRules(); renderNext(); });

  ov.on("status", (s) => {
    status = s;
    statusAt = Date.now();
    document.body.classList.remove("stale");
    renderHealth();
    renderPorts();
    renderActions();
    renderClipper(s && s.clipper);
    renderObs(s && s.obsHealth);
    renderAlerts();
  });

  // The app sends the running game again when the ports are swapped, and to a
  // dock whose connection came back: neither is a game starting.
  ov.on("game:start", () => {
    gameLive = true;
    renderLamp();
    if (!followed) pages.follow("game");
    followed = true;
  });
  ov.on("game:end", () => { gameLive = followed = false; renderLamp(); });
  ov.on("set-reported", () => pages.follow("report"));
  ov.on("clip:saved", (c) => toast(`Clip saved${c && c.playerName ? ` — ${c.playerName}` : ""}`, true));
  // Another dock (a phone) switched the theme.
  ov.on("theme", (t) => {
    if (!setup || !t || !t.pack) return;
    setup.theme = t.pack;
    renderSetup();
  });
  ov.on("clip:error", (c) => toast(`Clip failed: ${(c && c.error) || "OBS didn't save it"}`, false));
  // A crew game that changed no stocks, or started with a side nobody sent in for.
  ov.on("crew:notice", (n) => toast((n && n.text) || "Crew battle: check the stocks", !!(n && n.ok)));
  ov.on("settings", (st) => { settingsState = st; renderSettings(); renderFill(); });
  ov.on("wii-network", (v) => { wiiNet = v; renderWiiNet(); });
  ov.on("wii-link", (v) => { wiiLink = v; renderWiiLink(); renderWiiLed(); renderWiis(); renderAlerts(); });
  ov.on("replays", (r) => { replays = r; renderReplays(); });
  ov.on("bracket-ops", (o) => { ops = o; renderOps(); renderSets(); renderActions(); renderWiiLines(); });
  ov.on("auto-report", renderAutoReport);
  ov.on("hands-off", (x) => {
    const news = isNews(tab, "hands", x.said);
    const undo = JSON.stringify(hands && hands.undo) !== JSON.stringify(x.undo);
    hands = x;
    // Answered on another dock, or dropped: what was being picked here is gone.
    const open = choosing || whoWas;
    if (open && !open.wii && (open.id ? !x.waiting.some((w) => w.id === open.id) : !["unsure", "naming"].includes(x.state))) choosing = whoWas = null;
    renderHands();
    if (undo) renderReplays(); // its Wrong set key
    if (news) toast(x.said.text, x.said.ok);
  });
  ov.on("players-fill", (f) => {
    const news = filledAt !== null && !f.running && f.at !== filledAt;
    filling = f;
    filledAt = f.at || 0;
    renderFill();
    if (!news) return;
    if (playersFetched) fetchPlayers();
    if (rosterFetched) fetchRoster();
  });
  ov.on("bair-channel", (b) => { bair = b; renderBair(); renderSoon(); });
  ov.on("bair-auto", (a) => { bairAuto = a; renderBair(); });
  ov.on("bair-replay", (r) => { bairReplay = r; renderBair(); });
  ov.on("clip-tv", (r) => { clipTv = r; renderClipQueue(); });
  ov.on("series", (s) => {
    setSeries(s && s.series);
    if (setup) renderThemes();
    renderStats();
  });
  ov.on("dock-layout", ({ layouts }) => pages.setLayouts(layouts));
  ov.on("bair-tv", (t) => { bairTv = t; renderBairTvGuarded(); });
  ov.on("bair-casters", (t) => { bairCasters = t; renderBairTvGuarded(); });
  ov.on("bair-soon", (x) => { soon = x; renderSoon(); renderBairTvGuarded(); });
  // The app read a change into the set list (a report's next set, start.gg's
  // lists catching up): Up next fetches it now. A hidden dock fetches when shown.
  let setsStale = false;
  ov.on("sets:changed", () => {
    if (document.visibilityState === "visible") { fetchSets(); if (browse) fetchBrowse(); }
    else setsStale = true;
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !setsStale) return;
    setsStale = false;
    fetchSets();
    if (browse) fetchBrowse();
  });

  if (ov.socket) {
    ov.socket.on("connect", () => document.body.classList.remove("offline"));
    ov.socket.on("disconnect", () => {
      document.body.classList.add("offline");
      // Whatever was live is unknown until the app is back; it re-sends the game.
      gameLive = false;
      renderLamp();
    });
  }

  // The status heartbeat is 5s; well past that, the app is up but not talking.
  setInterval(() => {
    if (statusAt && Date.now() - statusAt > STALE_MS) document.body.classList.add("stale");
  }, 3000);

  document.querySelectorAll("[data-block]").forEach((card) => {
    const id = card.dataset.block;
    foldable(card, id, (open) => {
      if (id === "score") pages.renderScoreLine();
      if (open) onShown[id]?.();
    });
  });
  wireProxies();
  tooltips();
  catchPresses();

  renderDevice();
  renderCasters();
  renderCrewDraft();
  renderCrewTab();
  pages.start();
  fetchSetup(); // the bound chords, for the keys' titles
  fetchSets();
  setInterval(() => { if (document.visibilityState === "visible") fetchSets(); }, SETS_POLL_MS);

  // For tests, and for poking at the console from the dock's devtools.
  window.Dock = {
    get scoreboard() { return sb; },
    get status() { return status; },
    get gameLive() { return gameLive; },
    get tab() { return tab; },
    get wiis() { return wiis; },
    get picking() { return picking; },
    get sets() { return sets; },
    get players() { return players; },
    get casterDraft() { return casterDraft; },
    get crewDraft() { return crewDraft; },
    get savedCrews() { return savedCrews; },
    get setup() { return setup; },
    get replays() { return replays; },
    get stats() { return { config: statsCfg, shot: statsShot, data: statsData }; },
    openPicker, openMainPicker, closePicker, pick, fetchSets, fetchPlayers, fetchSetup, CLIP_FIELDS,
    openBlock: pages.openBlock, closeSheet: pages.closeSheet, goTo: pages.goTo, isShown: pages.isShown,
  };
})();
