/**
 * key-art.js — how a key looks (pure): one 144×144 SVG per key, text and all,
 * so the plugin's keys and the profiles' own keys (scripts/profiles.cjs) match.
 *
 * Dark keys, mostly text. A key's border (and, lit, its fill) is the colour of
 * what kind of key it is (`tone`, from commands.js), so keys that do the same
 * kind of thing pair up across pages. A scene key — an OBS scene in Hundred
 * Acres, a Bair channel — is drawn on the operator's own scene picture (the
 * one their MeleeTournament scene keys use: navy, light blue when on air).
 *
 * Text is drawn into the image rather than set as the key's title: a title's
 * size is fixed per key in the profile, and the keys hold one word or three.
 */

/** Every tone's colour. `scene` draws on a picture instead. */
export const TONES = {
  scene: null,
  score: "#4ade80",    // ± a game, clear score
  ports: "#818cf8",    // sides, ports, detect
  set: "#fb923c",      // start, report
  stats: "#c084fc",    // what shows over the game: the stats popup, Player info
  clips: "#f05252",    // save a clip, the clips playing
  bracket: "#facc15",  // the bracket's camera and views
  wiis: "#38bdf8",     // which Wii is on stream, and which the dock is changing
  glass: "#2dd4bf",    // what a Bair TV's glass shows
  soon: "#f472b6",     // what Starting Soon says
  nav: "#94a3b8",      // folders and the way back
};

const BG = "#0d0f13";
const BODY = "#1a1d24";
const INK = "#f3f4f6";
const FONT = "Segoe UI, Arial, sans-serif";

/** Clear space each side of the text (the operator's call, 2026-12-17: not against the edge). */
export const PAD = 18;
/** The box text may use: the whole key, or the scene picture's screen. */
const BOX = { width: 144 - 2 * PAD, height: 118, cy: 72 };
// The scene picture's screen is 112×78 at (16,33) in its 144px; drawn 1.25× about
// the centre it's 140×97, nearly the key's width.
const SCENE_SCALE = 1.25;
const SCENE_BOX = { width: 144 - 2 * PAD, height: 82, cy: 72 };

const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Roughly how wide a line is, in ems, in Segoe UI Bold (checked against it: Bracket 3.53, Gameplay 4.69, Captain 3.60). */
function ems(text) {
  let w = 0;
  for (const ch of text) {
    if (ch === " ") w += 0.28;
    else if (/[a-z]/.test(ch)) w += /[ijl]/.test(ch) ? 0.27 : /[frt]/.test(ch) ? 0.38 : /[mw]/.test(ch) ? 0.82 : 0.56;
    else if (/[A-Z]/.test(ch)) w += /[MW]/.test(ch) ? 0.9 : /I/.test(ch) ? 0.3 : 0.66;
    else if (/[0-9]/.test(ch)) w += 0.58;
    else if (/[.,:;'!|]/.test(ch)) w += 0.3;
    else w += 0.72;
  }
  return Math.max(w, 0.3);
}

/** A line of symbols only (⇆, ◀, ▶, ◎…): an icon, drawn bigger than the words. */
const isIcon = (t) => /^[^\p{L}\p{N}\s]{1,2}$/u.test(t.trim());

const BASE = [0, 40, 35, 30, 24, 20];
const LEAD = 1.08;
const SQUEEZE = 0.82;   // narrowest a line is drawn (the overlays' squeeze() does the same to names)

/**
 * Sizes for each line: as big as the line count allows (an icon 1.4× that),
 * a long line squeezed up to SQUEEZE and then shrunk to the width, then all of
 * them together to the height. A two-word line that would end up small (a long
 * tag) is wrapped first.
 * @returns {{ text: string, size: number, squeeze: number }[]}
 */
export function fitLines(lines, box = BOX) {
  const baseOf = (n) => BASE[Math.min(n, BASE.length - 1)];
  const wrapped = [];
  for (const text of lines) {
    const sp = text.indexOf(" ");
    if (sp > 0 && box.width / ems(text) < baseOf(lines.length) * 0.6) {
      // Break at the space nearest the middle.
      let at = sp;
      for (let i = sp; i >= 0; i = text.indexOf(" ", i + 1)) if (Math.abs(i - text.length / 2) < Math.abs(at - text.length / 2)) at = i;
      wrapped.push(text.slice(0, at), text.slice(at + 1));
    } else wrapped.push(text);
  }
  const base = baseOf(wrapped.length);
  let out = wrapped.map((text) => {
    const want = isIcon(text) ? base * 1.4 : base;
    const natural = box.width / ems(text);           // the size at which it just fits, unsqueezed
    const size = Math.min(want, natural / SQUEEZE);
    return { text, size, squeeze: Math.min(1, natural / size) };
  });
  const tall = out.reduce((h, l) => h + l.size * LEAD, 0);
  if (tall > box.height) out = out.map((l) => ({ ...l, size: (l.size * box.height) / tall }));
  return out.map((l) => {
    const size = Math.max(12, Math.floor(l.size));
    const sq = Math.min(1, box.width / (ems(l.text) * size));
    return { text: l.text, size, squeeze: sq >= 0.97 ? 1 : Math.round(sq * 100) / 100 };   // a hair over isn't worth a squeeze
  });
}

fitLines.ems = ems;

function textSvg(title, box, fill) {
  if (title == null || title === "") return "";
  const lines = fitLines(String(title).split("\n"), box);
  const tall = lines.reduce((h, l) => h + l.size * LEAD, 0);
  let y = box.cy - tall / 2;
  return lines.map((l) => {
    const base = y + l.size * 0.82;     // a cap-height-ish baseline inside the line's box
    y += l.size * LEAD;
    const at = l.squeeze < 1 ? `transform="translate(72 ${base.toFixed(1)}) scale(${l.squeeze} 1)" x="0" y="0"` : `x="72" y="${base.toFixed(1)}"`;
    return `<text ${at} text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="${l.size}" fill="${fill}">${esc(l.text)}</text>`;
  }).join("");
}

/** Mix `hex` into `base` by t (0..1). */
function mix(hex, base, t) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const a = p(hex), b = p(base);
  return "#" + a.map((v, i) => Math.round(b[i] + (v - b[i]) * t).toString(16).padStart(2, "0")).join("");
}

const svg = (body) => "data:image/svg+xml;charset=utf8," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="144" height="144" viewBox="0 0 144 144">` +
  `<rect width="144" height="144" fill="${BG}"/>${body}</svg>`);

/**
 * The key's image.
 * @param {{ tone: string, title: string|null, lit?: boolean, off?: string|null,
 *           armed?: boolean, scene?: { idle: string, live: string } }} k
 *   title null: no text (the operator's own title goes over it); off: why it
 *   can't be pressed ("disabled", "offline", "unset", "series"); scene: the two
 *   scene pictures as data URLs.
 */
export function keyArt({ tone, title, lit = false, off = null, armed = false, scene = null }) {
  // Can't be pressed for a reason outside the key: dashed, grey (offline red).
  if (off === "offline" || off === "unset" || off === "series") {
    const ink = off === "offline" ? "#7a2a31" : off === "unset" ? "#5a5d66" : "#34363d";
    const fill = off === "offline" ? "#2a0d10" : "#15161a";
    return svg(`<rect x="6" y="6" width="132" height="132" rx="18" fill="${fill}" stroke="${ink}" stroke-width="4" stroke-dasharray="10 8"/>` +
      textSvg(title, BOX, off === "offline" ? "#e08a92" : "#8a8f99"));
  }
  const dim = off === "disabled";

  if (tone === "scene" && scene) {
    const pic = lit ? scene.live : scene.idle;
    const s = 144 * SCENE_SCALE, at = (144 - s) / 2;
    return svg(`<g opacity="${dim ? 0.35 : 1}"><image x="${at}" y="${at}" width="${s}" height="${s}" xlink:href="${pic}" href="${pic}"/></g>` +
      (armed ? `<rect x="14" y="26" width="116" height="92" rx="16" fill="${TONES.set}" opacity="0.55"/>` : "") +
      textSvg(title, SCENE_BOX, dim ? "#7b8494" : lit ? "#0b1a33" : "#ffffff"));
  }

  const c = TONES[tone] || TONES.nav;
  const fill = armed ? mix(c, BODY, 0.55) : lit ? mix(c, BODY, 0.32) : BODY;
  const stroke = dim ? mix(c, BODY, 0.3) : c;
  const width = lit || armed ? 9 : 5;
  return svg(`<rect x="${3 + width / 2}" y="${3 + width / 2}" width="${138 - width}" height="${138 - width}" rx="18" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>` +
    textSvg(title, BOX, dim ? "#5b616e" : lit || armed ? "#ffffff" : INK));
}
