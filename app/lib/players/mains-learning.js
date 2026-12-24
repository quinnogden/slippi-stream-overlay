/**
 * Mains learning — what each player actually played, from Slippi, into the
 * player DB, so the next set they're in opens on the right character and the
 * port map has something to match game 1 against.
 *
 * The set's game list is the buffer. Each recorded game carries the
 * characters each side played, attributed with the port map *at game end*
 * (game-end.js), and Switch Sides moves them with the sides — so by the end of
 * the set the list already reflects every correction made during it. Nothing
 * is learned per game: a mapping fixed in game 2 would otherwise leave game 1's
 * guess in the DB.
 *
 * Committed once the set is over: when it's reported, and when it leaves the
 * scoreboard (another set loaded, or cleared). Committing the same set twice
 * is skipped, so report-then-load learns once, and so does a restart between them.
 *
 * What is never learned:
 *   - handwarmers (game-end.js doesn't record them) and manual games (± or a
 *     score carried in on load: no characters);
 *   - doubles, unless it's clear which partner was on which port: that falls
 *     back to port order, and a wrong guess would teach one player their
 *     partner's character (evidence.js partners());
 *   - a typed name with no DB record: a manual set's names aren't start.gg's,
 *     and a typo shouldn't become a player;
 *   - a crew battle: it stays out of the normal flow (and has no game list);
 *   - a set the app named (lib/hands-off/) that leaves without being reported:
 *     nobody has said it was theirs.
 *
 * It's one set in the player's counts, however many games it had
 * (PlayerDb.learnSet). A character pinned in the dock's Player list stays the
 * one their sets open on.
 */

const { partners } = require("../hands-off/evidence");

/** One slot's characters this set, ordered least played first (ties: the one played last goes last), and its name tag. */
function slotPlayed(games, side, slot) {
  const seen = new Map(); // name → { name, skin, count, last }
  let tag = null;
  games.forEach((g, n) => {
    const c = !g.manual && g.characters?.[side]?.[slot];
    if (!c?.name) return;
    const e = seen.get(c.name) ?? { name: c.name, skin: 0, count: 0, last: -1 };
    e.count++;
    e.last = n;
    e.skin = Number(c.skin) || 0;
    seen.set(c.name, e);
    tag = g.replay?.players?.[side]?.[slot]?.tag ?? tag;
  });
  const chars = [...seen.values()]
    .sort((a, b) => a.count - b.count || a.last - b.last)
    .map(({ name, skin }) => ({ name, skin }));
  return { chars, tag };
}

/**
 * What each player played this set.
 * @param {object} sb — store.scoreboard()
 * @param {import("./player-db").PlayerDb} [playerDb] — what tells doubles partners apart; without it they're left out
 * @returns {Array<{ side: 0|1, player: object, chars: Array<{ name: string, skin: number }>, tag: string|null }>}
 */
function mainsPlayed(sb, playerDb = null) {
  if (!sb || sb.crew) return [];
  return sb.sides.flatMap((side, i) => {
    const slots = side.players.map((_, slot) => slotPlayed(sb.games, i, slot));
    if (slots.length === 1) return slots[0].chars.length ? [{ side: i, player: side.players[0], ...slots[0] }] : [];
    if (!playerDb || slots.length !== 2 || slots.some((s) => !s.chars.length)) return [];
    const who = partners(
      slots.map((s) => ({ characters: s.chars.map((c) => c.name), tag: s.tag })),
      side.players.map((p) => playerDb.knownOf(playerDb.find(p))),
      (tag) => playerDb.tagSets(tag),
    );
    return who ? slots.map((s, slot) => ({ side: i, player: side.players[who[slot]], ...s })) : [];
  });
}

/**
 * @param {{ store: import("../scoreboard/store").ScoreboardStore,
 *           playerDb: import("./player-db").PlayerDb,
 *           log?: (msg: string) => void }} deps
 */
function createMainsLearning({ store, playerDb, log = (m) => console.log(`[players] ${m}`) }) {
  let lastKey = null;

  /**
   * Learn from a finished set.
   * @param {object} [sb] — the set; default the one on the scoreboard now
   * @param {string} [why] — for the log
   * @returns {Array<{ tag: string, mains: string[] }>} what was learned
   */
  function commit(sb = store.scoreboard(), why = "set over") {
    const played = mainsPlayed(sb, playerDb);
    if (!played.length) return [];
    const key = JSON.stringify([sb.setId, played.map((p) => [p.player.playerId, p.player.tag, p.chars, p.tag])]);
    if (key === lastKey) return [];
    lastKey = key;

    const learned = [];
    for (const { player, chars, tag } of played) {
      const who = { playerId: player.playerId, tag: player.tag, prefix: player.prefix };
      // A start.gg player is upserted (they have an id to key on); a typed
      // name is only matched.
      const rec = player.playerId != null ? playerDb.upsert(who) : playerDb.find(who);
      if (!rec) continue;
      if (!playerDb.learnSet(rec, { chars, tag, setId: sb.setId })) continue;
      learned.push({ tag: player.tag, mains: [...chars].reverse().map((c) => c.name) });
    }
    if (learned.length) log(`Learned mains (${why}): ${learned.map((l) => `${l.tag} → ${l.mains.join(", ")}`).join("; ")}`);
    return learned;
  }

  // The outgoing set, handed over just before another replaces it.
  store.on("set-closing", (sb) => (sb.byApp && !sb.reported ? [] : commit(sb, "set replaced")));

  return { commit };
}

module.exports = { createMainsLearning, mainsPlayed };
