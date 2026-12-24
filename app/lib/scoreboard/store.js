/**
 * ScoreboardStore — the one owner of live state: the set on the scoreboard,
 * the loaded tournament, the casters, and the overlays' shared view settings.
 *
 * Every change goes through a command method, which bumps `rev` and emits
 * `change` with the top-level sections it touched — the overlay channel turns
 * that into patches, persist.js into a save. Nothing outside this file mutates
 * the state.
 *
 * Two decisions that remove whole classes of bugs:
 *
 *   - **A side carries its start.gg entrant id.** sides[0] is the left column,
 *     sides[1] the right; switchSides() reverses the array, so the entrant id
 *     travels with the name. Reporting reads `sides[w].entrantId` — no "which
 *     start.gg slot is column 1 while swapped" question, and nothing to poll.
 *
 *   - **The score is derived from the game list.** Each side's score is the
 *     number of games it has won; a Slippi game end appends a game, a manual
 *     ± appends or removes one. So the per-game list sent with a report can
 *     never disagree with the scoreboard, and a switch of sides flips both at
 *     once by construction.
 *
 * A crew battle is a set too: one with `crew` (lib/crew/crew-model.js) and no
 * start.gg link. Loading or clearing a set ends it, by construction. While it
 * is on, the scoreboard's sides are derived from it — each side's active
 * player, the crew's name as the team name, and the crew's stocks left as the
 * score — so everything that reads the sides (the overlays, the port map,
 * clips) works unchanged, and the game list stays empty: a game end applies
 * stocks instead (crewApplyGame), and ± moves the active player's stocks.
 *
 * The `bracket` section is the exception to "the store owns it": the event
 * service publishes the graph the bracket overlay draws (setBracket), and it
 * is not saved — it is re-read from start.gg on boot. It lives here so the
 * overlays get one state with one rev.
 *
 * `change` also carries `recorded: true` when a Slippi game was just added. The
 * number of games can't say so: an Undo puts games back.
 *
 * Events (beyond `change`), for the modules that react to the scoreboard:
 *   `set-closing`    (scoreboard) the set about to be replaced, as it ended —
 *                    mains learning commits it (lib/players/mains-learning.js)
 *   `set-loaded`     a different set (or a cleared one) is now on the scoreboard;
 *                    `keepPorts` when it's the game being played that got a name
 *                    (hands-off sets), so each port still plays for its side
 *   `sides-switched` the two sides traded columns
 *
 * Every listener runs on its own (lib/safe-emitter.js): one that throws is
 * logged, and neither stops the others nor comes back out of the command.
 */

const { SafeEmitter } = require("../safe-emitter");
const { bestOfLabel, losersMarks, firstTo, setIsWon, normalizeSetRules, mergeSetRules } = require("./set-text");
const Crew = require("../crew/crew-model");
const { defaultStatsConfig, normalizeStatsConfig } = require("../set-stats/catalog");

const STATE_VERSION = 1;

// What persist.js saves. `bracket` is derived from start.gg and re-read on boot.
const PERSISTED = ["tournament", "scoreboard", "casters", "view", "statsConfig", "setRules"];

const emptyPlayer = () => ({ playerId: null, tag: "", prefix: "", pronoun: "", main: null, character: null });
const emptySide = () => ({ entrantId: null, seed: null, teamName: "", color: null, fromLosers: false, players: [emptyPlayer()] });

function emptySet() {
  return {
    setId: null,
    phaseGroupId: null,
    roundName: "",
    identifier: "",
    lPlacement: null,
    isGrandFinal: false,
    isReset: false,
    isPreview: false,
    // Singles or doubles. Set from the loaded set's shape, by the dock's toggle,
    // or by a doubles game with no start.gg set loaded (modes/index.js).
    doubles: false,
    overrides: { round: null, bestOf: null, losers: [null, null] },
    sides: [emptySide(), emptySide()],
    // { winnerSide: 0|1, characters: [[char…], [char…]] | null, manual: boolean,
    //   replay: null | { file, startMs, lastFrame, stageId,
    //                    players: [[{ port, characterId, costume }…], […]], teamIds: [id|null, id|null] } }
    // `replay` is Slippi's game: which .slp it is and which port played in each
    // side's slots (lib/replays/ bundles them). A manual game has none.
    games: [],
    // The result start.gg took from this app, { [entrantId]: score }, or null.
    reported: null,
    // Named by hands-off sets (lib/hands-off/), not loaded by the operator.
    byApp: false,
    // A crew battle (lib/crew/crew-model.js), or null for a normal set.
    crew: null,
  };
}

// picked: the tournament the Singles / Doubles buttons look in, chosen on the dock's
// Your tournaments; "" follows the series' short link.
const emptyTournament = () => ({
  name: "", slug: "", eventName: "", eventSlug: "", kind: null, picked: "",
  venueName: "", city: "", addrState: "", online: false, startAt: null, timezone: "",
});

/**
 * mode: "tour" (pages in turn) | "page" (held on one) | "board" (the classic
 * board, steered); page: a page key from bracket.pages[view]; since/holdMs: when
 * the page went up and how long the tour holds it; camera: the Board camera
 * (overlays/bracket/layout.js).
 */
const emptyShot = () => ({ mode: "tour", view: null, group: null, page: null, since: 0, holdMs: 0, camera: null });

/**
 * The stats popup on screen (lib/set-stats/director.js): shown, which reading
 * ("game" | "set"), since when, when an automatic show is due (pendingAt, ms),
 * whether the one up was automatic, and the layout it draws (the config's, or
 * the one picked for this show when the config's is "random").
 */
const emptyStatsShot = () => ({ shown: false, mode: "game", since: 0, pendingAt: null, auto: false, layout: null, seed: null });

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** What an undo can't put back over once it has changed. The rest it leaves as it is by then (keepSince()). */
const standing = (s) => JSON.stringify([s.setId, s.doubles, s.games, s.crew, s.sides.map((x) => x.players.map((p) => [p.tag, p.prefix]))]);

/**
 * What has changed in a set between `after` and `now`, put into `before` too: a
 * best-of or a pronoun set by hand, the character Slippi has put up.
 */
function keepSince(before, after, now) {
  const keep = (into, was, is, apart = []) => {
    for (const k of Object.keys(is)) {
      if (!apart.includes(k) && JSON.stringify(was[k]) !== JSON.stringify(is[k])) into[k] = is[k];
    }
  };
  keep(before, after, now, ["sides", "overrides"]);
  keep(before.overrides, after.overrides, now.overrides);
  now.sides.forEach((side, i) => {
    keep(before.sides[i], after.sides[i], side, ["players"]);
    before.sides[i].players.forEach((p, n) => keep(p, after.sides[i].players[n], side.players[n]));
  });
}

/** A game's two sides trade places: who won it, and what and which port each played. */
function flipGame(g) {
  g.winnerSide = 1 - g.winnerSide;
  g.characters?.reverse();
  g.replay?.players?.reverse();
  g.replay?.teamIds?.reverse();
}

class ScoreboardStore extends SafeEmitter {
  /**
   * @param {{ setText?: object }} [opts] — config.SET_TEXT ({ singles, doubles }, or one flat
   *   singles rule): the best-of rules' starting values; the dock's saved `setRules` win once there are any
   */
  constructor(opts = {}) {
    super("store");
    this.setMaxListeners(30); // most features listen to it: Node's leak warning starts at 11
    this._setRules = normalizeSetRules(opts.setText ?? {});
    this._rev = 0;
    this._set = emptySet();
    this._tournament = emptyTournament();
    this._casters = [];
    // bracketPhaseGroupId null = follow the set on the scoreboard (bracket-feed.js)
    this._view = { bracketView: "top8", bracketPhaseGroupId: null };
    // Held as JSON: setBracket's every call compares against it.
    this._bracketJson = "null";
    // What the bracket overlay is showing (bracket-director.js). Not saved: the
    // tour ticks every few seconds, and a restart starting on the tour is right.
    this._shot = emptyShot();
    // The stats popup: its settings (saved), the set's stats (derived from the
    // replays, lib/set-stats/), and whether it's up (not saved: a restart
    // starts with it down).
    this._statsConfig = defaultStatsConfig();
    // Held as JSON: it's rebuilt on every scoreboard change, mostly to the same numbers.
    this._setStatsJson = "null";
    this._statsShot = emptyStatsShot();
    this._friendlies = false; // this Wii is a friendlies setup (setFriendlies)
    this._undo = null;   // { id, before, after, replaced } (undoable())
    this._undoSeq = 0;
  }

  get rev() { return this._rev; }

  // ── Reads ───────────────────────────────────────────────────────────────────

  /** The overlay-facing scoreboard, with every derived field filled in. */
  scoreboard() {
    const s = this._set;
    const crew = s.crew;
    const scores = crew
      ? crew.teams.map(Crew.teamTotal)
      : [0, 1].map((i) => s.games.filter((g) => g.winnerSide === i).length);
    const losers = crew ? [false, false] : losersMarks(s, s.overrides.losers);
    // A friendlies setup, until somebody puts something on it by hand.
    const friendlies = this._friendlies && !crew && !s.setId && !s.games.length && !s.sides.some((x) => x.teamName || x.players.some((p) => p.tag));
    const label = crew || friendlies ? "" : bestOfLabel(s, { ...this._setRules[s.doubles ? "doubles" : "singles"], override: s.overrides.bestOf });
    return {
      setId: s.setId,
      phaseGroupId: s.phaseGroupId,
      round: s.overrides.round ?? (crew ? Crew.CREW_ROUND : friendlies ? "Friendlies" : s.roundName),
      identifier: s.identifier,
      bestOfLabel: label,
      isWon: setIsWon(label, scores),
      firstTo: firstTo(label, scores),
      isGrandFinal: s.isGrandFinal,
      isReset: s.isReset,
      isPreview: s.isPreview,
      isDoubles: crew ? false : s.doubles,
      sides: s.sides.map((side, i) => ({
        ...clone(side),
        ...(crew ? clone(Crew.sideView(crew, i, side.players[0]?.character)) : {}),
        score: scores[i],
        losers: losers[i],
      })),
      games: clone(s.games),
      reported: s.reported && s.sides.map((side) => s.reported[side.entrantId] ?? null),
      byApp: !!s.byApp,
      overrides: clone(s.overrides),
      crew: crew ? Crew.crewView(crew) : null,
      ...(friendlies ? { friendlies } : {}),
    };
  }

  /** Whether its Wii is a friendlies setup. */
  isFriendlies() { return this._friendlies; }

  /** Whether a crew battle is on the scoreboard. */
  isCrew() { return !!this._set.crew; }

  /** The loaded start.gg event: { name, slug, eventName, eventSlug, kind }. */
  tournament() { return clone(this._tournament); }
  casters() { return clone(this._casters); }
  view() { return clone(this._view); }
  /** What the bracket overlay draws (bracket-feed.js), or null with no event. */
  bracket() { return JSON.parse(this._bracketJson); }
  /** The bracket overlay's shot: { mode, view, group, page, since, holdMs, camera } (bracket-director.js). */
  bracketShot() { return clone(this._shot); }
  /** The stats popup's settings: { layout, style, auto, delaySec, holdSec, mode } (set-stats/catalog.js). */
  statsConfig() { return clone(this._statsConfig); }
  /** The best-of rules (set-text.js): { singles, doubles: { topN, topLabel, defaultLabel }, autoReport }. */
  setRules() { return clone(this._setRules); }
  /** The set's stats as the popup draws them (set-stats/set-view.js), or null before the first build. */
  setStats() { return JSON.parse(this._setStatsJson); }
  /** Whether the stats popup is up: { shown, mode, since, pendingAt, auto }. */
  statsShot() { return clone(this._statsShot); }

  /** Everything the overlays get, keyed by section. */
  snapshot() {
    return {
      v: STATE_VERSION, rev: this._rev,
      tournament: this.tournament(), scoreboard: this.scoreboard(), casters: this.casters(), view: this.view(),
      bracket: this.bracket(), bracketShot: this.bracketShot(),
      statsConfig: this.statsConfig(), setStats: this.setStats(), statsShot: this.statsShot(),
      setRules: this.setRules(),
    };
  }

  /**
   * Whether the loaded set can be reported to start.gg, and with what.
   * set-gate.js holds the token check.
   * @returns {{ ok: true, setId: string, winnerSide: 0|1, winnerEntrantId: string, sides: Array, games: Array }
   *         | { ok: false, reason: string }}
   */
  reportable() {
    const sb = this.scoreboard();
    if (!sb.setId) return { ok: false, reason: "No start.gg set loaded" };
    if (sb.isPreview || String(sb.setId).startsWith("preview")) {
      return { ok: false, reason: "This set is a bracket preview — start the event on start.gg first" };
    }
    const [a, b] = sb.sides.map((x) => x.score);
    if (a === b) return { ok: false, reason: `Score is tied (${a}–${b})` };
    const winnerSide = a > b ? 0 : 1;
    const winnerEntrantId = sb.sides[winnerSide].entrantId;
    if (!winnerEntrantId) return { ok: false, reason: "The winning side has no start.gg entrant" };
    return { ok: true, setId: sb.setId, winnerSide, winnerEntrantId, sides: sb.sides, games: sb.games };
  }

  // ── Commands ────────────────────────────────────────────────────────────────

  /**
   * Put a set on the scoreboard. `payload` is set-model.loadPayload()'s shape,
   * with each player optionally enriched by the caller (pronoun from the DB,
   * `main` = the character to show until Slippi says otherwise).
   *
   * A set loaded mid-way (score already on start.gg) keeps its score, as
   * manual games — the order of games already played isn't known.
   *
   * The options are hands-off sets' (lib/hands-off/), which finds out whose
   * games these are after some have been played:
   *   games      the games it opens with, already on their sides, in place of
   *              start.gg's score; "keep" = the ones on the scoreboard
   *   keepPorts  the ports go on playing for the sides they play for now
   *   byApp      the app named it, not the operator
   *   quiet      what's on the scoreboard isn't the set it says, so nothing is
   *              learned or kept from it (no `set-closing`)
   * @param {object|null} payload
   * @param {{ games?: Array|"keep", keepPorts?: boolean, byApp?: boolean, quiet?: boolean }} [opts]
   * @returns {string|null} the id undo() takes
   */
  loadSet(payload, opts = {}) {
    const next = emptySet();
    next.byApp = !!(payload && opts.byApp);
    if (payload) {
      Object.assign(next, {
        setId: payload.setId ?? null,
        phaseGroupId: payload.phaseGroupId ?? null,
        roundName: payload.roundName ?? "",
        identifier: payload.identifier ?? "",
        lPlacement: payload.lPlacement ?? null,
        isGrandFinal: !!payload.isGrandFinal,
        isReset: !!payload.isReset,
        isPreview: !!payload.isPreview,
      });
      next.sides = [0, 1].map((i) => {
        const src = payload.sides?.[i] ?? {};
        const players = (src.players?.length ? src.players : [{}]).map((p) => ({
          ...emptyPlayer(),
          playerId: p.playerId ?? null,
          tag: p.tag ?? "",
          prefix: p.prefix ?? "",
          pronoun: p.pronoun ?? "",
          main: p.main ?? null,
          character: p.main ?? null,
        }));
        return {
          ...emptySide(),
          entrantId: src.entrantId ?? null,
          seed: src.seed ?? null,
          teamName: players.length > 1 ? (src.name ?? "") : "",
          fromLosers: !!src.fromLosers,
          players,
        };
      });
      next.doubles = next.sides.some((x) => x.players.length > 1);
      for (const i of opts.games ? [] : [0, 1]) {
        for (let n = 0; n < (payload.sides?.[i]?.score ?? 0); n++) {
          next.games.push({ winnerSide: i, characters: null, manual: true, replay: null });
        }
      }
    }
    if (opts.games) next.games = clone(opts.games === "keep" ? this._set.games : opts.games);
    // No names, but the games (or the one going on) are doubles.
    if (!payload && ((opts.keepPorts && this._set.doubles) || next.games.some((g) => g.characters?.[0]?.length > 1))) {
      next.doubles = true;
      for (const side of next.sides) side.players.push(emptyPlayer());
    }
    // The same game goes on: what Slippi has put up stays up.
    if (opts.keepPorts) {
      next.sides.forEach((side, i) => {
        const was = this._set.sides[i];
        side.players.forEach((p, slot) => { p.character = clone(was.players[slot]?.character) ?? p.character; });
        if (next.doubles) side.color = was.color;
      });
    }
    return this._replace(next, opts);
  }

  _replace(next, { quiet = false, keepPorts = false } = {}) {
    if (!quiet) this.closeSet();
    const undo = this.undoable(() => { this._set = next; });
    this._changed(["scoreboard"]);
    this.emit("set-loaded", { setId: next.setId, keepPorts });
    return undo;
  }

  /**
   * Make a change that can't be put back by hand, keeping the set as it was
   * for undo(). Only the last one is kept.
   * @param {() => void} change
   * @returns {string|null} the id undo() takes; null when nothing changed
   */
  undoable(change) {
    const was = this._set;
    const before = clone(was);
    change();
    if (standing(before) === standing(this._set)) return null;
    this._undo = { id: String(++this._undoSeq), before, after: clone(this._set), replaced: this._set !== was };
    return this._undo.id;
  }

  /**
   * Put the set back as it was before undoable() change `id` — unless
   * something has happened to it since (a game, a ±, a name, another load).
   * @returns {{ ok: true, replaced: boolean, setId: string|null } | { ok: false, error: string }}
   */
  undo(id) {
    const u = this._undo;
    if (!u || u.id !== id || standing(u.after) !== standing(this._set)) {
      return { ok: false, error: "the scoreboard has changed since" };
    }
    this._undo = null;
    if (!u.replaced) keepSince(u.before, u.after, this._set);
    this._set = u.before;
    this._changed(["scoreboard"]);
    if (u.replaced) this.emit("set-loaded", { setId: u.before.setId });
    return { ok: true, replaced: u.replaced, setId: u.before.setId };
  }

  /** The set undo(id) would bring back in place of another, or null. */
  undoSet(id) {
    return this._undo?.id === id && this._undo.replaced ? this._undo.before.setId ?? null : null;
  }

  /**
   * The set on the scoreboard is over: announce it as it ended (`set-closing`),
   * so what it taught is saved before anything is read for the next one.
   * loadSet() does this itself; event-service.js calls it earlier, before it
   * reads the incoming players' mains from the DB. Saying it twice is harmless
   * — mains learning skips a set it has already committed.
   */
  closeSet() {
    if (this.listenerCount("set-closing")) this.emit("set-closing", this.scoreboard());
  }

  /**
   * Back to an empty scoreboard (a manual set, typed by hand), in singles: a
   * doubles scoreboard left over would learn nothing from a singles friendly
   * (mains-learning.js skips a side with two players). Doubles is one tap.
   */
  clearSet() {
    return this.loadSet(null);
  }

  /**
   * The scoreboard no longer shows the start.gg set it was loaded from — a
   * name was changed by hand — so drop the link: the set id, each side's
   * entrant, seed and team name. What's shown otherwise stays (names, score,
   * round), and it reports to nothing. Not a new set: no `set-loaded`, so a
   * running game keeps its ports. Returns whether there was a link to drop.
   */
  detachSet() {
    const s = this._set;
    const linked = s.setId != null || s.sides.some((x) => x.entrantId != null || x.seed != null || x.teamName);
    if (!linked) return false;
    Object.assign(s, { setId: null, phaseGroupId: null, identifier: "", isPreview: false });
    for (const side of s.sides) Object.assign(side, { entrantId: null, seed: null, teamName: "" });
    this._changed(["scoreboard"]);
    return true;
  }

  /**
   * start.gg gave the set on the scoreboard a new id — the bracket started
   * (`preview_…` → a number) or a TO reset it — and it is the same match: the
   * same two entrants (event-service.js finds it). Only the link moves; the
   * names, games, overrides and ports stay, and it's not a new set (no
   * `set-loaded`). The sides' entrant ids are the match, so they don't change.
   * @param {{ setId: string, phaseGroupId?: string|null, identifier?: string, roundName?: string,
   *           lPlacement?: number|null, isGrandFinal?: boolean, isReset?: boolean }} link
   * @returns {boolean} whether anything changed
   */
  relinkSet(link) {
    const s = this._set;
    if (s.crew || s.setId == null || link?.setId == null) return false;
    const next = {
      setId: String(link.setId),
      phaseGroupId: link.phaseGroupId ?? s.phaseGroupId,
      identifier: link.identifier ?? s.identifier,
      roundName: link.roundName || s.roundName,
      lPlacement: link.lPlacement ?? s.lPlacement,
      isGrandFinal: link.isGrandFinal ?? s.isGrandFinal,
      isReset: link.isReset ?? s.isReset,
      isPreview: String(link.setId).startsWith("preview"),
      reported: String(link.setId) === String(s.setId) ? s.reported : null,
    };
    if (Object.keys(next).every((k) => s[k] === next[k])) return false;
    Object.assign(s, next);
    this._changed(["scoreboard"]);
    return true;
  }

  /**
   * start.gg took this set's result. The answer can come after the set has left
   * the scoreboard: one an Undo would bring back is marked too.
   * @param {string} setId
   * @param {Object<string, number>} scores — by entrant id
   */
  markReported(setId, scores) {
    const took = [this._set, this._undo?.before].filter((s) => s?.setId != null && String(s.setId) === String(setId));
    for (const set of took) set.reported = { ...scores };
    if (took.includes(this._set)) this._changed(["scoreboard"]);
  }

  /**
   * Games played while the app was asking whether this was still the same set
   * (lib/hands-off/): it was, so they go on it, already on their sides.
   */
  addGames(games) {
    if (!games.length || this._set.crew) return;
    this._set.games.push(...clone(games));
    this._changed(["scoreboard"]);
  }

  // ── Crew battles ────────────────────────────────────────────────────────────
  // Each returns { ok, error } (or crewApplyGame's outcome) rather than
  // throwing: the dock shows the refusal. Validated input only — the routes
  // (server/api/crew.js) check the shapes first.

  /**
   * Put a crew battle on the scoreboard, replacing the set there: it closes
   * (`set-closing`) like any other, and the port map starts over (`set-loaded`).
   * @param {{ teams: Array<{ name: string, members: Array<object> }>, stocksEach?: number }} battle
   */
  startCrew(battle) {
    const next = emptySet();
    next.crew = Crew.createCrew(battle);
    return this._replace(next);
  }

  /**
   * Send a member in, or nobody (id null). The side shows what they last
   * played (else their main) until Slippi says otherwise — unless a game is
   * running, where Slippi's character is the true one (`keepCharacter`).
   */
  crewPick(side, id, { keepCharacter = false } = {}) {
    const crew = this._crew();
    if (!crew) return { ok: false, error: "No crew battle on the scoreboard" };
    const r = Crew.pick(crew, side, id);
    if (!r.ok || !r.changed) return r;
    if (!keepCharacter) {
      const m = Crew.activeOf(crew, side);
      this._set.sides[side].players[0].character = clone(m ? m.character ?? m.main : null);
    }
    this._changed(["scoreboard"]);
    return r;
  }

  /** ± one stock for a member. */
  crewStock(side, id, delta) {
    const crew = this._crew();
    if (!crew) return { ok: false, error: "No crew battle on the scoreboard" };
    const r = Crew.bumpStock(crew, side, id, delta);
    if (r.ok && r.changed) {
      if (crew.active[side] == null) this._set.sides[side].players[0].character = null;
      this._changed(["scoreboard"]);
    }
    return r;
  }

  /**
   * A finished crew game (game-end.js): the winner keeps the stocks they ended
   * on, the loser is out and their side waits for the next pick.
   * @param {{ winnerSide: 0|1, winnerStocks?: number|null, characters?: Array }} game
   */
  crewApplyGame(game) {
    this._side(game.winnerSide);
    const crew = this._crew();
    if (!crew) return { applied: false, reason: "No crew battle on the scoreboard" };
    const r = Crew.applyResult(crew, game);
    if (!r.applied) return r;
    this._set.sides[1 - game.winnerSide].players[0].character = null;
    this._changed(["scoreboard"]);
    return { applied: true, winner: clone(r.winner), loser: clone(r.loser), carried: r.carried };
  }

  /** A live roster edit: the crew's name and its members in order (crew-model.js editRoster). */
  crewRoster(side, edit) {
    this._side(side);
    const crew = this._crew();
    if (!crew) return { ok: false, error: "No crew battle on the scoreboard" };
    const r = Crew.editRoster(crew, side, edit);
    if (r.ok) this._changed(["scoreboard"]);
    return r;
  }

  /**
   * Edit a player's displayed fields (the dock's Scoreboard / a typed name).
   * @param {0|1} side
   * @param {number} index — player within the side (doubles: 0 or 1)
   * @param {{ tag?: string, prefix?: string, pronoun?: string, playerId?: string|null, main?: object|null }} fields
   */
  setPlayer(side, index, fields) {
    if (this._set.crew) return; // the sides are the crews' (crewRoster)
    const p = this._player(side, index);
    for (const k of ["tag", "prefix", "pronoun", "playerId", "main"]) {
      if (fields[k] !== undefined) p[k] = fields[k];
    }
    this._changed(["scoreboard"]);
  }

  /**
   * The character shown for a player. Slippi sets it at each game start; the
   * dock can set it by hand (no Slippi, or a pre-game preview).
   * @param {{ codename: string, name: string, skin: number } | null} character
   */
  setCharacter(side, index, character) {
    const p = this._player(side, index);
    if (sameChar(p.character, character)) return;
    p.character = character ? { codename: character.codename, name: character.name, skin: Number(character.skin) || 0 } : null;
    this._changed(["scoreboard"]);
  }

  /**
   * Singles or doubles, by hand (the dock's toggle). Doubles gives each side a
   * second player; singles drops back to the first, so the scoreboard never
   * holds a partner it isn't showing.
   */
  setDoubles(on) {
    const next = !!on;
    if (this._set.crew || this._set.doubles === next) return; // crew battles are singles
    this._set.doubles = next;
    for (const side of this._set.sides) {
      if (next) while (side.players.length < 2) side.players.push(emptyPlayer());
      else side.players.length = 1;
    }
    this._changed(["scoreboard"]);
  }

  /** A side's colour (doubles: Melee's in-game team colour), or null. */
  setSideColor(side, color) {
    this._side(side);
    if (this._set.sides[side].color === (color ?? null)) return;
    this._set.sides[side].color = color ?? null;
    this._changed(["scoreboard"]);
  }

  /**
   * A finished game, from Slippi.
   * @param {{ winnerSide: 0|1, characters?: Array<Array<object>>|null, replay?: object|null }} game
   */
  recordGame({ winnerSide, characters = null, replay = null }) {
    this._side(winnerSide);
    if (this._set.crew) return; // a crew game moves stocks (crewApplyGame), not the game list
    this._set.games.push({ winnerSide, characters: clone(characters), manual: false, replay: clone(replay) ?? null });
    this._changed(["scoreboard"], { recorded: true });
  }

  /**
   * Manual score correction: +1 appends a game for that side; −1 removes the
   * side's most recent game (never below zero). In a crew battle, ± one stock
   * for the side's active player — nothing with nobody sent in.
   * @param {0|1} side
   * @param {1|-1} delta
   */
  bump(side, delta) {
    this._side(side);
    const crew = this._set.crew;
    if (crew) {
      if (crew.active[side] != null) this.crewStock(side, crew.active[side], delta);
      return;
    }
    if (delta > 0) {
      this._set.games.push({ winnerSide: side, characters: null, manual: true, replay: null });
    } else {
      const games = this._set.games;
      let i = games.length - 1;
      while (i >= 0 && games[i].winnerSide !== side) i--;
      if (i < 0) return;
      games.splice(i, 1);
    }
    this._changed(["scoreboard"]);
  }

  /** Back to 0–0 on the same set: every game goes, the names stay. Not a crew battle's. */
  clearScore() {
    if (this._set.crew || !this._set.games.length) return null;
    const undo = this.undoable(() => { this._set.games = []; });
    this._changed(["scoreboard"]);
    return undo;
  }

  /** These games (indexes) went to the wrong side: the ports were the wrong way round. */
  flipGames(indexes) {
    const games = indexes.map((i) => this._set.games[i]).filter(Boolean);
    if (!games.length) return;
    games.forEach(flipGame);
    this._changed(["scoreboard"]);
  }

  /** Set a side's score outright (the dock's typed score), via bump. Not a crew battle's. */
  setScore(side, score) {
    if (this._set.crew) return;
    const target = Math.max(0, Math.floor(Number(score) || 0));
    let now = this._set.games.filter((g) => g.winnerSide === side).length;
    while (now < target) { this.bump(side, 1); now++; }
    while (now > target) { this.bump(side, -1); now--; }
  }

  /**
   * The two sides trade columns, and everything attached to a side goes with
   * it: entrant id, players, colour, [L] override, and each game's winner.
   */
  switchSides() {
    const s = this._set;
    s.sides.reverse();
    s.overrides.losers.reverse();
    if (s.crew) Crew.flip(s.crew);
    s.games.forEach(flipGame);
    this._changed(["scoreboard"]);
    this.emit("sides-switched");
  }

  /**
   * Operator overrides for derived text. `undefined` leaves a field alone;
   * `null` clears the override (back to derived).
   * @param {{ round?: string|null, bestOf?: string|null, losers?: Array<boolean|null> }} o
   */
  setOverrides(o) {
    const ov = this._set.overrides;
    if (o.round !== undefined) ov.round = o.round || null;
    if (o.bestOf !== undefined) ov.bestOf = o.bestOf || null;
    if (Array.isArray(o.losers)) ov.losers = [0, 1].map((i) => (o.losers[i] === undefined ? ov.losers[i] : o.losers[i]));
    this._changed(["scoreboard"]);
  }

  /**
   * The start.gg event the dock is working from (event-service.js sets it).
   * Loading another event leaves the scoreboard alone: the set on air keeps its
   * names, score and set id, so a pending report still targets the right set.
   * @param {{ name?: string, slug?: string, eventName?: string, eventSlug?: string, kind?: string|null } | null} t
   */
  setTournament(t) {
    const next = { ...emptyTournament(), ...(t ?? {}) };
    for (const k of ["name", "slug", "eventName", "eventSlug", "picked", "venueName", "city", "addrState", "timezone"]) next[k] = String(next[k] ?? "");
    next.online = !!next.online;
    next.startAt = Number.isFinite(next.startAt) ? next.startAt : null;
    if (JSON.stringify(next) === JSON.stringify(this._tournament)) return;
    this._tournament = next;
    this._changed(["tournament"]);
  }

  /**
   * This Wii is a friendlies setup, or a tournament one again (lib/setups/create-setup.js setTracking). With
   * nothing on its scoreboard it says so, and the overlays show no names and no score. Its Wii's setting, so not saved here.
   */
  setFriendlies(on) {
    if (on === this._friendlies) return;
    this._friendlies = on;
    this._changed(["scoreboard"]);
  }

  /** @param {Array<{ tag?: string, prefix?: string, pronoun?: string, twitter?: string }>} list */
  setCasters(list) {
    this._casters = (list ?? []).map((c) => ({
      tag: String(c?.tag ?? ""), prefix: String(c?.prefix ?? ""),
      pronoun: String(c?.pronoun ?? ""), twitter: String(c?.twitter ?? ""),
    }));
    this._changed(["casters"]);
  }

  /** Which bracket view every (unpinned) bracket overlay shows. */
  setBracketView(view) {
    if (this._view.bracketView === view) return;
    this._view.bracketView = view;
    this._changed(["view"]);
  }

  /** Which phase group the bracket overlay shows; null = the one the set on air is in. */
  setBracketPhaseGroup(id) {
    const next = id == null || id === "" ? null : String(id);
    if (this._view.bracketPhaseGroupId === next) return;
    this._view.bracketPhaseGroupId = next;
    this._changed(["view"]);
  }

  /**
   * The bracket overlay's data, from bracket-feed.js. A refresh that changed
   * nothing (the usual timed read) is not a change.
   */
  setBracket(data) {
    const json = JSON.stringify(data ?? null);
    if (json === this._bracketJson) return;
    this._bracketJson = json;
    this._changed(["bracket"]);
  }

  /** What the bracket overlay shows: the tour, a held page, or the Board camera. */
  setBracketShot(shot) {
    const next = { ...emptyShot(), ...(shot ?? {}) };
    if (JSON.stringify(next) === JSON.stringify(this._shot)) return;
    this._shot = clone(next);
    this._changed(["bracketShot"]);
  }

  /** The stats popup's settings; a partial update, validated (catalog.js). Returns the new settings. */
  setStatsConfig(partial) {
    const next = normalizeStatsConfig({ ...this._statsConfig, ...(partial ?? {}) });
    if (JSON.stringify(next) === JSON.stringify(this._statsConfig)) return this.statsConfig();
    this._statsConfig = next;
    this._changed(["statsConfig"]);
    return this.statsConfig();
  }

  /** The best-of rules; a partial update, per kind, validated (set-text.js). The scoreboard's label follows at once. */
  setSetRules(partial) {
    const next = mergeSetRules(this._setRules, partial);
    if (JSON.stringify(next) === JSON.stringify(this._setRules)) return this.setRules();
    this._setRules = next;
    this._changed(["setRules", "scoreboard"]);
    return this.setRules();
  }

  /** The set's stats (set-stats/index.js). A rebuild that changed nothing is not a change. */
  setSetStats(data) {
    const json = JSON.stringify(data ?? null);
    if (json === this._setStatsJson) return;
    this._setStatsJson = json;
    this._changed(["setStats"]);
  }

  /** Whether the stats popup is up (set-stats/director.js). */
  setStatsShot(shot) {
    const next = { ...emptyStatsShot(), ...(shot ?? {}) };
    if (JSON.stringify(next) === JSON.stringify(this._statsShot)) return;
    this._statsShot = clone(next);
    this._changed(["statsShot"]);
  }

  // ── Persistence ─────────────────────────────────────────────────────────────

  /** What persist.js saves — the raw (underived) state. */
  toJSON() {
    return {
      v: STATE_VERSION, set: clone(this._set), tournament: clone(this._tournament),
      casters: clone(this._casters), view: clone(this._view), statsConfig: clone(this._statsConfig),
      setRules: clone(this._setRules),
    };
  }

  /**
   * Restore a saved state. Returns false (and changes nothing) for a missing or
   * different-version save — a stale shape is worse than an empty scoreboard.
   */
  restore(saved) {
    if (!this._restoreSet(saved)) return false;
    this._tournament = { ...emptyTournament(), ...(saved.tournament ?? {}) };
    this._casters = Array.isArray(saved.casters) ? clone(saved.casters) : [];
    this._view = { ...this._view, ...(saved.view ?? {}) };
    this._statsConfig = normalizeStatsConfig({ ...this._statsConfig, ...(saved.statsConfig ?? {}) });
    this._setRules = mergeSetRules(this._setRules, saved.setRules);
    this._changed(["tournament", "scoreboard", "casters", "view", "statsConfig", "setRules"]);
    return true;
  }

  // ── Internals ───────────────────────────────────────────────────────────────

  _restoreSet(saved) {
    if (!saved || saved.v !== STATE_VERSION || !saved.set) return false;
    this._set = { ...emptySet(), ...clone(saved.set) };
    return true;
  }

  _side(side) {
    if (side !== 0 && side !== 1) throw new Error(`side must be 0 or 1, got ${side}`);
  }

  _crew() { return this._set.crew; }

  /** A side's player, created (with any before it) if the index is new. */
  _player(side, index) {
    this._side(side);
    const players = this._set.sides[side].players;
    if (!players[index] && index >= 0 && index < 4) {
      while (players.length <= index) players.push(emptyPlayer());
    }
    if (!players[index]) throw new Error(`no player ${index} on side ${side}`);
    return players[index];
  }

  _changed(keys, more) {
    this._rev++;
    this.emit("change", { rev: this._rev, keys, ...more });
  }
}

function sameChar(a, b) {
  if (!a || !b) return !a && !b;
  return a.codename === b.codename && Number(a.skin) === Number(b.skin);
}

module.exports = { ScoreboardStore, STATE_VERSION, PERSISTED };
