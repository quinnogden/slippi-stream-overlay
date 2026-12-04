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
  const LAY_STAGGER = [0, 110, 170, 220];   // tag, prefix, [L], pronoun (a team: tag, tag2, [L])
  const PEEL_STAGGER = 60;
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
  // A tape or a sticker comes off from a corner. A fold line, at a fixed lean,
  // sweeps in from the piece's outer top corner: what's past it is clipped off
  // the piece and drawn again mirrored over the fold, as its back (the dull
  // adhesive of a tape, a sticker's white), shaded into the crease; then the
  // piece lifts away and its shadow loosens. Going on is the same run
  // backwards: it comes down with a corner still folded back, is smoothed
  // flat, and its shadow tightens. The keyframes are sampled, linear between
  // samples, so the clip, the mirror and the crease move as one; the fold's
  // angle never changes, so every clip keeps its four points and every
  // transform its list.

  const FOLD_L = 2000, CREASE_H = 600, SAMPLES = 15;
  // Each kind's fold: its lean off square (degrees), and how far in it gets before the piece lifts (a share of the piece, at most max px).
  const FOLDS = { tape: { lean: 9, reach: 0.3, max: 56 }, sticker: { lean: 42, reach: 0.42, max: 60 } };
  const clamp01 = (t) => Math.min(1, Math.max(0, t));
  const span = (t, a, b) => clamp01((t - a) / (b - a));
  const inOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(2 - 2 * t, 3) / 2);
  const outC = (t) => 1 - Math.pow(1 - t, 3);
  const f1 = (n) => n.toFixed(1);

  /** The fold in a fw × fh piece, from its top corner on the outer side: at(s) is it s px in. */
  function fold(fw, fh, outerLeft, lean) {
    const r = lean * Math.PI / 180;
    const n = { x: (outerLeft ? -1 : 1) * Math.cos(r), y: -Math.sin(r) };   // towards the corner
    const d = { x: -n.y, y: n.x };                                            // along the fold
    const c = { x: outerLeft ? 0 : fw, y: 0 };
    const far = Math.max(...[[0, 0], [fw, 0], [0, fh], [fw, fh]].map(([x, y]) => (c.x - x) * n.x + (c.y - y) * n.y));
    const line = Math.atan2(d.y, d.x) * 180 / Math.PI, normal = Math.atan2(n.y, n.x) * 180 / Math.PI;
    return {
      far,
      at(s) {
        const P = { x: c.x - s * n.x, y: c.y - s * n.y };
        const pt = (u, v) => `${f1(P.x + u * d.x + v * n.x)}px ${f1(P.y + u * d.y + v * n.y)}px`;
        const half = (v) => `polygon(${pt(FOLD_L, 0)}, ${pt(-FOLD_L, 0)}, ${pt(-FOLD_L, v)}, ${pt(FOLD_L, v)})`;
        return {
          stuck: half(-FOLD_L),
          peeled: half(FOLD_L),
          mirror: `translate(${f1(P.x)}px, ${f1(P.y)}px) rotate(${line.toFixed(2)}deg) scaleY(-1) rotate(${(-line).toFixed(2)}deg) translate(${f1(-P.x)}px, ${f1(-P.y)}px)`,
          crease: `translate(${f1(P.x)}px, ${f1(P.y)}px) rotate(${normal.toFixed(2)}deg) translate(0px, ${-CREASE_H / 2}px)`,
        };
      },
    };
  }

  /** The piece's resting shadow (bair.css), loosened by k as it lifts. */
  const liftShadow = (k, [a1, a2]) =>
    `drop-shadow(0px ${f1(1 + 3 * k)}px ${f1(1 + 3 * k)}px rgba(0,0,0,${(a1 - 0.22 * k).toFixed(3)})) ` +
    `drop-shadow(0px ${f1(3 + 9 * k)}px ${f1(4 + 9 * k)}px rgba(0,0,0,${(a2 - 0.08 * k).toFixed(3)}))`;

  /**
   * Peel a piece off (off) or lay it down (!off). `surface` is what's clipped,
   * fw × fh, the frame the fold is drawn in; the flap goes into `host` over it
   * (turned by `turn` where the surface is turned and the host isn't); `el` is
   * what lifts. Returns when it's done; the caller removes what it must.
   */
  function curl({ el, surface, host, turn, fw, fh, outerLeft, kind, face, shadow, off, delay, duration }) {
    const K = FOLDS[kind];
    const F = fold(fw, fh, outerLeft, K.lean);
    const reach = Math.min(F.far * K.reach, K.max);
    const pull = outerLeft ? -1 : 1;
    const wrap = host.appendChild(h("div", "bair-flap"));
    Object.assign(wrap.style, { width: `${fw}px`, height: `${fh}px`, transform: turn || "" });
    const mirror = wrap.appendChild(h("div", "flap-mirror"));
    const half = mirror.appendChild(h("div", "flap-half"));
    const back = half.appendChild(h("div", "flap-face"));
    Object.assign(back.style, face);
    const crease = back.appendChild(h("i", "flap-crease"));
    const fr = { surface: [], mirror: [], half: [], crease: [], el: [] };
    for (let i = 0; i < SAMPLES; i++) {
      const offset = i / (SAMPLES - 1);
      const t = off ? offset : 1 - offset;   // time on the peel: laying down runs it backwards
      // How far in the fold is: none at rest (well clear of the shadow), `reach` by 0.6, then on a little as it lifts.
      const s = t === 0 ? -40 : t <= 0.6 ? -2 + (reach + 2) * inOut(t / 0.6) : reach * (1 + 0.25 * outC(span(t, 0.6, 1)));
      const g = F.at(s);
      const k = Math.pow(span(t, 0.45, 1), 2);   // the lift, gathering speed as it leaves
      fr.surface.push({ offset, clipPath: g.stuck, filter: liftShadow(inOut(span(t, 0.25, 0.85)), shadow) });
      fr.mirror.push({ offset, transform: g.mirror });
      fr.half.push({ offset, clipPath: g.peeled });
      fr.crease.push({ offset, transform: g.crease });
      fr.el.push({
        offset, opacity: 1 - Math.pow(span(t, 0.6, 1), 1.5),
        transform: `translate(${f1(pull * 38 * k)}px, ${f1(-30 * k)}px) rotate(${(pull * 10 * k).toFixed(2)}deg) scale(${(1 + 0.05 * k).toFixed(4)})`,
      });
    }
    const opts = { duration, delay, easing: "linear" };
    run(surface, fr.surface, opts);
    run(mirror, fr.mirror, opts);
    run(half, fr.half, opts);
    run(crease, fr.crease, opts);
    run(el, fr.el, opts);
    if (!off) setTimeout(() => wrap.remove(), delay + duration + 50);
    return delay + duration;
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
        if (!have && animate) this._curl(el, false, at3(LAY_STAGGER[i]));
      });
      // The strips go on over the tag (and the second tag over the first).
      for (const name of this.pieces) if (this.on[name]) this.layer.appendChild(this.on[name].el);
    }

    /** Peel a tape off (off) or lay it on, from its outer end (the anchor); returns when it's done. */
    _curl(el, off, delay) {
      if (still()) return 0;
      const tilt = el.firstChild, band = tilt.firstChild;
      return curl({
        el, surface: tilt, host: tilt, fw: parseFloat(el.style.width), fh: parseFloat(el.style.height),
        outerLeft: this.a.edge === "left", kind: "tape", shadow: [0.5, 0.25], off, delay,
        duration: at3(off ? PEEL_MS : LAY_MS),
        // The back: the tape's own colour under a film of dull adhesive, cut like the tape.
        face: { background: `linear-gradient(rgba(150,140,120,0.2), rgba(150,140,120,0.2)), ${band.style.backgroundColor}`, clipPath: band.style.clipPath },
      });
    }

    /** Peel one off and drop it once it's gone; returns when it has. */
    _peel(el, delay) {
      if (still()) { el.remove(); return 0; }
      const gone = this._curl(el, true, delay);
      setTimeout(() => el.remove(), gone);
      return gone;
    }

    _peelAll() {
      let gone = 0;
      this.pieces.forEach((name, i) => {
        const have = this.on[name];
        if (have) gone = Math.max(gone, this._peel(have.el, at3(i * PEEL_STAGGER)));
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

    /** Peel a sticker off (off) or smooth it on, from its top corner towards the panel's edge. */
    _curl(el, off) {
      if (still()) return 0;
      const img = el.firstChild, size = parseFloat(el.style.width);
      return curl({
        el, surface: img, host: el, turn: img.style.transform, fw: size, fh: size,
        outerLeft: this.a.side === 0, kind: "sticker", shadow: [0.55, 0.3], off, delay: 0,
        duration: at3(off ? PEEL_MS : LAY_MS),
        // The back: white paper, the sticker's own die-cut shape.
        face: { background: "#ebe6da", webkitMaskImage: `url("${img.src}")`, webkitMaskSize: "100% 100%", webkitMaskRepeat: "no-repeat" },
      });
    }

    _stick(el) { this._curl(el, false); }

    _peel(el) {
      if (still()) { el.remove(); return; }
      setTimeout(() => el.remove(), this._curl(el, true));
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
  // Every Bair screen changes channel the same way: the picture loses its
  // vertical hold and rolls away under a black bar, tearing sideways as it
  // goes; static comes up in two or three hard steps; at the swap the next
  // channel rolls in from above, catches, and locks with a small lift of
  // brightness. The screen card, KODIAK and the player TV use these parts on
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

  /** The picture losing hold: down and away, torn sideways, dimming. Held at its end (fill: forwards) until cancelled. */
  function tuneOut(el, duration) {
    if (still()) return null;
    return play(el, [
      { transform: "translate(0px, 0%) skewX(0deg)", filter: "brightness(1)", opacity: 1 },
      { transform: "translate(-7px, 5%) skewX(-4deg)", filter: "brightness(0.9)", opacity: 1, offset: 0.3 },
      { transform: "translate(9px, 13%) skewX(3deg)", filter: "brightness(0.7)", opacity: 0.75, offset: 0.58 },
      { transform: "translate(-3px, 30%) skewX(-1deg)", filter: "brightness(0.5)", opacity: 0 },
    ], { duration, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" });
  }

  /** The next channel rolling in from above, catching, and locking with a small lift. */
  function tuneIn(el, duration) {
    if (still()) return;
    run(el, [
      { transform: "translate(0px, -22%) skewX(2deg)", filter: "brightness(0.6)", opacity: 0, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" },
      { transform: "translate(5px, -5%) skewX(-1.5deg)", filter: "brightness(0.9)", opacity: 1, offset: 0.34, easing: "cubic-bezier(0.3, 0, 0.3, 1)" },
      { transform: "translate(0px, 1.2%) skewX(0deg)", filter: "brightness(1)", opacity: 1, offset: 0.6, easing: "ease-out" },
      { transform: "translate(0px, 0%) skewX(0deg)", filter: "brightness(1.16)", opacity: 1, offset: 0.76, easing: "ease-in-out" },
      { transform: "translate(0px, 0%) skewX(0deg)", filter: "brightness(1)", opacity: 1 },
    ], { duration, easing: "linear" });
  }

  const Tuner = { roll, staticSteps, tuneOut, tuneIn };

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

  root.BairLive = { Tapes, Stickers, Knob, Readout, TeamLip, Channel, Badge, Tuner, tapePlan, tapeEl, at3, run, EASE };
})(window);
