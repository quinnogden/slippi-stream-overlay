/**
 * evidence.js — how much one game says about who is playing it.
 *
 * Every clue is a number to add up: the log of how much likelier it is with
 * this player at the port than with just anybody. 0 says nothing either way.
 * Characters are weighed against how common they are, so a Pikachu says far
 * more than a Fox.
 *
 * `known` is PlayerDb.knownOf(): the characters a player has been seen on or
 * is listed with, in sets, and the name tags they've played under.
 *
 * Pure. Used by lib/players/mains-learning.js for which doubles partner a port was.
 */

// How often each character is played here: 1,809 singles games, 2025-26. The rest share RARE.
const COMMON = {
  Fox: .337, "Captain Falcon": .142, Sheik: .123, Peach: .103, Marth: .101, Falco: .079, Pikachu: .044,
  Luigi: .034, "Ice Climbers": .006, Zelda: .006, Jigglypuff: .005, Ganondorf: .005, Yoshi: .003, "Donkey Kong": .003,
};
const RARE = .002;

const TAG_FLOOR = .05; // a tag that's been seen, on somebody it's never been seen on
const CLEAR = 1;       // how much likelier (as a log) one way round has to be to say which partner is which

/** How much `character` says it's this player. */
function characterScore(known, character) {
  const usual = COMMON[character] ?? RARE;
  let sets = 0, on = 0;
  for (const c of known?.characters ?? []) {
    sets += c.weight;
    if (c.name === character) on += c.weight;
  }
  return Math.log((on + usual) / (sets + 1) / usual);
}

/** How much a name tag says it's this player: nothing for one nobody has been seen under. @param {number} seen — sets anybody played under it */
function tagScore(known, tag, seen) {
  if (!tag || !seen) return 0;
  return Math.log(((known?.tags?.[tag] ?? 0) + TAG_FLOOR) / (seen + 1) / TAG_FLOOR);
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

module.exports = { characterScore, tagScore, partners };
