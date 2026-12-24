/**
 * side-cards.js — the rotating side cards' engine, shared by the Hundred
 * Acres side panel (/o/side-panel) and Bair's screen card (/o/bair/…).
 *
 * The cards are one set on every page — the logos, each player's card, the
 * head-to-head, Last Game, Set Recap, Just Finished and, in a crew battle,
 * the crews — and their rules must not drift between pages: what each card
 * reads, when it has something to show, which come round and for how long.
 * Those live here. Each page supplies its own markup (the `feeds`: what a
 * card draws and when it changed) and its own card change (the `stage`: how
 * one card leaves and the next arrives), so a page can look and move however
 * it likes.
 *
 *   const cards = SideCards.create({ stage, beforeShow, onBroken, order, respectPopup });
 *   cards.setFeeds([[id, slice, render, patch?], …]);
 *   cards.connect(Overlay.connect({ tag }));
 *
 * The stage, every function given the card's id and element:
 *   el(id)                    the card's element, or null (a card the page doesn't draw)
 *   hide(id, el)              put a card off screen outright, its insides at rest
 *   change(from, fromEl, to, toEl) → { out: Promise|null, end: ms }
 *                             the visible card changes: `out` settles once the old one
 *                             has gone (or null), `end` is when the change is over
 *   redraw(id, el, commit)    the card on screen has new content: animate the old out,
 *                             then call commit() — which draws the new content and
 *                             returns false if the redraw was overtaken — and, if it
 *                             returned true, animate the new in
 *
 * Everything comes from the app: the scoreboard and the stats popup's
 * sections of the state, and the `stats` event (lib/stats/: start.gg
 * histories plus luckystats.gg's ratings, keyed by start.gg player id). A
 * pair the stats haven't finished shows no card rather than someone else's
 * numbers.
 *
 *   ?panel=<id>   hold one card instead of rotating (for styling)
 */
(function (root) {
  "use strict";

  const { param } = root.Overlay;

  // A card's dwell (a wait, not an animation: --motion-tempo leaves it alone).
  const INTERVAL = 20000;
  const HOLD = { "last-game": 25000, "set-recap": 25000 };   // the stats cards: more to read

  // A crew battle has only the logos and the crews; a set never has the crews.
  // The two stats cards sit either side of the sponsor's logo, never back to back.
  const ORDER = [
    "logo-primary", "crew-1",
    "player-1", "player-2", "recent-sets", "last-game",
    "logo-sponsor", "crew-2", "set-recap", "completed-sets",
  ];

  /** The stats a card may fall back on when the ones it asks for aren't in the set. */
  const FALLBACK_KEYS = ["neutral", "opk", "dpo", "damage", "kills", "punish", "counter", "combo", "earliest", "lcancel", "avgkill", "ipm"];

  /** The keys a card asks for that the set has, topped up from the rest. */
  function keysFor(v, prefer) {
    const out = prefer.filter((k) => v.rows[k] && v.stats[k]);
    for (const k of FALLBACK_KEYS) if (out.length < prefer.length && v.rows[k] && v.stats[k] && !out.includes(k)) out.push(k);
    return out;
  }

  /**
   * The two score labels for a set. A set reported as a bare winner has no
   * game counts, so those always read W/L from the winner.
   */
  function scoreLabels(score, winner) {
    const num = (v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));
    if (score && num(score[0]) && num(score[1])) return [String(score[0]), String(score[1])];
    return winner === 0 ? ["W", "L"] : ["L", "W"];
  }

  /**
   * @param {object} opts
   * @param {object} opts.stage                 the page's card change (see the header)
   * @param {(id: string) => void} [opts.beforeShow]  a card is about to come on, still hidden
   * @param {(id: string) => void} [opts.onBroken]    a card's draw threw and it's out of the rotation
   * @param {string[]} [opts.order]            the cards this page rotates, in order
   * @param {boolean} [opts.respectPopup]      stand the stats cards down while the stats popup is up
   * @param {string} [opts.tag]                for the console
   */
  function create({ stage, beforeShow = () => {}, onBroken = () => {}, order = ORDER, respectPopup = true, tag = "side-cards" }) {
    const HOLD_PANEL = param("panel");
    const state = { sb: null, stats: null, setStats: null, statsShot: null };

    // ── Views ─────────────────────────────────────────────────────────────────
    //
    // Each card reads a view — display-ready rows — so the renderers, the slot
    // predicates and the change detection all agree on what "has content" means.
    // Columns are sides[0] (left) and sides[1] (right) as the scoreboard has
    // them now; stats are keyed by start.gg player id and oriented against
    // those columns on every render, so Switch Sides needs nothing from the stats.

    const playerOf = (i) => state.sb?.sides?.[i]?.players?.[0] ?? null;
    const isDoubles = () => Boolean(state.sb?.isDoubles);
    const isCrew = () => Boolean(state.sb?.crew);

    /**
     * A column's crew in a crew battle: { name, total, members: [{ id, tag,
     * icon, stocks, status: "active"|"in"|"out" }] }, or null outside one.
     */
    function crewView(i) { return state.sb?.crew?.teams?.[i] ?? null; }

    function playerIdOf(i) {
      const id = playerOf(i)?.playerId;
      return id ? String(id) : null;
    }

    function statsPlayer(i) {
      const stats = state.stats;
      if (!stats?.enabled) return null;
      const pid = playerIdOf(i);
      const p = pid ? stats.players?.[pid] : null;
      return p && p.state === "done" ? p : null;
    }

    /** Past placements: [{ tournament, event, placement, entrants }], newest first. */
    function historyView(i) { return statsPlayer(i)?.history ?? []; }

    /** This event's finished sets: [{ opponent, round, myScore, oppScore, won }], newest first. */
    function runView(i) { return statsPlayer(i)?.run ?? []; }

    /**
     * The head-to-head, oriented to the columns as they are now:
     * { wins: [left, right], sets: [{ tournament, round, timestamp, score: [l, r], winner: 0|1 }] },
     * or null when there is none to show.
     */
    function h2hView() {
      const h2h = state.stats?.enabled ? state.stats.h2h : null;
      const p1 = playerIdOf(0);
      const p2 = playerIdOf(1);
      if (!h2h || h2h.state !== "done" || !h2h.total || !p1 || !p2 || p1 === p2) return null;
      // A record for any other pair — the previous set's, answered late — is
      // not this pair's, whatever the names say.
      const ids = (h2h.players ?? []).map(String);
      if (!ids.includes(p1) || !ids.includes(p2)) return null;
      return {
        wins: [h2h.wins?.[p1] ?? 0, h2h.wins?.[p2] ?? 0],
        rivalry: rivalryLine(h2h, p1, p2),
        sets: (h2h.recent ?? []).map((s) => ({
          tournament: s.tournament,
          round: s.round,
          timestamp: s.completedAt,
          score: [s.scores?.[p1], s.scores?.[p2]],
          winner: String(s.winner) === p1 ? 0 : 1,
        })),
      };
    }

    /**
     * One line of the pair's history under the tally, oriented to the columns:
     * { side, n, all } for a run of 3 or more still going (all: every set they've
     * played), else { total, events, since (the year they first met, before this
     * one) } once they've met at more than one event, else null.
     */
    function rivalryLine(h2h, p1, p2) {
      const r = h2h.rivalry;
      if (!r) return null;
      const run = r.streak;
      if (run && run.n >= 3 && [p1, p2].includes(String(run.player))) {
        return { side: String(run.player) === p1 ? 0 : 1, n: run.n, all: run.n === h2h.total };
      }
      if (r.events > 1) {
        // "Since 2026" in 2026 says nothing.
        const first = r.firstAt ? new Date(r.firstAt * 1000).getFullYear() : null;
        return { total: h2h.total, events: r.events, since: first < new Date().getFullYear() ? first : null };
      }
      return null;
    }

    /** Just finished in this event, the newest `n`: [{ names: [a, b], scores: [a, b], winner: 0|1, round }]. */
    function completedView(n = 8) {
      const c = state.stats?.completedSets;
      return c && Array.isArray(c.sets) ? c.sets.slice(0, n) : [];
    }

    /**
     * luckystats' numbers for a column's player: { rank, className, badge,
     * region, regionIcon, regionRank, elo }, or null. Keyed by player id, so a
     * player carried over from the previous set keeps theirs.
     */
    function luckyPlayer(i) {
      const lucky = state.stats?.enabled ? state.stats.lucky : null;
      const pid = playerIdOf(i);
      if (!lucky || lucky.state !== "done" || !pid) return null;
      return lucky.ratings?.[pid] ?? null;
    }

    /** What the player card shows from luckystats; null when there's nothing. */
    function luckyLine(i) {
      const r = luckyPlayer(i);
      const skill = skillLine(r?.plus);
      if (!r || !(r.rank || r.className || r.region || skill)) return null;
      return {
        rank: r.rank ?? null,
        className: r.className ?? null, badge: r.badge ?? null,
        region: r.region ?? null, regionIcon: r.regionIcon ?? null, regionRank: r.regionRank ?? null,
        skill,
      };
    }

    /**
     * luckystats' win probability, oriented to the columns: [left, right], or
     * null. Like the head-to-head, a projection for another pair isn't this one's.
     */
    function projectionView() {
      if (isDoubles()) return null;
      const lucky = state.stats?.enabled ? state.stats.lucky : null;
      const ids = [playerIdOf(0), playerIdOf(1)];
      if (!lucky || lucky.state !== "done" || !lucky.matchup || !ids[0] || !ids[1] || ids[0] === ids[1]) return null;
      const pair = (lucky.players ?? []).map(String);
      if (!ids.every((id) => pair.includes(id))) return null;
      const prob = ids.map((id) => lucky.matchup.winProbability?.[id]);
      return prob.every((p) => typeof p === "number" && Number.isFinite(p)) ? prob : null;
    }

    /**
     * The head-to-head card: start.gg's record and, when luckystats has one for
     * this pair, the win probability. Null without a record — two players who
     * have never met get no card, probability or not.
     */
    function h2hCardView() {
      const record = h2hView();
      if (!record) return null;
      const prob = projectionView();
      // Each player's Elo, beside their chance; a side luckystats has none for is blank.
      const elo = prob ? [0, 1].map((i) => luckyPlayer(i)?.elo ?? null) : null;
      return { record, prob, elo };
    }

    function hasPlayerCard(i) {
      if (!playerOf(i)?.tag) return false;
      return historyView(i).length > 0 || runView(i).length > 0;
    }

    /** The popup up — with stats, as the players bar reads it — has the same numbers on screen already. */
    const popupUp = () => Boolean(state.statsShot?.shown && state.setStats?.available);

    /**
     * What a stats card reads, for one reading — "game" (Last Game) or "set"
     * (Set Recap, from the second counted game: with one, it's the game again)
     * — or null. Left and right are the scoreboard's columns now: set-view.js
     * builds them from each game's ports, which Switch Sides reverses.
     */
    function statsView(mode) {
      const d = state.setStats;
      if (!d?.available || isDoubles() || isCrew() || !d.games?.length) return null;
      if (mode === "set" && d.counted < 2) return null;
      const last = d.games[d.games.length - 1];
      const v = {
        mode, key: d.key, round: d.round, format: d.format, bestOf: d.bestOf, over: !!d.over,
        total: d.total, counted: d.counted, last: mode === "game" ? last : { n: last.n },
        stats: d.stats ?? {}, rows: d.rows ?? {},
        // Last Game leaves what's about the set (a streak) to Set Recap, which follows it.
        ins: (d.insights?.[mode] ?? []).filter((x) => mode !== "game" || x.span !== "set"),
        stories: d.stories?.[mode] ?? [], facts: d.facts?.[mode] ?? [],
      };
      // A title over nothing isn't a card: it needs a stat to show, a callout or a summary.
      if (!keysFor(v, FALLBACK_KEYS).length && !v.ins.length && !v.stories.length) return null;
      return v;
    }

    // ── Which cards come round ────────────────────────────────────────────────

    /**
     * A card whose data couldn't be read or drawn (data of a shape the code
     * didn't expect, a bug): emptied, and out of the rotation until its data
     * changes and draws. Never half a card on stream, never a stalled rotation.
     */
    const broken = {};

    function slotHasContent(id) {
      if (broken[id]) return false;
      try {
        return hasContent(id);
      } catch (err) {
        console.error(`[${tag}] ${id}: couldn't read its data`, err);
        return false;
      }
    }

    const statsCardsDown = () => respectPopup && popupUp();

    function hasContent(id) {
      switch (id) {
        case "logo-primary":
        case "logo-sponsor":   return true;
        case "crew-1":         return crewView(0) !== null;
        case "crew-2":         return crewView(1) !== null;
        case "player-1":       return !isDoubles() && !isCrew() && hasPlayerCard(0);
        case "player-2":       return !isDoubles() && !isCrew() && hasPlayerCard(1);
        case "recent-sets":    return !isDoubles() && !isCrew() && h2hCardView() !== null;
        case "completed-sets": return !isCrew() && completedView().length > 0;
        case "last-game":      return !statsCardsDown() && statsView("game") !== null;
        case "set-recap":      return !statsCardsDown() && statsView("set") !== null;
        default:               return false;
      }
    }

    // ── Rotation ──────────────────────────────────────────────────────────────

    class Rotator {
      constructor() {
        this._slots   = [order[0]];
        this._index   = 0;
        this._timer   = null;
        this._current = null;
        this._run     = 0;   // bumped per transition; a stale one's onDone is dropped
        this._busy    = {};  // card id → a token while its old content is leaving
        this._pending = {};  // card id → its newest render, held while its old content is leaving
      }

      buildSlots() {
        const active = order.filter(slotHasContent);
        const next = active.length > 0 ? active : [order[0]];
        const changed = next.length !== this._slots.length || next.some((id, i) => id !== this._slots[i]);
        this._slots = next;
        if (!changed || !this._current) return;

        // The visible card survived: leave it on screen for its full dwell and
        // just re-aim the cursor at whatever follows it now. Restarting here
        // instead flashes the logo — slot 0 — on every stats answer.
        const pos = this._slots.indexOf(this._current);
        if (pos !== -1) {
          this._index = (pos + 1) % this._slots.length;
          return;
        }
        // The visible card has dropped out. It must not stay on screen, and only
        // a restart guarantees nothing is left stacked underneath it.
        this.restart();
      }

      start() {
        this._advance();
      }

      /**
       * Cancel the pending advance and any transition in flight, force every
       * card but the visible one hidden, and rotate from the top. The current
       * card is kept so it still leaves rather than cutting.
       */
      restart() {
        clearTimeout(this._timer);
        this._run++;
        this._hideAllExcept([this._current]);
        this._index = 0;
        this._advance();
      }

      /**
       * A card abandoned mid-change would stay visible under the next one. This
       * sets the hidden state outright rather than trusting a change to finish.
       */
      _hideAllExcept(keep) {
        for (const id of order) {
          if (keep.includes(id)) continue;
          const el = this._el(id);
          if (el) this._settleHidden(id, el);
        }
      }

      /** A card off screen: hidden outright, at rest, and any render it was holding drawn now. */
      _settleHidden(id, el) {
        delete this._busy[id];
        stage.hide(id, el);
        this._flush(id);
      }

      /**
       * Draw a card's new content. Off screen: at once. Leaving: once it's
       * hidden. On screen: `patch` first, if given (true = it updated the card
       * in place); else through the stage's redraw — the old content leaves,
       * the new is drawn and comes in — so data landing mid-dwell never pops.
       */
      render(id, fn, patch) {
        if (this._busy[id]) { this._pending[id] = fn; return; }
        if (id !== this._current) { delete this._pending[id]; fn(); return; }
        if (patch && patch()) return;

        const token = this._busy[id] = {};
        this._pending[id] = fn;
        stage.redraw(id, this._el(id), () => {
          if (this._busy[id] !== token) return false; // a transition or restart took it over
          delete this._busy[id];
          this._flush(id);
          return true;
        });
      }

      _flush(id) {
        const fn = this._pending[id];
        if (!fn) return;
        delete this._pending[id];
        fn();
      }

      _advance() {
        clearTimeout(this._timer);
        if (HOLD_PANEL) {
          this._transitionTo(HOLD_PANEL, () => {});
          return;
        }
        const id = this._slots[this._index];
        this._index = (this._index + 1) % this._slots.length;
        this._transitionTo(id, () => {
          this._timer = setTimeout(() => this._advance(), HOLD[this._current] ?? INTERVAL);
        });
      }

      _el(id) {
        return stage.el(id);
      }

      _transitionTo(id, onDone) {
        const incoming = this._el(id);
        if (!incoming) { onDone(); return; }
        const outgoing = this._current ? this._el(this._current) : null;
        // A one-slot rotation advancing onto itself: already showing, so no blink.
        if (outgoing === incoming && id === this._current) { onDone(); return; }

        // Nothing but these two may be on screen — so a stray card can never
        // survive more than one transition.
        this._hideAllExcept([id, this._current]);
        // Drawn while it's still hidden: a render held while it was leaving, and
        // whatever the page draws as a card comes on. One that turns out to have
        // nothing (or couldn't be drawn) never comes on: the card up stays, and
        // the rotation moves on.
        delete this._busy[id];
        this._flush(id);
        beforeShow(id);
        if (!HOLD_PANEL && !slotHasContent(id)) { this._skip(); return; }
        const leaving = this._current;
        this._current = id;
        const run = ++this._run;

        const out = outgoing && outgoing !== incoming ? outgoing : null;
        const token = out ? (this._busy[leaving] = {}) : null;
        const change = stage.change(leaving, out, id, incoming);
        // Settled once it has gone — unless the card was taken over meanwhile
        // (shown again, or hidden outright by a restart).
        if (out && change.out) {
          change.out.then(() => {
            if (this._busy[leaving] === token) this._settleHidden(leaving, out);
          }, () => {});
        }
        // On a timer, not an animation's promise: an animation cancelled later
        // (a re-render) must never stall the rotation.
        setTimeout(() => { if (run === this._run) onDone(); }, change.end);
      }

      /** The card about to come on has nothing: out of the list, and on to the next now. */
      _skip() {
        const run = this._run;
        this.buildSlots(); // may restart the rotation itself (the card up left the list too)
        if (run === this._run) this._advance();
      }
    }

    const rotator = new Rotator();

    // ── Drawing ───────────────────────────────────────────────────────────────
    //
    // Each card remembers the slice it last drew and skips the rebuild when
    // that slice is unchanged — a score bump must not redraw the visible card,
    // nor re-run fitText's measuring. A change goes through the rotator, which
    // draws it at once off screen and through the stage's redraw on screen.

    const lastRendered = {};
    let feeds = [];

    function renderIfChanged(key, slice, render, patch) {
      const json = JSON.stringify(slice === undefined ? null : slice);
      if (lastRendered[key] === json) return;
      lastRendered[key] = json;
      rotator.render(key, render, patch);
    }

    /**
     * Draw a card, or — if drawing it throws — empty it and take it out of the
     * rotation (`broken`) until its data changes. Whenever the draw runs (now,
     * or held until the card has left), the rotation hears about it.
     */
    function drawSafely(id, render) {
      try {
        render();
        delete broken[id];
      } catch (err) {
        broken[id] = true;
        console.error(`[${tag}] ${id} couldn't be drawn — out of the rotation until its data changes`, err);
        try { onBroken(id); } catch (_) { /* nothing more to stop */ }
        try { rotator._el(id)?.replaceChildren(); } catch (_) { /* nothing more to clear */ }
        setTimeout(() => rotator.buildSlots(), 0);
      }
    }

    /** Each card: [id, the slice of the state it draws, how to draw it, (optionally) how to patch it in place]. */
    function setFeeds(list) { feeds = list; }

    /** Every card on its own: one whose data can't be read is out of the rotation, and the rest still update. */
    function refresh() {
      for (const [id, slice, render, patch] of feeds) {
        try {
          const safePatch = patch && (() => { try { return patch(); } catch (_) { return false; } });
          renderIfChanged(id, slice(), () => drawSafely(id, render), safePatch);
        } catch (err) {
          broken[id] = true;
          delete lastRendered[id]; // drawn again once it can be read
          console.error(`[${tag}] ${id}: couldn't read its data — out of the rotation`, err);
        }
      }
      // After rendering: buildSlots can restart the rotation, and the card it
      // brings in should already hold the new content.
      rotator.buildSlots();
    }

    /** Follow the app: the scoreboard, the stats and the popup's sections; rotate once the page is ready. */
    function connect(ov) {
      ov.select("scoreboard", (s) => { state.sb = s; refresh(); });
      ov.on("stats", (snap) => { state.stats = snap; refresh(); });
      ov.select("setStats", (d) => { state.setStats = d; refresh(); });
      ov.select("statsShot", (s) => { state.statsShot = s; refresh(); });
      ov.ready.then(() => rotator.start());
    }

    return {
      state, rotator, broken, refresh, setFeeds, drawSafely, connect, slotHasContent, hold: HOLD_PANEL,
      playerOf, isDoubles, isCrew, crewView, historyView, runView, h2hView, completedView,
      luckyPlayer, luckyLine, projectionView, h2hCardView, hasPlayerCard, popupUp, statsView,
    };
  }

  /** A rating worth a sentence: this far above average (100). */
  const SKILL_STANDOUT = 115;

  /**
   * luckystats' advanced ratings (100 = the average player) as one sentence
   * anyone can read, about the player's best of neutral, punish and defence,
   * else their overall: [before, number, after], or null when none stands
   * out. Never a below-average one: the card isn't the place to run anyone down.
   */
  function skillLine(plus) {
    if (!plus) return null;
    const k = ["neu", "opk", "def"].sort((a, b) => plus[b] - plus[a])[0];
    const p = plus[k] - 100;
    if (plus[k] >= SKILL_STANDOUT) {
      if (k === "neu") return ["Wins neutral ", `${p}%`, " more often than the average player"];
      if (k === "opk") return ["Gets ", `${p}%`, " more kills per opening than the average player"];
      return ["", `${p}%`, " harder to kill than the average player"];
    }
    if (plus.ovr >= SKILL_STANDOUT) {
      return ["Takes ", `${(plus.ovr / 100).toFixed(1)}×`, " as many stocks per stock lost as the average player"];
    }
    return null;
  }

  root.SideCards = { create, ORDER, INTERVAL, HOLD, FALLBACK_KEYS, keysFor, scoreLabels, skillLine };
})(window);
