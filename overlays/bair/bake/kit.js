/**
 * kit.js — the static half of each Bair part, drawn for the bake.
 *
 * Each function returns markup for one part at its place on the page. The
 * bake's pages compose them, and app/scripts/bair-bake.js screenshots each
 * page to a plate (a PNG with holes where the game, the cameras and the live
 * parts go). Never loaded by a live page.
 *
 * Ported from the Design canvas's Part-* components: change a look there,
 * then here, then re-bake.
 */
(function (root) {
  "use strict";

  const G = root.BairGeometry;
  const { tube, knobGeom, readoutGeom } = root.BairParts;
  const TEX = "/o/bair/textures/";
  const MADE = "/o/bair/plates/made/";   // the bake's own derived images (textures.html)

  const px = (n) => `${Math.round(n * 10) / 10}px`;
  const box = (r) => `position:absolute;left:${px(r.x)};top:${px(r.y)};width:${px(r.w)};height:${px(r.h)};`;
  let uid = 0;
  const id = (name) => `${name}-${++uid}`;

  /** The plastic's fine matte grain, soft-lit over whatever it covers (clipped by the caller). */
  const grain = (opacity = 0.5) =>
    `<img src="${TEX}plastic-matte.jpg" alt="" style="position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;mix-blend-mode:soft-light;opacity:${opacity};">`;

  /**
   * Dust on the glass. The canvas screen-blends the smudge at 8%; over a
   * hole there's nothing to blend with, so textures.html bakes it as white
   * whose alpha is the smudge's brightness × 8% — the same result in OBS.
   */
  const dust = () =>
    `<img src="${MADE}glass-dust.png" alt="" style="position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;">`;

  // ── The gameplay tube ──────────────────────────────────────────────────────

  /** The bezel around the game: moulded plastic with a bowed opening, rim shading on the glass. */
  function bezel(geo) {
    const g = geo.game, b = geo.bezel, H = geo.frame.h;
    const glass = tube(g.x, g.y, g.w, g.h, b.r, g.w * b.bowX, g.h * b.bowY);
    const body = `M0 0 H${b.w} V${H} H0 Z ${glass}`;
    const [soft, tight, gl, gc, bc, glare] = ["bz-soft", "bz-tight", "bz-light", "bz-glass", "bz-body", "bz-glare"].map(id);
    return `
<svg width="${b.w}" height="${H}" style="position:absolute;left:0;top:0;">
  <defs>
    <filter id="${soft}" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="12"/></filter>
    <filter id="${tight}" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="4"/></filter>
    <clipPath id="${gc}"><path d="${glass}"/></clipPath>
    <clipPath id="${bc}"><path d="${body}" clip-rule="evenodd"/></clipPath>
    <linearGradient id="${gl}" x1="0" y1="0" x2="0.45" y2="1"><stop offset="0" stop-color="#ffd9a8" stop-opacity="0.06"/><stop offset="0.45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.24"/></linearGradient>
    <radialGradient id="${glare}" cx="0.06" cy="0.04" r="0.42"><stop offset="0" stop-color="#fff" stop-opacity="0.025"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
  </defs>
  <path d="${body}" fill-rule="evenodd" fill="#1c1a17"/>
  <path d="${body}" fill-rule="evenodd" fill="url(#${gl})"/>
  <image href="${TEX}plastic-matte.jpg" x="0" y="0" width="${b.w}" height="${b.w}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${bc})" opacity="0.5" style="mix-blend-mode:soft-light"/>
  <g clip-path="url(#${gc})">
    <path d="${glass}" fill="none" stroke="#000" stroke-width="44" opacity="0.5" filter="url(#${soft})"/>
    <path d="${glass}" fill="none" stroke="#000" stroke-width="16" opacity="0.45" filter="url(#${tight})"/>
    <rect x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}" fill="url(#${glare})"/>
  </g>
</svg>
<div style="position:absolute;left:${geo.seamX}px;top:0;width:9px;height:${H}px;background:linear-gradient(90deg,rgba(0,0,0,0),rgba(0,0,0,0.7) 65%,#050404);"></div>`;
  }

  // ── The walnut panel ───────────────────────────────────────────────────────

  /**
   * The wood, with each camera screen's glass cut out: the cameras are under
   * the page. The singles panel has its two brass screws and darkens towards
   * the knobs; the doubles one (geo.cams a list) is the canvas's plainer board.
   */
  function walnut(geo) {
    const p = geo.panel;
    const doubles = Array.isArray(geo.cams);
    const holes = [].concat(geo.cams).map((c) => camGlassPath(c, p.x, p.y)).join(" ");
    const screw = (pos) => `<div style="position:absolute;${pos}width:9px;height:9px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#f4dc8a,#8c7124 70%);box-shadow:0 1px 1px rgba(0,0,0,0.6);"></div>`;
    const shade = doubles
      ? "linear-gradient(90deg,rgba(0,0,0,0.6),rgba(0,0,0,0) 56px),linear-gradient(180deg,rgba(0,0,0,0.18),rgba(0,0,0,0) 30%,rgba(0,0,0,0) 70%,rgba(0,0,0,0.25))"
      : "linear-gradient(90deg,rgba(0,0,0,0.6),rgba(0,0,0,0) 56px),linear-gradient(180deg,rgba(0,0,0,0) 55%,rgba(0,0,0,0.3))";
    return `
<div style="${box(p)}overflow:hidden;clip-path:path(evenodd,'M0 0 H${p.w} V${p.h} H0 Z ${holes}');">
  <img src="${TEX}walnut.jpg" alt="" style="position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;">
  <div style="position:absolute;inset:0;background:${shade};"></div>
  ${doubles ? "" : screw("right:12px;top:10px;") + screw("right:12px;bottom:10px;")}
</div>`;
  }

  // ── The screen card ────────────────────────────────────────────────────────

  /** The card's glass outline, in the glass's own coordinates. */
  function cardGlassPath(c) {
    const gw = c.w - c.lip * 2, gh = c.h - c.lip * 2;
    return tube(0, 0, gw, gh, c.innerR, gw * 0.008, gh * 0.014);
  }

  /** The card's plastic surround, with its shadow on the wood. The glass and its text are the page's. */
  function cardBody(c) {
    const lipPath = tube(0, 0, c.w, c.h, c.outerR, c.w * 0.008, c.h * 0.014);
    const glassPath = cardGlassPath(c);
    // The body is the lip with the glass cut out, so the page's glass shows through.
    const body = `${lipPath} ${shift(glassPath, c.lip, c.lip)}`;
    return `
<div style="${box(c)}filter:drop-shadow(0 10px 11px rgba(0,0,0,0.5)) drop-shadow(0 0 1.5px rgba(0,0,0,0.6));">
  <div style="position:absolute;inset:0;clip-path:path(evenodd,'${body}');background:linear-gradient(180deg,#2b2824 0%,#1e1c19 45%,#161412 100%);">
    ${grain()}
    <svg width="${c.w}" height="${c.h}" style="position:absolute;left:0;top:0;"><path d="${lipPath}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="2"/></svg>
  </div>
</div>`;
  }

  /**
   * What lies over the card's text: scanlines, the vignette, dust and the
   * rim's shade along the bowed edge. Drawn at the glass's size, at (0, 0);
   * `bright` is the logo card's lit screen.
   */
  function cardGlassTop(c, bright) {
    const gw = c.w - c.lip * 2, gh = c.h - c.lip * 2;
    const glassPath = cardGlassPath(c);
    const scan = bright ? "rgba(0,0,0,0.07)" : "rgba(0,0,0,0.22)";
    const vig = bright ? "rgba(40,30,10,0.4)" : "rgba(0,0,0,0.55)";
    const soft = id("sc-soft");
    return `
<div style="position:absolute;left:0;top:0;width:${gw}px;height:${gh}px;clip-path:path('${glassPath}');overflow:hidden;">
  <div style="position:absolute;inset:0;background:repeating-linear-gradient(0deg,${scan} 0px,${scan} 1px,rgba(0,0,0,0) 1px,rgba(0,0,0,0) 3px);"></div>
  <div style="position:absolute;inset:0;border-radius:${c.innerR}px;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 56%,${vig} 100%);box-shadow:inset 0 0 26px rgba(0,0,0,0.55);"></div>
  <div style="position:absolute;inset:0;background:radial-gradient(ellipse at 16% 6%,rgba(255,255,255,0.03),rgba(255,255,255,0) 42%);"></div>
  ${dust()}
  <svg width="${gw}" height="${gh}" style="position:absolute;left:0;top:0;">
    <filter id="${soft}" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="7"/></filter>
    <path d="${glassPath}" fill="none" stroke="#000" stroke-width="${c.rim ?? 28}" opacity="0.5" filter="url(#${soft})"/>
    <path d="${glassPath}" fill="none" stroke="#000" stroke-width="4"/>
  </svg>
</div>`;
  }

  /** A path moved by (dx, dy): every coordinate pair in it. */
  function shift(path, dx, dy) {
    let i = 0;
    return path.replace(/-?\d+(\.\d+)?/g, (n) => String(Math.round((Number(n) + (i++ % 2 ? dy : dx)) * 10) / 10));
  }

  // ── The camera screen ──────────────────────────────────────────────────────

  /**
   * The split camera screen: the plastic lip, and over the hole the glass —
   * scanlines, dust, the rim's shade and the divider. The cameras are under
   * the page, in OBS.
   */
  /** The camera glass's bowed outline, with the page's origin at (ox, oy). */
  function camGlassPath(cams, ox = 0, oy = 0) {
    const g = cams.glass;
    return tube(g.x - ox, g.y - oy, g.w, g.h, cams.radius, g.w * 0.008, g.h * 0.014);
  }

  function camScreen(cams, lip = "charcoal") {   // cams.lip 0: the glass alone, no lip (the player TV's); divider 0: one camera
    const g = cams.glass, L = cams.lip;
    const ow = g.w + L * 2, oh = g.h + L * 2;
    const outer = { x: g.x - L, y: g.y - L, w: ow, h: oh };
    const outerR = Math.round(cams.radius + L * 0.7);
    const lipPath = tube(0, 0, ow, oh, outerR, ow * 0.008, oh * 0.014);
    const glassPath = camGlassPath(cams, outer.x, outer.y);
    const half = Math.floor((g.w - cams.divider) / 2);
    const LIPS = { charcoal: "linear-gradient(180deg,#2b2824 0%,#1e1c19 45%,#171513 100%)" };
    const soft = id("cam-soft");
    // The shadow is the lip's alone: nothing may darken the hole, where the cameras show.
    return `
<div style="${box(outer)}">
  ${L ? `<div style="position:absolute;inset:0;filter:drop-shadow(0 9px 10px rgba(0,0,0,0.5)) drop-shadow(0 0 1px rgba(0,0,0,0.7));">
    <div style="position:absolute;inset:0;clip-path:path(evenodd,'${lipPath} ${glassPath}');background:${LIPS[lip]};">
      ${grain()}
      <svg width="${ow}" height="${oh}" style="position:absolute;left:0;top:0;"><path d="${lipPath}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="2"/></svg>
    </div>
  </div>` : ""}
  <div style="position:absolute;inset:0;clip-path:path('${glassPath}');">
    ${cams.divider ? `<div style="position:absolute;left:${L + half}px;top:${L}px;width:${cams.divider}px;height:${g.h}px;background:linear-gradient(90deg,#050404,#2a2622 50%,#050404);"></div>` : ""}
    <div style="position:absolute;left:${L}px;top:${L}px;width:${g.w}px;height:${g.h}px;background:repeating-linear-gradient(0deg,rgba(0,0,0,0.07) 0 1px,rgba(0,0,0,0) 1px 3px);"></div>
    ${dust()}
    <svg width="${ow}" height="${oh}" style="position:absolute;left:0;top:0;">
      <filter id="${soft}" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="9"/></filter>
      <path d="${glassPath}" fill="none" stroke="#000" stroke-width="34" opacity="0.5" filter="url(#${soft})"/>
      <path d="${glassPath}" fill="none" stroke="#000" stroke-width="4"/>
    </svg>
    <div style="position:absolute;inset:0;background:radial-gradient(ellipse at 12% 8%,rgba(255,255,255,0.025),rgba(255,255,255,0) 38%);"></div>
  </div>
</div>`;
  }

  // ── The knob ───────────────────────────────────────────────────────────────
  //
  // The knob turns, so it comes in three layers: the body (here, on the
  // plate: the arrow, the rim, the dial, the hub, their grain and the
  // caption), the turning numbers and grip bar (the page's), and the light
  // over all of it (knobTop, its own small image). The grain is soft-light,
  // so it's baked onto the metal it blends with: on an image of its own it
  // blended with nothing and came out a grey film over the whole knob.

  const KNOB = {
    rim: "conic-gradient(from 200deg,#bca35a,#7a6424 25%,#a68d42 50%,#6c5720 75%,#bca35a)",
    face: "radial-gradient(circle at 50% 42%,#1d1b18 0%,#121110 62%,#0a0908 100%)",
    hub: "radial-gradient(circle at 45% 38%,#242220,#0e0d0c 70%)",
    arrow: "linear-gradient(180deg,#c7ad5e 0%,#a1852f 55%,#7a621f 100%)",
    plate: "linear-gradient(180deg,#c2a64e,#ad903a)",
    ink: "#2e2205", inkShadow: "0 1px 0 rgba(255,242,196,0.25)",
  };

  function knobBody(k, caption = "GAMES") {
    const m = knobGeom(k.size);
    const D = m.D;
    const fL = (D - m.fD) / 2, hL = (D - m.hD) / 2;
    const grain = id("knob-grain");
    return `
<div style="position:absolute;left:${k.x}px;top:${k.y}px;width:${D}px;height:${m.H}px;font-family:'Oswald',sans-serif;">
  <div style="position:absolute;left:${(D - m.aW) / 2}px;top:0;width:${m.aW}px;height:${m.A}px;filter:drop-shadow(0 1px 1px rgba(0,0,0,0.75));">
    <div style="width:100%;height:100%;clip-path:polygon(0 0,100% 0,50% 100%);background:${KNOB.arrow};"></div>
  </div>
  <div style="position:absolute;left:0;top:${m.A}px;width:${D}px;height:${D}px;border-radius:50%;box-shadow:0 ${Math.round(D * 0.05)}px ${Math.round(D * 0.08)}px rgba(0,0,0,0.6),0 2px 3px rgba(0,0,0,0.55);">
    <div style="position:absolute;inset:0;border-radius:50%;background:${KNOB.rim};box-shadow:inset 0 1px 1px rgba(255,255,255,0.18),inset 0 -1px 2px rgba(0,0,0,0.5);"></div>
    <div style="position:absolute;left:${fL}px;top:${fL}px;width:${m.fD}px;height:${m.fD}px;border-radius:50%;background:${KNOB.face};box-shadow:inset 0 2px 5px rgba(0,0,0,0.75),0 0 0 1px rgba(0,0,0,0.6);"></div>
    <div style="position:absolute;left:${hL}px;top:${hL}px;width:${m.hD}px;height:${m.hD}px;border-radius:50%;background:${KNOB.hub};box-shadow:inset 0 1px 1px rgba(255,255,255,0.14),0 0 0 1px rgba(0,0,0,0.6),0 2px 4px rgba(0,0,0,0.5);"></div>
    <svg width="${D}" height="${D}" style="position:absolute;left:0;top:0;opacity:0.55;mix-blend-mode:soft-light;">
      <filter id="${grain}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="1.2" numOctaves="2" seed="5"/><feColorMatrix type="saturate" values="0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
      <circle cx="${D / 2}" cy="${D / 2}" r="${D / 2}" fill="#000" filter="url(#${grain})"/>
    </svg>
  </div>
  <div style="position:absolute;left:${(D - m.pW) / 2}px;top:${m.A + D + m.g}px;width:${m.pW}px;height:${m.C}px;border-radius:2px;overflow:hidden;display:flex;align-items:center;justify-content:center;background:${KNOB.plate};box-shadow:inset 0 1px 0 rgba(255,255,255,0.22),inset 0 -1px 0 rgba(0,0,0,0.3),0 0 0 1px rgba(0,0,0,0.45),0 2px 3px rgba(0,0,0,0.5);font-weight:600;font-size:${m.cfs}px;line-height:1;letter-spacing:0.26em;text-indent:0.26em;color:${KNOB.ink};text-shadow:${KNOB.inkShadow};">
    <div style="position:absolute;inset:0;background:repeating-linear-gradient(90deg,rgba(255,255,255,0.08) 0 1px,rgba(0,0,0,0.05) 1px 2px,rgba(0,0,0,0) 2px 3px);"></div>
    <span style="position:relative;">${caption}</span>
  </div>
</div>`;
  }

  /** The light that stays still while the knob turns, at the dial's size, at (0, 0). */
  function knobTop(D) {
    return `
<div style="position:absolute;left:0;top:0;width:${D}px;height:${D}px;border-radius:50%;">
  <div style="position:absolute;inset:0;border-radius:50%;background:radial-gradient(ellipse at 36% 22%,rgba(255,244,220,0.05),rgba(255,255,255,0) 46%),radial-gradient(circle at 50% 50%,rgba(0,0,0,0) 64%,rgba(0,0,0,0.3) 100%);"></div>
</div>`;
  }

  // ── The channel window ─────────────────────────────────────────────────────

  const CHANNEL = {
    brass: { frame: "linear-gradient(180deg,#c4aa58 0%,#a3882f 50%,#77601d 100%)", haze: "rgba(242,207,99,0.05)" },
    chrome: { frame: "linear-gradient(180deg,#cfcecb 0%,#a19f9a 45%,#75736e 56%,#b9b8b4 100%)", haze: "rgba(91,224,207,0.05)" },
  };

  /** The frame (brass, or the player TV's chrome) and the dark screen; the round and best-of are the page's. */
  function channelBody(ch, finish = "brass") {
    const F = CHANNEL[finish];
    return `
<div style="${box(ch)}box-sizing:border-box;padding:7px;border-radius:13px;background:${F.frame};box-shadow:inset 0 1px 0 rgba(255,255,255,0.2),inset 0 -1px 0 rgba(0,0,0,0.35),0 3px 6px rgba(0,0,0,0.5);">
  <div style="position:relative;width:100%;height:100%;border-radius:7px;overflow:hidden;background:radial-gradient(ellipse at 50% 120%,${F.haze},rgba(0,0,0,0) 70%),#0f0c08;box-shadow:inset 0 3px 8px rgba(0,0,0,0.85),inset 0 0 0 1px rgba(0,0,0,0.6);">
    <div style="position:absolute;inset:0;background:repeating-linear-gradient(90deg,rgba(255,255,255,0.03) 0 1px,rgba(0,0,0,0) 1px 4px),repeating-linear-gradient(0deg,rgba(255,255,255,0.025) 0 1px,rgba(0,0,0,0) 1px 4px);"></div>
  </div>
</div>`;
  }

  // ── The player TV ──────────────────────────────────────────────────────────

  const GRILLE = "radial-gradient(circle at 50% 50%,#060606 0 2px,rgba(6,6,6,0) 2.6px) 0 0/9px 9px,"
    + "radial-gradient(circle at 50% 50%,#060606 0 2px,rgba(6,6,6,0) 2.6px) 4.5px 4.5px/9px 9px,"
    + "linear-gradient(180deg,#57554f 0%,#3a3833 50%,#2b2925 100%)";

  /**
   * The set's charcoal-silver case: the moulded body and its grain, the
   * speaker grilles, the bevel funnelling in to the tube and the chrome trim
   * under it, with the camera glass cut out. The glass's own layer is
   * camScreen's.
   */
  function tvBody(tv) {
    const F = tv.frame, b = tv.bevel, e = b.edge, t = tv.trim;
    const hole = camGlassPath(tv.cams);
    const face = (poly, bg) => `<div style="position:absolute;inset:0;clip-path:polygon(${poly});background:${bg};"></div>`;
    return `
<div style="position:absolute;left:0;top:0;width:${F.w}px;height:${F.h}px;overflow:hidden;clip-path:path(evenodd,'M0 0 H${F.w} V${F.h} H0 Z ${hole}');background:linear-gradient(180deg,#3b3934 0%,#2a2824 40%,#1d1c19 100%);">
  <img src="${TEX}plastic-matte.jpg" alt="" style="position:absolute;left:0;top:-420px;width:1920px;height:1920px;mix-blend-mode:soft-light;opacity:0.5;">
  <div style="position:absolute;inset:0;background:radial-gradient(ellipse at 50% 0%,rgba(255,255,255,0.03),rgba(255,255,255,0) 55%),linear-gradient(90deg,rgba(0,0,0,0.25),rgba(0,0,0,0) 8%,rgba(0,0,0,0) 92%,rgba(0,0,0,0.25));"></div>
  ${tv.grilles.map((g) => `<div style="${box(g)}border-radius:14px;background:${GRILLE};box-shadow:0 0 0 3px #7c7a75,0 0 0 4px #2a2824,0 2px 0 4px rgba(255,255,255,0.025),inset 0 2px 8px rgba(0,0,0,0.65);"></div>`).join("")}
  <div style="${box(b)}background:#0b0a09;">
    ${face(`0 0,100% 0,calc(100% - ${e}px) ${e}px,${e}px ${e}px`, "linear-gradient(180deg,#7a7873,#67655f)")}
    ${face(`0 0,${e}px ${e}px,${e}px calc(100% - ${e}px),0 100%`, "linear-gradient(90deg,#6c6a65,#5a5853)")}
    ${face(`100% 0,100% 100%,calc(100% - ${e}px) calc(100% - ${e}px),calc(100% - ${e}px) ${e}px`, "linear-gradient(270deg,#57554f,#4a4844)")}
    ${face(`0 100%,100% 100%,calc(100% - ${e}px) calc(100% - ${e}px),${e}px calc(100% - ${e}px)`, "linear-gradient(0deg,#393733,#44423e)")}
    ${grain()}
  </div>
  <div style="${box(t)}background:linear-gradient(90deg,#7a7873,#aeaca7 30%,#908e89 60%,#a5a39e 85%,#7a7873);box-shadow:0 1px 2px rgba(0,0,0,0.6);"></div>
</div>`;
  }

  /** The power light and its label. */
  function powerLed(p) {
    return `
<div style="position:absolute;left:${p.x}px;top:${p.y}px;width:10px;height:6px;border-radius:3px;background:#6BE8D8;box-shadow:0 0 6px rgba(91,224,207,0.8),0 0 14px rgba(91,224,207,0.4);"></div>
<div style="position:absolute;left:${p.x - 18}px;top:${p.y + 14}px;width:46px;text-align:center;font-family:'Oswald',sans-serif;font-weight:600;font-size:10px;line-height:1.5;letter-spacing:0.2em;color:#8d8b86;text-shadow:0 -1px 0 rgba(0,0,0,0.6);">POWER</div>`;
  }

  // ── The readout ────────────────────────────────────────────────────────────

  /** A score readout's static half: the up/down buttons, the window, its smoked glass and mesh, the caption. The digit is the page's. */
  function readoutBody(r, caption = "GAMES") {
    const m = readoutGeom(r.h, r.buttons === "right");
    const button = (poly) => `
    <div style="position:relative;flex:1;border-radius:${m.bR}px;background:linear-gradient(180deg,#2e2b28,#222120);box-shadow:inset 0 1px 0 rgba(255,255,255,0.05),inset 0 -1px 0 rgba(0,0,0,0.4),0 0 0 1px rgba(0,0,0,0.6),0 2px 3px rgba(0,0,0,0.45);">
      <div style="position:absolute;left:50%;top:50%;width:${m.aw}px;height:${m.ah}px;transform:translate(-50%,-50%);clip-path:polygon(${poly});background:#8d8b86;"></div>
    </div>`;
    return `
<div style="position:absolute;left:${r.x}px;top:${r.y}px;width:${m.W}px;height:${m.H}px;font-family:'Oswald',sans-serif;">
  <div style="position:absolute;left:${m.btnX}px;top:0;width:${m.bw}px;height:${m.h}px;display:flex;flex-direction:column;gap:${m.bGap}px;">
    ${button("50% 0,100% 100%,0 100%")}
    ${button("0 0,100% 0,50% 100%")}
  </div>
  <div style="position:absolute;left:${m.winX}px;top:0;width:${m.ww}px;height:${m.h}px;border-radius:${m.wR}px;background:linear-gradient(180deg,#232120,#1a1917);box-shadow:inset 0 1px 0 rgba(255,255,255,0.04),0 0 0 1px rgba(0,0,0,0.6),0 2px 3px rgba(0,0,0,0.4);">
    <div style="position:absolute;inset:${m.rim}px;border-radius:${m.gR}px;overflow:hidden;background:#040606;box-shadow:inset 0 2px 6px rgba(0,0,0,0.9),inset 0 0 0 1px rgba(0,0,0,0.8);">
      <div style="position:absolute;inset:0;background:repeating-linear-gradient(90deg,rgba(255,255,255,0.018) 0 1px,rgba(0,0,0,0) 1px 3px),repeating-linear-gradient(0deg,rgba(255,255,255,0.014) 0 1px,rgba(0,0,0,0) 1px 3px);"></div>
    </div>
  </div>
  <div style="position:absolute;left:${m.winX}px;top:${m.capT}px;width:${m.ww}px;text-align:center;font-weight:600;font-size:${m.cfs}px;line-height:1;letter-spacing:0.2em;text-indent:0.2em;color:#8d8b86;text-shadow:0 -1px 0 rgba(0,0,0,0.6);">${caption}</div>
</div>`;
  }

  // ── SAMUSUNG (the bracket) ───────────────────────────────────────────────────

  /** The glass's bowed outline, in its own pixels. The page clips its picture to the same path. */
  function samusungGlassPath(k) {
    const g = k.glass;
    return tube(0, 0, g.w, g.h, g.r, g.w * k.tube.bowX, g.h * k.tube.bowY);
  }

  /**
   * The silver set: the body and its grain, the surround's four sloped facets
   * lit from above, the tube's black lip and the dark glass the phosphor
   * lights. The board, the title and the glass's top layer are the page's.
   */
  function samusungBody(k) {
    const F = k.frame, t = k.tube, g = k.glass, b = k.surround;
    const bx = t.w * t.bowX, by = t.h * t.bowY;
    const fw = t.w + b * 2, fh = t.h + b * 2;
    const tubePath = tube(0, 0, t.w, t.h, t.r, bx, by);
    const frame = tube(0, 0, fw, fh, t.r + b, bx, by);
    const edge = tube(0, 0, fw + 4, fh + 4, t.r + b + 2, bx, by);
    const rim = tube(0, 0, t.w + 6, t.h + 6, t.r + 3, bx, by);
    const matte = (l, tp) => `<img src="${TEX}plastic-matte.jpg" alt="" style="position:absolute;left:${l}px;top:${tp}px;width:2600px;height:2600px;mix-blend-mode:soft-light;opacity:0.45;">`;
    return `
<div style="position:absolute;left:0;top:0;width:${F.w}px;height:${F.h}px;overflow:hidden;background:linear-gradient(180deg,#c8c6c0 0%,#bdbbb5 55%,#a7a59f 100%);">
  ${matte(-260, -760)}
  <div style="position:absolute;inset:0;background:linear-gradient(90deg,rgba(0,0,0,0.12),rgba(0,0,0,0) 5%,rgba(0,0,0,0) 95%,rgba(0,0,0,0.12));"></div>
  <div style="position:absolute;left:${t.x - b - 2}px;top:${t.y - b - 2}px;width:${fw + 4}px;height:${fh + 4}px;clip-path:path('${edge}');background:linear-gradient(180deg,rgba(0,0,0,0.4),rgba(255,255,255,0.45));"></div>
  <!-- The surround slopes in to the tube: one smooth shade round the bowed corners (top in shadow, bottom catching the light), no texture. -->
  <div style="position:absolute;left:${t.x - b}px;top:${t.y - b}px;width:${fw}px;height:${fh}px;clip-path:path('${frame}');background:linear-gradient(90deg,rgba(0,0,0,0.08),rgba(0,0,0,0) 4%,rgba(0,0,0,0) 96%,rgba(0,0,0,0.08)),linear-gradient(180deg,#706e69 0%,#86847f 3%,#9c9a95 50%,#b5b3ad 97%,#c3c1bb 100%);"></div>
  <div style="position:absolute;left:${t.x - 3}px;top:${t.y - 3}px;width:${t.w + 6}px;height:${t.h + 6}px;clip-path:path('${rim}');background:rgba(0,0,0,0.45);"></div>
  <div style="position:absolute;left:${t.x}px;top:${t.y}px;width:${t.w}px;height:${t.h}px;clip-path:path('${tubePath}');background:#0b0a09;"></div>
  <div style="${box(g)}clip-path:path('${samusungGlassPath(k)}');background:radial-gradient(ellipse at 50% 42%,#13221e 0%,#0a1311 62%,#050908 100%);"></div>
  ${samusungChin(k)}
</div>`;
  }

  /** The chin: the seam, the maker's wordmark, the pill speaker, the VOL and CH keys, power, its light and the AV jacks. */
  function samusungChin(k) {
    const F = k.frame, y = k.chin.y;
    const ink = "#4a4844";
    const btn = "linear-gradient(180deg,#d4d2cc,#a8a6a0)";
    const dot = "radial-gradient(circle,rgba(24,22,20,0.85) 0 2px,rgba(0,0,0,0) 2.6px)";
    const keys = Array.from({ length: 4 }, () => `<div style="width:40px;height:14px;border-radius:3px;background:${btn};box-shadow:0 1px 2px rgba(0,0,0,0.45),inset 0 0 0 1px rgba(0,0,0,0.12);"></div>`).join("");
    const jacks = ["#d6ae3a", "#ebe8e1", "#c4402e"].map((c) => `<div style="width:16px;height:16px;border-radius:50%;background:radial-gradient(circle,#141210 0 30%,${c} 34%);box-shadow:0 1px 2px rgba(0,0,0,0.45);"></div>`).join("");
    const caption = `font-family:'Oswald',sans-serif;font-weight:600;font-size:11px;line-height:1;color:${ink};white-space:nowrap;`;
    return `
  <div style="position:absolute;left:0;top:${y + 1}px;width:${F.w}px;height:3px;background:linear-gradient(180deg,rgba(0,0,0,0.28),rgba(255,255,255,0.22));"></div>
  <div style="position:absolute;left:0;top:${y + 9}px;width:${F.w}px;display:flex;justify-content:center;">${wordmark.samusung(26)}</div>
  <div style="position:absolute;left:150px;top:${y + 18}px;${caption}letter-spacing:0.16em;opacity:0.8;">NTSC 1.02</div>
  <div style="position:absolute;left:690px;top:${y + 40}px;width:540px;height:30px;border-radius:15px;background:${dot} 0 0/8px 8px,${dot} 4px 4px/8px 8px,#8f8d88;box-shadow:inset 0 1px 3px rgba(0,0,0,0.5),0 1px 0 rgba(255,255,255,0.3);"></div>
  <div style="position:absolute;left:452px;top:${y + 41}px;display:flex;flex-direction:column;align-items:center;gap:5px;">
    <div style="display:flex;gap:6px;">${keys}</div>
    <div style="${caption}letter-spacing:0.12em;">– VOL +&#160;&#160;&#160;&#160;&#160;&#160;&#160;– CH +</div>
  </div>
  <div style="position:absolute;left:1290px;top:${y + 42}px;display:flex;align-items:center;gap:10px;">
    <div style="width:26px;height:26px;border-radius:50%;background:${btn};box-shadow:0 1px 2px rgba(0,0,0,0.5),inset 0 0 0 1px rgba(0,0,0,0.15);"></div>
    <div style="width:7px;height:7px;border-radius:50%;background:#7fd36c;box-shadow:0 0 5px rgba(127,211,108,0.55);"></div>
    <div style="display:flex;gap:6px;margin-left:8px;">${jacks}</div>
  </div>`;
  }

  // ── The makers' wordmarks ──────────────────────────────────────────────────

  /**
   * Each set's maker, lettered the way the brand it plays on lettered its
   * sets, so the joke reads from the couch: ZAINITH's lightning-bolt Z with
   * its tail swept under the name, SAMUSUNG and TOSHIBAIR in silver print,
   * SHINEY in a wide slab. `px` is the capital's height in pixels, near
   * enough (ZAINITH's `h`: the whole mark's).
   */
  const SILVER = "linear-gradient(180deg,#f1f0ec 0%,#cfcec9 44%,#a2a19c 54%,#dad9d4 100%)";
  // On a pale chin the bright-and-dark bands of SILVER break the letters up: there the silver is nearly flat and the
  // dark edge and the shade under it carry the shapes.
  const SILVER_SOFT = "linear-gradient(180deg,#f3f2ee 0%,#e2e1dc 55%,#d6d5d0 100%)";
  /** Silver print with a dark edge, as on a real set's chin; `lift` is the light (or shade) under it. */
  const silverText = (text, font, edge, lift, fill = SILVER, stroke = 0.7) =>
    `<div style="${font}line-height:1.1;white-space:nowrap;background:${fill};-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-stroke:${stroke}px ${edge};filter:drop-shadow(0 1px 0 ${lift});">${text}</div>`;
  const wordmark = {
    /**
     * Sanyo's badge: pale heavy capitals on a black slab that hugs them, the
     * first N's two stems slanted and ribbed, one dropping under the slab and
     * the other standing over it. Drawn in a 428 × 84 box, capitals 52 high;
     * `px` is the capitals' height. `ink` is the letters'.
     */
    sanyons(px, ink = "#deded9") {
      const id = `sy-${Math.round(px * 10)}`;
      // A stem: a parallelogram leaning right, bottom (x0, y0) to top (x0 + lean, y1), cut into ribs.
      const stem = (x0, y0, y1) => [0, 10.5].map((d) => {
        const lean = (y0 - y1) * 0.28;
        return `<path d="M${x0 + d} ${y0} L${x0 + d + 6.5} ${y0} L${x0 + d + 6.5 + lean} ${y1} L${x0 + d + lean} ${y1} Z"/>`;
      }).join("");
      const text = "font-family:'Archivo',sans-serif;font-weight:900;font-size:73px;";
      return `<svg width="${Math.round(px * 428 / 52)}" height="${Math.round(px * 84 / 52)}" viewBox="0 0 428 84" style="display:block;overflow:visible;filter:drop-shadow(0 1px 0.7px rgba(0,0,0,0.5));">
  <defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#f2f2ef"/><stop offset="1" stop-color="${ink}"/></linearGradient></defs>
  <rect x="3" y="9" width="421" height="66" rx="24" fill="#151515"/>
  <g fill="url(#${id})">
    <text x="14" y="66" textLength="106" lengthAdjust="spacingAndGlyphs" style="${text}">SA</text>
    <path d="M141 14 L162 14 L189 66 L168 66 Z"/>
    ${stem(122, 80, 14)}
    ${stem(168, 66, 0)}
    <text x="194" y="66" textLength="216" lengthAdjust="spacingAndGlyphs" style="${text}">YONS</text>
  </g>
</svg>`;
    },
    puznasonic(px, ink = "#efe9df") {
      return `<div style="font-family:'Archivo',sans-serif;font-weight:800;font-stretch:100%;font-size:${Math.round(px * 1.38)}px;line-height:1;letter-spacing:-0.01em;color:${ink};text-shadow:0 -1px 0 rgba(0,0,0,0.35);">Puznasonic</div>`;
    },
    /**
     * Zenith's mark in silver: the Z a bolt, its foot swept into a tail that
     * runs under the name and thins to a point, the name heavy italic over
     * it. Drawn in a 300 × 110 box; `h` is the height it's printed at.
     */
    zainith(h, edge = "#2f2d2a", lift = "rgba(0,0,0,0.35)") {
      const id = `zn-${Math.round(h * 10)}`;
      const mark = "M40 4 L124 4 L118 16 L96 40 L106 40 L74 72 L84 72 L58 92 Q196 76 300 72 Q172 90 6 108 L52 68 L42 68 L76 40 L66 40 L92 16 L34 16 L44 10 Z";
      return `<svg width="${Math.round(h * 300 / 110)}" height="${h}" viewBox="0 0 300 110" style="display:block;overflow:visible;filter:drop-shadow(0 1px 0.6px ${lift});">
  <defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#f3f2ee"/><stop offset="0.55" stop-color="#e2e1dc"/><stop offset="1" stop-color="#d6d5d0"/></linearGradient></defs>
  <g fill="url(#${id})" stroke="${edge}" stroke-width="2.6" stroke-linejoin="round" paint-order="stroke">
    <path d="${mark}"/>
    <text x="124" y="64" textLength="174" lengthAdjust="spacingAndGlyphs" style="font-family:'Archivo',sans-serif;font-style:italic;font-weight:900;font-size:62px;">AINITH</text>
  </g>
</svg>`;
    },
    // Silver print with a dark edge, as on the owner's photo of a Toshiba; on the graphite, shaded from above.
    toshibair(px) {
      return silverText("TOSHIBAIR", `font-family:'Archivo',sans-serif;font-weight:800;font-stretch:112%;font-size:${Math.round(px * 1.38)}px;letter-spacing:0.03em;`, "#141312", "rgba(0,0,0,0.6)");
    },
    // Silver print, as on the owner's own Samsung: wide, bold, spaced, nothing round it.
    samusung(px) {
      return silverText("SAMUSUNG", `font-family:'Archivo',sans-serif;font-weight:800;font-stretch:125%;font-size:${Math.round(px)}px;letter-spacing:0.14em;text-indent:0.14em;`, "#2f2d2a", "rgba(0,0,0,0.35)", SILVER_SOFT, 1);
    },
    shiney(px, ink = "#bdbab2") {
      return `<div style="font-family:'Roboto Slab',serif;font-weight:700;font-size:${Math.round(px * 1.4)}px;line-height:1;letter-spacing:0.02em;scale:1.18 1;color:${ink};text-shadow:0 -1px 0 rgba(0,0,0,0.6),0 1px 0 rgba(255,255,255,0.08);">SHINEY</div>`;
    },
  };

  /**
   * What lies over the picture: scanlines, dust, the tube's dark edge and a
   * soft reflection top left. At the glass's size, at (0, 0).
   */
  function samusungGlassTop(k) {
    const g = k.glass;
    return `
<div style="position:absolute;left:0;top:0;width:${g.w}px;height:${g.h}px;clip-path:path('${samusungGlassPath(k)}');overflow:hidden;">
  <div style="position:absolute;inset:0;background:repeating-linear-gradient(180deg,rgba(0,0,0,0.22) 0px,rgba(0,0,0,0.22) 1.5px,rgba(0,0,0,0) 1.5px,rgba(0,0,0,0) 4px);"></div>
  ${dust()}
  <div style="position:absolute;inset:0;box-shadow:inset 0 0 120px rgba(0,0,0,0.6),inset 0 0 24px rgba(0,0,0,0.5);background:radial-gradient(ellipse at 18% 8%,rgba(255,255,255,0.035),rgba(255,255,255,0) 42%);"></div>
</div>`;
  }

  // ── TOSHIBAIR (the casters) ────────────────────────────────────────────────────

  /** TOSHIBAIR's glass, in its own pixels. */
  function toshibairGlassPath(c) {
    const g = c.glass;
    return tube(0, 0, g.w, g.h, g.r, g.w * g.bowX, g.h * g.bowY);
  }

  /**
   * The graphite combo, from the canvas's CastersTV-Bruin board: the body
   * and its grain, the brushed band, the smoked frame, the tube's black lip
   * and the glass, a hole with its scanlines, dust and shade (the casters'
   * camera shows through it), the maker's name, and the band's slot,
   * readout, speaker and keys. The names are the page's.
   */
  function toshibairBody(c) {
    const F = c.frame, s = c.smoked, g = c.glass, L = c.lip;
    const frame = tube(0, 0, s.w, s.h, s.r, 0, 0);
    const edge = tube(0, 0, s.w + 2, s.h + 2, s.r + 1, 0, 0);
    const lw = g.w + L * 2, lh = g.h + L * 2;
    const lipPath = tube(0, 0, lw, lh, g.r + 6, lw * g.bowX, lh * g.bowY);
    const btn = "linear-gradient(180deg,#c6c8ca,#8e9093)";
    const keys = ["▶", "■", "⏏"].map((k) => `<div style="width:44px;height:44px;border-radius:50%;background:${btn};box-shadow:0 2px 3px rgba(0,0,0,0.5),inset 0 1px 0 rgba(255,255,255,0.35);display:flex;align-items:center;justify-content:center;font-size:20px;line-height:1;color:#1b1c1e;">${k}</div>`).join("");
    // Everything opaque is clipped to the frame less the glass, which is a hole: the camera shows through it.
    const hole = `M0 0 H${F.w} V${F.h} H0 Z ${shift(toshibairGlassPath(c), g.x, g.y)}`;
    return `
<div style="position:absolute;left:0;top:0;width:${F.w}px;height:${F.h}px;overflow:hidden;font-family:'Archivo',sans-serif;">
 <div style="position:absolute;inset:0;clip-path:path(evenodd,'${hole}');background:linear-gradient(180deg,#4b4d50 0%,#3b3d40 55%,#2d2f31 100%);">
  <img src="${TEX}plastic-matte.jpg" alt="" style="position:absolute;left:-300px;top:-700px;width:2600px;height:2600px;mix-blend-mode:soft-light;opacity:0.5;">
  <div style="position:absolute;inset:0;background:linear-gradient(90deg,rgba(0,0,0,0.22),rgba(0,0,0,0) 6%,rgba(0,0,0,0) 94%,rgba(0,0,0,0.22));"></div>
  <div style="position:absolute;left:0;top:${c.band.y}px;width:${F.w}px;height:${F.h - c.band.y}px;background:repeating-linear-gradient(0deg,rgba(255,255,255,0.045) 0 1px,rgba(0,0,0,0.04) 1px 2px),linear-gradient(180deg,#b0b2b4 0%,#9b9d9f 60%,#86888b 100%);box-shadow:inset 0 2px 0 rgba(0,0,0,0.45),inset 0 4px 0 rgba(255,255,255,0.18);"></div>
  <div style="position:absolute;left:${s.x - 1}px;top:${s.y - 1}px;width:${s.w + 2}px;height:${s.h + 2}px;clip-path:path('${edge}');background:linear-gradient(180deg,rgba(0,0,0,0.5),rgba(255,255,255,0.12));"></div>
  <div style="position:absolute;left:${s.x}px;top:${s.y}px;width:${s.w}px;height:${s.h}px;clip-path:path('${frame}');background:linear-gradient(180deg,#0f1011 0%,#18191b 55%,#222325 100%);"></div>
  <div style="position:absolute;left:${g.x - L}px;top:${g.y - L}px;width:${lw}px;height:${lh}px;clip-path:path(evenodd,'${lipPath} ${shift(toshibairGlassPath(c), L, L)}');background:#0b0a09;"></div>
 </div>
  <div style="${box(g)}clip-path:path('${toshibairGlassPath(c)}');overflow:hidden;">
    <div style="position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(0,0,0,0.16) 0px,rgba(0,0,0,0.16) 1px,rgba(0,0,0,0) 1px,rgba(0,0,0,0) 3px);"></div>
    ${dust()}
    <div style="position:absolute;inset:0;box-shadow:inset 0 0 90px rgba(0,0,0,0.6);background:radial-gradient(ellipse at 20% 10%,rgba(255,255,255,0.03),rgba(255,255,255,0) 40%);"></div>
  </div>
  <div style="position:absolute;left:660px;top:${c.badge.y - 4}px;width:600px;display:flex;justify-content:center;">${wordmark.toshibair(c.badge.fs)}</div>
  <div style="${box(c.slot)}border-radius:3px;background:linear-gradient(180deg,#0c0c0d,#2a2b2d);box-shadow:0 1px 0 rgba(255,255,255,0.4),inset 0 2px 2px rgba(0,0,0,0.8);"></div>
  <div style="position:absolute;left:${c.model.x}px;top:${c.model.y}px;font-weight:600;font-size:14px;line-height:1;letter-spacing:0.16em;color:#3d3f41;opacity:0.85;">TV · DVD · GALE01</div>
  <div style="position:absolute;left:${c.readout.x}px;top:${c.model.y}px;font-weight:600;font-size:14px;line-height:1;letter-spacing:0.16em;color:#3d3f41;opacity:0.85;">SERIAL 20XX</div>
  <div style="${box(c.readout)}border-radius:4px;background:#0d1110;box-shadow:inset 0 2px 4px rgba(0,0,0,0.9),0 1px 0 rgba(255,255,255,0.35);display:flex;align-items:center;justify-content:center;font-family:'VT323',monospace;font-size:48px;line-height:1;letter-spacing:0.08em;color:#66DACB;text-shadow:0 0 5px rgba(91,224,207,0.5);">AV</div>
  <div style="${box(c.speaker)}border-radius:4px;background:repeating-linear-gradient(180deg,rgba(10,10,11,0.85) 0 4px,rgba(0,0,0,0) 4px 8px),#7a7c7f;box-shadow:inset 0 1px 2px rgba(0,0,0,0.5),0 1px 0 rgba(255,255,255,0.3);"></div>
  <div style="position:absolute;left:${c.keys.x}px;top:${c.keys.y}px;display:flex;align-items:center;gap:10px;">
    ${keys}
    <div style="width:10px;height:10px;margin-left:6px;border-radius:50%;background:#66DACB;box-shadow:0 0 6px rgba(91,224,207,0.6);"></div>
  </div>
</div>`;
  }

  // ── ZAINITH (the replays) ─────────────────────────────────────────────────────

  /** ZAINITH's glass, in its own pixels. */
  function zainithGlassPath(c) {
    const g = c.glass;
    return tube(0, 0, g.w, g.h, g.r, g.w * g.bowX, g.h * g.bowY);
  }

  /**
   * The pearl set with speaker strips, from the canvas's ReplayTV-Ursa
   * board: the body and its grain, the speaker strips, the sloped bevel, the
   * tube's black lip and the glass, a hole with its scanlines, dust and shade
   * (the clip shows through it, and the page's bands under them), the
   * chin's maker's name, the counter's window and caption, power and its
   * lamp, the keys and the model line. The counter's digits and the names
   * are the page's.
   */
  function zainithBody(c) {
    const F = c.frame, g = c.glass, L = c.lip, S = c.surround;
    const sc = { x: g.x - L, y: g.y - L, w: g.w + L * 2, h: g.h + L * 2 };
    const bow = (w, h, r) => tube(0, 0, w, h, r, w * g.bowX, h * g.bowY);
    const grille = "radial-gradient(circle,rgba(70,66,60,0.78) 0 1.9px,rgba(0,0,0,0) 2.6px) 0 0 / 9px 9px,linear-gradient(180deg,#c9c5bc,#bdb9b0)";
    const btn = "linear-gradient(180deg,#f3f1eb,#cdc9c0)";
    const hole = `M0 0 H${F.w} V${F.h} H0 Z ${shift(zainithGlassPath(c), g.x, g.y)}`;
    const key = `<div style="width:36px;height:22px;border-radius:4px;background:${btn};box-shadow:0 2px 2px rgba(0,0,0,0.35),inset 0 0 0 1px rgba(0,0,0,0.1);"></div>`;
    const caption = "font-weight:600;font-size:12px;line-height:1;color:#8f8a7f;text-align:center;";
    return `
<div style="position:absolute;left:0;top:0;width:${F.w}px;height:${F.h}px;overflow:hidden;font-family:'Archivo',sans-serif;">
 <div style="position:absolute;inset:0;clip-path:path(evenodd,'${hole}');background:linear-gradient(180deg,#ece9e2 0%,#e0ddd4 55%,#cdc9bf 100%);">
  <img src="${TEX}plastic-matte.jpg" alt="" style="position:absolute;left:-500px;top:-300px;width:2600px;height:2600px;mix-blend-mode:soft-light;opacity:0.45;">
  <div style="position:absolute;inset:0;background:linear-gradient(90deg,rgba(0,0,0,0.12),rgba(0,0,0,0) 6%,rgba(0,0,0,0) 94%,rgba(0,0,0,0.12));"></div>
  ${c.speakers.map((s) => `<div style="${box(s)}border-radius:10px;background:${grille};box-shadow:inset 0 2px 4px rgba(0,0,0,0.35),0 1px 0 rgba(255,255,255,0.5);"></div>`).join("")}
  <div style="position:absolute;left:${S.x - 1}px;top:${S.y - 1}px;width:${S.w + 2}px;height:${S.h + 2}px;clip-path:path('${bow(S.w + 2, S.h + 2, 75)}');background:linear-gradient(180deg,rgba(0,0,0,0.32),rgba(255,255,255,0.4));"></div>
  <div style="${box(S)}clip-path:path('${bow(S.w, S.h, 74)}');background:linear-gradient(180deg,#a19d93 0%,#c4c0b7 30%,#e4e1da 100%);"></div>
  <div style="${box(sc)}clip-path:path('${bow(sc.w, sc.h, 48)}');background:#0b0a09;"></div>
  <div style="position:absolute;left:0;top:${c.chin.y}px;width:${F.w}px;height:1px;background:rgba(0,0,0,0.12);box-shadow:0 1px 0 rgba(255,255,255,0.45);"></div>
 </div>
  <div style="${box(g)}clip-path:path('${zainithGlassPath(c)}');overflow:hidden;">
    <div style="position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(0,0,0,0.16) 0px,rgba(0,0,0,0.16) 1px,rgba(0,0,0,0) 1px,rgba(0,0,0,0) 3px);"></div>
    ${dust()}
    <div style="position:absolute;inset:0;box-shadow:inset 0 0 90px rgba(0,0,0,0.6);background:radial-gradient(ellipse at 20% 10%,rgba(255,255,255,0.03),rgba(255,255,255,0) 40%);"></div>
  </div>
  <div style="position:absolute;left:560px;top:${c.badge.y - 10}px;width:800px;display:flex;justify-content:center;">${wordmark.zainith(50)}</div>
  <div style="${box(c.counter)}border-radius:6px;background:#0d1110;box-shadow:inset 0 2px 5px rgba(0,0,0,0.9),0 1px 0 rgba(255,255,255,0.6);"></div>
  <div style="position:absolute;left:${c.counter.x}px;top:${c.caption.y}px;width:${c.counter.w}px;${caption}letter-spacing:0.24em;">CLIP</div>
  <div style="position:absolute;left:${c.power.x}px;top:${c.power.y}px;display:flex;align-items:center;gap:12px;">
    <div style="width:40px;height:40px;border-radius:50%;background:${btn};box-shadow:0 2px 3px rgba(0,0,0,0.4),inset 0 0 0 1px rgba(0,0,0,0.12);"></div>
    <div style="width:9px;height:9px;border-radius:50%;background:#e0563c;box-shadow:0 0 6px rgba(224,86,60,0.55);"></div>
  </div>
  <div style="position:absolute;left:${c.keys.x}px;top:${c.keys.y}px;display:flex;gap:8px;">${key}${key}${key}</div>
  ${[[c.model.x, "WOMBO · COMBO"], [c.speakers[0].x, "MODEL DOL-001"]].map(([x, t]) => `<div style="position:absolute;left:${x}px;top:${c.model.y}px;width:${c.model.w}px;display:flex;justify-content:center;"><div style="${caption}white-space:nowrap;letter-spacing:0.18em;">${t}</div></div>`).join("")}
</div>`;
  }

  // ── SHINEY (Starting Soon) ────────────────────────────────────────────────

  /** SHINEY's glass, in its own pixels. */
  function soonGlassPath(c) {
    const g = c.glass;
    return tube(0, 0, g.w, g.h, g.r, g.w * g.bowX, g.h * g.bowY);
  }

  /**
   * The wall's black tape deck, widescreen: the warm black body and its
   * grain, a perforated grille each side with the two drivers' rings behind
   * it, the tube's black lip and the glass, a hole with its scanlines, dust
   * and shade, the display window in the chin with the clock's part divided
   * off, the cassette keys, the maker's name and the VU meter. The window's
   * text, the clock and everything on the glass are the page's.
   */
  function soonBody(c) {
    const F = c.frame, g = c.glass, L = c.lip, S = c.strip;
    const lw = g.w + L * 2, lh = g.h + L * 2;
    const lipPath = tube(0, 0, lw, lh, g.r + 8, lw * g.bowX, lh * g.bowY);
    const grille = "radial-gradient(circle,#050505 0 2.2px,rgba(0,0,0,0) 2.9px) 0 0 / 10px 10px,linear-gradient(180deg,#4a4844,#2e2d2a)";
    const ring = (cy, d) => `<div style="position:absolute;left:50%;top:${cy}px;width:${d}px;height:${d}px;margin:-${d / 2}px 0 0 -${d / 2}px;border-radius:50%;box-shadow:inset 0 0 0 3px rgba(0,0,0,0.45),0 0 0 2px rgba(255,255,255,0.05),inset 0 0 ${d / 4}px rgba(0,0,0,0.5);"></div>`;
    const key = (red) => `<div style="width:58px;height:34px;border-radius:3px 3px 5px 5px;background:${red ? "linear-gradient(180deg,#c9503c,#8e2e22)" : "linear-gradient(180deg,#c3c1bb,#8b8984)"};box-shadow:0 3px 0 rgba(0,0,0,0.55),inset 0 1px 0 rgba(255,255,255,0.35);"></div>`;
    const M = c.meter;
    const hole = `M0 0 H${F.w} V${F.h} H0 Z ${shift(soonGlassPath(c), g.x, g.y)}`;
    return `
<div style="position:absolute;left:0;top:0;width:${F.w}px;height:${F.h}px;overflow:hidden;font-family:'Archivo',sans-serif;">
 <div style="position:absolute;inset:0;clip-path:path(evenodd,'${hole}');background:linear-gradient(180deg,#252321 0%,#1a1918 50%,#121110 100%);">
  <img src="${TEX}plastic-matte.jpg" alt="" style="position:absolute;left:-200px;top:-900px;width:2600px;height:2600px;mix-blend-mode:soft-light;opacity:0.55;">
  <div style="position:absolute;inset:0;background:linear-gradient(90deg,rgba(0,0,0,0.3),rgba(0,0,0,0) 5%,rgba(0,0,0,0) 95%,rgba(0,0,0,0.3)),linear-gradient(180deg,rgba(255,255,255,0.05),rgba(255,255,255,0) 4%);"></div>
  ${c.grilles.map((r) => `<div style="${box(r)}border-radius:16px;overflow:hidden;background:${grille};box-shadow:0 0 0 3px #0c0b0a,0 1px 0 4px rgba(255,255,255,0.04),inset 0 2px 10px rgba(0,0,0,0.7);">${ring(r.h * 0.3, r.w - 14)}${ring(r.h * 0.74, r.w * 0.62)}</div>`).join("")}
  <div style="position:absolute;left:${g.x - L}px;top:${g.y - L}px;width:${lw}px;height:${lh}px;clip-path:path(evenodd,'${lipPath} ${shift(soonGlassPath(c), L, L)}');background:#070605;"></div>
  <div style="${box(S)}border-radius:6px;background:linear-gradient(180deg,#040606,#0a100f);box-shadow:inset 0 3px 6px rgba(0,0,0,0.95),0 1px 0 rgba(255,255,255,0.08),0 0 0 2px #0c0b0a;"></div>
  <div style="position:absolute;left:${S.x + S.w - c.clock.w}px;top:${S.y + 14}px;width:2px;height:${S.h - 28}px;background:rgba(102,218,203,0.12);"></div>
  <div style="position:absolute;left:${c.keys.x}px;top:${c.keys.y}px;display:flex;gap:6px;">${key(true)}${key()}${key()}${key()}${key()}${key()}</div>
  <div style="position:absolute;left:660px;top:${c.badge.y - 6}px;width:600px;display:flex;justify-content:center;">${wordmark.shiney(c.badge.fs)}</div>
  <div style="position:absolute;left:${M.x - 210}px;top:${c.badge.y + 6}px;font-weight:700;font-style:italic;font-size:14px;line-height:1;letter-spacing:0.3em;color:#6f6c66;">TIPPERTRON</div>
  <div style="${box(M)}border-radius:4px;overflow:hidden;background:#d6ccae;box-shadow:inset 0 1px 3px rgba(0,0,0,0.55),0 0 0 2px #0c0b0a;">
    <div style="position:absolute;left:12%;right:12%;bottom:28%;height:1px;background:rgba(40,30,15,0.5);"></div>
    <div style="position:absolute;right:14%;bottom:28%;width:18%;height:2px;background:#b23a2a;"></div>
    <div style="position:absolute;left:50%;bottom:8%;width:2px;height:80%;background:#2a2018;transform-origin:50% 100%;transform:rotate(-24deg);"></div>
  </div>
 </div>
  <div style="${box(g)}clip-path:path('${soonGlassPath(c)}');overflow:hidden;">
    <div style="position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(0,0,0,0.16) 0px,rgba(0,0,0,0.16) 1px,rgba(0,0,0,0) 1px,rgba(0,0,0,0) 3px);"></div>
    ${dust()}
    <div style="position:absolute;inset:0;box-shadow:inset 0 0 90px rgba(0,0,0,0.6);background:radial-gradient(ellipse at 20% 10%,rgba(255,255,255,0.03),rgba(255,255,255,0) 40%);"></div>
  </div>
</div>`;
  }

  // ── Wear ───────────────────────────────────────────────────────────────────

  /** A seeded random, so a bake comes out the same every time. */
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  }

  /**
   * Years of use on one of the room's things, as an SVG over its box (w × h):
   * a few fine scratches, a ding or two, the edges rubbed pale in patches.
   * Nothing lands in `avoid` (a tube's glass: [x, y, w, h]). `light` and
   * `dark` are the rgb of a scratch's catch-light and its groove.
   */
  function wear(w, h, seed, { scratches = 3, dings = 1, light = "255,244,228", dark = "0,0,0", edge = 0.07, radius = 0, avoid = null } = {}) {
    const r = rng(seed), f = (n) => n.toFixed(1), out = [];
    const clear = (x, y) => !avoid || x < avoid[0] - 4 || x > avoid[0] + avoid[2] + 4 || y < avoid[1] - 4 || y > avoid[1] + avoid[3] + 4;
    const spot = () => { for (let i = 0; i < 40; i++) { const x = 5 + r() * (w - 10), y = 5 + r() * (h - 10); if (clear(x, y)) return [x, y]; } return null; };
    for (let i = 0; i < scratches; i++) {
      const p = spot(); if (!p) continue;
      const [x, y] = p, len = 4 + r() * 14, a = (r() - 0.5) * 1.3 + (r() < 0.3 ? Math.PI / 2 : 0);
      const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
      if (!clear(x2, y2)) continue;
      const d = `M${f(x)} ${f(y)} Q${f((x + x2) / 2 + (r() - 0.5) * 3)} ${f((y + y2) / 2 + (r() - 0.5) * 3)} ${f(x2)} ${f(y2)}`;
      out.push(`<path d="${d}" transform="translate(0 0.6)" stroke="rgba(${dark},0.14)" stroke-width="0.5"/>`);
      out.push(`<path d="${d}" stroke="rgba(${light},${(0.14 + r() * 0.14).toFixed(2)})" stroke-width="${(0.45 + r() * 0.4).toFixed(2)}"/>`);
    }
    for (let i = 0; i < dings; i++) {
      const p = spot(); if (!p) continue;
      const [x, y] = p, s = 0.9 + r() * 1.3;
      out.push(`<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(s)}" ry="${f(s * 0.8)}" fill="rgba(${dark},0.3)" stroke="none"/>`);
      out.push(`<path d="M${f(x - s)} ${f(y + 0.3)} A${f(s)} ${f(s * 0.8)} 0 0 0 ${f(x + s)} ${f(y + 0.3)}" stroke="rgba(${light},0.28)" stroke-width="0.6"/>`);
    }
    if (edge) {
      const dash = Array.from({ length: 6 }, () => `${Math.round(4 + r() * 18)} ${Math.round(18 + r() * 60)}`).join(" ");
      out.push(`<rect x="0.8" y="0.8" width="${w - 1.6}" height="${h - 1.6}" rx="${radius}" stroke="rgba(${light},${edge})" stroke-width="1.4" stroke-dasharray="${dash}" stroke-dashoffset="${Math.round(r() * 80)}"/>`);
    }
    return `<svg width="${w}" height="${h}" aria-hidden="true" style="position:absolute;left:0;top:0;overflow:visible;pointer-events:none;"><g fill="none" stroke-linecap="round">${out.join("")}</g></svg>`;
  }

  /**
   * A shelf of record sleeves worn at the spine: the tops rubbed pale, a few
   * scuffs down their length, the odd split. `spines` are [x, y, w, h].
   */
  function spineWear(spines, seed) {
    const r = rng(seed), f = (n) => n.toFixed(1), out = [];
    for (const [x, y, w, h] of spines) {
      out.push(`<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(2 + r() * 7)}" fill="rgba(255,244,226,${(0.06 + r() * 0.12).toFixed(2)})"/>`);
      if (r() < 0.55) out.push(`<rect x="${f(x + r() * w * 0.4)}" y="${f(y + 12 + r() * (h - 30))}" width="${f(w * (0.4 + r() * 0.5))}" height="${f(1 + r() * 3)}" fill="rgba(255,244,226,${(0.06 + r() * 0.08).toFixed(2)})"/>`);
      if (r() < 0.18) out.push(`<rect x="${f(x + w * 0.45)}" y="${f(y)}" width="0.5" height="${f(6 + r() * 16)}" fill="rgba(0,0,0,0.45)"/>`);
    }
    return out.join("");
  }

  // ── The badge's grain ──────────────────────────────────────────────────────

  /**
   * The canvas's badge noise, unblended, as a tile that repeats seamlessly.
   * The badge is live, but its grain has only the badge's own brass under it,
   * in the same layer, so the page blends it as the canvas did (soft-light, 40%).
   */
  function badgeGrain(w, h) {
    const f = id("badge-grain");
    return `
<svg width="${w}" height="${h}" style="position:absolute;left:0;top:0;">
  <filter id="${f}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter>
  <rect width="${w}" height="${h}" filter="url(#${f})"/>
</svg>`;
  }

  root.BairKit = {
    G, wordmark, wear, spineWear, bezel, walnut, cardBody, cardGlassTop, camScreen, knobBody, knobTop, channelBody, badgeGrain,
    tvBody, powerLed, readoutBody, samusungBody, samusungGlassTop, toshibairBody, toshibairGlassPath, zainithBody, zainithGlassPath, soonBody, soonGlassPath, shift,
  };
})(window);
