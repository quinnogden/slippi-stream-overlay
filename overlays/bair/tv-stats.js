/**
 * tv-stats.js — the player TV's stats channel: the set stats as one phosphor
 * screen (the canvas's PlayerTV-Stats board).
 *
 * The same numbers as the Hundred Acres popup (setStats, docs/BRIDGE-API.md),
 * in the reading the popup is in (statsShot.mode): the game just played, or
 * the set so far and, once it's won, the wrap-up. Laid out for a 1540×866
 * glass (DESIGN) and scaled evenly to the player TV's. Top to bottom: the
 * channel number and the title; both tags over eight
 * rows, each with a bar of blocks out from the middle, the side ahead lit;
 * the two best callouts; and the summaries as a recap ticker. Each
 * character's portrait (the VS screen pack when it's there) stands at its
 * edge as a teal duotone. The Stats tab's layout, style and pack picks are
 * the Hundred Acres popup's and don't apply here.
 *
 * `build()` makes the screen and returns it with a `fit()` to call once it's
 * in the document (text is fitted by measuring); null when there's nothing to
 * show, which the page treats as no stats channel.
 */
(function (root) {
  "use strict";

  const { h, fitText } = root.Overlay;
  const { keysFor } = root.SideCards;

  /** The rows, best first; a set missing one is topped up from the shared fallbacks. */
  const PREFER = ["kills", "damage", "opk", "dpo", "neutral", "counter", "punish", "lcancel"];
  /** The portrait pack, when it's installed: full-body VS screen renders (committed to the repo). */
  const PACKS = ["full", "CSProject_MeleeFull", "CSProject_AltFull"];
  /** The screen's own pixels: every position in it, here and in bair.css's .ts-*, is on this box. */
  const DESIGN = { w: 1540, h: 866 };
  /** The portraits' size on the glass (× each pack's k) and where each face lands. */
  const POR = { zoom: 1.22, face: [[220, 300], [1320, 300]], box: [[0, 480], [1060, 480]] };
  const TICKER_PX_S = 90;   // the recap's speed when it runs past the box (a reading speed: no tempo)

  const upper = (s) => String(s ?? "").toUpperCase();

  function scoreLine(d, names) {
    const [a, b] = d.score ?? [0, 0];
    if (a === b) return `ALL SQUARE ${a}–${b}`;
    const w = a > b ? 0 : 1;
    return `${names[w]} ${d.over ? "WINS" : "LEADS"} ${Math.max(a, b)}–${Math.min(a, b)}`;
  }

  function valueText(st, v, set) {
    return v == null ? "–" : Number(v).toFixed(st.dp[set ? 1 : 0]) + (st.unit ?? "");
  }

  /** How much of the pair is the left side's, for the bars: the better side gets the longer bar. */
  function share(st, l, r) {
    const a = Number(l), b = Number(r);
    if (!(a >= 0 && b >= 0) || a + b === 0) return 0.5;
    return st.better === "lo" ? b / (a + b) : a / (a + b);
  }

  function storyText(segs) {
    return segs.map((s) => s.t ?? s.em ?? "").join("").trim();
  }

  /** A side's portrait, placed by its face. */
  function portrait(side, p) {
    const [x0, bw] = POR.box[side];
    const box = h("div", `ts-por ${side ? "r" : "l"}`);
    Object.assign(box.style, { left: `${x0}px`, width: `${bw}px` });
    const s = p.k * POR.zoom;
    const w = p.w * s, ht = p.h * s;
    // Every portrait looks in: the left one right, the right one left.
    const facesRight = (p.faces ?? "right") === "right";
    const mirror = side === 0 ? !facesRight : facesRight;
    const ex = (mirror ? p.w - p.eye[0] : p.eye[0]) * s, ey = p.eye[1] * s;
    const [fx, fy] = POR.face[side];
    const img = box.appendChild(document.createElement("img"));
    img.alt = "";
    img.src = p.url;
    Object.assign(img.style, {
      left: `${fx - x0 - ex}px`, top: `${fy - ey}px`, width: `${w}px`, height: `${ht}px`,
      transform: mirror ? "scaleX(-1)" : "",
    });
    return box;
  }

  function pickPortrait(side) {
    const all = side?.portraits;
    if (!all) return null;
    for (const id of PACKS) if (all[id]?.url) return all[id];
    return Object.values(all).find((p) => p?.url) ?? null;
  }

  /**
   * @param {object} d      setStats
   * @param {object} sb     the scoreboard: the names as they are now
   * @param {"game"|"set"} mode
   */
  function build(d, sb, mode) {
    if (!d?.available || !d.games?.length) return null;
    const set = mode === "set" && d.counted >= 2;
    const R = set ? "s" : "g";
    const v = { rows: d.rows ?? {}, stats: d.stats ?? {} };
    const keys = keysFor(v, PREFER);
    const ins = (d.insights?.[set ? "set" : "game"] ?? []).filter((x) => set || x.span !== "set");
    const stories = (d.stories?.[set ? "set" : "game"] ?? []).map(storyText).filter(Boolean);
    if (!keys.length && !ins.length && !stories.length) return null;

    const names = [0, 1].map((i) => upper(sb?.sides?.[i]?.players?.[0]?.tag || d.sides?.[i]?.tag || (i ? "Right" : "Left")));
    const prefixes = [0, 1].map((i) => upper(sb?.sides?.[i]?.players?.[0]?.prefix ?? "").trim());
    const last = d.games[d.games.length - 1];

    const el = h("div", "ts-screen");
    el.style.scale = String(root.BairGeometry.playerTv.cams.glass.w / DESIGN.w);
    [0, 1].forEach((i) => { const p = pickPortrait(d.sides?.[i]); if (p) el.appendChild(portrait(i, p)); });

    const head = el.appendChild(h("div", "ts-head"));
    const title = head.appendChild(h("div", "ts-title", set ? (d.over ? "THE SET" : "THE SET SO FAR") : `GAME ${last.n}`));
    const subParts = set
      ? [`${d.counted} GAMES`, scoreLine(d, names)]
      : [upper(last.stage?.name), last.len, scoreLine(d, names)];
    const sub = head.appendChild(h("div", "ts-sub", subParts.filter(Boolean).join(" · ")));

    // Who's who over the rows.
    const who = el.appendChild(h("div", "ts-who"));
    const nameEl = (i) => {
      const n = h("div", "ts-name");
      if (prefixes[i]) n.appendChild(h("span", "ts-prefix", prefixes[i]));
      n.appendChild(document.createTextNode(names[i]));
      return n;
    };
    const n0 = who.appendChild(nameEl(0));
    who.appendChild(h("div", "ts-reading", set ? "THE SET" : `GAME ${last.n}`));
    const n1 = who.appendChild(nameEl(1));

    const rows = el.appendChild(h("div", "ts-rows"));
    const labels = [];
    for (const k of keys) {
      const st = v.stats[k], r = v.rows[k];
      const [l, rt] = r[R] ?? [null, null];
      const lead = r.lead?.[R] ?? null;
      const sh = share(st, l, rt);
      const row = rows.appendChild(h("div", "ts-row"));
      row.appendChild(h("div", `ts-v l${lead === 0 ? " on" : ""}`, valueText(st, l, set)));
      const bl = row.appendChild(h("div", "ts-bar l")).appendChild(h("i", lead === 0 ? "on" : ""));
      bl.style.width = `${Math.round(104 * sh)}px`;
      labels.push(row.appendChild(h("div", "ts-label", upper(st.label))));
      const br = row.appendChild(h("div", "ts-bar r")).appendChild(h("i", lead === 1 ? "on" : ""));
      br.style.width = `${Math.round(104 * (1 - sh))}px`;
      row.appendChild(h("div", `ts-v r${lead === 1 ? " on" : ""}`, valueText(st, rt, set)));
    }

    // The two best callouts: the title, the number, its line, whose it is.
    const calls = el.appendChild(h("div", "ts-calls"));
    const callLines = [];
    for (const x of ins.slice(0, 2)) {
      const c = calls.appendChild(h("div", "ts-call"));
      c.appendChild(h("div", "ts-ctitle", upper(x.tag)));
      const mid = c.appendChild(h("div", "ts-cmid"));
      mid.appendChild(h("div", "ts-cnum", `${x.big ?? ""}${x.unit ?? ""}`));
      callLines.push(mid.appendChild(h("div", "ts-cline", upper(x.text))));
      c.appendChild(h("div", "ts-cwho", x.side === 0 || x.side === 1 ? `· ${upper(x.who)}` : upper(x.who)));
    }

    // The summaries, one after another, running along the foot when they're longer than it.
    let track = null;
    if (stories.length) {
      const tick = el.appendChild(h("div", "ts-ticker"));
      tick.appendChild(h("div", "ts-tag", "RECAP"));
      const win = tick.appendChild(h("div", "ts-run"));
      track = win.appendChild(h("div", "ts-track"));
      track.appendChild(h("span", "", upper(stories.join("  ▪  "))));
    }

    function fit() {
      fitText(title, 40);
      fitText(sub, 18);
      fitText(n0, 26);
      fitText(n1, 26);
      labels.forEach((l) => fitText(l, 16));
      if (track) {
        const win = track.parentElement, one = track.firstChild;
        if (one.offsetWidth > win.clientWidth && document.body.animate && !document.body.classList.contains("no-animate")) {
          // Two copies end to end, the track sliding one copy's width, round and round.
          track.appendChild(one.cloneNode(true));
          const dist = one.offsetWidth;
          track.animate([{ transform: "translateX(0)" }, { transform: `translateX(${-dist}px)` }],
            { duration: (dist / TICKER_PX_S) * 1000, iterations: Infinity, delay: 2500 });
        }
      }
    }
    return { el, fit };
  }

  root.BairTvStats = { build, PREFER };
})(window);
