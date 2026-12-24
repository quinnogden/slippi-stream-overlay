/**
 * Hands-off sets — working out which bracket set is being played (match.js).
 *
 * For now it only WATCHES: at each singles game's start it says which set it
 * would have put on the scoreboard, and at its end what was really there, one
 * line each in data/hands-off-trial.jsonl. It changes nothing, on the
 * scoreboard or on start.gg. `node app/scripts/hands-off-report.js` sums up a
 * night: how often it was right, and how often a friendly fooled it. The
 * operator reads that before the app is let name sets by itself.
 *
 * modes/index.js calls it around each game. Nothing in here may stop a game
 * being scored, so every hook catches its own errors.
 */

const fs = require("fs");
const path = require("path");
const { resolveCharacter } = require("../char_map");
const { outerPorts } = require("../ports/port-map");
const { openSets, nameSet, samePair } = require("./match");

/**
 * @param {object} ctx — { store, event, playerDb, portMap }
 * @param {{ trialFile?: string|null, log?: Function, now?: () => number }} [opts]
 */
function createHandsOff(ctx, opts = {}) {
  const { store, event, playerDb, portMap } = ctx;
  const trialFile = opts.trialFile === undefined ? path.join(__dirname, "..", "..", "data", "hands-off-trial.jsonl") : opts.trialFile;
  const log = opts.log ?? ((m) => console.log(`[hands-off] ${m}`));
  const now = opts.now ?? Date.now;

  let marked = () => false; // whether somebody put a set on our stream (start())
  let last = null;          // the last set reported: { setId, ports, byPort: port → entrant id }
  let game = null;          // the live game's ports and what was made of it

  const guard = (what, fn) => (...args) => {
    try { return fn(...args); } catch (err) { log(`${what} failed: ${err?.stack ?? err}`); return undefined; }
  };

  const mainOf = (p) => playerDb.preferredMain(playerDb.find(p));
  const candidates = () => (event.eventInfo()?.singles ? openSets(event.groups(), { mainOf, marked }) : []);

  /** The two ports in play with what each is on, or null when it isn't a singles game. */
  function portsOf(sorted) {
    if (sorted.length !== 2) return null;
    const ports = outerPorts(sorted).map((r) => {
      const ch = resolveCharacter(r.characterId, r.characterColor ?? 0);
      return { port: r.playerIndex, name: ch?.display ?? null, skin: r.characterColor ?? 0 };
    });
    return ports.every((p) => p.name) ? ports : null;
  }

  /**
   * Which set this game is. The two who just finished a set are playing
   * friendlies, unless the bracket has another set for them (a grand final
   * reset): then it's that one, whoever else it fits.
   */
  function judge(ports) {
    const sets = candidates();
    if (samePair(ports, last?.ports)) {
      const pair = ports.map((p) => last.byPort[p.port]);
      const again = sets.find((s) => pair.every((id) => id != null && s.entrantIds.includes(id)));
      if (!again) return { verdict: "friendly", set: null, flip: null, options: [], why: "the same two again after their set" };
      const flip = again.entrantIds[0] !== pair[0];
      return { verdict: "named", set: again, flip, options: [{ ...again, flip, known: true }], why: "the same two meet again" };
    }
    return nameSet(ports, sets);
  }

  const describe = (s) => `${s.players.map((p) => p.tag).join(" vs ")} (${s.roundName})`;

  function write(line) {
    if (!trialFile) return;
    // Two short lines a game, in order: a game's end and the next one's start can come together.
    fs.appendFileSync(trialFile, `${JSON.stringify({ at: now(), event: store.tournament().eventSlug, ...line })}\n`);
  }

  /** What's on the scoreboard, as the log keeps it: which set, and who is on which port. */
  function board() {
    const sb = store.scoreboard();
    const byPort = {};
    for (const { port, side } of portMap.info().ports) byPort[port] = sb.sides[side]?.entrantId ?? null;
    return { setId: sb.setId, names: sb.sides.map((s) => s.players.map((p) => p.tag).join(" + ")), games: sb.games.length, reported: !!sb.reported, byPort };
  }

  /** A game has started, and its ports are on the scoreboard's sides. */
  function gameStarted(sorted) {
    game = null;
    const ports = portsOf(sorted);
    if (!ports || store.isCrew() || !event.eventInfo()?.singles) return;
    const guess = judge(ports);
    game = { ports, reportedBefore: !!store.scoreboard().reported };
    const chars = ports.map((p) => `${p.name} (P${p.port + 1})`).join(" vs ");
    log(`${chars}: ${guess.verdict === "friendly" ? `would take it as a friendly, ${guess.why}`
      : guess.set ? `would name it ${describe(guess.set)}, ${guess.why}` : `wouldn't name it, ${guess.why}`}`);
    write({
      t: "start", ports, verdict: guess.verdict, why: guess.why,
      setId: guess.set?.setId ?? null, flip: guess.flip,
      options: guess.options.map((o) => ({ setId: o.setId, names: o.players.map((p) => p.tag), entrantIds: o.entrantIds, state: o.state, marked: o.marked, flip: o.flip, known: o.known })),
      board: board(),
    });
  }

  /** …and is over. `result` is the game source's: a handwarmer counts for nothing. */
  function gameOver(result) {
    if (!game) return;
    write({ t: "end", ports: game.ports, handwarmer: !!result?.isHandwarmer, winnerPort: result?.winnerPlayerIndex ?? null,
      reportedBefore: game.reportedBefore, board: board() });
    game = { ...game, over: true };
  }

  // The set on the scoreboard is reported: a friendly after it looks like its last game.
  store.on("change", ({ keys }) => {
    if (!keys.includes("scoreboard") || !game) return;
    const sb = store.scoreboard();
    if (!sb.reported || last?.setId === sb.setId) return;
    last = { setId: sb.setId, ports: game.ports, byPort: board().byPort };
  });

  return {
    gameStarted: guard("Naming the set", gameStarted),
    gameOver: guard("Logging the game", gameOver),
    /** @param {{ marked: (set: object) => boolean }} deps — built after this is (lib/event/bracket-ops.js) */
    start(deps) { marked = deps.marked; },
  };
}

module.exports = { createHandsOff };
