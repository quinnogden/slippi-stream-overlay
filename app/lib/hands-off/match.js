/**
 * match.js — which bracket set is being played, from the characters. Pure.
 *
 * A player FITS a character when it's the one their sets open on (the player
 * list's main). One with no character on the list could be anyone, so they fit
 * every character — and so can never make a set certain by themselves.
 *
 *   named    one open set fits, and both its players are known to play what's
 *            on their port; or several fit (or one, with a player nobody
 *            knows), and just one of them is at this Wii's start.gg station, or
 *            on our start.gg stream because somebody put it there. `sure`: a
 *            TO's word settled it, not only the characters
 *   unsure   more than one fits, or it can't be told who is on which port (the
 *            same character twice, in costumes that don't settle it)
 *   none     nothing fits
 *
 * A Wii with a station number asks, too, when the TO has a set at that station
 * and it isn't these characters: somebody sat down at the wrong one, or is on
 * another character, and only a person can tell which.
 *
 * Exactly one or ask: a likelihood score would name more sets, but a wrong
 * name reaches the live bracket, and nobody could say why it picked one.
 * Measured on five brackets (docs/superpowers/specs/2026-12-23-hands-off-sets-design.md).
 *
 * Zelda and Sheik are one character: a player picks either and changes mid-game.
 *
 * Doubles is the same with each team's PAIR of characters: what they played in
 * a set earlier tonight, else their two mains. People change character more in
 * doubles, so one of the four may be off (fitTeams); what makes up for it is
 * that no other open set may be within one of fitting either, that the teams
 * fit the right way round by two characters more than swapped (the right set
 * with its teams swapped is reported for the wrong winner), and that three of
 * the four are known. On 85 sets from this stream's doubles nights that named
 * half, none wrong.
 *
 * "Ports" throughout are a game's two sides as Slippi has them, the one with
 * the lowest port first: { port, name, skin }, and for a team also `ports`
 * (its two) and `chars` ({ name, skin } of each), `port` being the lower one
 * and `name` both characters'.
 */

const { matchSingles } = require("../ports/port-map");

const who = (name) => (name === "Zelda" ? "Sheik" : name ?? null);

/**
 * The players of a game as its two sides, or null when it's neither one
 * against one nor two teams of two.
 * @param {Array<{ port: number, name: string|null, skin: number, teamId?: number|null }>} players
 */
function sidesOf(players) {
  if (players.some((p) => !p.name)) return null;
  if (players.length === 2) return players.map(({ port, name, skin }) => ({ port, name, skin })).sort((a, b) => a.port - b.port);
  if (players.length !== 4 || players.some((p) => p.teamId == null)) return null;
  const teams = [...new Set(players.map((p) => p.teamId))].map((id) => players.filter((p) => p.teamId === id));
  return teams.length === 2 && teams[0].length === 2 ? teams.map(teamOf).sort((a, b) => a.port - b.port) : null;
}

/** Two partners as one side of a game. */
function teamOf(players) {
  const two = [...players].sort((a, b) => a.port - b.port);
  return { port: two[0].port, ports: two.map((p) => p.port), name: two.map((p) => p.name).join(" + "), skin: 0, chars: two.map(({ name, skin }) => ({ name, skin })) };
}

const isTeams = (ports) => !!ports?.[0]?.chars;

/** How many of `known` aren't among `pair`. */
function off(known, pair) {
  const left = pair.map(who);
  return known.filter((c) => {
    const at = left.indexOf(who(c));
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  }).length;
}

/**
 * The loaded event's sets that could be being played, singles or doubles: both
 * sides known, no result. Not a preview set (the bracket hasn't started): nothing
 * could be reported to it.
 * @param {Array<{ id: string, graph: object|null }>} groups — event-service groups()
 * @param {{ mainOf: (player: object) => { name: string, skin: number }|null, marked?: (set: object) => boolean }} o —
 *   marked: whether somebody put the set on our stream; done: the finished ones too; preview: only the preview ones;
 *   pairOf: the two characters a team (its entrant id) last played tonight, or null
 * @returns {Array<{ setId, phaseGroupId, roundName, identifier, lPlacement, isGrandFinal, isReset, state, marked, station,
 *                   entrantIds: [string, string], players: [{ playerId, tag, main }, …] }>}
 *   A team's `players` entry is { tag: "A / B", chars: [the characters they're known on] }.
 */
function openSets(groups, { mainOf, marked = () => false, done = false, preview = false, pairOf = () => null }) {
  const sideOf = ({ id, players }) => {
    if (players.length === 1) return { playerId: players[0].playerId, tag: players[0].tag, main: mainOf(players[0]) ?? null };
    return { tag: players.map((p) => p.tag).join(" / "), chars: pairOf(id) ?? players.map((p) => mainOf(p)?.name).filter(Boolean) };
  };
  const out = [];
  for (const g of groups) {
    for (const set of Object.values(g.graph?.sets ?? {})) {
      if ((set.state === "done" && !done) || !!set.preview !== preview) continue;
      const ents = set.slots.map((s) => (s.entrantId ? g.graph.entrants[s.entrantId] : null));
      const size = ents[0]?.players?.length;
      if (!(size === 1 || size === 2) || ents[1]?.players?.length !== size) continue; // waiting on a player, or a crew
      out.push({
        setId: set.id, phaseGroupId: g.id, roundName: set.name, identifier: set.identifier, lPlacement: set.lPlacement,
        isGrandFinal: set.side === "GF", isReset: set.side === "GFR", state: set.state, marked: !!marked(set),
        station: set.station ?? null,
        entrantIds: ents.map((e) => e.id),
        players: ents.map(sideOf),
      });
    }
  }
  return out;
}

/**
 * One set against the two ports.
 * @returns {null | { flip: boolean|null, known: boolean }} null: it can't be this set.
 *   flip: its first player is on the second port; null = can't be told.
 *   known: enough of its players are known to play what's on their port (both, or three of four)
 */
function fit(ports, set) {
  if (isTeams(ports) !== !!set.players[0].chars) return null;
  return isTeams(ports) ? fitTeams(ports, set) : fitPlayers(ports, set);
}

function fitTeams(ports, set) {
  const [a, b] = ports.map((p) => p.chars.map((c) => c.name));
  const [x, y] = set.players.map((p) => p.chars);
  const straight = off(x, a) + off(y, b);
  const flipped = off(x, b) + off(y, a);
  if (Math.min(straight, flipped) > 1) return null;
  return { flip: Math.abs(straight - flipped) < 2 ? null : flipped < straight, known: x.length + y.length >= 3 };
}

function fitPlayers(ports, set) {
  const [a, b] = ports.map((p) => who(p.name));
  const [x, y] = set.players.map((p) => who(p.main?.name));
  const ok = (main, ch) => main == null || main === ch;
  const straight = ok(x, a) && ok(y, b);
  const flipped = ok(x, b) && ok(y, a);
  if (!straight && !flipped) return null;
  let flip = null;
  if (straight !== flipped) flip = flipped;
  else {
    const refs = set.players.map((p) => (p.main ? { ...p.main, name: who(p.main.name) } : null));
    const sides = matchSingles(...ports.map((p) => ({ ...p, name: who(p.name) })), refs);
    if (sides) flip = sides[ports[0].port] === 1;
  }
  return { flip, known: x != null && y != null };
}

/**
 * @param {Array<{ port: number, name: string, skin: number }>} ports — the two in play, lower first
 * @param {ReturnType<typeof openSets>} sets
 * @param {{ station?: number|null }} [o] — the start.gg station this Wii is
 * @returns {{ verdict: "named"|"unsure"|"none", set: object|null, flip: boolean|null, sure?: boolean,
 *             options: Array<object & { flip: boolean|null, known: boolean }>, why: string }}
 */
function nameSet(ports, sets, { station = null } = {}) {
  const options = sets.map((s) => ({ s, f: fit(ports, s) })).filter((o) => o.f).map(({ s, f }) => ({ ...s, ...f }));
  const say = (verdict, why, set = null, sure = false) => ({ verdict, set, flip: set ? set.flip : null, options, why, sure });
  const here = station == null ? [] : sets.filter((s) => s.station === station);
  if (here.length) {
    const fits = options.filter((o) => o.station === station);
    if (fits.length === 1 && fits[0].flip !== null) return say("named", `the one start.gg has at station ${station}`, fits[0], true);
    // The TO's own set first in the question, whether or not it fits.
    options.sort((a, b) => (b.station === station) - (a.station === station));
    if (!fits.length) {
      options.unshift(...here.map((s) => ({ ...s, flip: null, known: false })));
      return say("unsure", `start.gg has ${here.map((s) => s.players.map((p) => p.tag).join(" vs ")).join(" and ")} at station ${station}, and these aren't their characters`);
    }
    return say("unsure", fits.length > 1 ? `${fits.length} sets at station ${station} fit` : "one set fits, but not who is on which port");
  }
  if (!options.length) return say("none", "no open set fits these characters");
  const only = options.length === 1 ? options[0] : null;
  if (only?.known && only.flip !== null) return say("named", "the only open set that fits", only);
  const marked = options.filter((o) => o.marked);
  if (marked.length === 1 && marked[0].flip !== null) return say("named", "the one that fits on our start.gg stream", marked[0], true);
  if (!only) return say("unsure", `${options.length} open sets fit`);
  if (only.flip === null) return say("unsure", "one set fits, but not who is on which port");
  return say("unsure", isTeams(ports) ? "one set fits, but too few of its players have a character on the player list"
    : "one set fits, but one of its players has no character on the player list");
}

/**
 * Who goes with the lower port in a set, for games whose set is known but not
 * who is who: the entrant id, or null when the characters don't say.
 * @param {Array<{ port, name, skin }>} ports
 * @param {ReturnType<typeof openSets>[number]} set
 */
function lowerPortOf(ports, set) {
  const f = fit(ports, set);
  return f && f.flip !== null ? set.entrantIds[f.flip ? 1 : 0] : null;
}

/** A finished game's two ports, lower first, as nameSet() takes them, each with the side it played for. */
function portsOfGame(g) {
  const sides = [0, 1].map((side) => (g?.replay?.players?.[side] ?? []).map((p, i) => {
    const c = g.characters?.[side]?.[i];
    return p && c ? { port: p.port, name: c.name, skin: c.skin ?? 0 } : null;
  }));
  const size = sides[0].length;
  if (!(size === 1 || size === 2) || sides[1].length !== size || sides.flat().some((p) => !p)) return null;
  return sides.map((ps, side) => ({ ...(size === 2 ? teamOf(ps) : ps[0]), side })).sort((a, b) => a.port - b.port);
}

/** Whether both are of two sides on the same ports, partners included. */
const sameSeats = (a, b) => a?.length === 2 && b?.length === 2 &&
  a.every((p, i) => p.port === b[i].port && String(p.ports) === String(b[i].ports));

/** How many characters changed between two games on the same ports. Partners who swapped controllers didn't change. */
const changed = (a, b) => a.reduce((n, p, i) => n + off(p.chars ? p.chars.map((c) => c.name) : [p.name], b[i].chars ? b[i].chars.map((c) => c.name) : [b[i].name]), 0);

/** Whether `now` can be the same people as `then`: the same ports, and no more than one of them on another character. */
const samePeople = (then, now) => sameSeats(then, now) && changed(then, now) <= 1;

/** Whether these are the same characters on the same ports (costumes aside). */
const samePair = (a, b) => sameSeats(a, b) && changed(a, b) === 0;

/**
 * Whether a team's two players are the wrong way round for what's on their
 * ports: `chars` by slot, `mains` by player. Nobody knows which partner is on
 * which port, so it only says so when their characters do.
 */
function crossed(chars, mains) {
  const [a, b] = chars.map((c) => who(c?.name));
  const [x, y] = mains.map((c) => who(c?.name));
  const hits = (p, q) => (p && p === q ? 1 : 0);
  return hits(a, y) + hits(b, x) > hits(a, x) + hits(b, y);
}

module.exports = { openSets, nameSet, fit, lowerPortOf, sidesOf, portsOfGame, sameSeats, samePair, samePeople, crossed };
