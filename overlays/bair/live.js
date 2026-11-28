/**
 * live.js — the Bair parts that change on air: the name tapes, the sticker
 * stacks, the score knobs and readouts, the channel window and the maker's
 * badge.
 *
 * Each part's static half is on the page's plate (bake/kit.js); these draw
 * what moves, at the places geometry.js gives, from the rules in parts.js.
 * The moves are the Motion board's own — a tape slapped on and peeled off, a
 * sticker stuck, a knob turning past its mark and settling — run through
 * Overlay.motion.play() and timed for --motion-tempo: each is written as the
 * board's time / 3, so at today's tempo (3) it lands on the board's timing
 * and follows the tempo if that ever changes. Every wait is a timer, never an
 * animation's promise: a source that isn't painting never finishes one.
 *
 * Loaded after overlay-client.js, geometry.js and parts.js: window.BairLive.
 */
(function (root) {
  "use strict";

  const { h, swap } = root.Overlay;
  const { ms, play } = root.Overlay.motion;
  const P = root.BairParts;

  /** A Motion-board duration (ms at tempo 3), at the overlays' tempo. */
  const at3 = (n) => ms(n / 3);

  const PEEL_MS = 420, SLAP_MS = 520, STICK_MS = 560, KNOB_MS = 760, DIGIT_MS = 240, LIP_MS = 520;
  const SLAP_STAGGER = [0, 70, 105, 140];   // tag, prefix, [L], pronoun (a team: tag, tag2, [L])
  const EASE = {
    peel: "cubic-bezier(0.4, 0, 0.2, 1)",
    slap: "cubic-bezier(0.2, 0.8, 0.2, 1)",
    knob: "cubic-bezier(0.34, 1.4, 0.64, 1)",   // past the mark, and back
  };

  const still = () => !document.body || document.body.classList.contains("no-animate") || !document.body.animate;

  /**
   * Run keyframes on el, holding the last one (fill: both) until the motion
   * ends, then leave el at rest. The rest is the element's own inline style,
   * so nothing is left filling.
   */
  function run(el, frames, { duration, delay = 0, easing }) {
    if (still() || !el.animate) return;
    const anim = play(el, frames, { duration, delay, easing, fill: "both" });
    setTimeout(() => anim.cancel(), delay + duration + 50);
  }

  // ── Tapes ──────────────────────────────────────────────────────────────────
  //
  // The tag on black embosser tape, the prefix on a small teal strip, [L] on
  // gold and the pronoun on green. Each look (tilt, letter jitter, the cut of
  // its ends) is seeded from the set and the side, so every source and every
  // reload print the same tape for the same set, and a name corrected mid-set
  // reprints at the same tilt.

  const TAG_TILT = 3, STRIP_TILT = 7;

  /** One tape, its box at (x, y), w × S.h. Widths are worked out, never measured: the font is monospaced. */
  function tapeEl({ text, tone, size, seed, maxTilt, x, y, w, k }) {
    const S = P.TAPE_SIZES[size], T = P.TAPE_TONES[tone];
    const look = P.tapeLook(text, size, seed, maxTilt);
    const el = h("div", `bair-tape tone-${tone} size-${size}`);
    Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${S.h}px` });
    const tilt = el.appendChild(h("div", "tape-tilt"));
    tilt.style.transform = `rotate(${look.tilt}deg)`;
    const band = tilt.appendChild(h("div", "tape-band"));
    Object.assign(band.style, {
      height: `${S.h}px`, padding: `0 ${S.px}px`, background: T.base, color: T.ink, fontSize: `${S.fs}px`,
      clipPath: `polygon(${look.cutA}px 0, 100% 0, calc(100% - ${look.cutB}px) 100%, 0 100%)`,
    });
    band.appendChild(h("i", "tape-grain"));
    const letters = band.appendChild(h("span", "tape-letters"));
    if (k < 1) letters.style.transform = `scaleX(${k.toFixed(3)})`;
    for (const c of look.chars) {
      const s = letters.appendChild(h("span", c.units > 1 ? "wide" : null, c.ch === " " ?" " : c.ch));
      s.style.transform = `translateY(${c.dy}px) rotate(${c.r}deg)`;
      s.style.opacity = String(c.o);
    }
    return el;
  }

  /**
   * A tape's width at a size, condensed to fit maxW. The sizes step down
   * first (tagSize), so only a name past the smallest is condensed, and then
   * as far as it takes: a squeezed name beats one cut off.
   */
  function fitWidth(text, size, maxW) {
    const S = P.TAPE_SIZES[size];
    const natural = P.tapeWidth(text, size);
    if (natural <= maxW) return { w: natural, k: 1 };
    return { w: maxW, k: (maxW - S.px * 2) / (natural - S.px * 2) };
  }

  /** Which sizes a page prints its tapes at: the tag (big, then a size down), the corner strips, the pronoun. */
  const TAPE_PLAN_SIZES = { tag: ["tag", "small"], strip: "small", pronoun: "mini" };

  /** What a side's tapes should be now: { tag, prefix?, losers?, pronoun? }, each placed; {} with no tag. */
  function tapePlan(sb, a) {
    if (a.team) return teamTapePlan(sb, a);
    const sizes = { ...TAPE_PLAN_SIZES, ...a.sizes };
    const side = sb?.sides?.[a.side];
    const p = side?.players?.[0];
    const name = sb?.isDoubles ? (side?.teamName || (side?.players ?? []).map((x) => x?.tag).filter(Boolean).join(" / ")) : p?.tag;
    const tag = String(name ?? "").trim().toUpperCase();
    if (!tag) return {};
    const out = {};
    const tagSize = P.tagSize(tag, a.maxW, sizes.tag, sizes.squeeze);
    const tw = fitWidth(tag, tagSize, a.maxW);
    const left = a.edge === "left" ? a.x : a.x - tw.w;
    // A tag a size down sits on the same line, centred on the big size's height,
    // so the strips (placed from the tag's own edges) stay on its border.
    const H = P.TAPE_SIZES[tagSize].h;
    const top = a.y + Math.round((P.TAPE_SIZES[sizes.tag[0]].h - H) / 2);
    const right = left + tw.w;
    const outer = a.edge === "left" ? left : right;
    const inner = a.edge === "left" ? right : left;
    out.tag = { text: tag, tone: "black", size: tagSize, seed: P.seedFor(sb, a.side, "tag"), maxTilt: TAG_TILT, x: left, y: top, ...tw };

    // The small strips are slapped over the tag's corners, on its border, clear of its letters.
    // `a.limit`, where there is one, is the x no strip crosses on the inner side (the player TV's readouts);
    // `a.bounds` is the span they all stay in (the gameplay's panel; else the frame).
    const [minX, maxX] = a.bounds ?? [4, 1916];
    const clampX = (x, w) => {
      const kept = a.limit == null ? x : a.edge === "left" ? Math.min(x, a.limit - w) : Math.max(x, a.limit);
      return Math.max(minX, Math.min(kept, maxX - w));
    };
    const strip = (what, text, tone, size, cornerX, y) => {
      const f = fitWidth(text, size, 150);
      return { text, tone, size, seed: P.seedFor(sb, a.side, what), maxTilt: STRIP_TILT, x: clampX(Math.round(cornerX - f.w / 2), f.w), y, ...f };
    };
    const prefix = sb?.isDoubles ? "" : String(p?.prefix ?? "").trim().toUpperCase();
    // How far a strip laps onto the tag: its border, which a small tag hasn't much of.
    const lap = Math.min(5, Math.round(H * 0.15));
    const above = top - P.TAPE_SIZES[sizes.strip].h + lap;
    if (prefix) out.prefix = strip("prefix", prefix, "teal", sizes.strip, outer, above);
    // The gold strip: the [L], or a page's own mark in its place (URSA's COMBO).
    const mark = side?.mark || (side?.losers ? "[L]" : "");
    if (mark) out.losers = strip("losers", mark, "gold", sizes.strip, prefix ? inner : outer, above);
    const pronoun = sb?.isDoubles ? "" : String(p?.pronoun ?? "").trim().toUpperCase();
    if (pronoun) {
      const f = fitWidth(pronoun, sizes.pronoun, 150);
      // Bottom, at the inner end, running 16px past it.
      const x = clampX(a.edge === "left" ? right + 16 - f.w : left - 16, f.w);
      out.pronoun = { text: pronoun, tone: "green", size: sizes.pronoun, seed: P.seedFor(sb, a.side, "pronoun"), maxTilt: STRIP_TILT, x, y: top + H - lap, ...f };
    }
    return out;
  }

  /**
   * A doubles team's tapes: each player's tag on its own black tape (the first ending in " /"), in a row
   * from the anchor, the second slapped over the end of the first; the team's
   * (L) over the first tag's outer corner. No prefixes or pronouns: four
   * players' worth would bury the panel. A team with no tags prints its name.
   * Both tags step down a size together, then condense together.
   */
  function teamTapePlan(sb, a) {
    const side = sb?.sides?.[a.side];
    let tags = (side?.players ?? []).map((x) => String(x?.tag ?? "").trim().toUpperCase()).filter(Boolean).slice(0, 2);
    if (!tags.length) tags = [String(side?.teamName ?? "").trim().toUpperCase()].filter(Boolean);
    if (!tags.length) return {};
    // The first tag ends in a slash, printed on its own tape, so the two read as a team.
    if (tags.length > 1) tags[0] = `${tags[0]} /`;
    const laps = a.overlap * (tags.length - 1);
    const natural = (size) => tags.map((t) => P.tapeWidth(t, size));
    const sum = (ws) => ws.reduce((n, w) => n + w, 0);
    const size = ["tag", "small"].find((s) => sum(natural(s)) - laps <= a.maxW) || "small";
    const ws = natural(size);
    const f = sum(ws) - laps > a.maxW ? (a.maxW + laps) / sum(ws) : 1;
    const H = P.TAPE_SIZES[size].h;
    const top = a.y + Math.round((P.TAPE_SIZES.tag.h - H) / 2);
    const out = {};
    let x = a.x;
    tags.forEach((text, i) => {
      const fit = fitWidth(text, size, Math.floor(ws[i] * f));
      const key = i ? "tag2" : "tag";
      out[key] = { text, tone: "black", size, seed: P.seedFor(sb, a.side, key), maxTilt: TAG_TILT, x, y: top + (i ? a.dy2 : 0), ...fit };
      x += fit.w - a.overlap;
    });
    if (side?.losers) {
      const f2 = fitWidth("[L]", "small", 150);
      const lap = Math.min(5, Math.round(H * 0.15));
      const [minX, maxX] = a.bounds ?? [4, 1916];
      out.losers = {
        text: "[L]", tone: "gold", size: "small", seed: P.seedFor(sb, a.side, "losers"), maxTilt: STRIP_TILT,
        x: Math.max(minX, Math.min(Math.round(a.x - f2.w / 2), maxX - f2.w)), y: top - P.TAPE_SIZES.small.h + lap, ...f2,
      };
    }
    return out;
  }

  const PIECES = ["tag", "prefix", "losers", "pronoun"];
  const TEAM_PIECES = ["tag", "tag2", "losers"];
  const same = (a, b) => a && b && a.text === b.text && a.size === b.size && a.tone === b.tone && a.w === b.w;

  /**
   * One side's tapes. A new set peels the old ones off and slaps the new
   * ones on; within a set a changed name is reprinted where it is, a strip
   * that's new is slapped on and one that's gone is peeled.
   */
  class Tapes {
    constructor(layer, anchor) {
      this.layer = layer;
      this.a = anchor;
      this.pieces = anchor.team ? TEAM_PIECES : PIECES;
      this.set = undefined;   // the set the tapes are for
      this.on = {};           // piece → { spec, el }
      this.timer = null;
      this.latest = null;
    }

    update(sb) {
      this.latest = sb;
      const set = sb?.setId || `manual:${sb?.round ?? ""}`;
      if (this.set === undefined) {           // the first draw: the page's entrance shows it
        this.set = set;
        this._draw(tapePlan(sb, this.a), false);
        return;
      }
      if (this.timer) return;                 // a new set is going on: it draws the latest when it does
      if (set !== this.set) {
        this.set = set;
        const gone = this._peelAll();
        this.timer = setTimeout(() => {
          this.timer = null;
          this._draw(tapePlan(this.latest, this.a), true);
        }, gone);
        return;
      }
      this._draw(tapePlan(sb, this.a), true);
    }

    /** Peel everything off and forget the set (the layout is going); returns when the last is gone. */
    peelOff() {
      clearTimeout(this.timer);
      this.timer = null;
      this.set = undefined;
      return this._peelAll();
    }

    /** Take everything off at once, unseen (BRUIN going off air); forgets the set. */
    clear() {
      clearTimeout(this.timer);
      this.timer = null;
      this.set = undefined;
      for (const { el } of Object.values(this.on)) el.remove();
      this.on = {};
    }

    /** Slap the set's tapes on fresh (the layout has come in). */
    slapOn(sb) {
      this.latest = sb;
      this.set = sb?.setId || `manual:${sb?.round ?? ""}`;
      this._draw(tapePlan(sb, this.a), true);
    }

    /** Bring the tapes to `plan`: reprint what changed, slap on what's new, peel what's gone. */
    _draw(plan, animate) {
      this.pieces.forEach((name, i) => {
        const want = plan[name], have = this.on[name];
        if (!want) {
          if (have) this._peel(have.el, 0);
          delete this.on[name];
          return;
        }
        if (have && same(have.spec, want)) {
          Object.assign(have.el.style, { left: `${want.x}px`, top: `${want.y}px` });
          have.spec = want;
          return;
        }
        const el = tapeEl(want);
        if (have) have.el.replaceWith(el);    // reprinted in place, at the same tilt
        else this.layer.appendChild(el);
        this.on[name] = { spec: want, el };
        if (!have && animate) this._slap(el, at3(SLAP_STAGGER[i]));
      });
      // The strips go on over the tag (and the second tag over the first).
      for (const name of this.pieces) if (this.on[name]) this.layer.appendChild(this.on[name].el);
    }

    _slap(el, delay) {
      run(el, [
        { transform: "translateY(-34px) scale(1.16)", opacity: 0 },
        { transform: "translateY(2px) scale(0.97)", opacity: 1, offset: 0.45 },
        { transform: "translateY(0px) scale(1.015)", opacity: 1, offset: 0.7 },
        { transform: "translateY(0px) scale(1)", opacity: 1 },
      ], { duration: at3(SLAP_MS), delay, easing: EASE.slap });
    }

    /** Peel one off (away from the middle) and drop it once it's gone; returns when it has. */
    _peel(el, delay) {
      const dir = this.a.edge === "left" ? 1 : -1;
      const d = at3(PEEL_MS);
      if (still()) { el.remove(); return 0; }
      run(el, [
        { transform: "none", opacity: 1 },
        { transform: `translate(${4 * dir}px, -8px) rotate(${4 * dir}deg)`, opacity: 1, offset: 0.35 },
        { transform: `translate(${46 * dir}px, -70px) rotate(${18 * dir}deg)`, opacity: 0 },
      ], { duration: d, delay, easing: EASE.peel });
      setTimeout(() => el.remove(), delay + d);
      return delay + d;
    }

    _peelAll() {
      let gone = 0;
      this.pieces.forEach((name, i) => {
        const have = this.on[name];
        if (have) gone = Math.max(gone, this._peel(have.el, at3(i * 40)));
      });
      this.on = {};
      return gone;
    }
  }

  // ── Stickers ───────────────────────────────────────────────────────────────

  /**
   * Where each spot sits from the side's anchor (the left side's; the right
   * mirrors it), and its size, for a 66px top sticker: a bigger anchor scales them.
   */
  const SPOTS = [
    { dx: 0, dy: 0, size: 66 },
    { dx: -20, dy: -10, size: 62 },
    { dx: -8, dy: -24, size: 64 },
  ];

  /**
   * One side's sticker stack: what it has played this set, newest on top
   * (parts.js stickerStack). A switch sticks a new one on, a new set peels
   * them all, and a sticker never slides: it keeps its spot while it's on.
   */
  class Stickers {
    constructor(layer, anchor) {
      this.layer = layer;
      this.a = anchor;
      this.pieces = anchor.team ? TEAM_PIECES : PIECES;
      this.on = new Map();   // key → { el, skin }
      this.first = true;
    }

    update(sb, liveGame) {
      const set = sb?.setId || `manual:${sb?.round ?? ""}`;
      const stack = sb?.isDoubles || sb?.crew ? [] : P.stickerStack(P.playedBy(sb, this.a.side, liveGame));
      const seed = P.seedFor(sb, this.a.side, "sticker");
      const wanted = new Map(stack.map((s, z) => [`${set}|${s.codename}|${s.n}`, { ...s, z }]));
      for (const [key, it] of this.on) {
        if (!wanted.has(key)) { this._peel(it.el); this.on.delete(key); }
      }
      for (const [key, s] of wanted) {
        const have = this.on.get(key);
        if (have) {
          if (have.skin !== s.skin) { have.img.src = P.stickerUrl(s.codename, s.skin); have.skin = s.skin; }
          have.el.style.zIndex = String(10 + s.z);
          continue;
        }
        const el = this._make(s, seed);
        el.style.zIndex = String(10 + s.z);
        this.layer.appendChild(el);
        this.on.set(key, { el, img: el.querySelector("img"), skin: s.skin });
        if (!this.first) this._stick(el);
      }
      this.first = false;
    }

    _make(s, seed) {
      const k = (this.a.size || 66) / 66;
      const base = SPOTS[s.spot] || SPOTS[0];
      const spot = { dx: Math.round(base.dx * k), dy: Math.round(base.dy * k), size: Math.round(base.size * k) };
      const dir = this.a.side === 0 ? 1 : -1;
      const tilt = ((P.rnd(seed, s.n, 7) * 2 - 1) * 13).toFixed(1);
      const el = h("div", "bair-sticker");
      Object.assign(el.style, {
        left: `${this.a.x + spot.dx * dir}px`, top: `${this.a.y + spot.dy}px`,
        width: `${spot.size}px`, height: `${spot.size}px`,
      });
      const img = el.appendChild(h("img"));
      img.alt = "";
      img.src = P.stickerUrl(s.codename, s.skin);
      img.style.transform = `rotate(${tilt}deg)`;
      img.addEventListener("error", () => { img.style.visibility = "hidden"; });
      return el;
    }

    _stick(el) {
      const dir = this.a.side === 0 ? 1 : -1;
      run(el, [
        { transform: `translate(${-14 * dir}px, -34px) scale(1.35) rotate(${-14 * dir}deg)`, opacity: 0 },
        { transform: `scale(0.94) rotate(${3 * dir}deg)`, opacity: 1, offset: 0.5 },
        { transform: `scale(1.03) rotate(${-1 * dir}deg)`, opacity: 1, offset: 0.75 },
        { transform: "scale(1) rotate(0deg)", opacity: 1 },
      ], { duration: at3(STICK_MS), easing: EASE.slap });
    }

    _peel(el) {
      if (still()) { el.remove(); return; }
      const dir = this.a.side === 0 ? -1 : 1;   // off towards the panel's edge
      const d = at3(PEEL_MS);
      run(el, [
        { transform: "none", opacity: 1 },
        { transform: `translate(${4 * dir}px, -8px) rotate(${4 * dir}deg)`, opacity: 1, offset: 0.35 },
        { transform: `translate(${46 * dir}px, -70px) rotate(${18 * dir}deg)`, opacity: 0 },
      ], { duration: d, easing: EASE.peel });
      setTimeout(() => el.remove(), d);
    }
  }

  // ── Knob ───────────────────────────────────────────────────────────────────
  //
  // Games won on a 0–5 dial. The plate has the body (rim, dial, hub, their
  // grain, arrow, caption); here are the numbers and the grip bar, which turn
  // together, and the light over them (a baked image), which doesn't.

  class Knob {
    constructor(layer, k) {
      const m = P.knobGeom(k.size);
      this.m = m;
      const dial = h("div", "bair-knob");
      Object.assign(dial.style, { left: `${k.x}px`, top: `${k.y + m.A}px`, width: `${m.D}px`, height: `${m.D}px` });
      this.ring = dial.appendChild(h("div", "knob-turn"));
      this.nums = [];
      for (let i = 0; i <= P.KNOB_MAX; i++) {
        const n = this.ring.appendChild(h("div", "knob-num", String(i)));
        Object.assign(n.style, {
          left: `${m.c - m.nb / 2}px`, top: `${m.c - m.rn - m.nb / 2}px`, width: `${m.nb}px`, height: `${m.nb}px`,
          fontSize: `${m.fs}px`, transformOrigin: `${m.nb / 2}px ${m.rn + m.nb / 2}px`, transform: `rotate(${i * m.step}deg)`,
        });
        this.nums.push(n);
      }
      const shade = dial.appendChild(h("div", "knob-bar-shade"));
      shade.style.filter = `drop-shadow(0 ${Math.max(2, Math.round(m.D * 0.03))}px ${Math.max(2, Math.round(m.D * 0.03))}px rgba(0,0,0,0.7))`;
      this.barTurn = shade.appendChild(h("div", "knob-turn"));
      const bar = this.barTurn.appendChild(h("div", "knob-bar"));
      const end = Math.max(2, Math.round(m.bw * 0.3));
      Object.assign(bar.style, {
        left: `${m.c - m.bw / 2}px`, top: `${m.c - m.bl / 2}px`, width: `${m.bw}px`, height: `${m.bl}px`, borderRadius: `${m.bw / 2}px`,
        boxShadow: `inset 0 0 0 1px rgba(0,0,0,0.45), inset 0 ${end}px ${end}px rgba(255,255,255,0.05), inset 0 -${end}px ${end}px rgba(0,0,0,0.35)`,
      });
      const top = dial.appendChild(h("img", "knob-top"));
      top.alt = "";
      top.src = "/o/bair/plates/knob-top.png";
      layer.appendChild(dial);
      this.value = null;
    }

    set(score) {
      const v = P.knobValue(score);
      if (v === this.value) return;
      const from = this.value === null ? null : P.knobAngle(this.value);
      const to = P.knobAngle(v);
      this.value = v;
      this.nums.forEach((n, i) => n.classList.toggle("lit", i === v));
      for (const el of [this.ring, this.barTurn]) {
        el.style.transform = `rotate(${to}deg)`;
        if (from !== null) {
          run(el, [{ transform: `rotate(${from}deg)` }, { transform: `rotate(${to}deg)` }],
            { duration: at3(KNOB_MS), easing: EASE.knob });
        }
      }
    }
  }

  // ── Readout ────────────────────────────────────────────────────────────────
  //
  // The player TV's score: one teal seven-segment digit, 0–9. The plate has
  // the buttons, the window, its smoked glass and mesh, and the caption;
  // here are the seven segments, unlit ones faintly there as on the real
  // thing. A segment that comes on flickers up; one that goes off just goes.

  const SEG_ON = "#66DACB", SEG_OFF = "rgba(102,218,203,0.07)";

  class Readout {
    constructor(layer, r) {
      const m = P.readoutGeom(r.h, r.buttons === "right");
      const NS = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(NS, "svg");
      svg.setAttribute("class", "bair-readout");
      svg.setAttribute("width", String(m.dw));
      svg.setAttribute("height", String(m.dh));
      svg.setAttribute("aria-hidden", "true");
      Object.assign(svg.style, { left: `${r.x + m.dX}px`, top: `${r.y + m.dY}px` });
      const pts = P.segmentPoints(m.dw, m.dh);
      this.segs = {};
      for (const k of "abcdefg") {
        const poly = svg.appendChild(document.createElementNS(NS, "polygon"));
        poly.setAttribute("points", pts[k]);
        poly.setAttribute("fill", SEG_OFF);
        this.segs[k] = poly;
      }
      layer.appendChild(svg);
      this.value = null;
    }

    set(score) {
      const v = P.readoutValue(score);
      if (v === this.value) return;
      const was = this.value === null ? null : P.SEGMENTS[this.value];
      this.value = v;
      const lit = P.SEGMENTS[v];
      for (const k of "abcdefg") {
        const on = lit.includes(k);
        this.segs[k].setAttribute("fill", on ? SEG_ON : SEG_OFF);
        if (on && was !== null && !was.includes(k)) {
          run(this.segs[k], [
            { opacity: 0.15 }, { opacity: 1, offset: 0.3 }, { opacity: 0.55, offset: 0.55 }, { opacity: 1 },
          ], { duration: at3(DIGIT_MS), easing: "linear" });
        }
      }
    }
  }

  // ── Team lip ───────────────────────────────────────────────────────────────
  //
  // A doubles team's camera screen carries its in-game colour: a stripe round
  // the glass, on the lip, with the screen's dark edge run up to it. The app
  // learns the colour from Slippi at the first game (a new set has none), so
  // the stripe fades in then, and out when a set has none.

  class TeamLip {
    constructor(layer, cams) {
      const g = cams.glass, L = cams.lip, R = cams.radius;
      const ow = g.w + L * 2, oh = g.h + L * 2;
      const bx = g.w * 0.008, by = g.h * 0.014;
      const NS = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(NS, "svg");
      svg.setAttribute("class", "bair-lip");
      svg.setAttribute("width", String(ow));
      svg.setAttribute("height", String(oh));
      svg.setAttribute("aria-hidden", "true");
      Object.assign(svg.style, { left: `${g.x - L}px`, top: `${g.y - L}px`, opacity: "0" });
      const path = (d, w) => {
        const el = svg.appendChild(document.createElementNS(NS, "path"));
        el.setAttribute("d", d);
        el.setAttribute("fill", "none");
        el.setAttribute("stroke-width", String(w));
        return el;
      };
      path(P.tube(L - 1, L - 1, g.w + 2, g.h + 2, R + 1, bx, by), 3.5).setAttribute("stroke", "#000");
      this.stripe = path(P.tube(L - 3.5, L - 3.5, g.w + 7, g.h + 7, R + 3.5, bx, by), 4);
      layer.appendChild(svg);
      this.svg = svg;
      this.color = null;
    }

    set(color) {
      const c = color || null;
      if (c === this.color) return;
      const was = this.color;
      this.color = c;
      if (c) this.stripe.setAttribute("stroke", c);
      if (Boolean(c) === Boolean(was)) return;   // one colour for another: just the stroke
      this.svg.style.opacity = c ? "1" : "0";
      run(this.svg, [{ opacity: c ? 0 : 1 }, { opacity: c ? 1 : 0 }], { duration: at3(LIP_MS), easing: EASE.slap });
    }
  }

  // ── Channel window ─────────────────────────────────────────────────────────

  /** The round on line 1, the best-of on line 2 (none when the best-of is None), in gold phosphor or teal (`ink`). */
  class Channel {
    constructor(layer, ch, ink = "gold") {
      this.ch = ch;
      const el = layer.appendChild(h("div", `bair-channel ink-${ink}`));
      Object.assign(el.style, { left: `${ch.x + 7}px`, top: `${ch.y + 7}px`, width: `${ch.w - 14}px`, height: `${ch.h - 14}px` });
      this.round = el.appendChild(h("div", "ch-round"));
      this.best = el.appendChild(h("div", "ch-best"));
    }

    set(round, bestOfLabel) {
      const r = String(round ?? "").trim().toUpperCase();
      const b = P.bestOfLine(bestOfLabel);
      const fs = P.channelSizes(r, b, this.ch.w, this.ch.h);
      swap(this.round, `${r}|${fs.round}`, (n) => { n.textContent = r; n.style.fontSize = `${fs.round}px`; }, { motion: "phosphor" });
      swap(this.best, `${b}|${fs.bestOf}`, (n) => {
        n.textContent = b;
        n.style.fontSize = `${fs.bestOf}px`;
        n.style.display = b ? "" : "none";
      }, { motion: "phosphor" });
    }
  }

  // ── Badge ──────────────────────────────────────────────────────────────────

  /** "BAIR NECESSITIES Nº n", stamped in a brass (or chrome) plate; n from the tournament's name, or none. */
  class Badge {
    constructor(layer, b, finish = "brass") {
      const fs = b.fs;
      const pad = Math.round(fs * 1.05), sd = Math.max(4, Math.round(fs * 0.34));
      const el = layer.appendChild(h("div", `bair-badge finish-${finish}`));
      Object.assign(el.style, {
        left: `${b.cx}px`, top: `${b.y}px`, height: `${Math.round(fs * 1.75)}px`, padding: `0 ${pad}px`,
        gap: `${Math.round(fs * 0.5)}px`, fontSize: `${fs}px`,
      });
      el.appendChild(h("i", "badge-brush"));
      el.appendChild(h("i", "badge-grain"));
      const screw = (side, turn) => {
        const s = el.appendChild(h("i", "badge-screw"));
        Object.assign(s.style, { [side]: `${Math.round((pad - sd) / 2)}px`, width: `${sd}px`, height: `${sd}px`, marginTop: `${-sd / 2}px` });
        s.appendChild(h("i")).style.transform = `rotate(${turn}deg)`;
      };
      screw("left", 35);
      el.appendChild(h("span", "badge-name", "BAIR NECESSITIES"));
      this.divider = el.appendChild(h("span", "badge-divider"));
      this.divider.style.height = `${Math.round(fs * 0.9)}px`;
      this.edition = el.appendChild(h("span", "badge-edition"));
      screw("right", -20);
      this.set("");
    }

    set(edition) {
      const n = String(edition ?? "");
      this.divider.style.display = n ? "" : "none";
      this.edition.style.display = n ? "" : "none";
      this.edition.textContent = n ? `Nº ${n}` : "";
    }
  }

  root.BairLive = { Tapes, Stickers, Knob, Readout, TeamLip, Channel, Badge, tapePlan, tapeEl, at3, run, EASE };
})(window);
