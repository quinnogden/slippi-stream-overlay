/**
 * pairs.js — which bracket set each run of past games was, for match-check.js.
 *
 * By time and score alone, so the answer key owes nothing to the characters: a
 * run of games on the same ports, and the one set that finished as it ended,
 * by the same score, with the last game's winner winning it. Where two did,
 * the one start.gg had on a stream; else the run is left out.
 */

const { sidesOf, samePeople } = require("../../lib/hands-off/match");
const path = require("path");

const MIN = 60000;
const RULES = {
  singles: { size: 2, frames: 1800, gap: 4 * MIN, before: 1 * MIN, after: 2.5 * MIN },
  doubles: { size: 4, frames: 3000, gap: 7 * MIN, before: 1.5 * MIN, after: 4 * MIN },
};
const NIGHT = [-3 * 60 * MIN, 12 * 60 * MIN]; // around a tournament's start

const sizeOf = (set) => (set.slots.every((x) => x.entrant) ? set.slots.map((x) => x.entrant.participants?.length) : []);
const scores = (set) => set.slots.map((x) => x.standing?.stats?.score?.value);
const inNight = (at, startAt) => at > startAt * 1000 + NIGHT[0] && at < startAt * 1000 + NIGHT[1];

/** Every game with its two sides (match.js ports, the lower first), and which of them won it. */
function withSides(games) {
  return games.flatMap((g) => {
    const ports = sidesOf(g.players);
    if (!ports) return [];
    const won = ports.findIndex((p) => (p.ports ?? [p.port]).includes(g.winner));
    return [{ ...g, ports, won, wii: path.dirname(g.file) }];
  });
}

/** Games cut into runs: one Wii, the same ports, at most one character changed from game to game, no long gap. */
function runsOf(games, { gap }) {
  const runs = [];
  const last = new Map(); // Wii → its run
  for (const g of games) {
    const run = last.get(g.wii);
    const before = run?.at(-1);
    if (before && samePeople(before.ports, g.ports) && g.start - before.end < gap) run.push(g);
    else {
      last.set(g.wii, [g]);
      runs.push(last.get(g.wii));
    }
  }
  return runs;
}

/**
 * @param {Array} games — readGames()
 * @param {Array} tournaments — readBrackets()
 * @returns {{ pairs: Array<{ tournament, event, set, games, low: 0|1, late: number }>, unclear: number }}
 *   low: which of the set's slots had the lowest port; late: how long after the last game the result came (ms)
 */
function pairUp(games, tournaments) {
  const all = withSides(games);
  const pairs = [];
  let unclear = 0;
  for (const tournament of tournaments) {
    for (const [kind, rule] of Object.entries(RULES)) {
      const sets = tournament.events.filter((e) => e.kind === kind)
        .flatMap((event) => event.sets.filter((s) => s.completedAt && sizeOf(s).every((n) => n === rule.size / 2) && sizeOf(s).length).map((set) => ({ event, set })));
      const mine = all.filter((g) => g.players.length === rule.size && !g.hw && g.won >= 0 && g.frames > rule.frames && inNight(g.start, tournament.startAt));
      const found = runsOf(mine, rule).filter((run) => run.length > 1 && run.length <= 5).map((run) => {
        const won = run.filter((g) => g.won === 0).length;
        const last = run.at(-1);
        return sets.flatMap(({ event, set }) => {
          const score = scores(set);
          const late = set.completedAt * 1000 - last.end;
          if (score.some((v) => v == null || v < 0) || score[0] === score[1] || late < -rule.before || late > rule.after) return [];
          const low = [0, 1].find((i) => score[i] === won && score[1 - i] === run.length - won);
          if (low == null || (score[low] > score[1 - low]) !== (last.won === 0)) return [];
          return [{ tournament, event, set, games: run, low, late }];
        });
      }).filter((l) => l.length);
      const times = new Map();
      for (const { set } of found.flat()) times.set(set.id, (times.get(set.id) ?? 0) + 1);
      for (const list of found) {
        const streamed = list.filter((c) => c.set.stream);
        const one = list.length === 1 && times.get(list[0].set.id) === 1 ? list[0] : streamed.length === 1 ? streamed[0] : null;
        if (one && !pairs.some((p) => p.set.id === one.set.id)) pairs.push(one);
        else unclear++;
      }
    }
  }
  return { pairs: pairs.sort((a, b) => a.games[0].start - b.games[0].start), unclear };
}

module.exports = { pairUp, inNight };
