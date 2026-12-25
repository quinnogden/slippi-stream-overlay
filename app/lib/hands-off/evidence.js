/**
 * evidence.js — which open set some games are, and who is who, by weighing
 * every clue there is. Pure.
 *
 * Each clue is a number to add up: the log of how much likelier it is with this
 * player at the port than with just anybody. 0 says nothing either way.
 *
 *   the character   against how common it is here, so a Pikachu says far more
 *                   than a Fox. Every character a player is known on counts, by
 *                   how many sets they've played on it
 *   the costume     only for a character they've been seen on
 *   the name tag    only one somebody has been seen under
 *   start.gg        a set marked started around the first game
 *
 * Every open set is weighed both ways round, along with "none of these": a
 * player nobody knows yet, or a set start.gg hasn't caught up on. What comes
 * out is a chance for each, adding up to one.
 *
 * `known` is PlayerDb.knownOf(): the characters a player has been seen on or
 * is listed with, in sets, and the name tags they've played under.
 *
 * Every number in here was measured on this stream's past nights. Change none
 * without running `node app/scripts/match-check.js --measure` again
 * (docs/superpowers/specs/2026-12-24-better-matching-design.md).
 */

const NAME = .95;    // sure enough to put the names up
const REPORT = .97;  // …and to report it
const MAYBE = .05;   // could be it: asked about, and enough to call it off when another Wii's games are the ones named

// How often each character is played here: 1,809 singles games, 2025-26 (Zelda with Sheik). The rest share RARE.
const COMMON = {
  Fox: .337, "Captain Falcon": .142, Sheik: .129, Peach: .103, Marth: .101, Falco: .079, Pikachu: .044,
  Luigi: .034, "Ice Climbers": .006, Jigglypuff: .005, Ganondorf: .005, Yoshi: .003, "Donkey Kong": .003,
};
const RARE = .002;

const COSTUME = .25;   // one costume of four, on somebody never seen in it
const TAG_FLOOR = .05; // a tag that's been seen, on somebody it's never been seen on
const STARTED = Math.log(3);
const STARTED_MS = 12 * 60000; // how long before the first game a set was marked started, at most
const FREE_MS = 30000;         // a result comes in this long after its players have sat down for the next set
const NONE = { singles: 1, doubles: 3 }; // "none of these", beside one set that says nothing either way
const TONIGHT = 4;     // sets a doubles team's characters from earlier tonight are worth
const CLEAR = 1;       // how much likelier (as a log) one way round has to be to say which partner is which
const SIDES = 2;       // …and which player is on which port, once the set is known

/** Zelda and Sheik are one character: a player picks either and changes mid-game. */
const who = (name) => (name === "Zelda" ? "Sheik" : name ?? null);

/** What a player has on a character, in sets: { on, of, skins }. */
function seenOn(known, character) {
  const out = { on: 0, of: 0, sets: 0, played: 0, skins: {} };
  for (const c of known?.characters ?? []) {
    out.of += c.weight;
    out.played += c.sets;
    if (who(c.name) !== who(character)) continue;
    out.on += c.weight;
    out.sets += c.sets;
    for (const [skin, n] of Object.entries(c.skins ?? {})) out.skins[skin] = (out.skins[skin] ?? 0) + n;
  }
  return out;
}

/** How much `character` says it's this player. */
function characterScore(known, character) {
  const usual = COMMON[who(character)] ?? RARE;
  const { on, of } = seenOn(known, character);
  return Math.log((on + usual) / (of + 1) / usual);
}

/** How much its costume does. */
function costumeScore(known, character, skin) {
  const { skins } = seenOn(known, character);
  const of = Object.values(skins).reduce((a, b) => a + b, 0);
  return of ? Math.log(((skins[skin] ?? 0) + COSTUME) / (of + 1) / COSTUME) : 0;
}

/** How much a name tag does: nothing for one nobody has been seen under. @param {number} seen — sets anybody played under it */
function tagScore(known, tag, seen) {
  if (!tag) return 0;
  return Math.log(((known?.tags?.[tag] ?? 0) + TAG_FLOOR) / (seen + 1) / TAG_FLOOR);
}

/**
 * How much one port's games say it's this player. Somebody who changed
 * character is judged on the average of what they played: a second one isn't
 * news the way the first was.
 * @param {Array<{ name: string, skin: number, tag?: string }>} plays — what the port played, game by game
 */
function portScore(known, plays, seen, { costumes = true } = {}) {
  const each = [...new Map(plays.map((p) => [who(p.name), p])).values()];
  const chars = each.reduce((n, p) => n + characterScore(known, p.name) + (costumes ? costumeScore(known, p.name, p.skin) : 0), 0) / each.length;
  const tag = plays.findLast((p) => p.tag)?.tag;
  return chars + tagScore(known, tag, tag ? seen(tag) : 0);
}

/**
 * Which partner was in which slot of a doubles side, or null when it isn't clear.
 * @param {Array<{ characters: string[], tag?: string|null }>} slots — two, with what each played
 * @param {Array<object|null>} players — the two partners' knownOf()
 * @param {(tag: string) => number} seen — sets anybody played under a tag
 * @returns {[number, number]|null} the player (0|1) in slot 0 and in slot 1
 */
function partners(slots, players, seen) {
  const score = (slot, known) => slot.characters.reduce((n, c) => n + characterScore(known, c), 0) + tagScore(known, slot.tag, seen(slot.tag));
  const straight = score(slots[0], players[0]) + score(slots[1], players[1]);
  const crossed = score(slots[0], players[1]) + score(slots[1], players[0]);
  if (Math.abs(straight - crossed) <= CLEAR) return null;
  return straight > crossed ? [0, 1] : [1, 0];
}

/**
 * Two partners' knownOf() with what they played earlier tonight on top, each
 * their own when that's clear, else half of both.
 * @param {string[]} chars — the team's two characters
 */
function withTonight(players, chars) {
  const which = partners(chars.map((c) => ({ characters: [c] })), players, () => 0);
  const plus = (known, name, weight) => ({ ...known, characters: [...(known?.characters ?? []), { name, weight, sets: 0, skins: {} }] });
  return players.map((known, i) => (which ? plus(known, chars[which.indexOf(i)], TONIGHT) : chars.reduce((k, c) => plus(k, c, TONIGHT / 2), known)));
}

/** One side of the games as each of its ports played them. */
const playsOf = (games, side) => (games[0][side].chars ? [0, 1].map((slot) => games.map((g) => g[side].chars[slot])) : [games.map((g) => g[side])]);

/** How much one side of the games says it's these players: one, or two partners whichever way round. */
function sideScore(known, plays, seen) {
  if (plays.length === 1) return portScore(known[0], plays[0], seen);
  const team = (a, b) => portScore(known[a], plays[0], seen, { costumes: false }) + portScore(known[b], plays[1], seen, { costumes: false });
  return Math.log((Math.exp(team(0, 1)) + Math.exp(team(1, 0))) / 2);
}

/** A set's two ways round: its first player (or team) on the lower port, and on the other. */
function waysOf(games, set, seen) {
  const plays = [0, 1].map((side) => playsOf(games, side));
  const [a, b] = set.players.map((p) => p.known);
  return [sideScore(a, plays[0], seen) + sideScore(b, plays[1], seen), sideScore(b, plays[0], seen) + sideScore(a, plays[1], seen)];
}

/** Whether a set's first player is on the second port, or null when the games don't say. */
function flipOf(games, set, seen) {
  const [straight, flipped] = waysOf(games, set, seen);
  return Math.abs(straight - flipped) < SIDES ? null : flipped > straight;
}

/**
 * How likely a set's first player is to be on the second port by now, when it's
 * known to be this set: what each has played in it so far counts as well.
 * @param {Array<Array<object>>} games — as weigh()'s: the ones the question is about
 * @param {Array<Array<object>>} before — the set's earlier games, its first player's side first
 */
function crossedOver(games, set, before, seen = () => 0) {
  const tags = new Map();
  const share = TONIGHT / (before.length || 1);
  const players = set.players.map((p, i) => {
    if (!before.length) return p;
    if (p.known.length === 2) return { ...p, known: withTonight(p.known, before.at(-1)[i].chars.map((c) => c.name)) };
    const mine = { ...p.known[0], characters: [...(p.known[0]?.characters ?? [])], tags: { ...p.known[0]?.tags } };
    for (const { [i]: play } of before) {
      mine.characters.push({ name: play.name, weight: share, sets: 0, skins: { [play.skin]: share } });
      if (!play.tag) continue;
      mine.tags[play.tag] = (mine.tags[play.tag] ?? 0) + share;
      tags.set(play.tag, (tags.get(play.tag) ?? 0) + share);
    }
    return { ...p, known: [mine] };
  });
  const [straight, flipped] = waysOf(games, { ...set, players }, (tag) => seen(tag) + (tags.get(tag) ?? 0));
  return 1 / (1 + Math.exp(straight - flipped));
}

/**
 * Every set's chance of being the one these games are.
 * @param {Array<Array<object>>} games — each game's two sides (match.js ports) on the same ports, first to last
 * @param {Array<object>} sets — match.js openSets(), singles or doubles as the games are
 * @param {{ seen?: (tag: string) => number, since?: number|null, until?: number|null }} [o] —
 *   seen: sets anybody has played under a tag; since, until: when the first game started and ended (or now), in ms
 * @returns {Array<{ set: object, p: number, way: number, flip: boolean|null, started: boolean }>}
 *   likeliest first. p: this set; way: this set the way round `flip` says (the likelier, when it's null). What's left over is none of them
 */
function weigh(games, sets, { seen = () => 0, since = null, until = null } = {}) {
  const rows = sets.map((set) => {
    // Its players were still in another set when these games began.
    if (since != null && set.freeAt != null && set.freeAt > since + FREE_MS) return { set, started: false, ways: [0, 0], flip: null };
    const started = set.startedAt != null && since != null && set.startedAt > since - STARTED_MS && set.startedAt <= (until ?? since);
    return { set, started, ways: waysOf(games, set, seen).map((v) => Math.exp(v + (started ? STARTED : 0))), flip: flipOf(games, set, seen) };
  });
  const all = rows.reduce((n, r) => n + r.ways[0] + r.ways[1], 0) + (games[0][0].chars ? NONE.doubles : NONE.singles);
  return rows.map(({ set, started, ways, flip }) => ({ set, started, flip, p: (ways[0] + ways[1]) / all, way: Math.max(...ways) / all })).sort((a, b) => b.p - a.p);
}

/** Why it's this set, in words: "ZODD-01: Fox in 26 of 35 sets, usual costume, tag ZODD; …". */
function reasons(games, set, flip, { seen = () => 0, started = false } = {}) {
  const said = set.players.flatMap((p, i) => {
    const plays = playsOf(games, flip ? 1 - i : i);
    const which = plays.length === 2 && portScore(p.known[1], plays[0], seen) + portScore(p.known[0], plays[1], seen) > portScore(p.known[0], plays[0], seen) + portScore(p.known[1], plays[1], seen) ? [1, 0] : [0, 1];
    return p.known.map((known, k) => {
      const mine = plays[which[k]] ?? plays[0];
      const { name, skin } = mine.at(-1);
      const tag = mine.findLast((x) => x.tag)?.tag;
      const on = seenOn(known, name);
      const why = [
        on.sets ? `${name} in ${on.sets} of ${on.played} set${on.played === 1 ? "" : "s"}` : on.on ? `plays ${name}` : null,
        plays.length === 1 && costumeScore(known, name, skin) > .5 ? "usual costume" : null,
        tag && tagScore(known, tag, seen(tag)) > .5 ? `tag ${tag}` : null,
      ].filter(Boolean);
      return why.length ? `${p.tags?.[k] ?? p.tag}: ${why.join(", ")}` : null;
    }).filter(Boolean);
  });
  return [...said, ...(started ? ["started on start.gg"] : [])].join("; ");
}

module.exports = { NAME, REPORT, MAYBE, who, characterScore, tagScore, partners, withTonight, flipOf, crossedOver, weigh, reasons };
