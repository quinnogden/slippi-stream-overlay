/**
 * screen-card.js — Bair's screen card: the small screen built into the
 * walnut cabinet, showing the side cards in teal and gold phosphor.
 *
 * It runs on the shared side-card engine (overlays/shared/side-cards.js), so
 * it shows the same cards as the Hundred Acres side panel, by the same rules
 * and on the same clock. What's Bair's own is how each card is drawn and how
 * one gives way to the next: a channel flip, the picture rolling away in a
 * burst of static and the next channel rolling in.
 *
 * Unlike the side panel it ignores the stats popup: no Bair scene shows the
 * popup (docs/BAIR.md, decision 22), so pressing Stats must not empty this
 * card. Crew battles aren't Bair's, so it has no crew cards.
 *
 *   const card = BairScreenCard.mount(document.querySelector(".bair-screen"), BairGeometry.gameplay.card);
 *   card.connect(ov);
 *
 * The doubles layout's smaller card is `mount(el, geo, { compact: true })`:
 * only the cards a doubles set can show (the logo, the sponsor and Just
 * Finished, three sets to a screen), the channel line on Just Finished alone,
 * and its own glass images (card-glass-*-doubles.png).
 */
(function (root) {
  "use strict";

  const { h, fitText, fitGroup } = root.Overlay;
  const { play } = root.Overlay.motion;
  const P = root.BairParts;
  const { scoreLabels, keysFor } = root.SideCards;
  const { at3 } = root.BairLive;

  const ORDER = root.SideCards.ORDER.filter((id) => !id.startsWith("crew-"));

  /** Each card's channel and the title the set prints top right. */
  const OSD = {
    "logo-primary":   ["CH 02", "BAIR NECESSITIES"],
    "logo-sponsor":   ["CH 09", "SPONSORED BY"],
    "player-1":       ["CH 03", "PLAYER 1"],
    "player-2":       ["CH 04", "PLAYER 2"],
    "recent-sets":    ["CH 05", "HEAD TO HEAD"],
    "last-game":      ["CH 06", "LAST GAME"],
    "set-recap":      ["CH 07", "SET RECAP"],
    "completed-sets": ["CH 08", "JUST FINISHED"],
  };
  /** The logo's channel is a lit, near-white screen; the rest are dark. */
  const isBright = (id) => id === "logo-primary";

  // The Motion board's card change (ms at tempo 3).
  const OUT_MS = 300, SWAP_AT_MS = 330, IN_MS = 460, STATIC_MS = 780;
  const REDRAW_STATIC_MS = 520;
  const EASE_OUT = "cubic-bezier(0.4, 0, 1, 1)", EASE_IN = "cubic-bezier(0.2, 0.8, 0.2, 1)";

  const still = () => document.body.classList.contains("no-animate") || !document.body.animate;

  // ── Small pieces ───────────────────────────────────────────────────────────

  const ROUND_ABBR = [
    [/^grand final reset$/i, "GFR"], [/^grand finals?$/i, "GF"],
    [/^(winners|losers) (quarter|semi)[- ]?finals?$/i, (m) => `${m[1][0]}${m[2][0]}F`],
    [/^(winners|losers) finals?$/i, (m) => `${m[1][0]}F`],
    [/^(winners|losers) round (\d+)$/i, (m) => `${m[1][0]}R${m[2]}`],
    [/^round (\d+)$/i, (m) => `R${m[1]}`],
  ];
  /** A round as the screen prints it: "Winners Quarter-Final" → "WQF"; anything else as it is. */
  function abbrevRound(name) {
    const s = String(name ?? "").trim();
    for (const [re, to] of ROUND_ABBR) {
      const m = re.exec(s);
      if (m) return (typeof to === "function" ? to(m) : to).toUpperCase();
    }
    return s.toUpperCase();
  }

  function ordinal(n) {
    const s = ["TH", "ST", "ND", "RD"], v = n % 100;
    return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
  }

  function shortDate(seconds) {
    if (!seconds) return "";
    const d = new Date(seconds * 1000);
    return `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
  }

  const clover = () => {
    const img = h("img", "clover");
    img.alt = "";
    img.src = "/o/bair/lucky-clover.svg";
    return img;
  };

  /** "Powered by LuckyStats.gg": on every card that shows its numbers. */
  function credit() {
    const el = h("div", "scr-credit", "Powered by LuckyStats.gg");
    el.appendChild(clover());
    return el;
  }

  /** A section header: gold caps, a rule to the right. */
  const head = (text) => {
    const el = h("div", "scr-head", text);
    el.appendChild(h("i"));
    return el;
  };

  /** Left in teal, right in gold: whose side a thing is. */
  const sideCls = (side) => (side === 0 ? "l" : side === 1 ? "r" : "");
  const arrow = (side) => h("span", `scr-arrow ${sideCls(side)}`, side === 0 ? "◀" : "▶");

  const statText = (st, v, set) => (v == null ? "–" : Number(v).toFixed(st.dp[set ? 1 : 0]) + (st.unit ?? ""));

  // ── The card ───────────────────────────────────────────────────────────────

  /** What the compact card shows: what's left of the rotation in doubles. */
  const COMPACT = ["logo-primary", "logo-sponsor", "completed-sets"];

  function mount(screen, geo, { compact = false } = {}) {
    const gw = geo.w - geo.lip * 2, gh = geo.h - geo.lip * 2;
    const order = compact ? ORDER.filter((id) => COMPACT.includes(id)) : ORDER;
    screen.classList.toggle("compact", compact);
    Object.assign(screen.style, {
      left: `${geo.x + geo.lip}px`, top: `${geo.y + geo.lip}px`, width: `${gw}px`, height: `${gh}px`,
      clipPath: `path('${P.tube(0, 0, gw, gh, geo.innerR, gw * 0.008, gh * 0.014)}')`,
    });
    screen.appendChild(h("div", "scr-glow dark"));
    screen.appendChild(h("div", "scr-glow bright"));
    const panes = {};
    for (const id of order) {
      const pane = screen.appendChild(h("div", `scr-pane off card-${id}`));
      pane.dataset.card = id;
      const osd = pane.appendChild(h("div", "scr-osd"));
      osd.append(h("span", "scr-ch", OSD[id][0]), h("span", "scr-title", OSD[id][1]));
      pane.__body = pane.appendChild(h("div", "scr-body"));
      panes[id] = pane;
    }
    const snow = screen.appendChild(h("div", "scr-static"));
    snow.appendChild(h("i"));
    for (const tone of ["dark", "bright"]) {
      const img = screen.appendChild(h("img", `scr-top ${tone}`));
      img.alt = "";
      img.src = `/o/bair/plates/card-glass-${tone}${compact ? "-doubles" : ""}.png`;
    }

    // ── The channel flip ─────────────────────────────────────────────────────

    let gen = 0;

    function tone(id) { screen.classList.toggle("bright", isBright(id)); }

    function show(el) { el.classList.remove("off"); }
    function hide(id, el) {
      if (el.__flip) { el.__flip.cancel(); el.__flip = null; }
      el.classList.add("off");
    }

    /** Snow over the glass, the picture jumping inside it. */
    function burst(duration) {
      if (still()) return;
      snow.classList.add("on");
      play(snow, [
        { opacity: 0 }, { opacity: 0.9, offset: 0.18 }, { opacity: 0.75, offset: 0.78 }, { opacity: 0 },
      ], { duration, easing: "ease" });
      setTimeout(() => snow.classList.remove("on"), duration);
    }

    function rollOut(el) {
      if (still()) return;
      el.__flip = play(el, [
        { transform: "translateY(0%) skewX(0deg)", filter: "brightness(1) contrast(1)", opacity: 1 },
        { transform: "translateY(12%) skewX(-3deg)", filter: "brightness(1.9) contrast(1.4)", opacity: 0.1 },
      ], { duration: at3(OUT_MS), easing: EASE_OUT, fill: "forwards" });
    }

    function rollIn(el) {
      if (el.__flip) { el.__flip.cancel(); el.__flip = null; }
      if (still()) return;
      play(el, [
        { transform: "translateY(-12%) skewX(2deg)", filter: "brightness(1.9)", opacity: 0.2 },
        { transform: "translateY(2%) skewX(0deg)", filter: "brightness(1.1)", opacity: 1, offset: 0.6 },
        { transform: "translateY(0%) skewX(0deg)", filter: "brightness(1)", opacity: 1 },
      ], { duration: at3(IN_MS), easing: EASE_IN });
    }

    const stage = {
      el: (id) => panes[id] ?? null,
      hide,
      change(from, fromEl, to, toEl) {
        const run = ++gen;
        if (!fromEl) {
          tone(to);
          show(toEl);
          rollIn(toEl);
          return { out: null, end: at3(IN_MS) };
        }
        burst(at3(STATIC_MS));
        rollOut(fromEl);
        const swapAt = at3(SWAP_AT_MS);
        setTimeout(() => {
          if (run !== gen) return;   // overtaken: a later change owns the screen
          hide(from, fromEl);
          tone(to);
          show(toEl);
          rollIn(toEl);
        }, swapAt);
        return { out: new Promise((ok) => setTimeout(ok, swapAt)), end: Math.max(swapAt + at3(IN_MS), at3(STATIC_MS)) };
      },
      redraw(id, el, commit) {
        burst(at3(REDRAW_STATIC_MS));
        rollOut(el);
        setTimeout(() => { if (commit()) rollIn(el); }, at3(SWAP_AT_MS));
      },
    };

    const cards = root.SideCards.create({ tag: compact ? "bair-screen-doubles" : "bair-screen", stage, order, respectPopup: false });
    const { playerOf, historyView, runView, luckyLine, h2hCardView, completedView, statsView } = cards;

    // ── The cards' insides ───────────────────────────────────────────────────

    const bodyOf = (id) => panes[id].__body;

    function renderLogo(id, src, alt) {
      const body = bodyOf(id);
      body.replaceChildren();
      const img = body.appendChild(h("img", "scr-logo"));
      img.alt = alt;
      img.src = src;
    }

    function renderPlayer(i) {
      const body = bodyOf(`player-${i + 1}`);
      body.replaceChildren();
      const p = playerOf(i);
      if (!p) return;
      const lucky = luckyLine(i);
      const top = body.appendChild(h("div", "pc-top"));
      const id = top.appendChild(h("div", "pc-id"));
      const tag = id.appendChild(h("div", "pc-tag", String(p.tag ?? "").toUpperCase()));
      const sub = id.appendChild(h("div", "pc-sub"));
      const charName = sub.appendChild(h("span", "pc-char", String(p.character?.name ?? "").toUpperCase()));
      if (lucky?.rank) {
        const rank = sub.appendChild(h("span", "pc-rank"));
        rank.append(clover(), document.createTextNode(`#${lucky.rank}`));
      }
      const boxes = [
        lucky?.className && ["CLASS", String(lucky.className).toUpperCase(), ""],
        lucky?.region && ["REGION", String(lucky.region).toUpperCase(), lucky.regionRank ? `#${lucky.regionRank}` : ""],
      ].filter(Boolean);
      const values = [];
      if (boxes.length) {
        const col = top.appendChild(h("div", "pc-boxes"));
        for (const [label, value, place] of boxes) {
          const box = col.appendChild(h("div", "pc-box"));
          box.appendChild(h("div", "pc-box-label", label));
          const line = box.appendChild(h("div", "pc-box-value"));
          line.appendChild(h("span", null, value));
          if (place) line.appendChild(h("span", "gold", ` ${place}`));
          values.push(line);
        }
      }

      const run = runView(i), hist = historyView(i);
      const room = 6;   // rows below the top: three each, or six of one
      const nRun = Math.min(run.length, hist.length ? 3 : room);
      const nHist = Math.min(hist.length, run.length ? 3 : room);
      const fits = [];
      if (nRun) {
        body.appendChild(head("CURRENT RUN"));
        for (const s of run.slice(0, nRun)) {
          const [mine, theirs] = scoreLabels([s.myScore, s.oppScore], s.won ? 0 : 1);
          const row = body.appendChild(h("div", "scr-row pc-run"));
          row.append(h("span", `pc-wl ${s.won ? "w" : ""}`, s.won ? "W" : "L"), h("span", "pc-score", `${mine}–${theirs}`));
          fits.push(row.appendChild(h("span", "grow", `vs ${String(s.opponent ?? "").toUpperCase()}`)));
          row.appendChild(h("span", "dim", abbrevRound(s.round)));
        }
      }
      if (nHist) {
        body.appendChild(head("RECENT RESULTS"));
        for (const r of hist.slice(0, nHist)) {
          const row = body.appendChild(h("div", "scr-row pc-hist"));
          row.appendChild(h("span", "pc-place", r.placement ? ordinal(r.placement) : ""));
          fits.push(row.appendChild(h("span", "grow", String(r.tournament || r.event || "").toUpperCase())));
          if (r.entrants) row.appendChild(h("span", "dim", `of ${r.entrants}`));
        }
      }
      if (lucky && (lucky.rank || lucky.className || lucky.region)) body.appendChild(credit());   // its rating line isn't drawn here
      fitText(tag, 34);
      fitText(charName, 18);
      for (const v of values) {
        fitText(v, 14);
        v.classList.toggle("over", v.scrollWidth > v.clientWidth + 1);
      }
      fitGroup(fits, 16);
    }

    function renderH2H() {
      const body = bodyOf("recent-sets");
      body.replaceChildren();
      const v = h2hCardView();
      if (!v) return;
      const names = body.appendChild(h("div", "h2h-names"));
      const left = names.appendChild(h("div", "h2h-name l", String(playerOf(0)?.tag ?? "").toUpperCase()));
      const tally = names.appendChild(h("div", "h2h-tally"));
      tally.append(document.createTextNode(String(v.record.wins[0])), h("span", "dim", "–"), document.createTextNode(String(v.record.wins[1])));
      const right = names.appendChild(h("div", "h2h-name r", String(playerOf(1)?.tag ?? "").toUpperCase()));
      if (v.prob) {
        const pct = (p) => `${Math.round(p * 100)}%`;
        const bar = body.appendChild(h("div", "h2h-prob"));
        bar.appendChild(h("span", "l", pct(v.prob[0])));
        bar.appendChild(h("div", "h2h-bar")).style.setProperty("--p", `${(v.prob[0] * 100).toFixed(1)}%`);
        bar.appendChild(h("span", "r", pct(v.prob[1])));
        const elo = body.appendChild(h("div", "h2h-elo dim"));
        elo.append(h("span", null, v.elo?.[0] != null ? `ELO ${v.elo[0]}` : ""), h("span", null, "WIN CHANCE"), h("span", null, v.elo?.[1] != null ? `ELO ${v.elo[1]}` : ""));
      }
      body.appendChild(head("RECENT SETS"));
      const events = [];
      for (const s of v.record.sets.slice(0, 7)) {
        const [a, b] = scoreLabels(s.score, s.winner);
        const row = body.appendChild(h("div", "scr-row h2h-set"));
        row.appendChild(h("span", "h2h-date dim", shortDate(s.timestamp)));
        const ev = row.appendChild(h("span", "grow", String(s.tournament ?? "").toUpperCase()));
        if (s.round) ev.appendChild(h("span", "dim", ` ${abbrevRound(s.round)}`));
        events.push(ev);
        row.append(arrow(s.winner), h("span", "h2h-score", `${a}–${b}`));
      }
      if (v.prob) body.appendChild(credit());
      fitGroup([left, right], 20);
      fitGroup(events, 14);
    }

    /** A stat across the screen: the left number, the label, the right number; the better side lit. */
    function statRow(v, key, set, cls) {
      const st = v.stats[key], r = v.rows[key];
      const vals = set ? r.s : r.g, lead = set ? r.lead.s : r.lead.g;
      const row = h("div", `scr-stat ${cls}`);
      row.append(
        h("span", `st-v${lead === 0 ? " l" : ""}`, statText(st, vals[0], set)),
        h("span", "st-k", String(st.label).toUpperCase()),
        h("span", `st-v right${lead === 1 ? " r" : ""}`, statText(st, vals[1], set)));
      return row;
    }

    /** A callout in a dashed box: its title, its number, its line, and whose it is. */
    function calloutBox(x, inline) {
      const box = h("div", `scr-callout${inline ? " inline" : ""}`);
      const big = h("span", "co-big", `${x.big ?? ""}${x.unit ?? ""}`);
      const tagEl = h("div", "co-tag", String(x.tag ?? "").toUpperCase());
      const text = h("span", "co-text", String(x.text ?? ""));
      if (inline) {
        const col = h("div", "co-col");
        col.append(tagEl, text);
        if (x.who) text.appendChild(h("span", "dim", ` · ${String(x.who).toUpperCase()}`));
        box.append(big, col);
      } else {
        const line = h("div", "co-line");
        line.append(big, text);
        box.append(tagEl, line);
        if (x.who) box.appendChild(h("div", "co-who dim", `· ${String(x.who).toUpperCase()}`));
      }
      return box;
    }

    function renderLastGame() {
      const body = bodyOf("last-game");
      body.replaceChildren();
      const v = statsView("game");
      if (!v) return;
      const g = v.last;
      const top = body.appendChild(h("div", "lg-top"));
      const stage = top.appendChild(h("span", "lg-stage", String(g.stage?.name ?? "").toUpperCase()));
      if (g.len) stage.appendChild(h("span", "dim", ` · ${g.len}`));
      if (g.winner === 0 || g.winner === 1) {
        const takes = top.appendChild(h("span", `lg-takes ${sideCls(g.winner)}`));
        takes.textContent = g.winner === 0 ? `◀ TAKES GAME ${g.n}` : `TAKES GAME ${g.n} ▶`;
      }
      const ins = v.ins[0];
      for (const key of keysFor(v, ins ? ["opk", "neutral", "dpo", "lcancel"] : ["opk", "neutral", "dpo", "lcancel", "punish", "kills"])) {
        body.appendChild(statRow(v, key, false, "big"));
      }
      if (ins) body.appendChild(calloutBox(ins, false));
      fitText(stage, 16);
    }

    function renderRecap() {
      const body = bodyOf("set-recap");
      body.replaceChildren();
      const v = statsView("set");
      if (!v) return;
      const games = (cards.state.setStats?.games ?? []).slice(-5);
      const stages = [];
      for (const g of games) {
        const row = body.appendChild(h("div", "scr-row rc-game"));
        row.appendChild(h("span", "rc-n", `G${g.n}`));
        stages.push(row.appendChild(h("span", "grow", String(g.stage?.name ?? "").toUpperCase())));
        row.append(g.winner === 0 || g.winner === 1 ? arrow(g.winner) : h("span", "scr-arrow"), h("span", "rc-len dim", g.len ?? ""));
      }
      body.appendChild(h("div", "rc-rule"));
      for (const key of keysFor(v, ["kills", "opk", "neutral"])) body.appendChild(statRow(v, key, true, "mid"));
      if (v.ins[0]) body.appendChild(calloutBox(v.ins[0], true));
      fitGroup(stages, 16);
    }

    function renderCompleted() {
      const body = bodyOf("completed-sets");
      body.replaceChildren();
      const names = [];
      if (compact) {
        // Three sets, each two lines: the round and the score beside the winner over the loser.
        for (const s of completedView().slice(0, 3)) {
          const [sw, sl] = s.winner === 0 ? scoreLabels(s.scores, 0) : scoreLabels(s.scores, 1).reverse();
          const set = body.appendChild(h("div", "js-set js-two"));
          set.appendChild(h("span", "js-round", abbrevRound(s.round)));
          const who = set.appendChild(h("span", "js-names"));
          names.push(who.appendChild(h("span", "js-win", String(s.names?.[s.winner] ?? "").toUpperCase())));
          names.push(who.appendChild(h("span", "js-lose dim", String(s.names?.[1 - s.winner] ?? "").toUpperCase())));
          const score = set.appendChild(h("span", "js-scores"));
          score.append(h("span", "js-score", sw), h("span", "js-score dim", sl));
        }
        fitGroup(names, 15);
        return;
      }
      for (const s of completedView().slice(0, 6)) {
        const [sw, sl] = s.winner === 0 ? scoreLabels(s.scores, 0) : scoreLabels(s.scores, 1).reverse();
        const row = body.appendChild(h("div", "scr-row js-set"));
        row.appendChild(h("span", "js-round", abbrevRound(s.round)));
        names.push(row.appendChild(h("span", "js-win grow", String(s.names?.[s.winner] ?? "").toUpperCase())));
        row.appendChild(h("span", "js-score", `${sw}–${sl}`));
        names.push(row.appendChild(h("span", "js-lose grow dim", String(s.names?.[1 - s.winner] ?? "").toUpperCase())));
      }
      fitGroup(names, 16);
    }

    const ident = (i) => {
      const p = playerOf(i);
      return p && [p.tag, p.character?.name ?? null];
    };

    const feeds = [
      ["logo-primary", () => 1, () => renderLogo("logo-primary", "/o/bair/logo.png", "Bair Necessities")],
      ["logo-sponsor", () => 1, () => renderLogo("logo-sponsor", "/o/bair/sponsor.png", "Sponsor")],
      ["player-1", () => [ident(0), historyView(0), runView(0), luckyLine(0)], () => renderPlayer(0)],
      ["player-2", () => [ident(1), historyView(1), runView(1), luckyLine(1)], () => renderPlayer(1)],
      ["recent-sets", () => [h2hCardView(), ident(0), ident(1)], renderH2H],
      ["completed-sets", completedView, renderCompleted],
      ["last-game", () => statsView("game"), renderLastGame],
      ["set-recap", () => [statsView("set"), cards.state.setStats?.games ?? null], renderRecap],
    ];
    cards.setFeeds(feeds.filter(([id]) => order.includes(id)));

    return { cards, connect: (ov) => cards.connect(ov), abbrevRound };
  }

  root.BairScreenCard = { mount, ORDER, abbrevRound };
})(window);
