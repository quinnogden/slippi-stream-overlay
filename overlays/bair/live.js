/**
 * live.js — the Bair parts that change on air: the name tapes, the sticker
 * stacks, the score knobs and readouts, the channel window and the maker's
 * badge.
 *
 * Each part's static half is on the page's plate (bake/kit.js); these draw
 * what moves, at the places geometry.js gives, from the rules in parts.js.
 * The moves are the Motion board's own — a tape or sticker peeled off from a
 * corner, or carried in and smoothed on; a knob turning past its mark
 * and settling — run through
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

  const PEEL_MS = 650, LAY_MS = 600, DIGIT_MS = 240, LIP_MS = 520;
  const KNOB_STEP_MS = 420, KNOB_NEXT_MS = 210, KNOB_MAX_MS = 1300;   // one detent, each one after, the most a turn takes
  // One rhythm for every page's labels. A side's pieces go on in this order: its tag, then the strips and
  // the stickers between them; each side after the one before by SIDE_LAG (the casters too, one by one).
  const LAY_STAGGER = [0, 190, 340, 480];   // tag, prefix, [L], pronoun (a team: tag, tag2, [L]); each piece adds up to 80 of its own
  const STICKER_LAY = [260, 370, 480];      // the stickers, bottom first
  const SIDE_LAG = 150;
  const PEEL_STAGGER = 80, STICKER_STAGGER = 90;
  // A change peels what changed and lays the new pieces on this long after: past the slowest peel
  // (its pace, the last piece's stagger) and a beat. One clock for both sides' tapes and stickers, so a
  // Switch Sides comes off together and goes back on together.
  const RELAY_MS = Math.ceil(PEEL_MS * 1.12) + 3 * PEEL_STAGGER + 120;
  const layDelay = (side, order, seed) => at3(SIDE_LAG * (side ?? 0) + order + Math.round(P.rnd(seed, 5, 9) * 80));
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

  /**
   * Keyframes that run on the main thread. Chrome composites a clip-path
   * animation (it paints the clip's mask off the main thread) and, as one
   * ends, can draw a frame of it at an earlier keyframe: a tape just laid
   * blinked to a sliver of its far end and back, about one show in three
   * (recorded in the showcase, 2026-12-20: 3 shows in 10 on Replay, 0 in 10
   * on the main thread). A custom property is never composited, so one in
   * the keyframes keeps the whole animation off the compositor. Every Bair
   * clip-path animation goes through this.
   */
  const onMain = (frames) => frames.map((f, i) => ({ ...f, "--bair-main": String(i) }));

  // ── Peeling ────────────────────────────────────────────────────────────────
  //
  // A tape or a sticker goes on and comes off by its own corner, pinned where
  // it's stuck: nothing slides. A fold line, at a lean, crosses the piece.
  // Behind it the piece is down (a clip-path half-plane); past it is the flap,
  // turned up about the fold by an angle: drawn foreshortened (scaled along
  // the fold's normal by its cosine), its front while it's under 90°, its back
  // (a tape's dull adhesive, a sticker's white) once it's folded over.
  //
  //   On:  the piece is carried in by its corner, a few px off and its shadow
  //        loose, until the edge opposite the corner touches down; the fold
  //        rolls across to the corner, smoothing it flat as it goes, and the
  //        shadow settles to rest with it. Once it's down, nothing moves.
  //   Off: the corner lifts and folds back, the fold rolls across the whole
  //        piece, and it leaves a few px the way the fold went, fading.
  //
  // Each piece's corner, lean, angles and pace come from its seed, so no two
  // pieces of a set move alike and every source moves them the same. The
  // keyframes are sampled, linear between samples, so the clip, the flap and
  // the crease move as one; the fold's lean never changes within a move, so
  // every clip keeps its four points and every transform its list.

  const SAMPLES = 16, LAY_SAMPLES = 31;
  const CARRY = 0.275;   // laid on: carried in until CARRY, then smoothed across to the end
  const LAID_PAST = 16;  // px past the corner the fold ends laid on: past the resting shadow, inside the clip's reach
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
    const fr = { surface: [], flip: [], half: [], crease: [], face: [], rear: [], el: [], wrap: [] };
    // Laid on, the samples are closer: the roll shares the move with the carry.
    const samples = off ? SAMPLES : LAY_SAMPLES;
    for (let i = 0; i < samples; i++) {
      const offset = i / (samples - 1);
      let s, deg, fade, leave, lifted, near = 0, size = 1;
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
        // Carried in: the whole piece is the flap, hinged on the far edge and held up, drifting in from
        // the corner's side and coming down until that edge touches (CARRY). Smoothed: the fold rolls
        // to the corner, the angle easing down as less is left to lay, and the shadow tightens to rest
        // with it, so the piece is still the moment it's down: no press, no sheen (2026-12-20, they read
        // as flashing). The fold ends LAID_PAST beyond the corner, rolled there, not jumped: the stuck
        // part's clip must take in the whole resting shadow at both ends (the clip is only L deep), or a
        // strip of shadow at one end is cut off while the move holds and grows back when it ends.
        const smooth = span(offset, CARRY, 1);
        near = 1 - outC(span(offset, 0, CARRY));
        s = F.far + 2 - (F.far + 2 + LAID_PAST) * inOut(smooth);
        deg = offset < CARRY ? mix(style.held + 14, style.held, 1 - near) : mix(style.held, 10, Math.pow(smooth, 1.6));
        leave = -near;
        fade = outC(span(offset, 0, 0.15));
        lifted = mix(0.8, 0, inOut(smooth));
        size = 1 + 0.05 * near;
        fr.wrap.push({ offset, filter: `drop-shadow(${f1(1 + 2 * near)}px ${f1(2 + 6 * near)}px ${f1(2 + 6 * near)}px rgba(0,0,0,${(0.4 - 0.14 * near).toFixed(3)}))` });
      }
      const c = Math.cos(deg * Math.PI / 180);
      const g = F.at(s, c);
      fr.surface.push({ offset, clipPath: g.stuck, filter: liftShadow(lifted, shadow) });
      fr.flip.push({ offset, transform: g.turn });
      fr.half.push({ offset, clipPath: g.flap });
      fr.crease.push({ offset, transform: g.crease, opacity: f1(0.35 + 0.65 * Math.min(1, Math.abs(1 - c))) });
      fr.face.push({ offset, opacity: c > 0 ? 1 : 0 });
      fr.rear.push({ offset, opacity: c > 0 ? 0 : 1 });
      // Leaving, the piece goes a few px the way the fold went (away from its corner); carried in, it
      // comes from a few px the other way (towards it).
      const shift = leave * (off ? 14 : 12);
      fr.el.push({ offset, opacity: f1(fade), transform: `translate(${f1(-F.n.x * shift)}px, ${f1(-F.n.y * shift)}px) scale(${size.toFixed(4)})` });
    }
    const opts = { duration: Math.round(duration * style.pace), delay, easing: "linear", fill: "both" };
    // The fold on the main thread (onMain: its clips must be), all of it, so the clips, the turn and the
    // crease draw from one clock and a busy frame can't open a seam between them. The flap's shadow is
    // a filter, never composited anyway. The carry (el) moves the whole piece, flap and all, so it
    // stays on the compositor.
    const folding = [[surface, fr.surface], [flip, fr.flip], [half, fr.half], [crease, fr.crease], [face, fr.face], [rear, fr.rear]];
    const anims = [...folding.map(([node, frames]) => play(node, onMain(frames), opts)), play(el, fr.el, opts)];
    if (!off) anims.push(play(wrap, fr.wrap, opts));
    // Ended in one task, the flap and every animation together. Each on its own timer, a frame could
    // fall between them (2 pieces in 58 in the showcase) and show the flap half taken down: its clip
    // off and its back or its crease still drawn over the piece, a blink once it was laid.
    setTimeout(() => { wrap.remove(); for (const a of anims) a.cancel(); }, delay + opts.duration + 50);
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
  // A piece is the same only where it is, too: a tag that grew moves the strips around it, and a
  // strip that has to move is peeled and laid on again, never slid.
  const same = (a, b) => a && b && a.text === b.text && a.size === b.size && a.tone === b.tone && a.w === b.w && a.x === b.x && a.y === b.y;
  const setOf = (sb) => sb?.setId || `manual:${sb?.round ?? ""}`;

  /**
   * One side's labels coming off and going on: what's peeling until when,
   * and the relay that lays the new pieces on once it's off. A change asked
   * for during the relay waits for it: the relay draws the latest.
   */
  class LabelClock {
    constructor() { this.timer = null; this.until = 0; }
    get busy() { return !!this.timer; }
    /** A piece peeling, done `gone` ms from now. */
    peeling(gone) { this.until = Math.max(this.until, Date.now() + gone); }
    /** How long until what's peeling is off, and a beat (0 with nothing peeling). */
    wait() { const left = this.until - Date.now(); return left > 0 ? left + at3(120) : 0; }
    relay(fn) { clearTimeout(this.timer); this.timer = setTimeout(() => { this.timer = null; fn(); }, at3(RELAY_MS)); }
    stop() { clearTimeout(this.timer); this.timer = null; }
  }

  /**
   * One side's tapes. Whatever changed (a new set, a name, a strip that
   * moved, Switch Sides) is peeled first, and the new pieces are laid on
   * once it's off (RELAY_MS); what didn't change stays put.
   */
  class Tapes {
    constructor(layer, anchor) {
      this.layer = layer;
      this.a = anchor;
      this.pieces = anchor.team ? TEAM_PIECES : PIECES;
      this.set = undefined;   // the set the tapes are for
      this.on = {};           // piece → { spec, el }
      this.clock = new LabelClock();
      this.latest = null;
    }

    update(sb) {
      this.latest = sb;
      if (this.set === undefined) {           // the first draw: the page's entrance shows it
        this.set = setOf(sb);
        this._draw(tapePlan(sb, this.a), false);
        return;
      }
      if (this.clock.busy) return;            // something's coming off: the relay draws the latest
      this.set = setOf(sb);
      this._draw(tapePlan(sb, this.a), true);
    }

    /** Peel everything off and forget the set (the layout is going); returns when the last is gone. */
    peelOff() {
      this.clock.stop();
      this.set = undefined;
      return this._peelAll();
    }

    /** Take everything off at once, unseen (TOSHIBAIR going off air); forgets the set. */
    clear() {
      this.clock.stop();
      this.set = undefined;
      for (const { el } of Object.values(this.on)) el.remove();
      this.on = {};
    }

    /** Lay the set's tapes on fresh (the layout has come in, the channel is picked): once anything still peeling is off. */
    slapOn(sb) {
      this.latest = sb;
      this.set = setOf(sb);
      this._draw(tapePlan(sb, this.a), true);
    }

    /** Bring the tapes to `plan`: peel what changed or went, then lay on what's new. */
    _draw(plan, animate) {
      animate = animate && !still();
      let peeled = 0;
      const coming = [];
      this.pieces.forEach((name, i) => {
        const want = plan[name], have = this.on[name];
        if (have && same(have.spec, want)) return;
        if (have) {
          if (animate) this.clock.peeling(peelTape(have.el, at3(PEEL_STAGGER * peeled)));
          else have.el.remove();
          peeled++;
          delete this.on[name];
        }
        if (want) coming.push([name, i, want]);
      });
      // What changed comes off first; the relay lays its new pieces on (with the latest names).
      if (animate && peeled) {
        if (coming.length) this.clock.relay(() => this._draw(tapePlan(this.latest, this.a), true));
        return;
      }
      const wait = animate ? this.clock.wait() : 0;
      for (const [name, i, want] of coming) {
        const el = tapeEl(want);
        this.layer.appendChild(el);
        this.on[name] = { spec: want, el };
        if (animate) curlTape(el, false, wait + layDelay(this.a.side, LAY_STAGGER[i], want.seed));
      }
      // The strips go on over the tag (and the second tag over the first).
      for (const name of this.pieces) if (this.on[name]) this.layer.appendChild(this.on[name].el);
    }

    _peelAll() {
      let gone = 0;
      this.pieces.forEach((name, i) => {
        const have = this.on[name];
        if (have) gone = Math.max(gone, peelTape(have.el, at3(i * PEEL_STAGGER)));
      });
      this.clock.peeling(gone);
      this.on = {};
      return gone;
    }
  }

  const TAPE_CORNERS = [{ left: true, top: true }, { left: false, top: true }, { left: true, top: false }, { left: false, top: false }];

  /** Peel a tape off (off) or lay it on, by its own corner (curlStyle); returns when it's done. */
  function curlTape(el, off, delay = 0) {
    if (still()) return 0;
    const tilt = el.firstChild, band = tilt.firstChild;
    // The flap goes beside the tilt, turned as it is, not in it: in it, the stuck part's clip cut away
    // every flap still on the corner's side of the fold (all of one being laid on).
    return curl({
      el, surface: tilt, host: el, turn: tilt.style.transform, fw: parseFloat(el.style.width), fh: parseFloat(el.style.height),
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
   * (parts.js stickerStack). A switch sticks a new one on; whatever changed
   * (a new set, a costume, the player on this side after Switch Sides) is
   * peeled, top first, and the new ones laid on, bottom first, on the tapes'
   * clock (RELAY_MS). A sticker never slides: it keeps its spot while it's on.
   */
  class Stickers {
    constructor(layer, anchor) {
      this.layer = layer;
      this.a = anchor;
      this.on = new Map();   // key → { el }
      this.first = true;
      this.clock = new LabelClock();
      this.latest = [null, false];
    }

    update(sb, liveGame) {
      this.latest = [sb, liveGame];
      if (this.clock.busy) return;            // something's coming off: the relay draws the latest
      this._draw(sb, liveGame, !this.first);
      this.first = false;
    }

    /** Lay the stack on fresh, in the tapes' rhythm (the layout has come in, the channel is picked). */
    slapOn(sb, liveGame) {
      this.latest = [sb, liveGame];
      this.first = false;
      this._draw(sb, liveGame, true);
    }

    /** Peel the whole stack off, top first (another channel picked); returns when the last is gone. */
    peelOff() {
      this.clock.stop();
      let gone = 0, i = 0;
      for (const [, it] of this._topFirst([...this.on])) {
        gone = Math.max(gone, this._peel(it.el, at3(STICKER_STAGGER * i++)));
      }
      this.clock.peeling(gone);
      this.on.clear();
      return gone;
    }

    /** Take the stack off at once, unseen; the next update puts it back without a move. */
    clear() {
      this.clock.stop();
      for (const { el } of this.on.values()) el.remove();
      this.on.clear();
      this.first = true;
    }

    _topFirst(entries) { return entries.sort((a, b) => +b[1].el.style.zIndex - +a[1].el.style.zIndex); }

    _draw(sb, liveGame, animate) {
      animate = animate && !still();
      const side = sb?.sides?.[this.a.side];
      // Whose stack it is: the side's entrant (a typed name's tag), so Switch Sides changes every sticker.
      const who = side?.entrantId ?? side?.players?.[0]?.tag ?? "";
      const stack = sb?.isDoubles || sb?.crew ? [] : P.stickerStack(P.playedBy(sb, this.a.side, liveGame));
      const seed = P.seedFor(sb, this.a.side, "sticker");
      const wanted = new Map(stack.map((s, z) => [`${setOf(sb)}|${who}|${s.codename}|${s.n}|${s.skin}`, { ...s, z }]));
      // The top one comes off first: one under another can't lift until it's clear.
      let peeled = 0;
      for (const [key, it] of this._topFirst([...this.on].filter(([key]) => !wanted.has(key)))) {
        if (animate) this.clock.peeling(this._peel(it.el, at3(STICKER_STAGGER * peeled)));
        else it.el.remove();
        peeled++;
        this.on.delete(key);
      }
      const coming = [];
      for (const [key, s] of wanted) {
        const have = this.on.get(key);
        if (have) have.el.style.zIndex = String(10 + s.z);
        else coming.push([key, s]);
      }
      if (animate && peeled) {
        if (coming.length) this.clock.relay(() => this._draw(...this.latest, true));
        return;
      }
      const wait = animate ? this.clock.wait() : 0;
      coming.forEach(([key, s], i) => {                  // bottom first
        const el = this._make(s, seed);
        el.style.zIndex = String(10 + s.z);
        this.layer.appendChild(el);
        this.on.set(key, { el });
        if (animate) this._stick(el, wait + layDelay(this.a.side, STICKER_LAY[Math.min(i, STICKER_LAY.length - 1)], el.__seed));
      });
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
  // static comes up in one hard step and fades; at the swap the next channel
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

  // ── The hiss ───────────────────────────────────────────────────────────────
  //
  // The tuner change's sound: off-air hiss, its level stepping with the snow.
  // Only on a page that turns it on (hiss(ov, channel): every TV but the
  // gameplay page) and only while that page's channel is the one picked, so
  // the wall's TVs changing behind the one on air stay quiet. Made from noise
  // here, no file: white noise with a little crackle, the lows and the very
  // top cut so it sits under the casters. Its source in OBS has "Control audio
  // via OBS" on (bair-obs.js), so it's in the stream's mix, on its own fader.
  // `?hiss=` sets its level (0 is off). An AudioContext waits for a click in a
  // browser; OBS's browser sources play without one.

  const HISS_LEVEL = 0.1;
  const hissState = { on: false, onAir: true, level: HISS_LEVEL, ctx: null, noise: null };

  function hissContext() {
    if (hissState.ctx) return hissState.ctx;
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    const ctx = hissState.ctx = new AC();
    const len = ctx.sampleRate * 2;
    hissState.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = hissState.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (Math.random() < 0.003 ? 2.4 : 1);
    return ctx;
  }

  /**
   * A voice of hiss, or null when it mustn't sound. `steps` are [ms from
   * now, level 0–1], each a step (a few ms soft, so it doesn't click); it
   * holds the last until `end`.
   */
  function hissVoice(steps) {
    if (!hissState.on || !hissState.onAir || !(hissState.level > 0) || still()) return null;
    const ac = hissContext();
    if (!ac) return null;
    if (ac.state === "suspended") ac.resume().catch(() => {});
    const src = ac.createBufferSource();
    src.buffer = hissState.noise;
    src.loop = true;
    const low = ac.createBiquadFilter();
    low.type = "highpass"; low.frequency.value = 650;
    const top = ac.createBiquadFilter();
    top.type = "lowpass"; top.frequency.value = 7000;
    const gain = ac.createGain();
    gain.gain.value = 0;
    src.connect(low).connect(top).connect(gain).connect(ac.destination);
    src.start(ac.currentTime, Math.random() * 1.5);
    const voice = {
      to(more) {
        const now = ac.currentTime;
        for (const [t, v] of more) gain.gain.setTargetAtTime(hissState.level * v, now + t / 1000, 0.004);
        return voice;
      },
      /** Fade out over `fade` ms, starting `after` ms from now, and stop. */
      end(after, fade) {
        const at = ac.currentTime + after / 1000;
        gain.gain.cancelScheduledValues(at);
        gain.gain.setTargetAtTime(0, at, Math.max(0.01, fade / 3000));
        try { src.stop(at + fade / 1000 + 0.05); } catch { /* already stopping */ }
      },
    };
    return voice.to(steps);
  }

  /** The set picked, or not knowing (picked()'s rule, without the stacked partner). */
  const isPicked = (c, channel) => !c?.show || c.selected == null || c.selected === channel;

  /** Turn the hiss on for this page, sounding while `channel` is the set picked. */
  function hiss(ov, channel) {
    hissState.on = true;
    const given = root.Overlay.param("hiss");
    if (given !== null && Number.isFinite(Number(given))) hissState.level = Math.max(0, Math.min(1, Number(given)));
    // The set itself, not its stacked partner: off air, its static mustn't hiss into the mix.
    ov.on("bair-channel", (c) => { hissState.onAir = isPicked(c, channel); });
  }

  /**
   * Static over the glass in hard steps (`levels`, each held for an equal
   * share of the first 80%), then gone over the rest, the hiss stepping with
   * it. `on` runs the snow. One pulse by default (the operator's call,
   * 2026-12-20: three read as stuttering).
   */
  const STATIC_MS = 420;   // at tempo 3: every screen's tuner static, SAMUSUNG's length (the operator's call, 2026-12-20)
  function staticSteps(snow, duration, levels = [0.7]) {
    if (still()) return;
    snow.classList.add("on");
    const frames = [{ opacity: 0, offset: 0, easing: "steps(1, end)" }];
    const share = 0.72 / levels.length;
    levels.forEach((o, i) => frames.push({ opacity: o, offset: 0.06 + i * share, easing: i === levels.length - 1 ? "linear" : "steps(1, end)" }));
    frames.push({ opacity: levels[levels.length - 1], offset: 0.8 }, { opacity: 0, offset: 1 });
    run(snow, frames, { duration, easing: "linear" });
    setTimeout(() => snow.classList.remove("on"), duration);
    const top = Math.max(...levels);
    hissVoice(levels.map((o, i) => [duration * (0.06 + i * share), o / top]))?.end(duration * 0.8, duration * 0.2);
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

  const Tuner = { roll, staticSteps, tuneOut, tuneIn, STATIC_MS };

  /** Hold `el` on `frames` (fill: forwards) in place of whatever it was holding. */
  const hold = (el, frames, opts) => {
    for (const a of el.getAnimations()) a.cancel();
    return play(el, frames, { ...opts, fill: "forwards" });
  };

  /**
   * A TV's glass changing channel over what OBS shows under the page (the
   * player TV's cameras, the room camera on TOSHIBAIR and SHINEY): the black
   * rolls down over the glass behind the roll bar with the tuner's one pulse
   * of static (staticSteps, SAMUSUNG's); OBS switches under the black
   * (geometry.js TV_FLIP, the app's clock too); then the black rolls off
   * downwards and the picture locks with a small lift. `glass` holds a `.tv-blank` and a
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
        hold(this.blank, onMain([
          { opacity: 1, clipPath: "inset(0% 0% 100% 0%)" },
          { opacity: 1, clipPath: "inset(0% 0% 0% 0%)" },
        ]), { duration: cover, easing: "cubic-bezier(0.4, 0, 1, 1)" });
        roll(this.snow, cover, { from: -1, to: 4.2 });
        staticSteps(this.snow, at3(STATIC_MS));   // the same pulse as SAMUSUNG's, its hiss with it
      }
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this._reveal(reveal, locked), at3(F.revealAtMs));
    }

    /** The next channel: the black rolls off downwards behind the bar, the picture locks. */
    _reveal(reveal, locked) {
      const F = root.BairGeometry.TV_FLIP;
      this.covered = false;
      reveal();
      const out = at3(F.doneMs - F.revealAtMs);
      const catchMs = Math.round(out * 0.55);
      hold(this.blank, onMain([
        { opacity: 1, clipPath: "inset(0% 0% 0% 0%)" },
        { opacity: 1, clipPath: "inset(100% 0% 0% 0%)" },
      ]), { duration: catchMs, easing: "cubic-bezier(0.3, 0, 0.2, 1)" });
      roll(this.snow, catchMs, { from: -1, to: 4.2, easing: "cubic-bezier(0.3, 0, 0.2, 1)" });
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

  /** "BAIR NECESSITIES Nº 2" (parts.js EDITION), stamped in a brass (or chrome) plate. */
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
      this.edition.textContent = `Nº ${P.EDITION}`;
    }
  }

  // ── Picked or on the wall ──────────────────────────────────────────────────

  /**
   * The wall shows every set at once, and only the one picked wears its
   * labels: the tapes, the stickers, the channel window, the badge and the
   * chins' readouts (docs/BAIR.md, "Labels on the wall"). The app says which
   * set that is (`bair-channel` `selected`, lib/bair/channels.js): the one on
   * air, "den" from the press until the camera has landed on the next, so a
   * set's labels go on only once the camera rests on it. The sets stacked one
   * on the other (`channels[].tilt`: the gameplay console and the player TV)
   * are picked together, so going back and forth between them peels nothing;
   * only another channel takes both pairs of labels off. Not knowing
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
      const now = isPicked(c, channel) || c.channels?.find((x) => x.id === c.selected)?.tilt === channel;
      const animate = heard;
      heard = true;
      if (now === was) return;
      was = now;
      document.body.classList.toggle("away", !now);
      fn(now, animate);
    });
  }

  root.BairLive = { Tapes, Stickers, Knob, Readout, TeamLip, Channel, Badge, Tuner, GlassFlip, tapePlan, tapeEl, curlTape, peelTape, picked, hiss, at3, run, EASE };
})(window);
