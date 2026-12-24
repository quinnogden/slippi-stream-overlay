/**
 * lucky-mains.js — who start.gg players are on LuckyStats, and the characters
 * it has them on: their main and, for some, a second.
 *
 * LuckyStats goes by start.gg *user* id, never player id: a player id isn't
 * refused, it answers with somebody else. And every answer is placed by the
 * user id it came back with, never by its position.
 *
 * Its `characterName` and `secondaryCharacter` are names; `mainCharacter` is a
 * number of its own.
 */

const { characterByName } = require("../char_map");
const { playerUsersQuery } = require("../event/queries");

const USERS_PAGE = 100; // players per start.gg read: 2 objects each
const ASK = 10;         // players per LuckyStats request

const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
const isId = (id) => /^[1-9]\d*$/.test(String(id));

/**
 * @param {(query: string, variables: object) => Promise<object>} read — start.gg's data, or throws
 * @param {string[]} playerIds
 * @returns {Promise<Map<string, string|null>>} player id → user id, null with no account
 */
async function usersOf(read, playerIds) {
  const users = new Map();
  for (const part of chunks([...new Set(playerIds.map(String))].filter(isId), USERS_PAGE)) {
    const data = await read(playerUsersQuery(part), {});
    part.forEach((id, i) => {
      const user = data?.[`p${i}`]?.user?.id;
      users.set(id, user != null ? String(user) : null);
    });
  }
  return users;
}

/**
 * @param {import("../stats/luckystats").LuckyStatsClient} lucky
 * @param {string[]} userIds
 * @param {{ step?: (done: number, of: number) => void }} [o]
 * @returns {AsyncGenerator<Map<string, { names: string[], chars: Array<{ codename: string, name: string }> }>>}
 *   a map per request, by user id: LuckyStats' names, and the ones that are characters here. Throws when LuckyStats doesn't answer
 */
async function* charactersOf(lucky, userIds, { step = () => {} } = {}) {
  let asked = 0;
  for (const part of chunks(userIds, ASK)) {
    asked += part.length;
    step(asked, userIds.length);
    const res = await lucky.players(part);
    if (!res.ok) throw new Error(`LuckyStats: ${res.error}`);
    yield new Map(res.data.players.map((p) => {
      const names = [...new Set([p?.characterName, p?.secondaryCharacter].filter((n) => typeof n === "string" && n))];
      return [String(p?.startggUserId), { names, chars: names.map((n) => characterByName(n)).filter(Boolean) }];
    }));
  }
}

module.exports = { usersOf, charactersOf };
