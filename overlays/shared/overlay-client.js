/**
 * overlay-client.js — the runtime every overlay page loads.
 *
 *   <script src="/socket.io/socket.io.js"></script>
 *   <script src="/o/shared/overlay-client.js"></script>
 *
 *   const ov = Overlay.connect({ tag: "scoreboard" });
 *   ov.select("scoreboard", (sb, prev) => { … });   // runs when that path changes
 *   ov.on("game:start", (game) => { … });          // relayed events
 *   ov.ready.then(() => { … });                    // first state drawn, fonts in
 *
 * The page fades in by itself: `body` starts at opacity 0 (overlay.css) and
 * gets `.ready` once the first state has been drawn and the fonts have loaded,
 * so a page can't stay invisible waiting on a push it missed. `?animate=false` adds
 * `body.no-animate`, which overlay.css uses to skip every entrance.
 *
 * A theme switch from the dock (`theme`) fades the page out and reloads it,
 * so it comes back exactly as a freshly added source would in the new pack.
 * connect() follows it; a page that never connects calls followTheme().
 *
 * The state mirror at the top has no DOM in it, so tests/overlay-patch.test.js
 * runs this same file under Node.
 */
(function (root) {
  "use strict";

  // ── State mirror ────────────────────────────────────────────────────────────

  function getPath(obj, path) {
    if (!path) return obj;
    return String(path).split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
  }

  const rootOf = (path) => (path ? String(path).split(".")[0] : "");

  function setPath(obj, path, value) {
    const keys = String(path).split(".");
    let o = obj;
    for (const k of keys.slice(0, -1)) {
      if (o[k] == null || typeof o[k] !== "object") o[k] = {};
      o = o[k];
    }
    o[keys[keys.length - 1]] = value;
  }

  /**
   * The client's copy of the app's state, fed by state:full / state:patch.
   * A selector runs only when the JSON of its path changes, so a casters
   * edit never re-runs (and re-animates) the scoreboard.
   *
   * @param {{ requestResync: () => void }} hooks
   */
  function createMirror(hooks) {
    let state = null;
    let rev = -1;
    const selectors = [];

    function run(sel) {
      const now = getPath(state, sel.path);
      const json = JSON.stringify(now === undefined ? null : now);
      if (json === sel.json) return;
      const prev = sel.value;
      sel.json = json;
      sel.value = now;
      try {
        sel.fn(now, prev);
      } catch (err) {
        // One broken renderer must not stop the others (or the next patch).
        console.error(`[overlay] selector "${sel.path}" threw`, err);
      }
    }

    return {
      get state() { return state; },
      get rev() { return rev; },

      /** A complete state. Always accepted — the server may have restarted. */
      full(msg) {
        state = msg;
        rev = msg.rev;
        selectors.forEach(run);
      },

      /** @returns {"applied"|"stale"|"gap"} */
      patch(msg) {
        if (state === null || msg.from > rev) {
          hooks.requestResync();
          return "gap";
        }
        if (msg.rev <= rev) return "stale"; // a state:full newer than this already landed
        state = { ...state, rev: msg.rev };
        const touched = new Set();
        for (const op of msg.ops) {
          setPath(state, op.path, op.value);
          touched.add(rootOf(op.path));
        }
        rev = msg.rev;
        // Only the selectors under a section that changed: comparing one means
        // stringifying its value, and the bracket's is the size of every page.
        selectors.forEach((sel) => { if (!sel.root || touched.has(sel.root)) run(sel); });
        return "applied";
      },

      select(path, fn) {
        const sel = { path, root: rootOf(path), fn, json: undefined, value: undefined };
        selectors.push(sel);
        if (state !== null) run(sel);
      },
    };
  }

  // ── Assets ──────────────────────────────────────────────────────────────────

  /** A character's stock icon: { codename, skin } → url, or null. */
  function icon(character) {
    if (!character || !character.codename) return null;
    const skin = String(Number(character.skin) || 0).padStart(2, "0");
    return `/assets/icons/chara_2_${character.codename}_${skin}.png`;
  }

  const api = { createMirror, icon };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
    return;
  }

  // ── Browser ─────────────────────────────────────────────────────────────────

  const params = new URLSearchParams(root.location.search);
  const param = (name) => params.get(name);

  function onBody(fn) {
    if (document.body) fn(document.body);
    else document.addEventListener("DOMContentLoaded", () => fn(document.body));
  }

  if (param("animate") === "false") onBody((b) => b.classList.add("no-animate"));

  /**
   * @param {{ tag?: string, namespace?: string }} [opts]
   */
  function connect(opts = {}) {
    const tag = opts.tag || "overlay";
    const handlers = {};
    let socket = null;

    const mirror = createMirror({
      requestResync: () => socket && socket.emit("state:resync"),
    });

    let markReady;
    const ready = new Promise((r) => { markReady = r; });
    let drawn = false;

    if (typeof root.io !== "function") {
      console.error(`[${tag}] socket.io client missing — is the app running?`);
    } else {
      const namespace = opts.namespace || "/overlay";
      // The page says which it is, so the app can tell an OBS browser source
      // that never loaded from one that did (lib/obs-health.js).
      socket = root.io(namespace, { auth: { page: pagePath() } });
      socket.on("state:full", (msg) => {
        mirror.full(msg);
        if (!drawn) {
          drawn = true;
          reveal().then(markReady);
        }
      });
      socket.on("state:patch", (msg) => {
        if (mirror.patch(msg) === "gap") console.warn(`[${tag}] missed an update — resyncing`);
      });
      // Overlays only: the dock hears `theme` too, and must not reload away a draft.
      if (namespace === "/overlay") socket.on("theme", reloadForTheme);
      socket.on("connect", () => console.log(`[${tag}] connected`));
      socket.on("disconnect", () => console.warn(`[${tag}] disconnected — keeping the last state`));
      // Each handler on its own, like the selectors: one that throws doesn't stop the rest.
      socket.onAny((event, payload) => (handlers[event] || []).forEach((fn) => {
        try { fn(payload); } catch (err) { console.error(`[${tag}] a ${event} handler threw`, err); }
      }));
    }

    return {
      select: mirror.select,
      on(event, fn) { (handlers[event] = handlers[event] || []).push(fn); },
      get state() { return mirror.state; },
      ready,
      socket,
    };
  }

  /**
   * Fonts in, one frame painted, then fade the page in. connect() calls it on
   * the first state; a page with no state to wait for (highlights) calls it
   * itself.
   */
  async function reveal() {
    try { await document.fonts.ready; } catch (_) { /* draw anyway */ }
    await new Promise((r) => requestAnimationFrame(() => r()));
    onBody((b) => b.classList.add("ready"));
  }

  // ── Motion ──────────────────────────────────────────────────────────────────
  //
  // The script half of overlay.css's motion tokens: everything that appears
  // rises a few px, settles on --ease-out and pulls into focus from a slight
  // blur; everything that leaves goes on the same curve, quickly — fast
  // first, so a hide answers at once. Theme-agnostic on purpose — a pack
  // changes colours and type, never how things move.
  //
  // Every keyframe moves `transform` alone. Nothing rests on it: a centring
  // or a mirror is the individual `translate` / `scale` property, and so is
  // squeeze()'s narrowing, which the browser applies before `transform` (the
  // same convention as overlay.css's entrances). The computed filter is kept,
  // with the blur appended so the two lists still interpolate. Both ends of a
  // keyframe pair carry the same functions.

  const EASE_FALLBACK = {
    out:    "cubic-bezier(0.16, 1, 0.3, 1)",
    spring: "linear(0, 0.0021 0.8%, 0.0083 1.5%, 0.0315 3%, 0.0738 4.8%, 0.1292 6.5%, 0.1844 8%, 0.2551 9.8%, 0.5267 16%, 0.6404 18.8%, 0.7524 21.8%, 0.8413 24.5%, 0.9158 27.3%, 0.9758 30%, 1.0219 32.8%, 1.0551 35.5%, 1.074 37.8%, 1.0872 40.3%, 1.0939 43%, 1.0942 45.8%, 1.0833 50.7%, 1.0259 65.5%, 1.0027 74.3%, 0.9952 79.5%, 0.9916 85%, 1)",
  };

  // The tokens are read once, when the stylesheet is there to answer: they
  // can't change under a page (a theme switch reloads it), and every read is a
  // forced style recalc — a cascade that asked per beat recalculated the
  // page's style once for every animate() it had just started.
  const curves = {};
  let tempo = 0;

  /** overlay.css's --ease-<name>, so CSS and script move on the same curves. */
  function ease(name) {
    if (curves[name]) return curves[name];
    try {
      const v = getComputedStyle(document.documentElement).getPropertyValue(`--ease-${name}`);
      if (v && v.trim()) return (curves[name] = v.trim());
    } catch (_) { /* no stylesheet yet */ }
    return EASE_FALLBACK[name] || "ease";
  }

  const TEMPO_FALLBACK = 1.5;

  /**
   * A duration at overlay.css's --motion-tempo, so one token slows every
   * animation, CSS and script alike. Write durations at tempo 1.
   */
  function ms(n) {
    if (!tempo) {
      let t = NaN;
      try {
        t = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--motion-tempo"));
      } catch (_) { /* no stylesheet yet */ }
      if (!(t > 0)) return n * TEMPO_FALLBACK;
      tempo = t;
    }
    return n * tempo;
  }

  const still = () => !document.body || document.body.classList.contains("no-animate");
  const canAnimate = (el) => Boolean(el && el.animate) && !still();

  /**
   * The transform and filter `el` rests at. Read it with nothing animating on
   * it. The transform is an inline one a page set itself, if any (the rest
   * use the individual properties, which a pose never touches).
   */
  function restOf(el) {
    const cs = getComputedStyle(el);
    const filter = cs.filter && cs.filter !== "none" ? cs.filter : "";
    return { transform: el.style.transform || "", filter };
  }

  /**
   * One keyframe: `el` at rest, moved by { x, y, scale, blur, opacity }.
   * @param {{ transform: string, filter: string }} rest — from restOf()
   */
  function pose(rest, { x = 0, y = 0, scale = 1, blur = 0, opacity = 1 } = {}) {
    return {
      opacity: String(opacity),
      transform: `${rest.transform} translate(${x}px, ${y}px) scale(${scale})`.trim(),
      filter: `${rest.filter} blur(${blur}px)`.trim(),
    };
  }

  const TIMING_KEYS = new Set(["offset", "easing", "composite"]);

  /**
   * el.animate() for poses: the blur on an animation of its own. Chrome
   * composites no animation whose filter moves pixels (a blur), so a pose's
   * transform and opacity would tick on the main thread with it and stutter
   * whenever the page is busy (a popup building, fonts landing). Split, they
   * run on the compositor and only the blur's radius is the main thread's. A
   * filter that's the same in every keyframe is the element's own (a pose
   * with no blur): dropped rather than animated, so a card's move is all
   * compositor. The caller sees one animation, the move: cancelling or
   * finishing it does the same to the blur, which shares its timing.
   */
  function play(el, frames, opts) {
    const filters = frames.map((f) => f.filter);
    if (filters.every((f) => f === undefined)) return el.animate(frames, opts);
    const move = frames.map(({ filter, ...rest }) => rest);
    if (filters.every((f) => f === filters[0])) return el.animate(move, opts);
    if (!move.some((f) => Object.keys(f).some((k) => !TIMING_KEYS.has(k)))) return el.animate(frames, opts);
    const anim = el.animate(move, opts);
    const blur = el.animate(frames.map(({ filter, offset, easing }) => {
      const f = {};
      if (filter !== undefined) f.filter = filter;
      if (offset !== undefined) f.offset = offset;
      if (easing !== undefined) f.easing = easing;
      return f;
    }), opts);
    const cancel = anim.cancel;
    anim.cancel = function () { blur.cancel(); return cancel.call(anim); };
    const finish = anim.finish;
    if (finish) anim.finish = function () { if (blur.finish) blur.finish(); return finish.call(anim); };
    return anim;
  }

  // The one text motion: everything that changes or comes and goes — text,
  // a chip, a pill, a card, a character icon, a side-panel row — leaves
  // drifting up and out of focus, and arrives rising from below into focus.
  // One vocabulary, so two changes landing together move as one.
  const TEXT = Object.freeze({
    out:   Object.freeze({ y: -6, blur: 3 }),
    in:    Object.freeze({ y: 8, blur: 4 }),
    outMs: 160,
    inMs:  480,
  });

  // A swap is out → draw → in, in the text motion (`lift`). A number uses reel().
  // `phosphor` is text on a screen (Bair's CRTs): it dims out and blooms back
  // in where it stands, with no drift — light, not paper.
  const SWAPS = {
    lift: { out: TEXT.out, in: TEXT.in },
    phosphor: { out: Object.freeze({ blur: 2 }), in: Object.freeze({ blur: 3, scale: 1.02 }) },
  };
  const SWAP_OUT_MS = TEXT.outMs;
  const SWAP_IN_MS  = TEXT.inMs;

  // presence(): something that comes and goes whole (a chip, a pill, a card) —
  // the same motion as a swap's two halves.
  const SHOW = { from: TEXT.in,  ms: TEXT.inMs };
  const HIDE = { to:   TEXT.out, ms: TEXT.outMs };

  // ── Glide ───────────────────────────────────────────────────────────────────
  //
  // Content pushed aside by something appearing, leaving or changing width
  // beside it — a name when the character icon arrives, a tag when a sponsor
  // comes in — slides to its new place instead of jumping (FLIP). A page
  // names what can be pushed with Overlay.glide(...nodes); every layout change
  // the runtime makes (a swap's draw, presence()'s class, a reel's width) is
  // measured around, and whatever it moved slides back from where it was
  // drawn, in the text motion's entrance time and curve.
  //
  // The slide is the `translate` property, added to whatever the box rests
  // at (composite "add": a centring's -50% stays): it runs on the compositor
  // and moves no layout, and a swap or presence animating `transform` on the
  // same box composes with it rather than replacing it.

  const glided = new Set();

  /** Let these boxes slide when the runtime moves them. */
  function glide(...nodes) {
    for (const el of nodes.flat()) if (el) glided.add(el);
  }

  /** How far a running slide still holds `el` from its place: [dx, dy]. */
  function slideLeft(el) {
    const g = el.__ovGlide;
    if (!g) return [0, 0];
    let p = 1;
    try { p = g.anim.effect.getComputedTiming().progress; } catch (_) { /* no timing: done */ }
    const k = p == null ? 0 : 1 - p;
    return [g.dx * k, g.dy * k];
  }

  /** Where `el` is drawn (x, y) and where layout puts it (lx, ly). */
  function placeOf(el) {
    const lx = el.offsetLeft, ly = el.offsetTop;
    const [dx, dy] = slideLeft(el);
    return { parent: el.offsetParent, x: lx + dx, y: ly + dy, lx, ly };
  }

  /** Measure the boxes that can slide, before the runtime changes layout. */
  function glideFrom() {
    if (!glided.size || still()) return null;
    const before = new Map();
    for (const el of glided) {
      if (el.isConnected === false) { glided.delete(el); continue; }
      if (el.offsetParent) before.set(el, placeOf(el));
    }
    return before.size ? before : null;
  }

  /** …and slide each one the change moved, from where it was drawn. */
  function glideTo(before) {
    if (!before) return;
    for (const [el, b] of before) {
      if (!el.offsetParent || el.offsetParent !== b.parent) continue;
      const now = placeOf(el);
      // Not moved by this change: a slide already running carries on.
      if (Math.abs(now.lx - b.lx) < 1 && Math.abs(now.ly - b.ly) < 1) continue;
      if (el.__ovGlide) el.__ovGlide.anim.cancel();
      const dx = b.x - now.lx, dy = b.y - now.ly;
      const anim = el.animate(
        [{ translate: `${dx}px ${dy}px` }, { translate: "0px 0px" }],
        { duration: ms(TEXT.inMs), easing: ease("out"), composite: "add" });
      const g = el.__ovGlide = { anim, dx, dy };
      anim.finished.then(() => { if (el.__ovGlide === g) el.__ovGlide = null; }, () => {});
    }
  }

  function stopSwap(el) {
    if (el.__ovAnim) el.__ovAnim.cancel();
    el.__ovAnim = null;
    el.__ovPhase = null;
    el.__ovRender = null;
  }

  // ── Theme switch ────────────────────────────────────────────────────────────

  const THEME_FADE_MS = 450;
  let reloading = false;

  /**
   * Fade out, then reload. A reload rather than swapping stylesheets in place:
   * the old pack's tokens and @font-face would linger under the new one, and
   * every measured fit (squeeze, fitText, the bracket's scale) would be stale.
   * The /o/ files are served with max-age=0, so the reload revalidates
   * theme.css and gets the new @import.
   */
  function reloadForTheme() {
    if (reloading) return;
    reloading = true;
    const body = document.body;
    if (!body || !body.animate || body.classList.contains("no-animate")) return root.location.reload();
    const fade = body.animate([{ opacity: getComputedStyle(body).opacity }, { opacity: 0 }],
      { duration: ms(THEME_FADE_MS), easing: ease("out"), fill: "forwards" });
    // The fade's end or a timer, whichever comes first: a source that isn't
    // painting never ends the fade, and would keep the old pack until it was
    // next on air, then reload there.
    let gone = false;
    const go = () => { if (!gone) { gone = true; root.location.reload(); } };
    fade.finished.then(go, go);
    setTimeout(go, ms(THEME_FADE_MS));
  }

  function pagePath() {
    const loc = root.location || {};
    return (loc.pathname || "") + (loc.search || "");
  }

  /** For a page that never connects (highlights): listen for the theme alone. */
  function followTheme() {
    if (typeof root.io !== "function") return;
    root.io("/overlay", { auth: { page: pagePath() } }).on("theme", reloadForTheme);
  }

  // ── DOM helpers ─────────────────────────────────────────────────────────────

  /**
   * Replace an element's content with an exit → render → entrance, but only
   * when `key` differs from what it last showed. The first render is instant
   * (the page's own entrance animation covers it).
   *
   * A change that lands while the old content is still leaving doesn't
   * restart anything: the exit already under way draws whatever is newest
   * when it ends, so a burst of pushes is one swap. One that lands during
   * the entrance leaves from wherever the opacity is.
   *
   * @param {Element} el
   * @param {string} key — identity of the content; same key = no-op
   * @param {(el: Element) => void} render
   * @param {{ motion?: "lift" | "phosphor" }} [opts]
   * @returns {boolean} whether anything changed
   */
  function swap(el, key, render, opts = {}) {
    if (!el) return false;
    key = String(key);
    if (el.__ovKey === key) return false;
    const first = el.__ovKey === undefined;
    el.__ovKey = key;

    if (first || !canAnimate(el)) {
      stopSwap(el);
      render(el);
      return true;
    }
    el.__ovRender = render;
    if (el.__ovPhase === "out") return true;

    const m = SWAPS[opts.motion] || SWAPS.lift;
    const from = getComputedStyle(el).opacity;
    if (el.__ovAnim) el.__ovAnim.cancel();
    const rest = restOf(el);
    const out = el.__ovAnim = play(el,
      [pose(rest, { opacity: from }), pose(rest, { ...m.out, opacity: 0 })],
      { duration: ms(SWAP_OUT_MS), easing: ease("out"), fill: "forwards" });
    el.__ovPhase = "out";

    out.finished.then(() => {
      if (el.__ovAnim !== out) return;
      const draw = el.__ovRender;
      el.__ovRender = null;
      const before = glideFrom();
      if (draw) draw(el);
      // Off before reading the rest pose — it holds the blur. Same task as
      // the entrance below, so no frame is painted in between.
      out.cancel();
      const back = restOf(el); // the render may have re-squeezed it
      const enter = el.__ovAnim = play(el,
        [pose(back, { ...m.in, opacity: 0 }), pose(back)],
        { duration: ms(SWAP_IN_MS), easing: ease("out") });
      el.__ovPhase = "in";
      glideTo(before);
      enter.finished.then(() => { if (el.__ovAnim === enter) { el.__ovAnim = null; el.__ovPhase = null; } }, () => {});
    }, () => {});
    return true;
  }

  /**
   * Draw now, with no animation, and remember `key` as what `el` shows, so a
   * later swap() animates only a real change. For content redrawn while it
   * can't be seen: a panel rebuilt off screen, or between its rows' exit and
   * entrance.
   * @param {Element} el
   * @param {string} key
   * @param {(el: Element) => void} render
   */
  function draw(el, key, render) {
    if (!el) return;
    stopSwap(el);
    el.__ovKey = String(key);
    render(el);
  }

  /**
   * Show or hide `el` whole — a chip, a pill, a card — by its `hiddenClass`
   * (whatever the stylesheet hides: display or visibility). It enters as
   * everything else does; it leaves before the class goes on, so the
   * stylesheet's hidden state is reached rather than cut to. The first call
   * only sets the class (the page entrance covers it).
   *
   * Reversing mid-way is safe: a hide that's overtaken never applies its
   * class or its onHidden.
   *
   * @param {Element} el
   * @param {boolean} on
   * @param {{ hiddenClass?: string, onHidden?: () => void }} [opts]
   */
  function presence(el, on, opts = {}) {
    if (!el) return;
    on = Boolean(on);
    const cls = opts.hiddenClass || "empty";
    const was = el.__ovShown;
    if (was === on) return;
    el.__ovShown = on;

    const from = el.__ovPresAnim ? Number(getComputedStyle(el).opacity) : null;
    if (el.__ovPresAnim) el.__ovPresAnim.cancel();
    el.__ovPresAnim = null;

    if (was === undefined || !canAnimate(el)) {
      el.classList.toggle(cls, !on);
      if (!on && opts.onHidden) opts.onHidden();
      return;
    }

    if (on) {
      const before = glideFrom();
      el.classList.remove(cls);
      glideTo(before);
      const rest = restOf(el);
      // Overtaking a hide: carry on from where it got to, in place.
      const start = from === null ? pose(rest, { ...SHOW.from, opacity: 0 }) : pose(rest, { opacity: from });
      const anim = el.__ovPresAnim = play(el, [start, pose(rest)], { duration: ms(SHOW.ms), easing: ease("out") });
      anim.finished.then(() => { if (el.__ovPresAnim === anim) el.__ovPresAnim = null; }, () => {});
      return;
    }

    const rest = restOf(el);
    const anim = el.__ovPresAnim = play(el,
      [pose(rest, { opacity: from === null ? 1 : from }), pose(rest, { ...HIDE.to, opacity: 0 })],
      { duration: ms(HIDE.ms), easing: ease("out"), fill: "forwards" });
    anim.finished.then(() => {
      if (el.__ovPresAnim !== anim) return;
      const before = glideFrom();
      el.classList.add(cls);
      if (opts.onHidden) opts.onHidden();
      anim.cancel();
      el.__ovPresAnim = null;
      glideTo(before);
    }, () => {});
  }

  // ── Reel ────────────────────────────────────────────────────────────────────
  //
  // A number that turns like a slot-machine reel. The old and new values sit
  // in one strip inside a box that clips and move together by the box's
  // height per step: up when the number grows (the next value comes up from
  // below), down when it shrinks. A jump passes the values in between. No
  // fade — the clip is the exit. An invisible copy of the final value holds
  // the element's size, so nothing around it moves.

  const REEL_STEP_MS   = 260; // one step, tempo 1
  const REEL_EXTRA_MS  = 70;  // each further step
  const REEL_MAX_MS    = 520;
  const REEL_MAX_CELLS = 7;   // a longer jump shows its first value, then the last six

  /** The values a turn passes, first to last, and which way it turns. */
  function reelValues(from, to) {
    const a = Number(from), b = Number(to);
    if (from === "" || to === "" || !Number.isInteger(a) || !Number.isInteger(b)) {
      return { values: [from, to], up: true };
    }
    const up = b > a;
    const step = up ? 1 : -1;
    const all = [];
    for (let v = a; v !== b + step; v += step) all.push(String(v));
    const values = all.length <= REEL_MAX_CELLS ? all : [all[0], ...all.slice(-(REEL_MAX_CELLS - 1))];
    return { values, up };
  }

  function stopReel(el) {
    const r = el.__ovReel;
    if (!r) return;
    el.__ovReel = null;
    for (const a of r.anims) a.cancel();
  }

  /**
   * Show `value` in `el`, turning from the value it showed like a reel. The
   * first draw is instant.
   *
   * @param {Element} el — holds the number; it or `opts.clip` must clip (overflow: hidden)
   * @param {number|string} value
   * @param {(value: string) => Array<Node|string>} build — the content for one value
   * @param {{ clip?: Element }} [opts] — the clipping box, whose height is one step (default `el`)
   * @returns {boolean} whether anything changed
   */
  function reel(el, value, build, opts = {}) {
    if (!el) return false;
    const key = String(value);
    if (el.__ovReelKey === key) return false;
    const from = el.__ovReelKey;
    el.__ovReelKey = key;
    stopReel(el);
    el.classList.remove("ov-reeling");

    const box = opts.clip || el;
    const step = box.clientHeight || 0;
    if (from === undefined || !canAnimate(el) || !step) {
      el.replaceChildren(...build(key));
      return true;
    }

    const { values, up } = reelValues(from, key);
    const n = values.length;
    const sign = up ? 1 : -1;
    const hold = h("span", "ov-reel-hold");
    hold.append(...build(key));
    const cells = values.map((v) => {
      const cell = h("span", "ov-reel-cell");
      cell.append(...build(v));
      return cell;
    });
    const before = glideFrom();
    el.replaceChildren(hold, ...cells);
    el.classList.add("ov-reeling");
    glideTo(before);

    // Cell i starts i steps from the window (the first value in it) and ends
    // n-1-i steps away on the other side (the last value in it).
    const duration = ms(Math.min(REEL_MAX_MS, REEL_STEP_MS + REEL_EXTRA_MS * (n - 2)));
    const anims = cells.map((cell, i) => cell.animate([
      { transform: `translateY(${sign * i * step}px)` },
      { transform: `translateY(${sign * (i - n + 1) * step}px)` },
    ], { duration, easing: ease("out"), fill: "both" }));

    // Settle on the final value when the turn ends — or when something else
    // cancels it (a panel's own stopAnims), so cells are never left stacked.
    // A reel's own restart clears __ovReel first, so it never settles here.
    const turn = { anims };
    el.__ovReel = turn;
    const settle = () => {
      if (el.__ovReel !== turn) return;
      el.__ovReel = null;
      el.classList.remove("ov-reeling");
      el.replaceChildren(...build(key));
    };
    anims[anims.length - 1].finished.then(settle, settle);
    return true;
  }

  /**
   * Set plain text (never HTML) and mark the element `.empty` when blank.
   * A change of text swaps; with `opts.emptyOn` (a chip that should vanish
   * when blank) the chip itself enters and leaves through presence(), still
   * showing the old text on its way out. `opts.fit` (a px floor) fits the new
   * text to its box (fitText) as it's drawn.
   */
  function text(el, value, opts = {}) {
    if (!el) return false;
    const s = value == null ? "" : String(value);
    const draw = (node) => {
      node.textContent = s;
      node.classList.toggle("empty", s === "");
      if (opts.squeeze) squeeze(node);
      if (opts.fit) fitText(node, opts.fit);
    };
    const host = opts.emptyOn;
    if (!host) return swap(el, s, draw, opts);

    if (el.__ovKey === s) return false;
    const first = el.__ovKey === undefined;
    const showing = !first && el.__ovKey !== "";
    if (s === "") {
      el.__ovKey = s;
      presence(host, false, { onHidden: () => { stopSwap(el); draw(el); } });
      return true;
    }
    if (!showing) {
      el.__ovKey = s;
      stopSwap(el);
      draw(el);
      presence(host, true);
      return true;
    }
    presence(host, true);
    return swap(el, s, draw, opts);
  }

  // ── Fitting text ────────────────────────────────────────────────────────────
  //
  // A label's stylesheet size is what it's drawn at in a full box. `--grow-to`
  // (a length, registered in overlay.css) is how big it may get in an emptier
  // one: a name with no sponsor, [L] or icon beside it takes the room they'd
  // have had. It grows to GROW_FILL of the width at most, so there's always air
  // at its ends. No token: it's never drawn over its stylesheet size.

  const GROW_FILL = 0.94;

  /** The size `node` grows to: `need` px wide at `base`, with `room` px to fill. `base` if it can't grow. */
  function grownSize(node, base, need, room) {
    const cap = parseFloat(getComputedStyle(node).getPropertyValue("--grow-to"));
    if (!(cap > base && need > 0 && room > 0)) return base;
    return Math.max(base, Math.min(cap, Math.floor(base * room * GROW_FILL / need * 2) / 2));
  }

  /**
   * Fit `el` into its parent. With room to spare it grows (grownSize, above).
   * Too long, it gets narrower letters on the pack font's width
   * axis, if it has one (narrowWdth below), then a little smaller (down to
   * SQUEEZE_SHRINK of its size), then squeezed horizontally for the rest —
   * how every scoreboard and caster name is drawn, so a long one never ends
   * in "…". Measured again once the fonts load (a fallback face is a
   * different width), and whenever the parent changes width: the box a name
   * fits into is what its siblings leave, and they change on their own
   * schedule (the doubles swatch is drawn after the name, and is wider than
   * a character icon).
   */
  function squeeze(el) {
    if (!el || !el.parentElement) return;
    fitSqueeze(el);
    if (document.fonts && document.fonts.status !== "loaded") document.fonts.ready.then(() => fitSqueeze(el));
    if (squeezeObserver && squeezedIn.get(el.parentElement) !== el) {
      squeezedIn.set(el.parentElement, el);
      squeezeObserver.observe(el.parentElement);
      // Its own box too: a piece of it coming or going (a sponsor) resizes it
      // without resizing the parent.
      squeezedIn.set(el, el);
      squeezeObserver.observe(el);
    }
  }

  // A name first gets up to SQUEEZE_SHRINK smaller, then is squeezed. One
  // that would be squeezed past SQUEEZE_MIN shrinks further instead, down to
  // SQUEEZE_FLOOR of its size, so letters are never squashed to slivers.
  const SQUEEZE_SHRINK = 0.82;
  const SQUEEZE_MIN    = 0.75;
  const SQUEEZE_FLOOR  = 0.6;

  /**
   * How wide `el` lays out with all the room it wants. Not scrollWidth: that
   * counts a piece still sliding over (glide) where it's drawn, and nothing
   * would fit the name again once the slide is over.
   */
  function naturalWidth(el) {
    const s = el.style, was = [s.width, s.maxWidth, s.flex];
    s.width = "max-content"; s.maxWidth = "none"; s.flex = "none";
    const w = el.offsetWidth;
    [s.width, s.maxWidth, s.flex] = was;
    return w;
  }

  function fitSqueeze(el) {
    if (!el.parentElement) return;
    el.style.scale = "";
    el.style.fontSize = "";
    el.style.fontVariationSettings = "";
    const ps = getComputedStyle(el.parentElement);
    const avail = el.parentElement.clientWidth - parseFloat(ps.paddingLeft) - parseFloat(ps.paddingRight);
    if (!(avail > 0)) return;
    let need = naturalWidth(el);
    const base = parseFloat(getComputedStyle(el).fontSize);
    if (need <= avail) {
      const size = grownSize(el, base, need, avail);
      if (size > base) el.style.fontSize = size + "px";
      return;
    }
    if (narrowWdth(el, () => naturalWidth(el) <= avail)) return;
    need = naturalWidth(el);
    if (base > 0) {
      // Width scales ~linearly with size: the size at which it would just fit.
      const fits = base * avail / need;
      let size = Math.max(base * SQUEEZE_SHRINK, fits);
      if (fits / size < SQUEEZE_MIN) size = Math.max(base * SQUEEZE_FLOOR, fits / SQUEEZE_MIN);
      size = Math.floor(size * 2) / 2;
      if (size < base) {
        el.style.fontSize = size + "px";
        need = naturalWidth(el);
      }
    }
    if (need > avail) el.style.scale = `${avail / need} 1`;
  }

  /**
   * Narrower letters, drawn by the font: a pack whose face has a width axis
   * says how far down it reads in `--fit-wdth-min` (in the axis's units,
   * from the text's own width, its font-stretch). Real condensed letterforms
   * read better than any size cut or scaleX, so both fits try this first.
   * Narrows `el` to the widest width at which `fits()`, or to the floor if
   * none does, and says whether it fits. No token, or a face with no axis
   * (the width doesn't change): nothing happens and the other steps fit it
   * as before.
   */
  const WDTH_STEPS = 6; // halvings of the range: under a unit for any face
  function narrowWdth(el, fits) {
    const cs = getComputedStyle(el);
    const min = parseFloat(cs.getPropertyValue("--fit-wdth-min"));
    const base = parseFloat(cs.fontStretch) || 100;
    if (!(min < base)) return false;
    // Any other axis the stylesheet sets stays set.
    const own = cs.fontVariationSettings === "normal" ? "" : cs.fontVariationSettings
      .split(",").filter((a) => !/["']wdth["']/.test(a)).map((a) => a.trim() + ", ").join("");
    const set = (w) => { el.style.fontVariationSettings = `${own}"wdth" ${+w.toFixed(2)}`; };
    set(min);
    if (!fits()) return false;
    let lo = min;  // fits
    let hi = base; // doesn't
    for (let i = 0; i < WDTH_STEPS; i++) {
      const mid = (lo + hi) / 2;
      set(mid);
      if (fits()) lo = mid;
      else hi = mid;
    }
    set(lo);
    return true;
  }

  /**
   * Refit after something beside it came or went: the name eases to its new
   * size instead of jumping, in the time what's round it slides (glide).
   */
  function resqueeze(el) {
    const was = parseFloat(getComputedStyle(el).fontSize);
    fitSqueeze(el);
    const now = parseFloat(getComputedStyle(el).fontSize);
    if (!(was > 0 && now > 0) || was === now || el.style.scale || !canAnimate(el) || !el.offsetWidth) return;
    if (el.__ovSizeAnim) el.__ovSizeAnim.cancel();
    el.__ovSizeAnim = el.animate([{ scale: String(was / now) }, { scale: "1" }], { duration: ms(TEXT.inMs), easing: ease("out") });
  }

  // parent (and the element itself) → the element squeezed into it. A refit
  // can change the element's font size, and so its box, which reports it once
  // more — but the fit is a function of the parent's width alone, so the
  // second pass lands on the same size and the observer goes quiet.
  const squeezedIn = new WeakMap();
  const squeezeObserver = typeof root.ResizeObserver === "function"
    ? new root.ResizeObserver((entries) => {
        for (const e of entries) {
          const el = squeezedIn.get(e.target);
          if (el && (el.parentElement === e.target || el === e.target)) resqueeze(el);
        }
      })
    : null;

  /**
   * Fit single-line text into its box — the side panel's and the bracket's
   * way (squeeze() is the scoreboard's). Text with room to spare grows
   * (`--grow-to`, above). For text too long, it tries, in order, until it
   * fits:
   *   0. widely tracked type gives back up to half its letter-spacing, and
   *      a pack face with a width axis narrows on it (narrowWdth);
   *   1. a smaller font size, down to `minPx`;
   *   2. tighter letter-spacing — a tracked-out face gives back its spacing
   *      before anything is cut;
   *   3. narrower letters, down to CONDENSE_MIN of their width (scaleX on an
   *      inner span, so the box itself never changes);
   * and only then leaves the CSS ellipsis to cut it.
   *
   * Synchronous, so call it once the node is in the document. The node
   * remembers its floor in data-fit-min, and every fitted node is redone when
   * a web font lands: measured against the fallback face, the size is wrong.
   */
  function fitText(node, minPx = 13) {
    if (!node) return;
    node.dataset.fitMin = String(minPx);
    delete node.dataset.fitGroup;
    fitTextNow(node);
  }

  /**
   * fitText for rows that read as a set — a list's names, its event lines.
   * Each node is fitted alone, then the group takes the smallest of those
   * sizes, so one long name doesn't leave its row a different size from the
   * rest. Only down to `floorRatio` of the stylesheet size, though: a node
   * that needs less than that is an outlier and shrinks alone, as fitText
   * would, rather than taking the whole list down with it. A list with room to
   * spare grows together the same way, as far as its longest name allows.
   *
   * Call it once every node is in the document AND the layout is final. A
   * list built row by row lays its first rows out taller (flex: 1 pills,
   * text in cqh), and a fit measured then freezes a size the finished list
   * doesn't use — rows of identical text came out at three sizes.
   */
  let fitGroupSeq = 0;
  function fitGroup(nodes, minPx = 13, floorRatio = 0.8) {
    nodes = Array.from(nodes).filter(Boolean);
    if (!nodes.length) return;
    const id = String(++fitGroupSeq);
    for (const n of nodes) {
      n.dataset.fitMin = String(minPx);
      n.dataset.fitGroup = id;
      n.dataset.fitFloor = String(floorRatio);
    }
    fitGroupNow(nodes);
  }

  function fitGroupNow(nodes) {
    const ratio = parseFloat(nodes[0].dataset.fitFloor) || 0.8;
    let floor = 0;
    const own = nodes.map((n) => {
      n.style.fontSize = "";
      floor = Math.max(floor, parseFloat(getComputedStyle(n).fontSize) * ratio);
      fitTextNow(n);
      return parseFloat(getComputedStyle(n).fontSize);
    });
    let shared = Infinity;
    for (const s of own) if (s >= floor) shared = Math.min(shared, s);
    nodes.forEach((n, i) => { if (own[i] > shared) n.style.fontSize = shared + "px"; });
  }

  const CONDENSE_MIN = 0.8; // letters are drawn no narrower than this

  /** Undo a fit: back to the stylesheet's size, spacing and letter width. */
  function unfit(node) {
    node.style.fontSize = "";
    node.style.letterSpacing = "";
    node.style.fontVariationSettings = "";
    if (node.classList.contains("ov-condensed")) {
      const inner = node.firstChild;
      if (inner && inner.nodeType === 1 && inner.classList.contains("ov-fit") && node.childNodes.length === 1) {
        node.textContent = inner.textContent;
      }
      node.classList.remove("ov-condensed");
    }
  }

  /**
   * Whether a node's text fits its box. scrollWidth is whole pixels, so text a
   * fraction too wide passes for fitting and the ellipsis still cuts a word off:
   * the text itself is measured too, on screen, both under the same transforms.
   */
  function textFits(node, width) {
    if (node.scrollWidth > width) return false;
    if (typeof document.createRange !== "function") return true;
    const box = node.getBoundingClientRect().width;
    if (!box) return true;
    const range = document.createRange();
    range.selectNodeContents(node);
    const cs = getComputedStyle(node);
    const edges = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"].reduce((sum, k) => sum + (parseFloat(cs[k]) || 0), 0);
    const scale = node.offsetWidth ? box / node.offsetWidth : 1;
    return range.getBoundingClientRect().width <= box - edges * scale + 0.02;
  }

  /** Text with room to spare, grown into it. Measured on the text itself: a box wider than its text reports its own width. */
  function growText(node, width) {
    const cs = getComputedStyle(node);
    const base = parseFloat(cs.fontSize);
    if (!(parseFloat(cs.getPropertyValue("--grow-to")) > base) || typeof document.createRange !== "function") return;
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = node.getBoundingClientRect().width;
    const scale = box && node.offsetWidth ? box / node.offsetWidth : 1;
    const room = width - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    const size = grownSize(node, base, range.getBoundingClientRect().width / scale, room);
    if (size > base) node.style.fontSize = size + "px";
    if (size > base && !textFits(node, width)) node.style.fontSize = "";
  }

  function fitTextNow(node) {
    const minPx = parseFloat(node.dataset.fitMin) || 13;
    // From the stylesheet's look, so a re-fit can grow back as well as shrink.
    unfit(node);
    const width = node.clientWidth;
    if (!width) return;
    if (textFits(node, width)) return growText(node, width);

    // Widely tracked type (a header in caps) gives back up to half its spacing
    // first: it reads better a little tighter than a lot smaller.
    const letters = (node.textContent || "").length;
    const tracked = parseFloat(getComputedStyle(node).letterSpacing) || 0;
    if (tracked > 0 && letters > 1) {
      const give = Math.min(tracked / 2, (node.scrollWidth - width) / letters + 0.1);
      node.style.letterSpacing = (tracked - give) / parseFloat(getComputedStyle(node).fontSize) + "em";
      if (textFits(node, width)) return;
    }
    if (narrowWdth(node, () => textFits(node, width))) return;

    // 1. Smaller. Width scales ~linearly with font size (letter-spacing is in
    // em), so jump to the ratio and only nudge for rounding — not a reflow
    // per half pixel.
    const base = parseFloat(getComputedStyle(node).fontSize);
    let size = Math.max(minPx, Math.floor(base * width / node.scrollWidth * 2) / 2);
    node.style.fontSize = size + "px";
    while (!textFits(node, width) && size > minPx) {
      size = Math.max(minPx, size - 0.5);
      node.style.fontSize = size + "px";
    }
    if (textFits(node, width)) return;

    // 2. Tighter: take back what the overflow still needs from each letter's
    // tracking, but never below none.
    const spacing = parseFloat(getComputedStyle(node).letterSpacing) || 0;
    if (spacing > 0 && letters > 1) {
      const give = Math.min(spacing, (node.scrollWidth - width) / letters + 0.1);
      node.style.letterSpacing = (spacing - give) + "px";
      if (node.scrollWidth <= width) return;
    }

    // 3. Narrower: plain text only, drawn in an inner span squeezed to the
    // box. The span's layout is still the full width, so the ellipsis is off
    // while it's condensed (.ov-condensed) — it would hide the whole span.
    if (![...node.childNodes].every((c) => c.nodeType === 3)) return;
    const cs = getComputedStyle(node);
    const padL = parseFloat(cs.paddingLeft) || 0;
    const room = width - padL - (parseFloat(cs.paddingRight) || 0);
    const inner = h("span", "ov-fit", node.textContent);
    node.replaceChildren(inner);
    const need = inner.offsetWidth;
    const k = need > 0 ? (room - 0.5) / need : 0;
    if (!(k >= CONDENSE_MIN && k < 1)) {
      node.textContent = inner.textContent; // too long even condensed: "…" it is
      return;
    }
    // Wherever the line put the overflowing span (start-aligned, or centred
    // or right-aligned on some engines), draw it from the box's left edge.
    const origin = inner.offsetParent === node ? 0 : node.offsetLeft + node.clientLeft;
    const at = inner.offsetLeft - origin - padL;
    inner.style.transform = `translateX(${-at}px) scaleX(${k})`;
    node.classList.add("ov-condensed");
  }

  function refitAll() {
    const groups = new Map();
    document.querySelectorAll("[data-fit-min]").forEach((n) => {
      const g = n.dataset.fitGroup;
      if (!g) return fitTextNow(n);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(n);
    });
    groups.forEach(fitGroupNow);
  }
  if (document.fonts) {
    document.fonts.addEventListener?.("loadingdone", refitAll);
    document.fonts.ready.then(refitAll);
  }

  /** document.createElement with a class and optional text. */
  function h(tagName, className, textContent) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (textContent != null) node.textContent = textContent;
    return node;
  }

  const motion = { ease, ms, restOf, pose, play, TEXT };

  root.Overlay = { ...api, connect, reveal, followTheme, swap, draw, presence, text, reel, glide, motion, squeeze, fitText, fitGroup, h, param };
})(typeof window !== "undefined" ? window : globalThis);
