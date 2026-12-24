/**
 * match.js — which bracket set is being played, from the two characters. Pure.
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
 */

const { matchSingles } = require("../ports/port-map");

const who = (name) => (name === "Zelda" ? "Sheik" : name ?? null);

/**
 * The loaded singles event's sets that could be being played: both players
 * known, no result. Not a preview set (the bracket hasn't started): nothing
 * could be reported to it.
 * @param {Array<{ id: string, graph: object|null }>} groups — event-service groups()
 * @param {{ mainOf: (player: object) => { name: string, skin: number }|null, marked?: (set: object) => boolean }} o —
 *   marked: whether somebody put the set on our stream; done: the finished ones too
 * @returns {Array<{ setId, phaseGroupId, roundName, identifier, lPlacement, isGrandFinal, isReset, state, marked, station,
 *                   entrantIds: [string, string], players: [{ playerId, tag, main }, …] }>}
 */
function openSets(groups, { mainOf, marked = () => false, done = false }) {
  const out = [];
  for (const g of groups) {
    for (const set of Object.values(g.graph?.sets ?? {})) {
      if ((set.state === "done" && !done) || set.preview) continue;
      const ents = set.slots.map((s) => (s.entrantId ? g.graph.entrants[s.entrantId] : null));
      if (ents.some((e) => e?.players?.length !== 1)) continue; // waiting on a player, or a team
      out.push({
        setId: set.id, phaseGroupId: g.id, roundName: set.name, identifier: set.identifier, lPlacement: set.lPlacement,
        isGrandFinal: set.side === "GF", isReset: set.side === "GFR", state: set.state, marked: !!marked(set),
        station: set.station ?? null,
        entrantIds: ents.map((e) => e.id),
        players: ents.map(({ players: [p] }) => ({ playerId: p.playerId, tag: p.tag, main: mainOf(p) ?? null })),
      });
    }
  }
  return out;
}

/**
 * One set against the two ports.
 * @returns {null | { flip: boolean|null, known: boolean }} null: it can't be this set.
 *   flip: its first player is on the second port; null = can't be told.
 *   known: both players are known to play their port's character
 */
function fit(ports, set) {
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
  return say("unsure", "one set fits, but one of its players has no character on the player list");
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
  const ports = [0, 1].map((side) => {
    const p = g?.replay?.players?.[side]?.[0];
    const c = g?.characters?.[side]?.[0];
    return p && c ? { port: p.port, name: c.name, skin: c.skin ?? 0, side } : null;
  });
  return ports.every(Boolean) ? ports.sort((a, b) => a.port - b.port) : null;
}

/** Whether `now` can be the same two people as `then`: the same ports, and at least one of them on the same character. */
function samePeople(then, now) {
  return then?.length === 2 && now?.length === 2 && then.every((p, i) => p.port === now[i].port) &&
    then.some((p, i) => who(p.name) === who(now[i].name));
}

/** Whether these are the same two characters on the same two ports (costumes aside). */
function samePair(a, b) {
  return a?.length === 2 && b?.length === 2 && a.every((p, i) => p.port === b[i].port && who(p.name) === who(b[i].name));
}

module.exports = { openSets, nameSet, fit, lowerPortOf, portsOfGame, samePair, samePeople };
