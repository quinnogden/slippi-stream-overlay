/**
 * live.js — the Bair parts that change on air: the name tapes, the sticker
 * stacks, the score knobs and readouts, the channel window and the maker's
 * badge.
 *
 * Each part's static half is on the page's plate (bake/kit.js); these draw
 * what moves, at the places geometry.js gives, from the rules in parts.js.
 * The moves are the Motion board's own — a tape or sticker peeled off from a
 * corner and smoothed on, a knob turning past its mark and settling — run through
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

  const PEEL_MS = 650, LAY_MS = 650, DIGIT_MS = 240, LIP_MS = 520;
  const KNOB_STEP_MS = 420, KNOB_NEXT_MS = 210, KNOB_MAX_MS = 1300;   // one detent, each one after, the most a turn takes
  const LAY_STAGGER = [0, 190, 340, 480];   // tag, prefix, [L], pronoun (a team: tag, tag2, [L]); each piece adds up to 80 of its own
  const SIDE_LAG = 120;                      // the right side lays on this much after the left
  const PEEL_STAGGER = 80, STICKER_STAGGER = 90;
  const EASE = {
    slap: "cubic-bezier(0.2, 0.8, 0.2, 1)",
    detentIn: "cubic-bezier(0.45, 0, 0.6, 1)",   // a turn gathering towards the next detent
    detentClick: "cubic-bezier(0.2, 0.9, 0.3, 1)",   // dropping into it from just past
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

  // ── Peeling ────────────────────────────────────────────────────────────────
  //
  // A tape or a sticker goes on and comes off by its own corner, pinned where
  // it's stuck: nothing slides. A fold line, at a lean, crosses the piece.
  // Behind it the piece is down (a clip-path half-plane); past it is the flap,
  // turned up about the fold by an angle: drawn foreshortened (scaled along
  // the fold's normal by its cosine), its front while it's under 90°, its back
  // (a tape's dull adhesive, a sticker's white) once it's folded over.
  //
  //   On:  the piece touches down along the edge opposite its corner, held up
  //        at an angle, and the fold rolls across to the corner, pressing it
  //        flat as it goes.
  //   Off: the corner lifts and folds back, the fold rolls across the whole
  //        piece, and it leaves a few px the way the fold went, fading.
  //
  // Each piece's corner, lean, angles and pace come from its seed, so no two
  // pieces of a set move alike and every source moves them the same. The
  // keyframes are sampled, linear between samples, so the clip, the flap and
  // the crease move as one; the fold's lean never changes within a move, so
  // every clip keeps its four points and every transform its list.

  const SAMPLES = 16;
  // Each kind's lean off square (degrees, a range the seed picks in).
  const LEANS = { tape: [5, 15], sticker: [28, 56] };
  const clamp01 = (t) => Math.min(1, Math.max(0, t));
  const span = (t, a, b) => clamp01((t - a) / (b - a));
  const inOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(2 - 2 * t, 3) / 2);
  const outC = (t) => 1 - Math.pow(1 - t, 3);
  const mix = (a, b, t) => a + (b - a) * t;
  const f1 = (n) => n.toFixed(1);

  /** The fold in a fw × fh piece, starting at `corner` ({ left, top }): at(s, c) is it s px in, the flap scaled by c. */
  function fold(fw, fh, corner, lean) {
    const r = lean * Math.PI / 180;
    const n = { x: (corner.left ? -1 : 1) * Math.cos(r), y: (corner.top ? -1 : 1) * Math.sin(r) };   // towards the corner
    const d = { x: -n.y, y: n.x };                                                                      // along the fold
    const c0 = { x: corner.left ? 0 : fw, y: corner.top ? 0 : fh };
    const far = Math.max(...[[0, 0], [fw, 0], [0, fh], [fw, fh]].map(([x, y]) => (c0.x - x) * n.x + (c0.y - y) * n.y));
    const line = Math.atan2(d.y, d.x) * 180 / Math.PI, normal = Math.atan2(n.y, n.x) * 180 / Math.PI;
    // Half-planes only as big as the piece needs: a clip reaching far past it makes Chrome raster a
    // filter surface that size every frame (at 2000px, frames of several hundred ms).
    const L = Math.ceil(Math.hypot(fw, fh) + 40);
    return {
      far, L, n,
      at(s, c) {
        const P = { x: c0.x - s * n.x, y: c0.y - s * n.y };
        const pt = (u, v) => `${f1(P.x + u * d.x + v * n.x)}px ${f1(P.y + u * d.y + v * n.y)}px`;
        const half = (v) => `polygon(${pt(L, 0)}, ${pt(-L, 0)}, ${pt(-L, v)}, ${pt(L, v)})`;
        const k = Math.abs(c) < 0.004 ? (c < 0 ? -0.004 : 0.004) : c;   // never a flat (uninvertible) matrix
        return {
          stuck: half(-L),
          flap: half(L),
          turn: `translate(${f1(P.x)}px, ${f1(P.y)}px) rotate(${line.toFixed(2)}deg) scaleY(${k.toFixed(3)}) rotate(${(-line).toFixed(2)}deg) translate(${f1(-P.x)}px, ${f1(-P.y)}px)`,
          crease: `translate(${f1(P.x)}px, ${f1(P.y)}px) rotate(${normal.toFixed(2)}deg) translate(0px, ${-L / 2}px)`,
        };
      },
    };
  }

  /** The piece's resting shadow (bair.css), loosened by k as it comes up. */
  const liftShadow = (k, [a1, a2]) =>
    `drop-shadow(0px ${f1(1 + 2 * k)}px ${f1(1 + 2 * k)}px rgba(0,0,0,${(a1 - 0.2 * k).toFixed(3)})) ` +
    `drop-shadow(0px ${f1(3 + 6 * k)}px ${f1(4 + 6 * k)}px rgba(0,0,0,${(a2 - 0.08 * k).toFixed(3)}))`;

  /** How one piece moves, from its seed: which corner it's worked from, its lean, its angles and its pace. */
  function curlStyle(seed, kind, corners) {
    const R = (k) => P.rnd(seed, 3, k);
    const [lo, hi] = LEANS[kind];
    return {
      corner: corners[Math.floor(R(1) * corners.length) % corners.length],
      lean: mix(lo, hi, R(2)),
      held: mix(48, 66, R(3)),     // how far up the free part is held as it's laid on (degrees)
      lift: mix(95, 106, R(4)),    // how far past upright the corner is held as it's peeled
      pace: mix(0.9, 1.12, R(5)),  // a share of the base duration
    };
  }

  /**
   * Peel a piece off (off) or lay it on (!off). `surface` is what's clipped,
   * fw × fh, the frame the fold is drawn in; the flap goes into `host` over it
   * (turned by `turn` where the surface is turned and the host isn't); `el` is
   * what fades and, coming off, leaves. `front` is a node to draw the flap's
   * front with (a copy is made), `back` the style of its back. Returns when
   * it's done; the caller removes what it must.
   */
  function curl({ el, surface, host, turn, fw, fh, style, front, back, shadow, off, delay, duration }) {
    const F = fold(fw, fh, style.corner, style.lean);
    const wrap = host.appendChild(h("div", "bair-flap"));
    Object.assign(wrap.style, { width: `${fw}px`, height: `${fh}px`, transform: turn || "" });
    const flip = wrap.appendChild(h("div", "flap-turn"));
    const half = flip.appendChild(h("div", "flap-half"));
    const face = half.appendChild(h("div", "flap-face front"));
    const copy = face.appendChild(front.cloneNode(true));
    copy.style.transform = "none";
    const rear = half.appendChild(h("div", "flap-face back"));
    Object.assign(rear.style, back);
    // The bend's shade, cut to the piece's own shape like its back: left whole it's a long strip
    // across the fold's half-plane, and it (and the flap's shadow of it) shows far outside the piece.
    const shade = half.appendChild(h("div", "flap-shade"));
    for (const k of ["clipPath", "webkitMaskImage", "webkitMaskSize", "webkitMaskRepeat"]) if (back[k]) shade.style[k] = back[k];
    const crease = shade.appendChild(h("i", "flap-crease"));
    crease.style.height = `${F.L}px`;
    const fr = { surface: [], flip: [], half: [], crease: [], face: [], rear: [], el: [] };
    for (let i = 0; i < SAMPLES; i++) {
      const offset = i / (SAMPLES - 1);
      let s, deg, fade, leave, lifted;
      if (off) {
        // The corner comes up past upright and is held there while the fold rolls most of the way across
        // (seen from in front, the raised part is a short foreshortened strip of its back); then it leaves.
        // Folded flatter, the raised part would lie out past the piece and read as a slab sliding off it.
        const roll = inOut(span(offset, 0, 0.8));
        s = offset === 0 ? -40 : -2 + (F.far * 0.86) * roll;
        deg = mix(style.lift, style.lift + 10, outC(span(offset, 0, 0.7)));
        leave = Math.pow(span(offset, 0.72, 1), 2);
        fade = 1 - Math.pow(span(offset, 0.7, 1), 1.4);
        lifted = inOut(span(offset, 0.1, 0.8));
      } else {
        // Down along the far edge, held up; the fold rolls to the corner, the angle easing down as it's pressed.
        const roll = inOut(offset);
        s = offset === 1 ? -40 : F.far + 2 - (F.far + 4) * roll;
        deg = mix(style.held, 14, outC(offset));
        leave = 0;
        fade = span(offset, 0, 0.16);
        lifted = 1 - inOut(span(offset, 0.4, 1));
      }
      const c = Math.cos(deg * Math.PI / 180);
      const g = F.at(s, c);
      fr.surface.push({ offset, clipPath: g.stuck, filter: liftShadow(lifted, shadow) });
      fr.flip.push({ offset, transform: g.turn });
      fr.half.push({ offset, clipPath: g.flap });
      fr.crease.push({ offset, transform: g.crease, opacity: f1(0.35 + 0.65 * Math.min(1, Math.abs(1 - c))) });
      fr.face.push({ offset, opacity: c > 0 ? 1 : 0 });
      fr.rear.push({ offset, opacity: c > 0 ? 0 : 1 });
      // Leaving, the piece goes a few px the way the fold went (away from its corner).
      fr.el.push({ offset, opacity: f1(fade), transform: `translate(${f1(-F.n.x * 14 * leave)}px, ${f1(-F.n.y * 14 * leave)}px)` });
    }
    const opts = { duration: Math.round(duration * style.pace), delay, easing: "linear" };
    for (const [node, frames] of [[surface, fr.surface], [flip, fr.flip], [half, fr.half], [crease, fr.crease], [face, fr.face], [rear, fr.rear], [el, fr.el]]) {
      run(node, frames, opts);
    }
    setTimeout(() => wrap.remove(), delay + opts.duration + 50);
    return delay + opts.duration;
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
    el.__seed = seed;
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
  const TAPE_PLAN_SIZES = { tag: ["tag", "small"], strip: "small", pronoun: "small" };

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
    out.tag = { text: tag, tone: "black", size: tagSize, seed: P.seedFor(sb, a.side, "tag"), maxTilt: TAG_TILT, x: left, y: top, ...tw };

    // The small strips go on around the tag, each on its own, a few px clear of it: the prefix above
    // its outer end, the [L] above its inner end (or after the prefix), the pronoun under its inner end.
    // Each is set in from its end and off the tag by its own seeded few px, so they read as stuck on by hand.
    // `a.limit`, where there is one, is the x no strip crosses on the inner side (the player TV's readouts);
    // `a.bounds` is the span they all stay in (the gameplay's panel; else the frame).
    const [minX, maxX] = a.bounds ?? [4, 1916];
    const clampX = (x, w) => {
      const kept = a.limit == null ? x : a.edge === "left" ? Math.min(x, a.limit - w) : Math.max(x, a.limit);
      return Math.max(minX, Math.min(kept, maxX - w));
    };
    // Lined up on one end of the tag, set in from it by a seeded few px, at y.
    const strip = (what, text, tone, size, end, y) => {
      const f = fitWidth(text, size, 150);
      const seed = P.seedFor(sb, a.side, what);
      const inset = Math.round(P.rnd(seed, 6, 1) * 10);
      const atEnd = end === "left" ? left + inset : right - inset - f.w;
      return { text, tone, size, seed, maxTilt: STRIP_TILT, x: clampX(atEnd, f.w), y, ...f };
    };
    const gap = (what, k) => 3 + Math.round(P.rnd(P.seedFor(sb, a.side, what), 6, k) * 4);
    const outerEnd = a.edge, innerEnd = a.edge === "left" ? "right" : "left";
    const prefix = sb?.isDoubles ? "" : String(p?.prefix ?? "").trim().toUpperCase();
    const above = (what) => top - P.TAPE_SIZES[sizes.strip].h - gap(what, 2);
    if (prefix) out.prefix = strip("prefix", prefix, "teal", sizes.strip, outerEnd, above("prefix"));
    // The gold strip: the [L], or a page's own mark in its place (ZAINITH's COMBO).
    const mark = side?.mark || (side?.losers ? "[L]" : "");
    if (mark) {
      const L = strip("losers", mark, "gold", sizes.strip, prefix ? innerEnd : outerEnd, above("losers"));
      // A short tag puts both ends close: the [L] goes on after the prefix instead, clear of it.
      const q = out.prefix;
      if (q && L.x < q.x + q.w + 8 && q.x < L.x + L.w + 8) {
        L.x = clampX(a.edge === "left" ? q.x + q.w + 10 : q.x - 10 - L.w, L.w);
      }
      out.losers = L;
    }
    const pronoun = sb?.isDoubles ? "" : String(p?.pronoun ?? "").trim().toUpperCase();
    if (pronoun) out.pronoun = strip("pronoun", pronoun, "green", sizes.pronoun, innerEnd, top + H + gap("pronoun", 2));
    return out;
  }

  /**
   * A doubles team's tapes: each player's tag on its own black tape (the first ending in " /"), in a row
   * from the anchor, the second slapped over the end of the first; the team's
   * (L) above the first tag's outer end. No prefixes or pronouns: four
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
      const [minX, maxX] = a.bounds ?? [4, 1916];
      const seed = P.seedFor(sb, a.side, "losers");
      out.losers = {
        text: "[L]", tone: "gold", size: "small", seed, maxTilt: STRIP_TILT,
        x: Math.max(minX, Math.min(a.x + Math.round(P.rnd(seed, 6, 1) * 10), maxX - f2.w)),
        y: top - P.TAPE_SIZES.small.h - 3 - Math.round(P.rnd(seed, 6, 2) * 4), ...f2,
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

    /** Take everything off at once, unseen (TOSHIBAIR going off air); forgets the set. */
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
          if (have) peelTape(have.el, 0);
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
        if (!have && animate) curlTape(el, false, at3(SIDE_LAG * (this.a.side ?? 0) + LAY_STAGGER[i] + Math.round(P.rnd(want.seed, 5, 9) * 80)));
      });
      // The strips go on over the tag (and the second tag over the first).
      for (const name of this.pieces) if (this.on[name]) this.layer.appendChild(this.on[name].el);
    }

    _peelAll() {
      let gone = 0;
      this.pieces.forEach((name, i) => {
        const have = this.on[name];
        if (have) gone = Math.max(gone, peelTape(have.el, at3(i * PEEL_STAGGER)));
      });
      this.on = {};
      return gone;
    }
  }

  const TAPE_CORNERS = [{ left: true, top: true }, { left: false, top: true }, { left: true, top: false }, { left: false, top: false }];

  /** Peel a tape off (off) or lay it on, by its own corner (curlStyle); returns when it's done. */
  function curlTape(el, off, delay = 0) {
    if (still()) return 0;
    const tilt = el.firstChild, band = tilt.firstChild;
    return curl({
      el, surface: tilt, host: tilt, fw: parseFloat(el.style.width), fh: parseFloat(el.style.height),
      style: curlStyle(el.__seed ?? 0, "tape", TAPE_CORNERS), shadow: [0.5, 0.25], off, delay,
      duration: at3(off ? PEEL_MS : LAY_MS), front: band,
      // The back: the tape's own colour under a film of dull adhesive, cut like the tape.
      back: { background: `linear-gradient(rgba(150,140,120,0.2), rgba(150,140,120,0.2)), ${band.style.backgroundColor}`, clipPath: band.style.clipPath },
    });
  }

  /** Peel a tape off and drop it once it's gone; returns when it has. */
  function peelTape(el, delay = 0) {
    if (still()) { el.remove(); return 0; }
    const gone = curlTape(el, true, delay);
    setTimeout(() => el.remove(), gone);
    return gone;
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
      // The top one comes off first: one under another can't lift until it's clear.
      let gone = 0, clear = 0;
      const going = [...this.on].filter(([key]) => !wanted.has(key)).sort((a, b) => +b[1].el.style.zIndex - +a[1].el.style.zIndex);
      for (const [key, it] of going) {
        clear = Math.max(clear, this._peel(it.el, at3(STICKER_STAGGER * gone++)));
        this.on.delete(key);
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
        if (!this.first) this._stick(el, clear);   // on once what's coming off is off
      }
      this.first = false;
    }

    /** Peel the whole stack off, top first (another channel picked); returns when the last is gone. */
    peelOff() {
      let gone = 0, i = 0;
      for (const [, it] of [...this.on].sort((a, b) => +b[1].el.style.zIndex - +a[1].el.style.zIndex)) {
        gone = Math.max(gone, this._peel(it.el, at3(STICKER_STAGGER * i++)));
      }
      this.on.clear();
      return gone;
    }

    /** Take the stack off at once, unseen; the next update puts it back without a move. */
    clear() {
      for (const { el } of this.on.values()) el.remove();
      this.on.clear();
      this.first = true;
    }

    _make(s, seed) {
      const k = (this.a.size || 66) / 66;
      const base = SPOTS[s.spot] || SPOTS[0];
      const spot = { dx: Math.round(base.dx * k), dy: Math.round(base.dy * k), size: Math.round(base.size * k) };
      const dir = this.a.side === 0 ? 1 : -1;
      const tilt = ((P.rnd(seed, s.n, 7) * 2 - 1) * 13).toFixed(1);
      const el = h("div", "bair-sticker");
      el.__seed = P.hashSeed(`${seed}|${s.codename}|${s.n}`);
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

    /** Peel a sticker off (off) or smooth it on, by one of its corners (curlStyle). */
    _curl(el, off, delay = 0) {
      if (still()) return 0;
      const img = el.firstChild, size = parseFloat(el.style.width);
      return curl({
        el, surface: img, host: el, turn: img.style.transform, fw: size, fh: size,
        style: curlStyle(el.__seed ?? 0, "sticker", TAPE_CORNERS), shadow: [0.55, 0.3], off, delay,
        duration: at3(off ? PEEL_MS : LAY_MS), front: img,
        // The back: white paper, the sticker's own die-cut shape.
        back: { background: "#ebe6da", webkitMaskImage: `url("${img.src}")`, webkitMaskSize: "100% 100%", webkitMaskRepeat: "no-repeat" },
      });
    }

    _stick(el, delay = 0) { this._curl(el, false, delay); }

    /** Peel one off and drop it once it's gone; returns when it has. */
    _peel(el, delay = 0) {
      if (still()) { el.remove(); return 0; }
      const gone = this._curl(el, true, delay);
      setTimeout(() => el.remove(), gone);
      return gone;
    }
  }

  // ── Knob ───────────────────────────────────────────────────────────────────
  //
  // Games won on a 0–5 dial. The plate has the body (rim, dial, hub, their
  // grain, arrow, caption); here are the numbers and the grip bar, which turn
  // together, and the light over them (a baked image), which doesn't. A turn
  // clicks through every detent it passes: up to just past each, then
  // dropped into it.

  /** Keyframes turning a dial from one detent angle to another, clicking into each on the way. */
  function detents(from, to, step) {
    const n = Math.max(1, Math.round(Math.abs(to - from) / step));
    const dir = Math.sign(to - from) || 1;
    const frames = [];
    for (let k = 0; k < n; k++) {
      const a0 = from + dir * step * k, a1 = a0 + dir * step;
      const o0 = k / n, o1 = (k + 1) / n;
      frames.push({ offset: o0, transform: `rotate(${a0}deg)`, easing: EASE.detentIn });
      frames.push({ offset: o0 + (o1 - o0) * 0.7, transform: `rotate(${a1 + dir * 2.5}deg)`, easing: EASE.detentClick });
    }
    frames.push({ offset: 1, transform: `rotate(${to}deg)` });
    return { frames, n };
  }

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
          transformOrigin: `${m.nb / 2}px ${m.rn + m.nb / 2}px`, transform: `rotate(${i * m.step}deg)`,
        });
        n.style.setProperty("--fs", `${m.fs}px`);   // bair.css sizes the lit one up from it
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
      this.litTimer = null;
    }

    set(score) {
      const v = P.knobValue(score);
      if (v === this.value) return;
      const from = this.value === null ? null : P.knobAngle(this.value);
      const to = P.knobAngle(v);
      this.value = v;
      const light = () => this.nums.forEach((n, i) => n.classList.toggle("lit", i === v));
      clearTimeout(this.litTimer);
      if (from === null || still()) {
        light();
        for (const el of [this.ring, this.barTurn]) el.style.transform = `rotate(${to}deg)`;
        return;
      }
      const { frames, n } = detents(from, to, 360 / (P.KNOB_MAX + 1));
      const duration = Math.min(at3(KNOB_STEP_MS + (n - 1) * KNOB_NEXT_MS), at3(KNOB_MAX_MS));
      for (const el of [this.ring, this.barTurn]) {
        el.style.transform = `rotate(${to}deg)`;
        run(el, frames, { duration, easing: "linear" });
      }
      // The number lights as the dial drops into its last detent (bair.css fades it in).
      this.nums.forEach((num) => num.classList.remove("lit"));
      this.litTimer = setTimeout(light, Math.max(0, duration - at3(KNOB_STEP_MS) * 0.5));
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
        if (was === null) continue;
        if (on && !was.includes(k)) {
          // A segment striking: on, a dip, on.
          run(this.segs[k], [
            { opacity: 0.12 }, { opacity: 1, offset: 0.22 }, { opacity: 0.6, offset: 0.42 }, { opacity: 1, offset: 0.64 }, { opacity: 1 },
          ], { duration: at3(DIGIT_MS), easing: "linear" });
        } else if (!on && was.includes(k)) {
          // One going out fades over a moment rather than vanishing.
          run(this.segs[k], [{ fill: SEG_ON }, { fill: SEG_OFF }], { duration: at3(DIGIT_MS * 0.7), easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" });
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

  // ── The tuner change ───────────────────────────────────────────────────────
  //
  // Every Bair screen changes channel the same way: the picture stays where
  // it is, loses horizontal hold (snapping a few px side to side, skewed like
  // a torn line) and dims out under a black bar rolling down the glass;
  // static comes up in two or three hard steps; at the swap the next channel
  // comes up in place, tearing less each time, and locks with a small lift
  // of brightness. Nothing travels up or down but the bar. The screen card, SAMUSUNG and the player TV use these parts on
  // their own clocks (a screen with no picture of its own, the player TV's
  // cameras, gets the bar and the static only).

  /** The roll bar, made once, just over a screen's static (it darkens the snow too, as a real one does). */
  function rollBar(snow) {
    const next = snow.nextElementSibling;
    if (next && next.classList.contains("bair-roll")) return next;
    const bar = h("div", "bair-roll");
    snow.after(bar);
    return bar;
  }

  /** The black bar crossing the screen from `from` to `to` (its own heights; 0 = at the top). */
  function roll(snow, duration, { from = -1, to = 4, delay = 0, easing = "cubic-bezier(0.4, 0, 1, 1)" } = {}) {
    if (still()) return;
    run(rollBar(snow), [
      { transform: `translateY(${from * 100}%)`, opacity: 1 },
      { transform: `translateY(${to * 100}%)`, opacity: 1 },
    ], { duration, delay, easing });
  }

  /**
   * Static over the glass in hard steps (`levels`, each held for an equal
   * share of the first 80%), then gone over the rest. `on` runs its jitter.
   */
  function staticSteps(snow, duration, levels = [0.55, 0.28, 0.5]) {
    if (still()) return;
    snow.classList.add("on");
    const frames = [{ opacity: 0, offset: 0, easing: "steps(1, end)" }];
    const share = 0.72 / levels.length;
    levels.forEach((o, i) => frames.push({ opacity: o, offset: 0.06 + i * share, easing: i === levels.length - 1 ? "linear" : "steps(1, end)" }));
    frames.push({ opacity: levels[levels.length - 1], offset: 0.8 }, { opacity: 0, offset: 1 });
    run(snow, frames, { duration, easing: "linear" });
    setTimeout(() => snow.classList.remove("on"), duration);
  }

  // Each change of a tear is a snap, not a drift: a fast curve between its frames.
  const SNAP = "cubic-bezier(0.6, 0, 0.4, 1)";
  const tear = (x, sk) => `translateX(${x}px) skewX(${sk}deg)`;

  /** The picture losing hold where it is: torn side to side, dimming out. Held at its end (fill: forwards) until cancelled. */
  function tuneOut(el, duration) {
    if (still()) return null;
    return play(el, [
      { transform: tear(0, 0), filter: "brightness(1)", opacity: 1, easing: SNAP },
      { transform: tear(-6, -3), filter: "brightness(0.92)", opacity: 1, offset: 0.16, easing: SNAP },
      { transform: tear(4, 2.5), filter: "brightness(0.84)", opacity: 1, offset: 0.32, easing: SNAP },
      { transform: tear(-8, -4), filter: "brightness(0.7)", opacity: 0.85, offset: 0.5, easing: SNAP },
      { transform: tear(5, 2), filter: "brightness(0.55)", opacity: 0.55, offset: 0.68, easing: "linear" },
      { transform: tear(-2, -1), filter: "brightness(0.4)", opacity: 0 },
    ], { duration, easing: "linear", fill: "forwards" });
  }

  /** The next channel coming up where it is, tearing less each time, and locking with a small lift. */
  function tuneIn(el, duration) {
    if (still()) return;
    run(el, [
      { transform: tear(6, 3), filter: "brightness(0.55)", opacity: 0, easing: SNAP },
      { transform: tear(-5, -2.5), filter: "brightness(0.8)", opacity: 1, offset: 0.14, easing: SNAP },
      { transform: tear(3, 1.5), filter: "brightness(0.94)", opacity: 1, offset: 0.28, easing: SNAP },
      { transform: tear(-1, -0.5), filter: "brightness(1)", opacity: 1, offset: 0.42, easing: SNAP },
      { transform: tear(0, 0), filter: "brightness(1)", opacity: 1, offset: 0.56, easing: "ease-out" },
      { transform: tear(0, 0), filter: "brightness(1.14)", opacity: 1, offset: 0.74, easing: "ease-in-out" },
      { transform: tear(0, 0), filter: "brightness(1)", opacity: 1 },
    ], { duration, easing: "linear" });
  }

  const Tuner = { roll, staticSteps, tuneOut, tuneIn };

  /** Hold `el` on `frames` (fill: forwards) in place of whatever it was holding. */
  const hold = (el, frames, opts) => {
    for (const a of el.getAnimations()) a.cancel();
    return play(el, frames, { ...opts, fill: "forwards" });
  };
  const STEP = "steps(1, end)";

  /**
   * A TV's glass changing channel over what OBS shows under the page (the
   * player TV's cameras, the room camera on TOSHIBAIR and SHINEY): the black
   * rolls down over the glass behind the roll bar and static comes up in
   * steps; OBS switches under the black (geometry.js TV_FLIP, the app's clock
   * too); then the black rolls off downwards, the static steps away and the
   * picture locks with a small lift. `glass` holds a `.tv-blank` and a
   * `.kd-static`; everything is under the plate, so its scanlines lie over it.
   */
  class GlassFlip {
    constructor(glass) {
      this.blank = glass.querySelector(".tv-blank");
      this.snow = glass.querySelector(".kd-static");
      this.pump = this.snow.parentNode.insertBefore(h("div", "tv-pump"), this.snow);   // the lock's small lift
      this.covered = false;
      this.timer = null;
    }

    /**
     * Change channel: cover the glass (once, however many changes come while
     * it's black), then `reveal()` and the black rolling off `revealAtMs` after
     * the last change, and `locked()` as the picture catches, unless another
     * change has started by then.
     */
    change({ reveal, locked = () => {} }) {
      const F = root.BairGeometry.TV_FLIP;
      if (!this.covered) {
        this.covered = true;
        const cover = at3(F.coverMs);
        hold(this.blank, [
          { opacity: 1, clipPath: "inset(0% 0% 100% 0%)" },
          { opacity: 1, clipPath: "inset(0% 0% 0% 0%)" },
        ], { duration: cover, easing: "cubic-bezier(0.4, 0, 1, 1)" });
        roll(this.snow, cover, { from: -1, to: 4.2 });
        // The static's steps over the hold: up as the black lands, down, up again at the switch.
        this.snow.classList.add("on");
        hold(this.snow, [
          { opacity: 0, easing: STEP },
          { opacity: 0.62, offset: F.coverMs / F.revealAtMs, easing: STEP },
          { opacity: 0.34, offset: 0.48, easing: STEP },
          { opacity: 0.6, offset: F.switchAtMs / F.revealAtMs + 0.04, easing: STEP },
          { opacity: 0.6 },
        ], { duration: at3(F.revealAtMs) });
      }
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this._reveal(reveal, locked), at3(F.revealAtMs));
    }

    /** The next channel: the black rolls off downwards behind the bar, the static steps away, the picture locks. */
    _reveal(reveal, locked) {
      const F = root.BairGeometry.TV_FLIP;
      this.covered = false;
      reveal();
      const out = at3(F.doneMs - F.revealAtMs);
      const catchMs = Math.round(out * 0.55);
      hold(this.blank, [
        { opacity: 1, clipPath: "inset(0% 0% 0% 0%)" },
        { opacity: 1, clipPath: "inset(100% 0% 0% 0%)" },
      ], { duration: catchMs, easing: "cubic-bezier(0.3, 0, 0.2, 1)" });
      roll(this.snow, catchMs, { from: -1, to: 4.2, easing: "cubic-bezier(0.3, 0, 0.2, 1)" });
      hold(this.snow, [
        { opacity: 0.6, easing: STEP }, { opacity: 0.78, offset: 0.2, easing: STEP }, { opacity: 0.3, offset: 0.45 }, { opacity: 0 },
      ], { duration: out });
      setTimeout(() => this.snow.classList.remove("on"), out);
      hold(this.pump, [{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 0.09, offset: 0.68 }, { opacity: 0 }], { duration: out, easing: "ease-in-out" });
      setTimeout(() => { if (!this.covered) locked(); }, catchMs);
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

  // ── Picked or on the wall ──────────────────────────────────────────────────

  /**
   * The wall shows every set at once, and only the one picked wears its
   * labels: the tapes, the stickers, the channel window, the badge and the
   * chins' readouts (docs/BAIR.md, "Labels on the wall"). The app says which
   * set that is (`bair-channel` `selected`, lib/bair/channels.js): the one on
   * air or being pushed into, "den" while the camera pulls back. Not knowing
   * (no word yet, OBS away, Hundred Acres on, no Bair scene on air) counts as
   * picked, so a page on air never loses its labels to a lost connection.
   *
   * `fn(picked, animate)` runs on each change, unanimated the first time
   * (the page's own first draw shows it). `body.away` fades what doesn't peel
   * (bair.css).
   */
  function picked(ov, channel, fn) {
    let was = true, heard = false;
    ov.on("bair-channel", (c) => {
      const now = !c?.show || c.selected == null || c.selected === channel;
      const animate = heard;
      heard = true;
      if (now === was) return;
      was = now;
      document.body.classList.toggle("away", !now);
      fn(now, animate);
    });
  }

  root.BairLive = { Tapes, Stickers, Knob, Readout, TeamLip, Channel, Badge, Tuner, GlassFlip, tapePlan, tapeEl, curlTape, peelTape, picked, at3, run, EASE };
})(window);
