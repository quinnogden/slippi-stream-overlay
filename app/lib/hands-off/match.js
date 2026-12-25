/**
 * match.js — which bracket set is being played, and who is on which port. Pure.
 *
 * evidence.js gives every open set a chance, from the characters, costumes and
 * name tags in every game so far and what start.gg says; this makes an answer
 * of it:
 *
 *   named    one set, one way round, is NAME likely (95%). Or a set that fits
 *            is the only one at this Wii's start.gg station, or on our start.gg
 *            stream because somebody put it there. `sure`: a TO's word settled
 *            it, not only the evidence
 *   unsure   some set could be it, but none is likely enough, or it can't be
 *            told who is on which port
 *   none     nothing fits
 *
 * A set FITS when each player is known to play what's on their port, on any of
 * their characters; one with no character on the player list could be anyone.
 * In doubles one of the four may be off.
 *
 * A Wii with a station number asks, too, when the TO has a set at that station
 * and it isn't these characters: somebody sat down at the wrong one, or is on
 * another character, and only a person can tell which.
 *
 * "Ports" throughout are a game's two sides as Slippi has them, the one with
 * the lowest port first: { port, name, skin, tag? }, and for a team also
 * `ports` (its two) and `chars` ({ name, skin, tag? } of each), `port` being the
 * lower one and `name` both characters'.
 */

const { NAME, MAYBE, who, withTonight, flipOf, weigh, reasons } = require("./evidence");

/**
 * The players of a game as its two sides, or null when it's neither one
 * against one nor two teams of two.
 * @param {Array<{ port: number, name: string|null, skin: number, tag?: string, teamId?: number|null }>} players
 */
function sidesOf(players) {
  if (players.some((p) => !p.name)) return null;
  if (players.length === 2) return players.map((p) => ({ port: p.port, ...played(p) })).sort((a, b) => a.port - b.port);
  if (players.length !== 4 || players.some((p) => p.teamId == null)) return null;
  const teams = [...new Set(players.map((p) => p.teamId))].map((id) => players.filter((p) => p.teamId === id));
  return teams.length === 2 && teams[0].length === 2 ? teams.map(teamOf).sort((a, b) => a.port - b.port) : null;
}

const played = ({ name, skin, tag }) => ({ name, skin, ...(tag && { tag }) });

/** Two partners as one side of a game. */
function teamOf(players) {
  const two = [...players].sort((a, b) => a.port - b.port);
  return { port: two[0].port, ports: two.map((p) => p.port), name: two.map((p) => p.name).join(" + "), skin: 0, chars: two.map(played) };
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
 * @param {{ knownOf: (player: object) => object|null, marked?: (set: object) => boolean }} o —
 *   knownOf: PlayerDb.knownOf() for a start.gg player; marked: whether somebody put the set on our stream;
 *   done: the finished ones too; preview: only the preview ones; pairOf: the two characters a team (its entrant id) last played tonight, or null
 * @returns {Array<{ setId, phaseGroupId, roundName, identifier, lPlacement, isGrandFinal, isReset, state, marked, station,
 *                   startedAt: number|null, freeAt: number|null, entrantIds: [string, string], players: [{ tag, tags, known, playerId? }, …] }>}
 *   freeAt: when the last of its players' sets before it was over (ms). A side's `known` and `tags` are per player: one, or two partners.
 */
function openSets(groups, { knownOf, marked = () => false, done = false, preview = false, pairOf = () => null }) {
  const sideOf = ({ id, players }) => {
    const known = players.map((p) => knownOf(p) ?? { characters: [], tags: {} });
    const tags = players.map((p) => p.tag);
    if (players.length === 1) return { playerId: players[0].playerId, tag: tags[0], tags, known };
    const tonight = pairOf(id);
    return { tag: tags.join(" / "), tags, known: tonight ? withTonight(known, tonight) : known };
  };
  const ms = (s) => (s == null ? null : s * 1000);
  const out = [];
  for (const g of groups) {
    for (const set of Object.values(g.graph?.sets ?? {})) {
      if ((set.state === "done" && !done) || !!set.preview !== preview) continue;
      const ents = set.slots.map((s) => (s.entrantId ? g.graph.entrants[s.entrantId] : null));
      const size = ents[0]?.players?.length;
      if (!(size === 1 || size === 2) || ents[1]?.players?.length !== size) continue; // waiting on a player, or a crew
      const before = set.slots.map((s) => (s.from?.kind === "set" ? g.graph.sets[s.from.setId]?.completedAt : null)).filter((t) => t != null);
      out.push({
        setId: set.id, phaseGroupId: g.id, roundName: set.name, identifier: set.identifier, lPlacement: set.lPlacement,
        isGrandFinal: set.side === "GF", isReset: set.side === "GFR", state: set.state, marked: !!marked(set),
        station: set.station ?? null, startedAt: set.state === "pending" ? null : ms(set.startedAt), // a reset leaves the old one
        freeAt: before.length ? ms(Math.max(...before)) : null,
        entrantIds: ents.map((e) => e.id),
        players: ents.map(sideOf),
      });
    }
  }
  return out;
}

const plays = (known, name) => known.characters.some((c) => who(c.name) === who(name));

/** How many of a side's players aren't known on what's on its ports, with partners whichever way round is better. One nobody knows isn't counted. */
function strangers(known, side) {
  const off = (k, name) => (k.characters.length && !plays(k, name) ? 1 : 0);
  if (known.length === 1) return off(known[0], side.name);
  const [a, b] = side.chars.map((c) => c.name);
  return Math.min(off(known[0], a) + off(known[1], b), off(known[0], b) + off(known[1], a));
}

/**
 * One set against the two ports.
 * @param {{ games?: Array, seen?: Function }} [o] — as nameSet()'s
 * @returns {null | { flip: boolean|null }} null: it isn't their characters.
 *   flip: its first player is on the second port; null = can't be told
 */
function fit(ports, set, { games = [ports], seen = () => 0 } = {}) {
  const [x, y] = set.players.map((p) => p.known);
  if (isTeams(ports) !== (x.length === 2)) return null;
  const allowed = isTeams(ports) ? 1 : 0;
  const straight = strangers(x, ports[0]) + strangers(y, ports[1]);
  const flipped = strangers(x, ports[1]) + strangers(y, ports[0]);
  return Math.min(straight, flipped) > allowed ? null : { flip: flipOf(games, set, seen) };
}

/**
 * @param {Array} ports — the two sides in play, the lower port first
 * @param {ReturnType<typeof openSets>} sets
 * @param {{ station?: number|null, games?: Array, since?: number|null, until?: number|null, seen?: (tag: string) => number }} [o] —
 *   station: the start.gg station this Wii is; games: the sides of every game so far, on these ports; the rest are weigh()'s
 * @returns {{ verdict: "named"|"unsure"|"none", set: object|null, flip: boolean|null, sure?: boolean,
 *             options: Array<object & { flip: boolean|null, fits: boolean, p: number }>, why: string }} options: the likeliest first
 */
function nameSet(ports, sets, { station = null, games = [ports], since = null, until = null, seen = () => 0 } = {}) {
  const kind = sets.filter((s) => (s.players[0].known.length === 2) === isTeams(ports));
  const options = weigh(games, kind, { since, until, seen })
    .map(({ set, p, way, flip, started }) => ({ ...set, p, way, flip, started, fits: !!fit(ports, set, { games, seen }) }))
    .filter((o) => o.fits || o.p > MAYBE);
  const say = (verdict, why, set = null, sure = false) => ({ verdict, set, flip: set ? set.flip : null, options, why, sure });
  const because = (o) => reasons(games, o, o.flip, { seen, started: o.started });
  const here = station == null ? [] : sets.filter((s) => s.station === station);
  if (here.length) {
    const fits = options.filter((o) => o.station === station && o.fits);
    if (fits.length === 1 && fits[0].flip !== null) return say("named", `the one start.gg has at station ${station}`, fits[0], true);
    // The TO's own set first in the question, whether or not it fits.
    for (const s of here) if (!options.some((o) => o.setId === s.setId)) options.push({ ...s, flip: null, fits: false, p: 0 });
    options.sort((a, b) => (b.station === station) - (a.station === station));
    if (!fits.length) return say("unsure", `start.gg has ${here.map(vs).join(" and ")} at station ${station}, and these aren't their characters`);
    return say("unsure", fits.length > 1 ? `${fits.length} sets at station ${station} fit` : "one set fits, but not who is on which port");
  }
  if (!options.length) return say("none", "no open set fits these characters");
  const [top] = options;
  if (top.way >= NAME && top.flip !== null) return say("named", because(top), top);
  const marked = options.filter((o) => o.marked && o.fits);
  if (marked.length === 1 && marked[0].flip !== null) return say("named", "the one that fits on our start.gg stream", marked[0], true);
  if (top.p >= NAME) return say("unsure", "one set fits, but not who is on which port");
  const could = options.filter((o) => o.p > MAYBE).length;
  if (could > 1) return say("unsure", `${could} open sets could be it`);
  return say("unsure", could ? `${vs(top)} is the likeliest, but it isn't sure enough` : "the set that fits isn't likely");
}
const vs = (s) => s.players.map((p) => p.tag).join(" vs ");

/**
 * Who goes with the lower port in a set, for games whose set is known but not
 * who is who: the entrant id, or null when the characters don't say.
 * @param {Array<{ port, name, skin }>} ports
 * @param {ReturnType<typeof openSets>[number]} set
 * @param {{ games?: Array, seen?: Function }} [o] — as nameSet()'s
 */
function lowerPortOf(ports, set, o) {
  const f = fit(ports, set, o);
  return f && f.flip !== null ? set.entrantIds[f.flip ? 1 : 0] : null;
}

/** A finished game's two ports, lower first, as nameSet() takes them, each with the side it played for. */
function portsOfGame(g) {
  const sides = [0, 1].map((side) => (g?.replay?.players?.[side] ?? []).map((p, i) => {
    const c = g.characters?.[side]?.[i];
    return p && c ? { port: p.port, ...played({ name: c.name, skin: c.skin ?? 0, tag: p.tag }) } : null;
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

/** A tag without its punctuation: a player with several often tells them apart by that (NAV!, NAV?). */
const bare = (tag) => tag.toUpperCase().replace(/[^\p{L}\p{N}]/gu, "") || tag;
const tagsOn = (side) => (side.chars ?? [side]).filter((c) => c.tag).map((c) => bare(c.tag));

/**
 * Whether somebody else has sat down, by the name tags: nobody changed theirs
 * in the middle of a set on this stream's past nights (0 of 506). A team's two
 * may have swapped controllers.
 */
const otherTags = (a, b) => a.some((side, i) => {
  const [then, now] = [tagsOn(side), tagsOn(b[i])];
  return then.length === (side.chars?.length ?? 1) && now.some((t) => !then.includes(t));
});

/** Whether `now` can be the same people as `then`: the same ports and name tags, and no more than one of them on another character. */
const samePeople = (then, now) => sameSeats(then, now) && changed(then, now) <= 1 && !otherTags(then, now);

/** Whether these are the same characters on the same ports (costumes aside). */
const samePair = (a, b) => samePeople(a, b) && changed(a, b) === 0;

/** Whether nobody has got up: on each port the same name tag, or the same character in the same costume. */
const stillThere = (a, b) => sameSeats(a, b) && !otherTags(a, b) && a.every((side, i) => {
  const looks = (s) => (s.chars ?? [s]).map((c) => `${who(c.name)} ${c.skin}`).sort().join();
  const tags = tagsOn(side);
  return looks(side) === looks(b[i]) || (tags.length === (side.chars?.length ?? 1) && tags.sort().join() === tagsOn(b[i]).sort().join());
});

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

module.exports = { openSets, nameSet, fit, lowerPortOf, sidesOf, portsOfGame, sameSeats, samePair, samePeople, stillThere, crossed };
