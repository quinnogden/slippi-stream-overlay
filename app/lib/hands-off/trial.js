/**
 * What hands-off sets would have named each game, beside what the
 * operator had on the scoreboard: two lines a game in
 * data/hands-off-trial.jsonl, summed up by app/scripts/hands-off-report.js.
 * Written whether or not hands-off is on; `on` says which, since with it on
 * the scoreboard is the app's own answer.
 */

const fs = require("fs");

/** @param {{ store, portMap, file: string|null, log: Function, now: () => number }} deps */
function createTrial({ store, portMap, file, log, now }) {
  let game = null; // the live game's ports, and whether the set on the scoreboard was over already

  function write(line) {
    if (!file) return;
    // Two short lines a game, in order: a game's end and the next one's start can come together.
    fs.appendFileSync(file, `${JSON.stringify({ at: now(), event: store.tournament().eventSlug, ...line })}\n`);
  }

  /** What's on the scoreboard: which set, and who is on which port. */
  function board() {
    const sb = store.scoreboard();
    const byPort = {};
    for (const { port, side } of portMap.info().ports) byPort[port] = sb.sides[side]?.entrantId ?? null;
    return { setId: sb.setId, names: sb.sides.map((s) => s.players.map((p) => p.tag).join(" / ")), games: sb.games.length, reported: !!sb.reported, byPort };
  }

  const describe = (s) => `${s.players.map((p) => p.tag).join(" vs ")} (${s.roundName})`;

  return {
    board,
    /** @param {Array} ports @param {ReturnType<import("./match").nameSet>} guess @param {boolean} on */
    started(ports, guess, on) {
      game = { ports, on, reportedBefore: !!store.scoreboard().reported };
      const chars = ports.map((p) => `${p.name} (${(p.ports ?? [p.port]).map((x) => `P${x + 1}`).join(", ")})`).join(" vs ");
      const said = guess.verdict === "friendly" ? "a friendly" : guess.set ? describe(guess.set) : "no name";
      log(`${chars}: ${on ? said : `would say ${said}`}, ${guess.why}`);
      write({
        t: "start", on, ports, verdict: guess.verdict, why: guess.why,
        setId: guess.set?.setId ?? null, flip: guess.flip,
        options: guess.options.map((o) => ({ setId: o.setId, names: o.players.map((p) => p.tag), entrantIds: o.entrantIds, state: o.state, marked: o.marked, flip: o.flip, known: o.known })),
        board: board(),
      });
    },
    ended(result) {
      if (!game) return;
      write({ t: "end", on: game.on, ports: game.ports, handwarmer: !!result?.isHandwarmer, winnerPort: result?.winnerPlayerIndex ?? null,
        reportedBefore: game.reportedBefore, board: board() });
      game = null;
    },
    /** A game nobody can name (not the event's kind, a crew battle): its end isn't the last one's. */
    none() { game = null; },
  };
}

module.exports = { createTrial };
