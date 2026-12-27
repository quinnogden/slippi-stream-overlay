/**
 * Hands-off sets — running sets with nobody at the desk: work out which bracket
 * set is being played (match.js, evidence.js), put it on the scoreboard with each player on
 * their own port, report it when it's won, clear, and do it again.
 *
 * Whose the scoreboard is decides everything:
 *
 *   empty, or games with no names   the app's. It names it when it's sure
 *                                   (nameBoard), else the games go on being
 *                                   scored without names (a RUN) and the dock asks
 *   a set the app named (`byApp`)   the app's until a game has counted: judged
 *                                   again at each game start, so a handwarmer
 *                                   on other characters doesn't fix the name.
 *                                   After that (and on one named by a tap, from
 *                                   the start), two new characters or new ports
 *                                   ASK whether it's still this set
 *   a set loaded or typed by hand   the operator's: never renamed, moved or
 *                                   cleared, until it's been reported
 *
 * Nothing is a match until the operator has pressed Start tournament (one press
 * for every Wii, setups.js `begun`), and everything is after it: the same two
 * again after their set is another set, and friendlies are what the operator says
 * they are. A set loaded or typed by hand is scored either way.
 *
 * A game that isn't the scoreboard's is taken before it's recorded (takeGame):
 * ones from BEFORE the tournament, the operator's FRIENDLIES, games played while a
 * question is open, and ones the event can't have (four people, on a singles
 * night). Runs that
 * ended without a name, and sets whose report failed, are in WAITING until they
 * get one, or go through.
 *
 * Reporting is auto-report.js's, countdown and all; this adds when it may not
 * (holds()) and what happens after. All of it is in data/hands-off.json, bar
 * the games on the scoreboard, which the store saves; so a restart loses
 * nothing.
 *
 * modes/index.js calls beforeGame, gameStarted and gameOver around each game,
 * game-end.js takeGame. Nothing in here may stop a game being scored, so each
 * catches its own errors. Everything on a clock goes through tick().
 *
 * trial.js logs what it would have named each game, on or off.
 *
 * Doubles is the same all the way through: the loaded event says which is being
 * run, and a side of a game is then a team (match.js). Which partner is on
 * which port is only ever a guess, and nothing hangs on it but whose name goes
 * with which character (seat()); a report needs the team.
 *
 * With more than one Wii (lib/setups/) there's one of these for each, and they
 * ask each other (claims, couldBe, contest). A set on one Wii is never named on
 * another, nor is one with a player who's in a set over there. A set that fits
 * the games on two is named on neither, unless a TO or the operator has said
 * whose it is.
 *
 * A name from the clues alone needs 95%, judged again after every game with all
 * of them, and 97% at the end to be reported by itself (unproven).
 *
 * Time is the fallback (files.js): over GAP_MS between games is a new group. It
 * ends a run with no name, and friendlies, puts games the app was off for on the set they belong to, and
 * finds which set, reported by somebody else, a group in Waiting was. It never
 * names a set that would then be reported.
 *
 * A game nobody saw can turn a 1-1 into a 2-0, and the wrong player be reported
 * the winner. So a set that may be short of one waits for Report (`doubt`): a
 * game that never ended, over MISSED_MS between two of its games, over a minute
 * with nothing connected to the Wii (cutOff), one in the folder from before the
 * app was reading it (missedBefore), one just before Start tournament, or games it already had on another
 * scoreboard (keptMore).
 */

const fs = require("fs");
const path = require("path");
const { resolveCharacter } = require("../char_map");
const { ScoreboardStore } = require("../scoreboard/store");
const { bestOfLabel, setIsWon } = require("../scoreboard/set-text");
const { writeFileAtomic } = require("../atomic-file");
const { NAME, MAYBE, REPORT, crossedOver } = require("./evidence");
const { openSets, nameSet, fit, lowerPortOf, sidesOf, portsOfGame, sameSeats, samePair, samePeople, stillThere, crossed } = require("./match");
const { tagOf } = require("../replays/slp-file");
const { GAP_MS, MISSED_MS, gameFacts, readGame, filesAfter, endOf, isFinished, recentFiles } = require("./files");
const { createTrial, oldRule } = require("./trial");

const DATA = path.join(__dirname, "..", "..", "data");
const FILE_VERSION = 1;
const CLEAR_MS = 60000;   // a finished set stays up this long when no stats popup comes
const RETRY_MS = 60000;   // a report that failed goes again
const SLOW_AFTER = 10;    // …this often, then every SLOW_MS: the internet can be out for an hour
const SLOW_MS = 5 * 60000;
const SENT_MS = 20000;    // a set taken over from a Wii just removed: its report may still be on its way
const REAL_GAME_MS = 60000; // a game that stopped sooner, with another after it, was started again
const BEFORE = "The game just before Start tournament wasn't counted";
const SAME_NIGHT_MS = 30 * 60000; // games with no name that stopped this lately may be the start of the set two of them play now
const KEEP_WAITING = 40;
const KEEP_UNDO = 40;
const COMPLETED = 3;
// A set somebody else reported finished when a group of games did: from this long before its last game ended to this long after.
const DONE_BEFORE_MS = 60000;
const DONE_AFTER_MS = 5 * 60000;

const emptySaved = () => ({
  on: false,
  waiting: [],     // { id, at, event, setId|null, left, names, games, options, ready, won?, tries, nextAt, error } — won: it's over, and waits for Report
  run: null,       // the games on the scoreboard with no name: { options: [setId], why, hold, early (the bracket wasn't up when it was judged), overAt, stayed (the two who just finished their set are still sitting there), wrong: { ports } of the two whose name the operator took off }
  named: null,     // the set the games on the scoreboard were put on, by the app or by a tap: Wrong set takes it off
  by: null,        // what named it: "fit" (the clues alone), "word" (a TO's station or stream mark) or "hand"
  because: null,   // …and why, in words
  clash: null,     // { ports, ids }: the sets these games fit, and another Wii's do too
  endedAt: null,   // when the last game on this Wii was over
  friendly: null,  // { games, ports } — what the operator said are friendlies: the ones not scored, and who plays them
  before: null,    // the last game played before Start tournament: { ports, at }
  asking: null,    // is it still this set? { games, options, doubt? (why those games may be short of one) }
  last: null,      // the last set over, for a grand final reset: { setId, ports, byPort: port → entrant id }, or with no name yet { setId: null, entry: its waiting id, … }
  elsewhere: null, // the set on the scoreboard, when start.gg had its result first
  doubt: null,     // why the score may be wrong, said instead of reporting it
  mainsWas: null,  // { setId, players: [{ playerId, tag, was }] } — before the set on the scoreboard taught them anything
  undo: {},        // setId → what Wrong set puts back
  calledOff: null, // the result the operator pressed Cancel on (auto-report.js's key)
});

/**
 * @param {object} ctx — { store, event, playerDb, portMap, state, startgg, io, setups?, id? }
 * @param {{ file?: string|null, trialFile?: string|null, log?: Function, now?: () => number }} [opts]
 */
function createHandsOff(ctx, opts = {}) {
  const { store, event, playerDb, portMap, state, startgg, io } = ctx;
  const file = opts.file === undefined ? path.join(DATA, "hands-off.json") : opts.file;
  const log = opts.log ?? ((m) => console.log(`[hands-off] ${m}`));
  const now = opts.now ?? Date.now;
  const trial = createTrial({ store, portMap, log, now, file: opts.trialFile === undefined ? path.join(DATA, "hands-off-trial.jsonl") : opts.trialFile });

  // Built after this is, handed over by start().
  let deps = { marked: () => false, flipPorts: () => false, autoReport: null, report: null, reset: null, replays: null, source: null, calling: () => null };
  const saved = { ...emptySaved(), ...read() };

  const heard = new Set(); // the files of the games it was told of
  let liveAt = null;     // when the live game started
  let live = null;       // the live game's two sides (match.js "ports"), the one with the lowest port first
  let taking = null;     // where the live game goes when it isn't the scoreboard's: "before" (the tournament hasn't started) | "friendly" | "aside" | "other" (not one the event can have)
  let warm = false;      // the last game was a warmup, and the next is still to come: `live` is theirs
  let rested = false;    // the live game started more than GAP_MS after the one before it
  let catching = null;   // a game from while the app was off that's still to be counted: { file, reading? } — being written, or read
  const facts = new Map(); // file → what the replay worker read of it (files.js gameFacts), or its promise
  let unread = null;     // the game that was on when the app came back, to be read once it's over (readAhead)
  let started = false;   // tick() has had its first look since the app started
  let turn = 0;          // counts game starts and clears: a name found for an earlier one is dropped
  let naming = null;     // nameBoard() at work
  let nameAgain = null;  // …and to be done once more after: its { ended }
  let sending = null;    // the waiting set being reported: one at a time, and never the same one twice
  let finishedAt = null; // when the set on the scoreboard was over
  let sawPopup = false;
  let failed = null;     // the scoreboard's report that didn't go: { setId, tries, nextAt }
  let said = null;       // { ok, text, at }: the last thing it did, for the dock's toast
  let sentJson = null;
  let clock = null;
  let moved = null;      // { port, side }: where the live game's lower port belongs, once its ports are on their sides
  let ours = false;      // the load landing now is this file's, not the operator's
  let closing = null;    // what a load by hand is replacing that has to wait: wait()'s entry
  let sent = null;       // { setId, players }: rememberMains() of the waiting set being reported
  let seq = 0;

  const oops = (what) => (err) => log(`${what} failed: ${err?.stack ?? err}`);
  const guard = (what, fn) => (...args) => {
    try { return fn(...args); } catch (err) { oops(what)(err); return undefined; }
  };

  /** Whether the operator has started this tournament. */
  const begun = () => ctx.setups?.begun ?? true;
  /** Whether `live` is still who's there: playing, or between their warmup and game 1. */
  const there = () => !!live && (!!state.currentGameState || warm);

  // ── What it knows ─────────────────────────────────────────────────────────

  const knownOf = (p) => playerDb.knownOf(playerDb.find(p));
  /** Whether doubles is being run. With no event there for now, what the scoreboard was left on. */
  const doubles = () => { const info = event.eventInfo(); return info ? info.doubles : store.scoreboard().isDoubles; };
  /** The scoreboard is on doubles, and the event isn't: the operator's own. */
  const offKind = (sb) => sb.isDoubles && !!event.eventInfo()?.singles;

  let pairs = null; // entrant id → the characters a team last played, from the sets kept tonight on any Wii
  function pairOf(entrantId) {
    if (!pairs) {
      pairs = new Map();
      for (const r of deps.replays?.sets.list() ?? []) { // newest first
        const g = r.doubles ? r.games.findLast((x) => x.characters) : null;
        g?.characters.forEach((chars, side) => {
          const { entrantId: id } = r.sides[side];
          if (id != null && !pairs.has(id) && chars.length === 2 && chars.every(Boolean)) pairs.set(id, chars.map((c) => c.name));
        });
      }
    }
    return pairs.get(entrantId) ?? null;
  }

  /** Every set that could be being played, wherever. */
  const every = (more = {}) => openSets(event.groups(), { knownOf, pairOf, marked: deps.marked, ...more });
  /** The ones that could be being played here. */
  function sets() {
    const { taken, busy } = elsewhere();
    const here = toSend();
    return every().filter((s) => !taken.has(s.setId) && !s.entrantIds.some((e) => busy.has(e)) && !here.includes(s.setId));
  }
  /** Won here, and waiting to be reported, by the app or by a tap: nobody is playing it any more. */
  const toSend = () => saved.waiting.filter((e) => (e.ready || e.won) && e.setId).map((e) => e.setId);
  /**
   * What match.js weighs beside the characters: this Wii's station, and
   * everything played so far — `games` (the store's), and the live one when
   * it's the same people's.
   */
  function about(ports, games = []) {
    // A finished game's say which side they were on, which holds when the players change ports. A live one's don't.
    const { side } = ports[0];
    const inOrder = (p) => (p && side != null && p[0].side !== side && !!p[0].chars === !!ports[0].chars ? [p[1], p[0]] : p);
    const mine = games.map(portsOfGame).filter((p) => p && (side == null ? sameSeats(p, ports) : !!p[0].chars === !!ports[0].chars)).map(inOrder);
    if (state.currentGameState && live && live !== ports && !taking && (side == null ? sameSeats(live, ports) : !!live[0].chars === !!ports[0].chars)) {
      mine.push(inOrder(live.map((p) => ({ ...p, side: portMap.sideOf(p.port) }))));
    }
    const tags = new Map();
    return {
      station: ctx.setups?.get(ctx.id)?.station ?? null,
      games: mine.length ? mine : [ports],
      since: games[0]?.replay?.startMs ?? liveAt,
      until: (games.length ? endOf(games.slice(0, 1)) : null) ?? now(),
      seen(tag) {
        if (!tags.has(tag)) tags.set(tag, playerDb.tagSets(tag));
        return tags.get(tag);
      },
    };
  }
  const scoreOf = (games) => [0, 1].map((side) => games.filter((g) => g.winnerSide === side).length);
  const lastPorts = (games) => games.map(portsOfGame).filter(Boolean).at(-1) ?? null;
  const labelOf = (set) => bestOfLabel(set, store.setRules()[doubles() ? "doubles" : "singles"]);
  const tagsOf = (sb) => sb.sides.map((s) => s.players.map((p) => p.tag).filter(Boolean).join(" / "));

  const typed = (sb) => !sb.setId && tagsOf(sb).some(Boolean);
  const finished = (sb) => !!sb.setId && (!!sb.reported || saved.elsewhere === sb.setId);
  /** Whether the app may put a name on the scoreboard. */
  const mine = (sb) => !sb.crew && !offKind(sb) && (sb.setId ? sb.byApp && !sb.games.length && !finished(sb) : !typed(sb));

  // ── The other Wiis ────────────────────────────────────────────────────────

  const others = () => (ctx.setups?.all() ?? []).filter((s) => s.store !== store && s.handsOff);

  /** The sets the other Wiis have (setId → the setup), and the entrants playing them. */
  function elsewhere() {
    const taken = new Map();
    const busy = new Set();
    for (const s of others()) {
      const { set, sending } = s.handsOff.claims();
      for (const id of sending) taken.set(id, s);
      if (!set || set.maybe) continue;
      taken.set(set.setId, s);
      for (const e of set.entrantIds) if (e != null) busy.add(e);
    }
    return { taken, busy };
  }

  /** The Wii was switched off, or its link dropped, in the middle of the live game: a paused one comes back sooner. */
  const quiet = () => { const ms = deps.source?.quietMs(); return Number.isFinite(ms) ? ms : 0; }; // Infinity: no file to go by
  const deadGame = () => !!state.currentGameState && quiet() > GAP_MS;
  /** start.gg has a result for it: somebody else reported it. */
  const doneThere = (setId) => event.findSet(setId)?.set.state === "done";

  /** Named by the clues alone, with no game counted yet: still open to question. */
  const maybe = (sb) => !!sb.setId && sb.byApp && saved.named === sb.setId && saved.by === "fit" && !sb.games.length && !finished(sb);

  /** What this Wii has, as the others see it. */
  function claims() {
    const sb = store.scoreboard();
    return {
      set: sb.setId && !finished(sb) && !doneThere(sb.setId) ? { setId: sb.setId, entrantIds: sb.sides.map((s) => s.entrantId), maybe: maybe(sb) } : null,
      sending: toSend(),
    };
  }

  /** The games here with no name, being played or just played: { ports, games }. */
  function nameless() {
    const sb = store.scoreboard();
    if (sb.setId || sb.crew || offKind(sb) || typed(sb)) return null;
    const first = sb.games.length ? portsOfGame(sb.games[0]) : null;
    const are = (ports) => ({ ports, games: sb.games });
    if (there() && !deadGame()) return ["friendly", "before"].includes(taking) ? null : are(first ?? live);
    return first && saved.endedAt != null && now() - saved.endedAt <= GAP_MS ? are(first) : null;
  }

  /** Whether the games here could be this set (over MAYBE), as far as anybody has said. */
  function couldBe(setId) {
    const sb = store.scoreboard();
    if (sb.setId === setId) return maybe(sb) && !deadGame();
    const here = nameless();
    if (!here) return false;
    return nameSet(here.ports, every(), about(here.ports, here.games)).options.some((o) => o.setId === setId && o.p > MAYBE);
  }

  function clashOn(setId, ports) {
    if (!samePeople(saved.clash?.ports, ports)) saved.clash = { ports, ids: [] };
    if (!saved.clash.ids.includes(setId)) saved.clash.ids.push(setId);
  }

  /** Another Wii's games fit this set as well as the ones here: `name` is that Wii. */
  function contest(setId, name) {
    const sb = store.scoreboard();
    if (sb.setId === setId && saved.by === "fit" && saved.named === setId && sb.byApp && !finished(sb)) {
      if (sb.games.length) saved.doubt ??= `The games on ${name} fit this set too`;
      else if (live) {
        clashOn(setId, live);
        saved.run = runOf(live, `it fits the games on ${name} too`);
        turn++;
        unname(sb);
      }
    } else if (!sb.setId && couldBe(setId)) clashOn(setId, nameless().ports);
    else return;
    save();
    publish();
  }

  /** The games here with no name yet, as a run: every set they could be, on any Wii. */
  const runOf = (ports, why, games = []) => ({ options: idsOf(nameSet(ports, every(), about(ports, games))), why, hold: false, early: notUp() || coming(ports), overAt: null, stayed: stayed(ports) });
  const idsOf = (guess) => guess.options.map((s) => s.setId);

  /** A guess, less certain when another Wii has the set or games that fit it too. `clash`: the set the two are after. */
  function contested(guess, ports, games = []) {
    if (guess.set && !guess.sure) {
      const { setId } = guess.set;
      const rival = others().find((s) => s.handsOff.couldBe(setId));
      const before = samePeople(saved.clash?.ports, ports) && saved.clash.ids.includes(setId);
      if (rival || before) return { ...guess, verdict: "unsure", set: null, flip: null, clash: setId, why: `it fits the games on ${rival?.name ?? "another Wii"} too` };
    }
    if (!guess.options.length) {
      const all = nameSet(ports, every(), about(ports, games));
      const { taken } = elsewhere();
      const there = all.options.map((o) => taken.get(o.setId)).find(Boolean);
      if (there) return { ...guess, why: `the set that fits is on ${there.name}`, clash: all.set?.setId ?? null };
    }
    return guess;
  }

  /** Why it can't be turned on, or null. */
  function blocked() {
    if (!startgg?.enabled) return "Connect start.gg first: Settings, Accounts and folders";
    const info = event.eventInfo();
    if (!info) return "Load tonight's event first";
    return info.singles || info.doubles ? null : "It only runs singles and doubles, and this event is neither";
  }
  /** Why it leaves the scoreboard alone for now, or null. */
  function stoodDown() {
    if (store.isFriendlies()) return "This is a friendlies setup";
    if (store.isCrew()) return "Standing down for the crew battle";
    // A game it's leaving alone (taking) turned the scoreboard to doubles by itself.
    if (offKind(store.scoreboard()) && taking !== "other") return "Standing down while the scoreboard is on doubles";
    const info = event.eventInfo();
    return info && !info.singles && !info.doubles ? blocked() : null;
  }
  /** …or can't name anything, or null. */
  const down = () => stoodDown() ?? blocked();
  // With start.gg out there's nothing to name from, but whose games are whose still has to be kept apart.
  const engaged = () => saved.on && !stoodDown();

  /** The two sides in play with what each is on, or null when it isn't a game the event can have. */
  function portsOf(sorted) {
    if (event.eventInfo() && sorted.length !== (doubles() ? 4 : 2)) return null;
    return sidesOf(sorted.map((r) => {
      const skin = r.characterColor ?? 0;
      return { port: r.playerIndex, name: resolveCharacter(r.characterId, skin)?.display ?? null, skin, teamId: r.teamId, ...tagOf(r) };
    }));
  }

  /**
   * Which set a game is. When the two who just finished one have another in the
   * bracket (a grand final reset), it's that one, whoever else it fits. After a
   * long enough break (`rested`) they could be another two on the same
   * characters, so they're judged like anybody.
   * @param {Array} [games] — the same people's before it (the store's)
   */
  function judge(ports, games = []) {
    const open = sets();
    const { last, friendly } = saved;
    if (friendly && !rested && samePair(ports, friendly.ports)) return { verdict: "friendly", set: null, flip: null, options: [], why: "the operator said they're friendlies" };
    if (last && (samePair(ports, last.ports) || stayed(ports))) {
      const pair = ports.map((p) => last.byPort[p.port]);
      const again = open.find((s) => pair.every((id) => id != null && s.entrantIds.includes(id)));
      if (again && (!rested || nameSet(ports, open, about(ports)).options.every((o) => o.setId === again.setId))) {
        const flip = again.entrantIds[0] !== pair[0];
        return { verdict: "named", set: again, flip, options: [{ ...again, flip, fits: true, p: 1 }], why: "the same two meet again", sure: true };
      }
    }
    return clues(ports, games, stayed(ports));
  }

  /** Whether these are the two who just finished a set, by everything there is to see. */
  const stayed = (ports) => !!saved.last && !rested && stillThere(saved.last.ports, ports);

  /**
   * Which set it is by the clues. Never for two who stayed on after their set:
   * they've no other together (judge() has looked), so it's friendlies, however
   * well one of them fits the set they're in next. Only a person can say.
   */
  function clues(ports, games, same) {
    const guess = contested(nameSet(ports, sets(), about(ports, games)), ports, games);
    return guess.set && same ? { ...guess, verdict: "unsure", set: null, flip: null, clash: null, why: "these look like the two who just finished their set" } : guess;
  }

  /**
   * Whether two on other ports or characters are still the two in the set on
   * the scoreboard, and where they sit now: { lower, sure }, the entrant on the
   * lower port, or null when the clues say it's somebody else, or nothing.
   */
  function stillThem(sb, ports, games = []) {
    const top = nameSet(ports, sets(), { ...about(ports, games), station: null }).options[0];
    return top?.setId === sb.setId && top.way >= NAME ? seatsNow(sb, ports, games) : null;
  }

  /** Who is on the lower port now, of the two in the set on the scoreboard: { lower, sure }. */
  function seatsNow(sb, ports, games = []) {
    const set = every({ done: true }).find((s) => s.setId === sb.setId);
    if (!set) return { lower: null, sure: false };
    const bySide = (g) => { const p = portsOfGame(g); return p && !!p[0].chars === !!ports[0].chars ? set.entrantIds.map((e) => p.find((x) => sb.sides[x.side].entrantId === e)) : null; };
    const p = crossedOver(about(ports, games).games, set, sb.games.map(bySide).filter((x) => x?.every(Boolean)), about(ports).seen);
    return { lower: set.entrantIds[p > .5 ? 1 : 0], sure: Math.max(p, 1 - p) >= REPORT };
  }

  /** Whether these games would win every set they could be. With no idea which, the longest format decides. */
  function over(options, games) {
    const score = scoreOf(games);
    const { taken } = elsewhere();
    const labels = options.filter((id) => !taken.has(id)).map((id) => event.findSet(id)?.set).filter(Boolean).map(labelOf);
    return (labels.length ? labels : ["Bo5"]).every((l) => setIsWon(l, score));
  }

  // ── The scoreboard ────────────────────────────────────────────────────────

  /**
   * Put a name on the scoreboard if there's one to put: judged from the live
   * game while none has counted, else from every game so far.
   * @param {{ ended?: boolean }} [o] — the last game has just won it, so it's judged this once more:
   *   later, the sets that finish drop off the list, and what's left proves nothing
   */
  function nameBoard({ ended = false } = {}) {
    if (naming) { nameAgain = { ended: ended || !!nameAgain?.ended }; return naming; }
    naming = findName({ ended }).catch(oops("Naming the set")).finally(() => {
      naming = null;
      publish();
      const next = nameAgain;
      nameAgain = null;
      if (next && engaged() && !taking) nameBoard(next);
    });
    return naming;
  }

  async function findName({ ended }) {
    for (let i = 0; i < 3; i++) {
      const sb = store.scoreboard();
      if (!mine(sb)) return;
      const first = sb.games.length ? portsOfGame(sb.games[0]) : live;
      if (!first) return;
      let guess;
      if (sb.games.length) {
        if (!saved.run || saved.run.hold || (!ended && over(saved.run.options, sb.games))) return;
        guess = clues(first, sb.games, saved.run.stayed);
        // The ones that have finished since stay: one of them may be this very set (onBracket).
        Object.assign(saved.run, { why: guess.why, options: [...new Set([...idsOf(guess), ...saved.run.options.filter(doneThere)])] });
      } else {
        const { wrong } = saved.run ?? {};
        if (wrong && samePeople(wrong.ports, first)) return void unname(sb); // the operator said no: theirs to name now
        guess = judge(first);
        saved.run = runOf(first, guess.why);
        save();
      }
      if (guess.clash) {
        clashOn(guess.clash, first);
        save();
        for (const s of others()) s.handsOff.contest(guess.clash, ctx.setups.get(ctx.id).name);
      }
      if (guess.set?.setId === sb.setId) return; // still the same, named or not
      if (!guess.set) return void unname(sb);
      const r = await load(guess.set, guess.set.entrantIds[guess.flip ? 1 : 0], first, { byApp: true, by: guess.sure ? "word" : "fit", because: guess.why });
      if (r.ok) {
        say(true, `${r.names.join(" vs ")}, ${r.roundName}: ${guess.why}`);
        return;
      }
      if (!r.refused) return void log(`Couldn't load ${guess.set.setId}: ${r.error}`);
      if (r.stale) return;
      // start.gg has a result for it since the list was read: it isn't this one. Look again without it.
    }
  }

  /**
   * A set onto the scoreboard under the games already there.
   * @param {object} set — one of sets()
   * @param {string} lower — the entrant on the lower port
   * @param {Array} first — the ports that was said of (with `side` when they're a finished game's)
   */
  async function load(set, lower, first, { byApp, by = "hand", because = null }) {
    const at = turn;
    let stale = false;
    const side = first[0].side ?? portMap.sideOf(first[0].port) ?? 0;
    const left = side === 0 ? lower : set.entrantIds.find((e) => e !== lower);
    const r = await event.loadSet(set.setId, {
      left, byApp, games: "keep", keepPorts: true,
      arrange: (payload) => seat(payload, store.scoreboard().sides.map((x) => x.players.map((p) => p.character))),
      refuse(fresh) {
        stale = at !== turn || !mine(store.scoreboard());
        if (stale) return "the scoreboard has moved on";
        // While start.gg answered, another Wii may have taken it, or turned out to fit it too.
        const on = elsewhere().taken.get(set.setId);
        if (on) return `it's on ${on.name} now`;
        if (by === "fit" && saved.clash?.ids.includes(set.setId) && samePeople(saved.clash.ports, first)) { stale = true; return "it fits the games on another Wii too"; }
        if (fresh?.state === "done") return "start.gg already has its result";
        ours = true; // lands right after this
        return null;
      },
    }).finally(() => { ours = false; });
    if (!r.ok) return { ...r, stale };
    Object.assign(saved, { run: null, named: set.setId, by, because });
    save();
    deps.autoReport?.consider(); // the games before the name may have won it
    return r;
  }

  /**
   * A team's players in the order of the ports under them, going by their
   * characters: the games already played have a character and a port for each
   * place, and the names have to land on their own.
   * @param {object} payload — event.payload()
   * @param {Array<Array<{ name: string }|null>>|null} chars — each side's, by place
   */
  function seat(payload, chars) {
    payload.sides.forEach((side, i) => {
      if (side.players.length === 2 && crossed(chars?.[i] ?? [], side.players.map((p) => p.main))) side.players.reverse();
    });
  }
  const firstChars = (games) => games.find((g) => g.characters)?.characters ?? null;

  /** The scoreboard, changed by this file: a load by anyone else is the operator's (the set-loaded listener). */
  function put(payload, o) {
    ours = true;
    try { store.loadSet(payload, o); } finally { ours = false; }
  }

  /** The app's own name comes off a set no game has counted on. */
  function unname(sb) {
    if (!sb.setId) return;
    put(null, { keepPorts: true, quiet: true });
    saved.named = null;
  }

  /** The nameless games on the scoreboard, and which sets they could be. */
  function ensureRun(games) {
    const first = portsOfGame(games[0]);
    saved.run ??= first ? runOf(first, "", games) : { options: [], why: "", hold: false, early: notUp(), overAt: null };
  }

  /** The event has no set anybody could be playing yet: a TO starts the bracket after the first game does, and start.gg takes a minute over it. */
  const notUp = () => !event.groups().some((g) => Object.values(g.graph?.sets ?? {}).some((s) => !s.preview));
  /** Or the phase their set is in isn't up yet: top 8, on an event that has it apart. */
  const coming = (ports) => openSets(event.groups(), { knownOf, pairOf, preview: true }).some((s) => fit(ports, s));

  /** Empty the scoreboard. `quiet`: what it says isn't to be learned from or kept. */
  function clear({ quiet = false } = {}) {
    turn++;
    Object.assign(saved, { run: null, named: null, by: null, because: null, clash: null, asking: null, elsewhere: null, doubt: null });
    catching = null;
    finishedAt = null;
    sawPopup = false;
    failed = null;
    put(null, { quiet });
    save();
  }

  /** The scoreboard's games into Waiting for a name, and the scoreboard empty. */
  function park(sb, { ready = false, won = false, quiet = false, error = null } = {}) {
    const options = saved.run?.options ?? [];
    const entry = wait({
      setId: sb.setId, left: sb.sides[0].entrantId, names: sb.setId ? tagsOf(sb) : null, games: sb.games,
      options, ready, ...(sb.setId && { by: saved.by }), ...(won && { won }), error: error ?? saved.doubt,
    });
    // Won, whichever set it was. Named later, it says who these two are, should they meet again.
    const ports = lastPorts(sb.games);
    if (!sb.setId && ports && over(options, sb.games)) saved.last = { setId: null, entry: entry.id, ports, byPort: {} };
    clear({ quiet });
    return entry;
  }

  function wait(entry) {
    const id = `${Date.now().toString(36)}-${++seq}`;
    const added = { id, at: now(), event: store.tournament().eventSlug, tries: 0, nextAt: 0, ...entry };
    saved.waiting.unshift(added);
    const dropped = saved.waiting.splice(KEEP_WAITING);
    if (dropped.length) log(`Waiting for a name is full: dropped ${dropped.length} of the oldest`);
    save();
    return added;
  }

  /** The set on the scoreboard is over: who was on which port, should the bracket have the two meet again. */
  function setLast(sb) {
    const ports = lastPorts(sb.games) ?? live?.map((p) => ({ ...p, side: portMap.sideOf(p.port) })) ?? null;
    if (!ports || !sb.setId || offKind(sb)) return;
    saved.last = { setId: sb.setId, ports, byPort: Object.fromEntries(ports.map((p) => [p.port, sb.sides[p.side]?.entrantId ?? null])) };
    save();
  }

  // ── Around each game ──────────────────────────────────────────────────────

  /** A game is starting: the last set makes way for it, before the ports are matched. */
  function beforeGame(sorted) {
    turn++;
    warm = false;
    if (catching) catchUp(true);
    const unended = state.currentGameState && (!taking || taking === "aside") && liveAt != null && now() - liveAt >= REAL_GAME_MS ? live : null;
    live = portsOf(sorted);
    liveAt = deps.source?.startMs?.() ?? now(); // the app may have been started in the middle of it
    makeWay();
    if (!live || (taking && taking !== "aside") || !engaged()) return;
    const sb = store.scoreboard();
    const aside = taking ? saved.asking : null;
    const { games } = aside ?? sb;
    const why = samePeople(unended, live) ? "A game on this Wii never finished"
      : cutOff() ? "Nothing was connected to this Wii for a while just before a game, so one may be missing"
      : !games.length && justBefore(aside ? {} : sb) ? BEFORE
        : (aside || !games.length) && missedBefore() ? "The game before these wasn't counted"
          : games.length && saved.endedAt != null && liveAt - saved.endedAt > MISSED_MS && samePeople(lastPorts(games), live) ? "A long break between two games, so one may be missing" : null;
    if (why && aside) aside.doubt ??= why; // goes with those games, whoever's they turn out to be
    if (!why || aside || saved.doubt || finished(sb)) return void save();
    saved.doubt = why;
    log(`${why}: the set won't be reported by itself`);
    save();
  }

  /** Whether the live game's two finished one just before Start tournament was pressed: it may have been their game 1. Not asked of a set loaded by hand. */
  const justBefore = (sb = store.scoreboard()) => begun() && !!saved.before && (!sb.setId || sb.byApp) && liveAt - saved.before.at <= GAP_MS && samePeople(saved.before.ports, live);

  /** Whether this Wii was calling out for a client, since its last game and just before this one, for long enough to have played one. */
  function cutOff() {
    const c = deps.calling();
    return !!c && now() - c.seenAt <= GAP_MS && c.seenAt - Math.max(c.since, saved.endedAt ?? 0) >= REAL_GAME_MS;
  }

  // Reading a replay takes up to half a second, which nothing else can wait for: the worker does it.
  // Tests have none, and read as they go.
  const reader = () => ctx.statsParts?.readGame ?? null;

  /** What a finished file says, once the worker has read it. */
  function factsOf(file) {
    if (!facts.has(file)) {
      facts.set(file, reader()(file).then((f) => {
        const got = f.transient ? gameFacts(file) : f; // the worker died, or hung: it's read here after all
        facts.set(file, got);
        return got;
      }));
    }
    return facts.get(file);
  }
  /** …as readGame() has it: at once, from the worker's answer if that's in. */
  const gameOf = (file) => { const f = facts.get(file); return f?.ok !== undefined ? readGame(file, f) : readGame(file); };

  /**
   * This Wii's games are followed from now on (the app started, or it's a
   * friendlies setup no more): what missedBefore() would ask of the ones just
   * before is read now, not as the next game starts.
   */
  async function readAhead() {
    const folder = deps.source?.folder();
    if (!reader() || !folder) return;
    unread = null;
    let from = now();
    for (const { file: f, mtimeMs } of recentFiles(folder)) {
      if (f === deps.source.file?.()) continue;
      if (heard.has(f) || from - mtimeMs > GAP_MS || inASet(f)) return;
      if (!isFinished(f)) { unread = f; return; }
      const g = await factsOf(f);
      if (g.ok && !g.handwarmer) return;
      if (g.ok) from = g.info.startMs;
    }
  }
  const lookAhead = () => { readAhead().catch(oops("Reading the last games")); };

  /**
   * Whether the same people played a game just before the live one that nobody
   * here was told of: the app was off, or this Wii's games weren't being followed.
   */
  function missedBefore() {
    const folder = deps.source?.folder();
    if (!folder) return false;
    const mine = deps.source.file?.();
    let from = liveAt;
    for (const { file: f, mtimeMs } of recentFiles(folder)) {
      if (f === mine) continue;
      if (heard.has(f) || from - mtimeMs > GAP_MS || inASet(f)) return false;
      if (!isFinished(f)) return true; // stopped partway: whose it was can't be told
      const g = gameOf(f);
      if (!g.ok) continue;
      if (!samePeople(g.ports, live) && !sameTwo(g.ports, live)) return false;
      if (!g.handwarmer) return true;
      from = g.startMs;
    }
    return false;
  }
  /** …on whichever ports: they may have changed since. */
  const sameTwo = (a, b) => [a, b].map((x) => x?.map((p) => p.name).sort().join()).every((x, _, [first]) => x && x === first);
  const inASet = (f) => [store.scoreboard(), saved.asking, saved.friendly, ...saved.waiting, ...(deps.replays?.sets.list() ?? [])]
    .some((x) => x?.games?.some((g) => g.replay?.file && path.resolve(g.replay.file) === path.resolve(f)));

  /** The last set, or the last pair's games, off the scoreboard for the live game; or the live game kept off it. */
  function makeWay() {
    leftAlone();
    taking = null;
    moved = null;
    rested = saved.endedAt != null && liveAt - saved.endedAt > GAP_MS;
    if (!engaged()) return;
    if (!live) {
      const sb = store.scoreboard();
      if (finished(sb)) clear();
      if (event.eventInfo() && (sb.setId ? saved.named === sb.setId || finished(sb) : !typed(sb))) taking = "other";
      return;
    }

    if (saved.asking) {
      const { games } = saved.asking;
      if (games.length && (rested || !samePeople(lastPorts(games), live))) moveOn();
      else if (!games.length && samePeople(lastPorts(store.scoreboard().games), live)) saved.asking = null; // they're back
      else { taking = "aside"; return; }
    }

    misnamed();
    const sb = store.scoreboard();
    if (sb.setId) {
      if (saved.named === sb.setId && doneThere(sb.setId) && !samePeople(lastPorts(sb.games), live)) saved.elsewhere = sb.setId;
      if (finished(sb)) clear();
      else if (deps.autoReport?.willReport(sb)) {
        // Won, and its report hasn't gone (start.gg out, or still counting down): it goes from the waiting list.
        setLast(sb);
        park(sb, { ready: true });
      } else if (saved.named !== sb.setId || !sb.games.length) return;
      else {
        const ports = lastPorts(sb.games);
        if (!ports) return;
        const same = samePeople(ports, live);
        if (setIsWon(sb.bestOfLabel, scoreOf(sb.games)) && !(same && goesOn(sb))) {
          // Over, and waiting for Report: whoever this is, it's another set.
          setLast(sb);
          park(sb, { won: true, quiet: true, error: saved.doubt ?? "Won, but not reported by itself: tap the set if it's right" });
        } else {
          if (same) return;
          const now = stillThem(sb, live);
          if (now?.sure) {
            moved = { port: live[0].port, side: sb.sides.findIndex((s) => s.entrantId === now.lower) };
            log(`Still ${tagsOf(sb).join(" vs ")}, by the clues, on other ports or characters`);
            return;
          }
          saved.asking = { games: [], options: idsOf(nameSet(live, sets(), about(live))) };
          taking = "aside";
          log(`Is this still ${tagsOf(sb).join(" vs ")}? Not scoring onto it until that's answered`);
          save();
          return;
        }
      }
    } else if (typed(sb)) return;
    else if (sb.games.length) {
      if (begun() && !rested && samePeople(lastPorts(sb.games), live) && !over(saved.run?.options ?? [], sb.games)) return;
      if (begun() || saved.run) park(sb);
      else dropEarly(sb);
    }

    if (!begun()) taking = "before";
    else if (judge(live).verdict === "friendly") taking = "friendly";
    if (taking !== "friendly") saved.friendly = null;
    save();
  }

  /** Whether a set that counts as won can have another game: a Flex at 2–0, or a final somebody may be playing as a Bo5. */
  const goesOn = (sb) => maybeLonger(sb) || (sb.bestOfLabel === "Flex" && Math.max(...scoreOf(sb.games)) === 2);

  /** Games scored with no name before the tournament, while hands-off was off: off the scoreboard. */
  function dropEarly(sb) {
    saved.before = { ports: lastPorts(sb.games), at: saved.endedAt ?? 0 };
    clear({ quiet: true });
  }

  /** The operator pressed Start tournament, or took it back. */
  function onBegun() {
    const sb = store.scoreboard();
    if (saved.on && begun()) {
      if (!sb.setId && !typed(sb) && !sb.crew && sb.games.length && !saved.run) {
        dropEarly(sb);
      }
      if (taking === "before") taking = null;
      if (engaged() && !taking && there() && mine(store.scoreboard())) {
        // The game being played counts, and is named like any other.
        if (state.currentGameState && justBefore()) {
          saved.doubt = BEFORE;
          log(`${BEFORE}: the set won't be reported by itself`);
        }
        nameBoard();
      }
    } else if (saved.on && mine(sb)) {
      turn++;
      unname(sb); // a name no game has counted on
      if (state.currentGameState && live) taking = "before";
    }
    save();
    publish();
  }

  /** A game that wasn't the event's is over (or never ended): the scoreboard it turned to doubles goes back. */
  function leftAlone() {
    const sb = store.scoreboard();
    if (taking === "other" && !sb.setId && !typed(sb) && offKind(sb)) store.setDoubles(false);
  }

  /** The game's ports are on their sides. */
  function gameStarted() {
    if (!live || store.isCrew() || !event.eventInfo()) {
      trial.none();
      return publish();
    }
    if (moved && portMap.sideOf(moved.port) === 1 - moved.side) deps.flipPorts();
    moved = null;
    const { games } = store.scoreboard();
    trial.started(live, judge(live, samePeople(lastPorts(games), live) ? games : []), saved.on, oldRule(live, sets()));
    if (engaged() && !taking) nameBoard();
    return publish();
  }

  /** Before a game is recorded: whether it's kept here instead. `played` is the store's game. */
  function takeGame(played) {
    if (!taking || !engaged()) return false;
    if (taking === "other") {
      log(`Not a ${doubles() ? "doubles" : "singles"} game: not scored`);
      return true;
    }
    if (taking === "before") {
      saved.before = { ports: live, at: now() };
      save();
      log("The tournament hasn't started: not scored");
      return true;
    }
    const into = taking === "friendly" ? saved.friendly : saved.asking;
    if (!into) return false;
    into.games.push(played);
    save();
    log(taking === "friendly" ? "A friendly: not scored" : "Kept apart until it's known whose it is");
    return true;
  }

  /** The game is over, and recorded if it counted. */
  function gameOver(result) {
    trial.ended(result);
    if (result?.replay?.file) heard.add(result.replay.file);
    saved.endedAt = now();
    warm = !!result?.isHandwarmer;
    if (engaged() && !result?.isHandwarmer) {
      const sb = store.scoreboard();
      if (saved.asking) {
        const { games, options } = saved.asking;
        const first = games.length ? portsOfGame(games[0]) : null;
        const now = first && stillThem(sb, first, games);
        const is = first && nameSet(first, sets(), about(first, games)).set?.setId;
        // Sure which set it is, that one's format says when it's over: a Bo5 they could be in but aren't would never let a 2–0 end.
        if (now?.sure) {
          log(`Still ${tagsOf(sb).join(" vs ")}, by the clues: the games kept apart are theirs`);
          carryOn(now);
        } else if (games.length && over(is && is !== sb.setId ? [is] : options.filter((id) => id !== sb.setId), games)) moveOn();
      } else if (!taking && !sb.setId && sb.games.length && mine(sb)) {
        ensureRun(sb.games);
        const ended = over(saved.run.options, sb.games);
        if (ended) saved.run.overAt ??= now();
        nameBoard({ ended });
      }
    }
    leftAlone();
    save();
    publish();
  }

  /**
   * It wasn't the same set any more: what was on the scoreboard waits,
   * unreported, and the games kept apart since take its place.
   */
  function moveOn() {
    const { games, options, doubt = null } = saved.asking;
    const sb = store.scoreboard();
    // Quiet: whose games those were is what was in question.
    park(sb, { quiet: true, error: "Two others started playing before it was won" });
    put(null, { games, keepPorts: true, quiet: true });
    const could = options.filter((id) => id !== sb.setId);
    const ended = over(could, games);
    Object.assign(saved, { run: { options: could, why: "", hold: false, overAt: ended ? now() : null }, clash: null, doubt });
    save();
    if (games.length) nameBoard({ ended });
  }

  /**
   * The games kept apart are the set's on the scoreboard after all: they go on
   * it, each side's to the player who was there, and so does the live game.
   * @param {{ lower: string|null, sure: boolean }} now — seatsNow() of those games, or of the live one before any has ended
   */
  function carryOn({ lower, sure }) {
    const sb = store.scoreboard();
    const { games, doubt } = saved.asking;
    if (doubt) saved.doubt ??= doubt;
    const was = lastPorts(sb.games);
    const is = games.length ? portsOfGame(games[0]) : live?.map((p) => ({ ...p, side: portMap.sideOf(p.port) }));
    const belongs = sb.sides.findIndex((s) => s.entrantId === lower);
    const crossed = !!is && belongs >= 0 && is[0].side === 1 - belongs;
    // Not sure, and it matters: they've changed ports, or it looks as if they have.
    if (is && !sure && (crossed || !sameSeats(was, is))) saved.doubt = "The players changed ports";
    saved.asking = null;
    taking = null;
    if (crossed) deps.flipPorts();
    save();
    const at = sb.games.length;
    store.addGames(games);
    if (crossed) store.flipGames(games.map((_, i) => at + i));
    deps.autoReport?.consider();
  }

  // ── Its set, reported ─────────────────────────────────────────────────────

  /**
   * Won as a Bo3, in a winners or losers final in doubles, with no best-of
   * picked by hand: about half of those are played as a Bo5, whatever the rule
   * says (14 of 24 on this stream's nights), and the rest of its games would be lost.
   */
  const maybeLonger = (sb) => sb.isDoubles && sb.bestOfLabel === "Bo3" && !sb.overrides.bestOf && Math.max(...scoreOf(sb.games)) === 2 &&
    (event.eventInfo() ? event.findSet(sb.setId)?.set.lPlacement ?? Infinity : 0) <= 3;

  /**
   * A set's games that are waiting here, taken off the scoreboard before it was
   * won; and the ones with no name that could be its, by the two playing it
   * (`games`, the ones on the scoreboard) not long before.
   */
  const parked = (setId, games = []) => saved.waiting.filter((e) => e !== sending?.entry && (e.setId ? e.setId === setId
    : games.length && e.options.includes(setId) && now() - e.at < SAME_NIGHT_MS && sameTwo(lastPorts(e.games), portsOfGame(games[0])))).flatMap((e) => e.games);

  /** Games this set had when it was taken off a scoreboard, that aren't on it now: it was carried on on another Wii. */
  function keptMore(sb) {
    const was = deps.replays?.sets.get(sb.setId);
    const kept = was?.games && !was.reported ? was.games : [];
    const waiting = [{ parked }, ...others().map((s) => s.handsOff)].flatMap((h) => h.parked?.(sb.setId, sb.games) ?? []);
    const here = new Set(sb.games.map((g) => g.replay?.file));
    return [...kept, ...waiting].some((g) => g.replay?.file && !here.has(g.replay.file));
  }

  /**
   * Named by the clues alone, and with every game in, less likely than REPORT to
   * be this set with these two on these ports.
   */
  function unproven(sb) {
    if (!sb.byApp || saved.named !== sb.setId || saved.by !== "fit") return false;
    const first = sb.games.length ? portsOfGame(sb.games[0]) : null;
    if (!first || doneThere(sb.setId)) return false;
    const { taken } = elsewhere();
    const o = nameSet(first, every().filter((s) => !taken.has(s.setId)), { ...about(first, sb.games), station: null }).options.find((s) => s.setId === sb.setId);
    return !o || o.way < REPORT || o.entrantIds[o.flip ? 1 : 0] !== sb.sides[first[0].side].entrantId;
  }

  /** Why the set on the scoreboard isn't to be reported by itself, or null. */
  function holds(sb) {
    if (saved.asking) return "is it still the same set?";
    if (catching) return "a game played while the app was off is still being read";
    if (saved.doubt) return `${saved.doubt}: check the score, then press Report`;
    if (keptMore(sb)) return "it was on a scoreboard before with games that aren't on this one: add them with +, then press Report";
    if (sb.games.some((g) => !g.replay)) return "a game was scored by hand, so press Report";
    if (unproven(sb)) return "the app isn't sure enough it's this set: press Report if it is, or Wrong set";
    if (maybeLonger(sb)) return "doubles finals are often Bo5, so press Report if it was a Bo3";
    return null;
  }

  const again = (tries) => (tries < SLOW_AFTER ? RETRY_MS : SLOW_MS);

  /** Whether start.gg had this set's result before the first of these games was over: they're somebody else's. */
  function tooLate(setId, games) {
    const at = event.findSet(setId)?.set.completedAt, end = endOf(games.slice(0, 1));
    return doneThere(setId) && at != null && end != null && at * 1000 < end - DONE_BEFORE_MS;
  }

  /**
   * The app named the set on the scoreboard from a list that was behind (start.gg out), and it was over
   * by then: the name comes off, and the games are named again. Returns whether it did.
   */
  function misnamed() {
    const sb = store.scoreboard();
    if (!sb.setId || saved.named !== sb.setId || saved.by === "hand" || finished(sb) || !tooLate(sb.setId, sb.games)) return false;
    log(`${tagsOf(sb).join(" vs ")} was over before these games: they're another set's`);
    const { doubt } = saved;
    turn++;
    put(null, { games: sb.games, keepPorts: true, quiet: true });
    Object.assign(saved, { run: null, named: null, by: null, because: null, clash: null, asking: null, doubt });
    ensureRun(sb.games);
    if (over(saved.run.options, sb.games)) saved.run.overAt = now();
    save();
    return true;
  }

  /** start.gg already had a result when it came to report: kept, and this set is over. */
  function onElsewhere(setId) {
    const sb = store.scoreboard();
    if (sb.setId !== String(setId)) return;
    if (misnamed()) {
      nameBoard({ ended: true });
      return publish();
    }
    saved.elsewhere = sb.setId;
    finishedAt = now();
    setLast(sb);
    publish();
  }

  function onFailed(setId, error) {
    const tries = failed?.setId === String(setId) ? failed.tries + 1 : 1;
    failed = { setId: String(setId), tries, nextAt: now() + again(tries), error };
    publish();
  }

  /** A set was reported (setups/create-setup.js, after its mains were learned): what Wrong set would put back. */
  function onReported(sb) {
    // The next game may have put it on the waiting list while the report was on its way.
    saved.waiting = saved.waiting.filter((e) => e.setId !== sb.setId || e === sending?.entry);
    if (!saved.on && !sb.byApp) return;
    const was = [sent, saved.mainsWas].find((m) => m?.setId === sb.setId)?.players ?? [];
    saved.undo[sb.setId] = {
      at: now(), games: sb.games, names: tagsOf(sb),
      mains: was.map((p) => ({ ...p, now: playerDb.mainsOf(playerDb.find(p)) })),
    };
    for (const id of Object.keys(saved.undo).sort((a, b) => saved.undo[b].at - saved.undo[a].at).slice(KEEP_UNDO)) delete saved.undo[id];
    save();
    publish();
  }

  /** A set's players' characters, before it teaches them anything. */
  function rememberMains(sb) {
    return sb.setId
      ? { setId: sb.setId, players: sb.sides.flatMap((s) => s.players).map((p) => ({ playerId: p.playerId, tag: p.tag, was: playerDb.mainsOf(playerDb.find(p)) })) }
      : null;
  }

  /** A waiting set's new id: start.gg renumbers a bracket that's reset. Only the one open set with those two. */
  function renumbered({ left, names }) {
    const same = every().filter((s) => s.entrantIds.includes(String(left)) && s.players.every((p) => names?.includes(p.tag)));
    return same.length === 1 ? same[0].setId : null;
  }

  /** A set that isn't on the scoreboard, as a scoreboard: what reporting and keeping one read. */
  function offBoard(entry) {
    const payload = event.payload(entry.setId, entry.left);
    if (!payload) return null;
    seat(payload, firstChars(entry.games));
    const own = new ScoreboardStore();
    own.setSetRules(store.setRules());
    own.setTournament(store.tournament());
    own.loadSet(payload, { games: entry.games, byApp: true });
    return own;
  }

  /** …with the clock and a tap kept off each other: two at once could report a set twice. */
  async function send(entry) {
    while (sending) await sending.done;
    if (!saved.waiting.includes(entry)) return no("That one isn't waiting any more");
    const done = sendNow(entry);
    sending = { entry, done: done.catch(() => {}) };
    try { return await done; } finally { sending = null; }
  }

  /** Report a named one that's waiting, or only keep its games when start.gg has its result. */
  async function sendNow(entry) {
    const failedWith = (error) => {
      Object.assign(entry, { tries: entry.tries + 1, nextAt: now() + again(entry.tries + 1), error });
      save();
      return { ok: false, error };
    };
    if (entry.event !== store.tournament().eventSlug) return failedWith("Load its event first");
    if (!event.findSet(entry.setId)) entry.setId = renumbered(entry) ?? entry.setId;
    const own = offBoard(entry);
    if (!own) return failedWith("That set isn't in the loaded event any more");
    const names = tagsOf(own.scoreboard()).join(" vs ");
    const res = await startgg.getSetResult(entry.setId);
    if (!res.ok) return failedWith(res.error);
    let text;
    if (res.state === COMPLETED && ["fit", "word"].includes(entry.by) && tooLate(entry.setId, entry.games)) {
      const first = portsOfGame(entry.games[0]);
      const options = first ? idsOf(nameSet(first, sets(), about(first, entry.games))).filter((x) => x !== entry.setId) : [];
      Object.assign(entry, { setId: null, left: null, names: null, ready: false, options, error: `${names} was over before these games` });
      save();
      return { ok: false, error: entry.error };
    }
    if (res.state === COMPLETED) {
      deps.replays.keep(own.scoreboard());
      text = `${names}: start.gg already had a result, so only the games were kept`;
    } else {
      sent = rememberMains(own.scoreboard());
      const r = await deps.report(own);
      if (!r.ok) return failedWith(r.error);
      text = `Reported: ${r.winnerName} ${own.scoreboard().sides.map((s) => s.score).sort((a, b) => b - a).join("–")}`;
    }
    saved.waiting = saved.waiting.filter((e) => e !== entry);
    save();
    say(true, text);
    return { ok: true, text };
  }

  // ── The clock ─────────────────────────────────────────────────────────────

  function tick() {
    if (warm && now() - saved.endedAt > GAP_MS) {
      warm = false; // nobody came back to play it
      publish();
    }
    if (catching && !catching.reading && isFinished(catching.file)) {
      catchUp();
      publish();
    }
    if (unread && isFinished(unread)) lookAhead();
    if (engaged() && !started && event.eventInfo()) {
      // Won, and the app went off before its report did.
      started = true;
      const sb = store.scoreboard();
      if (sb.byApp && sb.games.length && !finished(sb) && !catching) deps.autoReport?.retry();
    }
    if (engaged() && !state.currentGameState) {
      const sb = store.scoreboard();
      if (finished(sb)) {
        finishedAt ??= now();
        const shot = store.statsShot();
        if (shot.shown || shot.pendingAt) sawPopup = true;
        else if (sawPopup || now() - finishedAt >= CLEAR_MS) {
          log("Set over: scoreboard cleared");
          clear();
          publish();
        }
      } else if (saved.run?.overAt && !sb.setId && sb.games.length && now() - saved.run.overAt >= CLEAR_MS) {
        park(sb);
        publish();
      } else if (failed && failed.setId === sb.setId && now() >= failed.nextAt) {
        failed.nextAt = now() + again(failed.tries);
        deps.autoReport?.retry();
      }
    }
    const due = !sending && startgg?.enabled && saved.waiting.find((e) => e.ready && !deps.autoReport?.sending(e.setId) && now() >= e.nextAt && e.event === store.tournament().eventSlug);
    if (!due) return;
    send(due).catch(oops("Reporting a waiting set")).finally(publish);
  }

  // ── The operator ──────────────────────────────────────────────────────────

  const no = (error, more = {}) => ({ ok: false, error, ...more });

  function setOn(on) {
    if (on === saved.on) return { ok: true };
    const why = on ? blocked() : null;
    if (why) return no(why);
    if (!on && saved.asking?.games.length) {
      wait({ setId: null, left: null, names: null, games: saved.asking.games, options: saved.asking.options, ready: false, error: null });
    }
    Object.assign(saved, { on, asking: null, friendly: null });
    taking = null;
    if (on && !begun() && state.currentGameState && live && mine(store.scoreboard())) taking = "before";
    save();
    log(on ? "On" : "Off");
    if (on && !taking && there() && !down()) nameBoard();
    publish();
    return { ok: true };
  }

  /**
   * The operator says which set the games are: the ones on the scoreboard, or
   * a waiting one's (`id`). `left` is the entrant on their left side, asked for
   * when the characters don't say (`need: "left"`).
   */
  async function name({ id = null, setId, left = null } = {}) {
    const entry = id == null ? null : saved.waiting.find((e) => e.id === id);
    if (id != null && !entry) return no("That one isn't waiting any more");
    if (entry && sending?.entry === entry) return no("It's being reported right now");
    const sb = store.scoreboard();
    if (!entry && (sb.setId || typed(sb) || sb.crew)) return no("The scoreboard already has a set");
    const games = entry ? entry.games : sb.games;
    const first = (games.length ? portsOfGame(games[0]) : live?.map((p) => ({ ...p, side: portMap.sideOf(p.port) }))) ?? null;
    if (!first) return no("There's no game to name");
    if (entry && entry.event !== store.tournament().eventSlug) return no("Load its event first");
    const set = every({ done: true }).find((s) => s.setId === String(setId));
    if (!set && notUp()) return no("The bracket hasn't started on start.gg yet");
    if (!set) return no("That set isn't in the loaded event, or is waiting on a player");

    const { taken } = elsewhere();
    if (set.state !== "done" && taken.has(set.setId)) return no(`That set is on ${taken.get(set.setId).name}`);

    const lowerIsLeft = first[0].side === 0;
    let lower = left == null ? lowerPortOf(first, set, about(first, games)) : set.entrantIds.find((e) => (e === String(left)) === lowerIsLeft);
    if (left != null && !set.entrantIds.includes(String(left))) return no("That player isn't in this set");
    if (lower == null) {
      const p = first.find((x) => x.side === 0);
      return no("Who played who?", { need: "left", ask: { port: p.port, character: p.name, players: set.players.map((x, i) => ({ entrantId: set.entrantIds[i], tag: x.tag })) } });
    }
    const leftId = lowerIsLeft ? lower : set.entrantIds.find((e) => e !== lower);

    // Another Wii only guessed it was there: this is somebody's word.
    for (const s of others()) if (s.handsOff.couldBe(set.setId)) s.handsOff.contest(set.setId, ctx.setups.get(ctx.id).name);
    if (!entry && set.state !== "done") {
      const r = await load(set, lower, first, { byApp: false });
      publish();
      return r.ok ? { ok: true, text: `${r.names.join(" vs ")} is on the scoreboard` } : no(r.error);
    }
    const won = setIsWon(labelOf(event.findSet(set.setId).set), scoreOf(games));
    if (set.state === "done" || won) {
      const it = entry ?? park(sb); // it's over, so it leaves the scoreboard as a waiting one
      const names = [leftId, set.entrantIds.find((e) => e !== leftId)].map((e) => set.players[set.entrantIds.indexOf(e)].tag);
      Object.assign(it, { setId: set.setId, left: leftId, names, ready: true, error: null });
      if (saved.last?.entry === it.id) { // now it's known who they are, should the bracket have them meet again
        const right = set.entrantIds.find((e) => e !== leftId);
        Object.assign(saved.last, { setId: set.setId, byPort: Object.fromEntries(saved.last.ports.map((p) => [p.port, p.side === 0 ? leftId : right])) });
      }
      const r = await send(it);
      publish();
      return r;
    }
    // Not won yet: it goes back on the scoreboard, to be finished there.
    if (!mine(sb) || sb.games.length || state.currentGameState) return no(`${scoreOf(games).join("–")} doesn't win this set. Clear the scoreboard first, then name it to finish it there`);
    const r = await event.loadSet(set.setId, { left: leftId, games, arrange: (payload) => seat(payload, firstChars(games)),
      refuse() {
        if (!mine(store.scoreboard())) return "the scoreboard has a set";
        ours = true;
        return null;
      } }).finally(() => { ours = false; });
    if (!r.ok) return no(r.error);
    saved.waiting = saved.waiting.filter((e) => e !== entry);
    Object.assign(saved, { named: set.setId, by: "hand" });
    save();
    publish();
    return { ok: true, text: `${r.names.join(" vs ")} is back on the scoreboard, to finish it there` };
  }

  /** Not a set: the scoreboard's nameless games, or a waiting one's (`id`), are dropped. */
  function friendlies({ id = null } = {}) {
    if (id != null) {
      const had = saved.waiting.length;
      saved.waiting = saved.waiting.filter((e) => e.id !== id);
      save();
      publish();
      return had === saved.waiting.length ? no("That one isn't waiting any more") : { ok: true };
    }
    const sb = store.scoreboard();
    if (!mine(sb) || (!sb.games.length && !live)) return no("There are no games to skip");
    const { games } = sb;
    const ports = lastPorts(games) ?? live;
    const playing = !!state.currentGameState;
    clear({ quiet: true });
    saved.friendly = { games, ports };
    taking = playing ? "friendly" : null;
    save();
    publish();
    return { ok: true };
  }

  /** …it was a set after all: the games skipped count, and it's named like any other. */
  function itsASet() {
    if (!saved.friendly) return no("Nothing is being skipped");
    const sb = store.scoreboard();
    if (!mine(sb) || sb.setId || sb.games.length) return no("The scoreboard already has a set");
    const { games } = saved.friendly;
    saved.friendly = null;
    taking = null;
    turn++;
    if (games.length) {
      put(null, { games, keepPorts: !!state.currentGameState, quiet: true });
      ensureRun(games);
    }
    save();
    nameBoard();
    publish();
    return { ok: true };
  }

  /** The answer to "is it still this set?". */
  function still(yes) {
    if (!saved.asking) return no("Nothing is being asked");
    if (yes) {
      const { games } = saved.asking;
      saved.by = "hand"; // somebody's word now, whatever they've changed to
      const ports = games.length ? portsOfGame(games[0]) : live;
      carryOn(ports ? seatsNow(store.scoreboard(), ports, games) : { lower: null, sure: false });
    } else {
      taking = null;
      if (saved.asking.games.length) moveOn();
      else {
        const { doubt = null } = saved.asking;
        park(store.scoreboard(), { quiet: true, error: "Two others started playing before it was won" });
        saved.doubt = doubt;
        if (state.currentGameState) nameBoard();
      }
    }
    publish();
    return { ok: true };
  }

  /** The app named the wrong set: its name comes off the games, or, once it's reported, the result is taken back everywhere it went. */
  async function wrongSet(setId) {
    const id = String(setId);
    const sb = store.scoreboard();
    if (sb.setId === id && saved.named === id && !finished(sb)) {
      const first = sb.games.length ? portsOfGame(sb.games[0]) : live;
      const could = first ? runOf(first, "", sb.games).options.filter((x) => x !== id) : [];
      turn++;
      put(null, { games: sb.games, keepPorts: true, quiet: true });
      Object.assign(saved, { named: null, run: { options: could, why: `it isn't ${tagsOf(sb).join(" vs ")}`, hold: true, overAt: null, wrong: first && { ports: first } }, asking: null });
      taking = null;
      save();
      publish();
      return { ok: true };
    }
    const u = saved.undo[id];
    if (!u) return no("The app has nothing to take back for that set");
    const found = event.findSet(id);
    if (!found) return no("Load its event first");
    for (const next of [found.set.next?.win, found.set.next?.lose]) {
      const s = next && event.findSet(next)?.set;
      if (s && s.state !== "pending") return no("A later set has already been played on that result, so a TO has to reset it on start.gg");
    }
    const rec = deps.replays.sets.get(id);
    if (rec?.upload?.state === "uploading") return no("Its replays are uploading right now. Try again in a minute");
    const r = await deps.reset(id);
    if (!r.ok) return no(r.error);

    let warning = null;
    if (rec?.upload) {
      const c = await deps.replays.uploads.cancel(id);
      if (!c.ok) warning = `Its upload to LuckyStats couldn't be cancelled (${c.error}): cancel it on Stream sets`;
    }
    if (!warning) deps.replays.sets.remove(id);
    for (const p of u.mains) {
      const player = playerDb.find(p);
      if (player && playerDb.mainsOf(player) === p.now) playerDb.putMains(player, p.was); // not if they've played since
    }
    const onBoard = store.scoreboard().setId === id;
    const first = portsOfGame(u.games[0]);
    wait({ setId: null, left: null, names: null, games: u.games, ready: false, error: `Was reported as ${u.names.join(" vs ")}`,
      options: first ? idsOf(nameSet(first, sets(), about(first, u.games))).filter((x) => x !== id) : [] });
    delete saved.undo[id];
    if (saved.last?.setId === id) saved.last = null;
    if (onBoard) clear({ quiet: true });
    save();
    say(!warning, warning ?? `${u.names.join(" vs ")} was taken back. Its games are in Waiting for a name`);
    publish();
    return { ok: true, warning };
  }

  // ── What the dock draws ───────────────────────────────────────────────────

  function say(ok, text) {
    said = { ok, text, at: now() };
    log(text);
  }

  /** Each side's character, or a team's two. */
  const shown = (chars) => (chars.length > 1 ? chars : chars[0] ?? null);
  const charsOf = (games) => firstChars(games)?.map(shown) ?? null;
  /** Sets as the dock's keys: only the ones the loaded event still has. */
  const rowsOf = (ids) => ids.flatMap((id) => {
    const f = event.findSet(id);
    if (!f) return [];
    const { entrants } = event.graph(f.groupId);
    return [{ setId: id, round: f.set.name, names: f.set.slots.map((x) => (entrants[x.entrantId]?.players ?? []).map((p) => p.tag).join(" / ")), done: f.set.state === "done" }];
  });
  /** …less the ones on another Wii. */
  const hereOf = (ids) => { const { taken } = elsewhere(); return rowsOf(ids.filter((id) => !taken.has(id))); };
  /** …for a waiting group, the ones that finished when it did first. */
  const likelyFirst = (e) => {
    const near = new Set(e.setId ? [] : finishedWith(e).map((m) => m.setId));
    const ids = [...new Set([e.setId, ...near, ...e.options])].filter(Boolean);
    return hereOf(ids);
  };

  function snapshot() {
    const why = saved.on ? down() : null;
    const sb = store.scoreboard();
    let is = "off";
    let question = null;
    if (saved.on) {
      if (why) is = "down";
      else if (saved.asking) {
        is = "asking";
        question = { kind: "still", names: tagsOf(sb), score: scoreOf(saved.asking.games) };
      } else if (taking === "friendly" || (saved.friendly && !sb.setId && !sb.games.length && !typed(sb))) is = "friendly";
      else if (finished(sb)) is = "done";
      else if (sb.setId || typed(sb)) is = sb.setId && saved.named === sb.setId ? "named" : "yours";
      else if (!begun()) is = "before";
      else if (naming && !sb.games.length) is = "naming"; // with games it's still asking, and somebody may be halfway through answering
      else if (sb.games.length || there()) {
        is = "unsure";
        question = { kind: "which", why: saved.run?.why ?? "", early: !!saved.run?.early, score: scoreOf(sb.games), over: !!saved.run?.overAt,
          chars: charsOf(sb.games) ?? sb.sides.map((s) => shown(s.players.map((p) => p.character))), options: hereOf(saved.run?.options ?? []) };
      } else is = "idle";
    }
    return {
      on: saved.on, blocked: blocked(), down: why, state: is, question,
      noUpload: !!deps.replays && !deps.replays.uploads.enabled,
      named: saved.on && !!sb.setId && saved.named === sb.setId && !finished(sb),
      because: is === "named" ? saved.because : null,
      hold: is === "named" && (saved.doubt || maybeLonger(sb) || (setIsWon(sb.bestOfLabel, scoreOf(sb.games)) && unproven(sb))) ? holds(sb) : null,
      skipped: is === "friendly" ? saved.friendly?.games.length ?? 0 : 0,
      retrying: failed && failed.setId === sb.setId && !finished(sb) ? { error: failed.error, tries: failed.tries } : null,
      waiting: saved.waiting.map((e) => ({ id: e.id, at: e.at, setId: e.setId, names: e.names, score: scoreOf(e.games), chars: charsOf(e.games),
        ready: e.ready, error: e.error, elsewhere: e.event !== store.tournament().eventSlug, options: likelyFirst(e) })),
      undo: Object.keys(saved.undo),
      said,
    };
  }

  function publish() {
    const s = guard("Telling the dock", snapshot)();
    const json = JSON.stringify(s);
    if (!s || json === sentJson) return;
    sentJson = json;
    io.emit("hands_off", s);
  }

  // ── The file ──────────────────────────────────────────────────────────────

  function read() {
    if (!file || !fs.existsSync(file)) return {};
    try {
      const { v, ...rest } = JSON.parse(fs.readFileSync(file, "utf8"));
      if (v !== FILE_VERSION || !Array.isArray(rest.waiting)) throw new Error("unknown format");
      return rest;
    } catch (err) {
      log(`${path.basename(file)} is unreadable (${err.message}): moved to .bad, starting off`);
      try { fs.renameSync(file, `${file}.bad`); } catch { /* left where it is */ }
      return {};
    }
  }

  function save() {
    if (!file) return;
    try {
      writeFileAtomic(file, JSON.stringify({ v: FILE_VERSION, ...saved }, null, 1));
    } catch (err) {
      log(`Couldn't save ${path.basename(file)}: ${err.message}`);
    }
  }

  // ── Listening ─────────────────────────────────────────────────────────────

  store.on("change", ({ keys }) => {
    if (keys.includes("statsShot") && finishedAt != null && store.statsShot().shown) sawPopup = true;
    if (!keys.includes("scoreboard") && !keys.includes("tournament")) return;
    const sb = store.scoreboard();
    if (sb.reported && saved.last?.setId !== sb.setId) {
      setLast(sb);
      finishedAt = now();
      sawPopup = false;
      failed = null;
    }
    publish();
  });

  store.on("set-closing", (sb) => {
    closing = null;
    if (!saved.on || ours || sb.crew || typed(sb) || finished(sb) || !sb.games.length) return;
    const nameless = { setId: null, left: null, names: null, games: sb.games, options: saved.run?.options ?? [], ready: false, error: saved.doubt };
    if (!sb.setId) closing = nameless;
    else if (failed?.setId === sb.setId) closing = { ...nameless, setId: sb.setId, left: sb.sides[0].entrantId, names: tagsOf(sb), ready: true, error: failed.error };
    else if (sb.byApp) closing = { ...nameless, error: `The app had named it ${tagsOf(sb).join(" vs ")}` };
  });

  store.on("set-loaded", () => {
    const sb = store.scoreboard();
    saved.mainsWas = rememberMains(sb);
    const kept = closing;
    closing = null;
    if (ours) return save();
    // By hand: that answers whatever was being asked. Games nobody has named
    // yet wait, unless the scoreboard was cleared, which throws them away.
    const { asking } = saved;
    if (sb.setId && kept) wait(kept);
    if (asking?.games.length) wait({ setId: null, left: null, names: null, games: asking.games, options: asking.options, ready: false, error: null });
    Object.assign(saved, { run: null, named: null, by: null, because: null, clash: null, asking: null, elsewhere: null, doubt: null, friendly: null });
    catching = null;
    finishedAt = null;
    failed = null;
    taking = null;
    turn++;
    return save();
  });

  /** The bracket moved: a set the run could have been may have its result now. */
  function onBracket() {
    const sb = store.scoreboard();
    const first = sb.games.length ? portsOfGame(sb.games[0]) : live;
    // Somebody else reported it, and nobody is playing it: it's over here too.
    if (engaged() && sb.setId && saved.named === sb.setId && !finished(sb) && !state.currentGameState && doneThere(sb.setId)) onElsewhere(sb.setId);
    if (engaged() && !taking && !naming && saved.run?.early && !(notUp() || (first && coming(first))) && !sb.setId && mine(sb)) {
      // It was only judged against a bracket that wasn't there: again, now that it is.
      if (first) Object.assign(saved.run, runOf(first, nameSet(first, sets(), about(first, sb.games)).why, sb.games));
      saved.run.early = false;
      save();
      if (!sb.games.length && there()) nameBoard();
    }
    if (engaged() && !taking && !naming && saved.run && !saved.run.hold && !sb.setId && sb.games.length && mine(sb)) {
      // One that ended on this very score may be this one, reported by a TO: what's left on the list proves nothing.
      const ours = scoreOf(sb.games).sort().join();
      for (const id of saved.run.options) {
        const s = event.findSet(id)?.set;
        if (s?.state !== "done") continue;
        const theirs = s.slots.map((x) => x.score);
        if (theirs.some((x) => x == null) || theirs.sort().join() === ours) saved.run.hold = true;
      }
      if (!saved.run.hold) nameBoard();
      save();
    } else if (engaged() && !taking && !naming && saved.run && !sb.setId && !sb.games.length && there() && mine(sb)) nameBoard(); // another Wii may have taken one of the two
    matchWaiting();
    publish();
  }

  /** start.gg renumbered the set on this scoreboard, and the scoreboard followed: so does what's kept about it. */
  function onRenumbered({ from, to }) {
    const [was, is] = [String(from), String(to)];
    if (store.scoreboard().setId !== is) return;
    for (const k of ["named", "elsewhere"]) if (saved[k] === was) saved[k] = is;
    for (const o of [saved.last, saved.mainsWas, failed]) if (o?.setId === was) o.setId = is;
    if (saved.calledOff?.startsWith(`${was}|`)) saved.calledOff = saved.calledOff.replace(was, is);
    save();
    // Won before it had a number, or during its countdown. One that was reported was reset by a TO: never sent again.
    if (engaged() && finishedAt == null && !saved.undo[was]) deps.autoReport?.retry();
    publish();
  }

  // ── What time says ────────────────────────────────────────────────────────

  /** A nameless group's sets that finished when it did, by the same score, with these characters: { setId, left }. */
  function finishedWith(entry) {
    const end = endOf(entry.games);
    const ports = portsOfGame(entry.games[0]);
    const score = scoreOf(entry.games);
    if (end == null || !ports || score[0] === score[1] || entry.event !== store.tournament().eventSlug) return [];
    return every({ done: true }).flatMap((s) => {
      const node = event.findSet(s.setId)?.set;
      const at = node?.completedAt == null ? null : node.completedAt * 1000 - end;
      if (s.state !== "done" || node.dq || at == null || at < -DONE_BEFORE_MS || at > DONE_AFTER_MS) return [];
      const left = node.slots.find((x) => x.score === score[0])?.entrantId;
      const right = node.slots.find((x) => x.score === score[1])?.entrantId;
      const f = left && right ? fit(ports, s, about(ports, entry.games)) : null;
      if (!f) return [];
      // The characters say who had which port: the score has to agree.
      const lower = ports[0].side === 0 ? left : right;
      if (f.flip !== null && s.entrantIds[f.flip ? 1 : 0] !== lower) return [];
      return [{ setId: s.setId, left }];
    });
  }

  const unnamed = () => saved.waiting.filter((e) => (!e.setId || e.won) && !e.ready);

  /**
   * A group nobody named (or a set that waited for Report), whose set somebody else has reported: its games are
   * kept with that set and uploaded, and nothing is sent to start.gg. Only when
   * there's one such set, no other group it could be, and no games kept for it.
   */
  function matchWaiting() {
    for (const e of unnamed()) {
      if (now() < endOf(e.games) + DONE_AFTER_MS + 30000) continue; // another could still turn up
      const found = finishedWith(e);
      if (found.length !== 1) continue;
      const [{ setId, left }] = found;
      const claimed = [{ store, handsOff: { finishedLike: (id) => finishedLike(id, e) } }, ...others()].some((s) => s.handsOff.finishedLike(setId));
      if (claimed || deps.replays?.sets.get(setId)) continue;
      const own = offBoard({ ...e, setId, left });
      if (!own) continue;
      deps.replays.keep(own.scoreboard());
      saved.waiting = saved.waiting.filter((x) => x !== e);
      save();
      say(true, `${tagsOf(own.scoreboard()).join(" vs ")} was reported on start.gg by somebody else: its games are kept with it`);
    }
  }

  /** Whether a group waiting here (but `but`) could be this finished set, or it's on the scoreboard. */
  function finishedLike(setId, but = null) {
    return store.scoreboard().setId === setId || unnamed().some((e) => e !== but && finishedWith(e).some((m) => m.setId === setId));
  }

  /**
   * Games played while the app was off go on the set they belong to: the same
   * two on the same ports, no long gap from one to the next, up to the one that
   * wins it. When that can't be told of one, it says so instead, and the set
   * isn't reported by itself. The replay worker reads them, and this runs again
   * as each is read.
   * @param {boolean} [last] — the next game is starting: what's still being written, or read, won't be waited for
   */
  function catchUp(last = false) {
    catching = null;
    const sb = store.scoreboard();
    const played = sb.games.map((g) => g.replay?.file).filter(Boolean);
    if (!saved.on || !played.length || sb.crew || offKind(sb) || finished(sb)) return;
    const kept = [saved.asking, saved.friendly, ...saved.waiting].flatMap((x) => x?.games ?? []).map((g) => g.replay?.file).filter(Boolean);
    const missed = filesAfter(played.at(-1), [...played, ...kept]);
    if (!missed.length) return;
    const { ports, seatOf } = seats(sb);
    let end = fs.statSync(played.at(-1)).mtimeMs;
    const add = [];
    const won = () => {
      const games = [...sb.games, ...add];
      return sb.setId ? setIsWon(sb.bestOfLabel, scoreOf(games)) : over(saved.run?.options ?? [], games);
    };
    const lost = (why) => {
      saved.doubt = "The app was off during a game";
      log(`${saved.doubt} (${why}): this set won't be reported by itself`);
    };
    for (const file of missed) {
      if (won()) break; // friendlies after it
      if (file === deps.source?.file?.()) break; // it's being followed: counted when it ends, like any other
      if (!isFinished(file)) {
        if (last) lost(`${path.basename(file)} was never finished`);
        else catching = { file };
        break;
      }
      if (add.length && !last) { catching = { file }; break; }
      if (!last && reader() && facts.get(file)?.ok === undefined) {
        const mine = catching = { file, reading: true };
        factsOf(file).then(() => {
          if (catching !== mine) return; // cleared, or the next game started
          catchUp();
          publish();
        }).catch(oops("Counting a missed game"));
        break;
      }
      const g = gameOf(file);
      if (g.ok && g.handwarmer) { end = g.endMs; continue; }
      const why = !g.ok ? g.error : !samePeople(ports, g.ports) ? "two others were playing" : g.startMs - end > GAP_MS ? "it came too long after the last one" : g.winnerPort == null ? "it had no winner" : null;
      if (why) { lost(`${path.basename(file)}: ${why}`); break; }
      add.push(g.game(seatOf));
      end = g.endMs;
      saved.endedAt = g.endMs;
    }
    if (add.length) {
      log(`${add.length} game${add.length === 1 ? "" : "s"} played while the app was off, put on the set: ${tagsOf(sb).filter(Boolean).join(" vs ") || "no name yet"}`);
      store.addGames(add);
      if (!sb.setId) {
        ensureRun(sb.games);
        if (won()) saved.run.overAt ??= now();
      }
    }
    save();
    if (add.length && !catching && event.eventInfo()) deps.autoReport?.consider();
  }

  /** The set's ports as last played, and where each one is: its side, and its place there. */
  function seats(sb) {
    const by = sb.games.findLast((g) => portsOfGame(g))?.replay.players ?? [];
    const at = new Map(by.flatMap((players, side) => players.map((p, slot) => [p.port, { side, slot }])));
    return { ports: lastPorts(sb.games) ?? [], seatOf: (port) => at.get(port) };
  }

  const hearBegun = guard("Starting the tournament", onBegun);

  return {
    beforeGame: guard("Making way for a game", beforeGame),
    gameStarted: guard("Naming the set", gameStarted),
    takeGame: guard("Keeping a game", takeGame),
    gameOver: guard("Ending the game", gameOver),
    parked,
    /**
     * @param {{ marked: (set: object) => boolean, autoReport: object, replays: object,
     *   report: (own: ScoreboardStore) => Promise<object>, reset: (setId: string) => Promise<object>,
     *   source?: { folder: () => string, file: () => string|null, startMs?: () => number|null, quietMs: () => number } }} d — source: game-source.js's
     */
    start(d) {
      deps = { ...deps, ...d };
      event.on("change", guard("Reading the bracket", onBracket));
      event.on("set-relinked", guard("Following a set's new number", onRenumbered));
      ctx.setups?.on("begun", hearBegun);
      deps.replays?.sets.on("change", () => { pairs = null; });
      guard("Looking for a missed game", catchUp)();
      lookAhead();
      clock = setInterval(guard("Its clock", tick), 1000);
      clock.unref?.();
      publish();
    },
    stop() {
      clearInterval(clock);
      ctx.setups?.off("begun", hearBegun);
    },
    tick,
    /** This Wii's games are followed again (create-setup.js setTracking). */
    lookAhead,
    isOn: () => engaged(),
    /** The sets waiting here, for a report or for Report: their score on start.gg stands (server/live-score.js). */
    keeps: () => saved.waiting.filter((e) => e.setId).map((e) => String(e.setId)),
    holds, onElsewhere, onFailed, onReported,
    setOn, name, friendlies, itsASet, still, wrongSet, snapshot,
    /** Whether Wrong set has this one: named here now, or reported from here. */
    knows: (setId) => !!saved.undo[setId] || (saved.named === setId && store.scoreboard().setId === setId),
    /** The result the operator called off (auto-report.js's key): it has to outlast a restart. */
    calledOff: () => saved.calledOff,
    callOff(key) { saved.calledOff = key; save(); },
    // For the other Wiis' (lib/setups/).
    claims, couldBe, contest, finishedLike,
    /** This Wii is a friendlies setup from now on: its scoreboard is emptied, and a set won but not reported yet goes from the waiting list. */
    standAside() {
      const sb = store.scoreboard();
      if (deps.autoReport?.willReport(sb)) {
        setLast(sb);
        park(sb, { ready: true });
      } else store.clearSet();
      publish();
    },
    /** This Wii is being taken off: what's still waiting on it, given up. */
    handOver() {
      const { waiting, asking } = saved;
      if (asking?.games.length) wait({ setId: null, left: null, names: null, games: asking.games, options: asking.options, ready: false, error: null });
      const all = saved.waiting;
      Object.assign(saved, { waiting: [], asking: null });
      save();
      return all ?? waiting;
    },
    /** …and taken in here. */
    takeIn(entries) {
      if (!entries.length) return;
      saved.waiting = [...entries.map((e) => ({ ...e, nextAt: Math.max(e.nextAt ?? 0, now() + SENT_MS) })), ...saved.waiting].sort((a, b) => b.at - a.at).slice(0, KEEP_WAITING);
      save();
      publish();
    },
    /** Settled once a name being looked for is found, for the tests. */
    settled: () => naming ?? Promise.resolve(),
  };
}

module.exports = { createHandsOff };
