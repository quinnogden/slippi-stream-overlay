/**
 * What hands-off sets would have named each game, beside what the
 * operator had on the scoreboard: two lines a game in
 * data/hands-off-trial.jsonl, summed up by app/scripts/hands-off-report.js.
 * Written whether or not hands-off is on; `on` says which, since with it on
 * the scoreboard is the app's own answer.
 */

const fs = require("fs");
const { who } = require("./evidence");

/**
 * The rule before the clues were weighed (2026-12-24), logged beside the new
 * one until a real night has shown which is better: exactly one open set whose
 * players' first characters are the ones on the ports. In doubles one of the
 * four may be off, three must be known, and the teams must fit the right way
 * round by two.
 * @returns {{ setId: string, flip: boolean }|null}
 */
function oldRule(ports, sets) {
  const teams = !!ports[0].chars;
  const on = ports.map((p) => (teams ? p.chars : [p]).map((c) => who(c.name)));
  const off = (mains, chars) => {
    const left = [...chars];
    return mains.filter((m) => !(left.includes(m) && left.splice(left.indexOf(m), 1))).length;
  };
  const fits = sets.filter((s) => (s.players[0].known.length === 2) === teams).flatMap((s) => {
    const [x, y] = s.players.map((p) => p.known.map((k) => who(k.characters.toSorted((a, b) => b.weight - a.weight)[0]?.name)).filter(Boolean));
    const [straight, flipped] = [off(x, on[0]) + off(y, on[1]), off(x, on[1]) + off(y, on[0])];
    if (Math.min(straight, flipped) > (teams ? 1 : 0)) return [];
    const clear = Math.abs(straight - flipped) >= (teams ? 2 : 1);
    return [{ setId: s.setId, flip: flipped < straight, sure: clear && x.length + y.length >= (teams ? 3 : 2) }];
  });
  return fits.length === 1 && fits[0].sure ? { setId: fits[0].setId, flip: fits[0].flip } : null;
}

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
    /** @param {Array} ports @param {ReturnType<import("./match").nameSet>} guess @param {boolean} on @param {ReturnType<typeof oldRule>} [old] */
    started(ports, guess, on, old = null) {
      game = { ports, on, reportedBefore: !!store.scoreboard().reported };
      const chars = ports.map((p) => `${p.name} (${(p.ports ?? [p.port]).map((x) => `P${x + 1}`).join(", ")})`).join(" vs ");
      const said = guess.verdict === "friendly" ? "a friendly" : guess.set ? describe(guess.set) : "no name";
      log(`${chars}: ${on ? said : `would say ${said}`}, ${guess.why}`);
      write({
        t: "start", on, ports, verdict: guess.verdict, why: guess.why,
        setId: guess.set?.setId ?? null, flip: guess.flip,
        options: guess.options.map((o) => ({ setId: o.setId, names: o.players.map((p) => p.tag), entrantIds: o.entrantIds, state: o.state, marked: o.marked, flip: o.flip, p: Math.round(o.p * 1000) / 1000 })),
        old,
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

module.exports = { createTrial, oldRule };
