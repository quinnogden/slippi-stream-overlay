/**
 * match-check.js — the past games on this PC against the brackets they were
 * played in: how well hands-off would have named them, and what they say about
 * who plays what.
 *
 *   node scripts/match-check.js --measure         name every past set with the app's own code, night by night
 *   node scripts/match-check.js --learn           list the characters each player would gain
 *   node scripts/match-check.js --learn --write   …and save them, after copying the player list. The app must be closed
 *
 *   --replays <folder>   where the .slp files are (default: the folder above SLP_FOLDER, and everything in it)
 *   --tournament <slug>  one that isn't among the series' owner's own; can be given more than once
 *   --refresh            read start.gg again
 *
 * start.gg is only read. What was read is kept in data/match-check/ (not in
 * git), so only the first run is slow.
 *
 * Only sets matched for certain are used (match-check/pairs.js), and a set
 * counts once however often this is run (PlayerDb.learnSet, by set id).
 */

const fs = require("fs");
const path = require("path");

const args = process.argv.slice(2);
const has = (name) => args.includes(`--${name}`);
const valuesOf = (name) => args.flatMap((a, i) => (a === `--${name}` ? [args[i + 1]] : []));

const say = console.log.bind(console);
console.log = () => {}; // the app's own logging
const config = require("../config");
const StartggClient = require("../lib/startgg-client");
const { buildBracket } = require("../lib/event/bracket-model");
const { REPORT } = require("../lib/hands-off/evidence");
const { openSets, nameSet } = require("../lib/hands-off/match");
const { oldRule } = require("../lib/hands-off/trial");
const { createMainsLearning } = require("../lib/players/mains-learning");
const { PlayerDb } = require("../lib/players/player-db");
const { usersOf, charactersOf } = require("../lib/players/lucky-mains");
const { LuckyStatsClient } = require("../lib/stats/luckystats");
const { readGames } = require("./match-check/games");
const { readBrackets, rewind } = require("./match-check/brackets");
const { pairUp, inNight } = require("./match-check/pairs");

const DATA = path.join(__dirname, "..", "data");
const CACHE = path.join(DATA, "match-check");
const LEARNED = ["learnedMains", "played", "mainSetByHand"]; // what the app and the operator have added since: it would know the answers

const playersFile = () => config.PLAYERS_FILE ?? path.join(DATA, "local_players.json");

const NEVER = { debounceMs: 2 ** 31 - 1 }; // saved here, or not at all

/** A copy of the player list, with nothing on it that these very nights taught it. */
function barePlayers() {
  const file = path.join(CACHE, "players.json");
  const records = JSON.parse(fs.readFileSync(playersFile(), "utf8"));
  for (const r of records) for (const k of LEARNED) delete r[k];
  fs.writeFileSync(file, JSON.stringify(records));
  return new PlayerDb(file, NEVER);
}

/** What LuckyStats has everybody in these sets on, by start.gg player id: read once, like the brackets. */
async function luckyMains(pairs, gg) {
  const file = path.join(CACHE, "lucky.json");
  let have = {};
  try { if (!has("refresh")) have = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* the first run */ }
  const ids = [...new Set(pairs.flatMap((p) => p.event.sets).flatMap((s) => s.slots).flatMap((x) => x.entrant?.participants ?? []).map((p) => p.player?.id).filter(Boolean).map(String))];
  const todo = ids.filter((id) => !(id in have));
  const lucky = new LuckyStatsClient({ apiKey: config.LUCKYSTATS_KEY, imageDir: null });
  if (!todo.length || !lucky.enabled) return have;
  say(`Asking LuckyStats about ${todo.length} players`);
  const read = async (query, vars) => {
    const r = await gg.backgroundQuery(query, vars, { fallback: true });
    if (!r.ok) throw new Error(r.error);
    return r.data;
  };
  const users = await usersOf(read, todo);
  const playerOf = new Map([...users].map(([player, user]) => [user, player]));
  for (const id of todo) have[id] = [];
  for await (const part of charactersOf(lucky, [...users.values()].filter(Boolean))) {
    for (const [user, { chars }] of part) if (playerOf.has(user)) have[playerOf.get(user)] = chars.map((c) => c.name);
  }
  fs.writeFileSync(file, JSON.stringify(have));
  return have;
}

/** A past set as the store has one: the side with the lowest port on the left. */
function scoreboardOf({ event, set, games, low }) {
  const graph = buildBracket(event.sets);
  const sides = [low, 1 - low].map((slot) => ({ players: graph.entrants[String(set.slots[slot].entrant.id)].players }));
  return {
    setId: String(set.id), crew: null, sides,
    games: games.map((g) => {
      const people = g.ports.map((p) => (p.ports ?? [p.port]).map((port) => g.players.find((x) => x.port === port)));
      return { manual: false, winnerSide: g.won, characters: people.map((l) => l.map(({ name, skin }) => ({ name, skin }))),
        replay: { file: g.file, startMs: g.start, players: people.map((l) => l.map(({ port, tag }) => ({ port, ...(tag && { tag }) }))) } };
    }),
  };
}

/** The bracket as it was at a time (ms), as match.js takes it. */
function groupsAt(event, at) {
  const by = new Map();
  for (const s of rewind(event.sets, at / 1000)) by.set(String(s.phaseGroup?.id), [...(by.get(String(s.phaseGroup?.id)) ?? []), s]);
  return [...by].map(([id, sets]) => ({ id, graph: buildBracket(sets, { phaseGroupId: id }) }));
}

/** Put on the list what LuckyStats has everybody in these sets on. */
function addLucky(playerDb, pairs, lucky) {
  for (const { player } of pairs.flatMap((p) => p.event.sets).flatMap((s) => s.slots).flatMap((x) => x.entrant?.participants ?? [])) {
    if (player?.id && lucky[player.id]?.length) playerDb.setLucky(playerDb.upsert({ playerId: player.id, tag: player.gamerTag }), lucky[player.id]);
  }
}

const learnerOf = (playerDb) => createMainsLearning({ store: { on() {} }, playerDb, log() {} });

/** One set as hands-off goes through it: judged after each game until it has a name, and once more at the end. `without`: with the true set taken off the list. */
function nameIt({ event, set, games }, playerDb, pairOf, without = false) {
  const knownOf = (p) => playerDb.knownOf(playerDb.find(p));
  const out = { guess: null, sure: 0, old: null };
  for (const [i, g] of games.entries()) {
    // Whoever ran the desk often sent the result before the last game's file closed: as it stood just before.
    const sets = openSets(groupsAt(event, Math.min(g.end, set.completedAt * 1000 - 1000)), { knownOf, pairOf }).filter((s) => !without || s.setId !== String(set.id));
    if (i === 0) Object.assign(out, { listed: sets.some((s) => s.setId === String(set.id)), open: sets.length });
    out.old ??= oldRule(games[0].ports, sets);
    const now = nameSet(games[0].ports, sets, { games: games.slice(0, i + 1).map((x) => x.ports), since: games[0].start, until: games[0].end, seen: (tag) => playerDb.tagSets(tag) });
    if (!out.guess && now.set) Object.assign(out, { guess: now, game: i + 1 });
    const same = out.guess && now.options.find((o) => o.setId === out.guess.set.setId);
    out.sure = same && same.flip === out.guess.flip ? same.way : 0;
  }
  return out;
}

const nameOf = (s) => s.players.map((p) => p.tag).join(" vs ");
const pct = (n, of) => `${n} (${of ? Math.round((100 * n) / of) : 0}%)`;

function measure(pairs, kind, lucky) {
  const playerDb = barePlayers();
  addLucky(playerDb, pairs, lucky);
  const learner = learnerOf(playerDb);
  const n = { sets: 0, named: 0, first: 0, wrong: 0, sides: 0, reported: 0, badReport: 0, empty: 0, open: 0, notListed: 0, old: 0, oldWrong: 0 };
  const odd = [];
  let night = null;
  let tonight = new Map();
  for (const pair of pairs) {
    if (night !== pair.tournament.slug) { night = pair.tournament.slug; tonight = new Map(); }
    const sb = scoreboardOf(pair);
    if (pair.event.kind === kind) {
      const pairOf = (id) => tonight.get(id) ?? null;
      const { guess, game, sure, old, listed, open } = nameIt(pair, playerDb, pairOf);
      const lowOf = (set, flip) => set.entrantIds[flip ? 1 : 0];
      const truth = { setId: String(pair.set.id), low: String(pair.set.slots[pair.low].entrant.id) };
      if (old) {
        n.old++;
        if (old.setId !== truth.setId || String(pair.set.slots[old.flip ? 1 : 0].entrant.id) !== truth.low) n.oldWrong++;
      }
      n.sets++;
      n.open += open;
      if (!listed) n.notListed++;
      if (nameIt(pair, playerDb, pairOf, true).guess) n.empty++;
      if (guess) {
        n.named++;
        if (game === 1) n.first++;
        if (sure >= REPORT) n.reported++;
        const right = guess.set.setId === truth.setId;
        const flipped = right && lowOf(guess.set, guess.flip) !== truth.low;
        if (!right || flipped) {
          n[right ? "sides" : "wrong"]++;
          if (sure >= REPORT) n.badReport++;
          odd.push(`${pair.tournament.name}: ${pair.games[0].ports.map((p) => p.name).join(" vs ")} was ${pair.set.displayScore} (reported ${Math.round(pair.late / 1000)}s after); named ${nameOf(guess.set)}${flipped ? ", the wrong way round" : ""}, ${sure >= REPORT ? "and would have reported it" : "but wouldn't have reported it"} (${guess.why})`);
        }
      }
    }
    for (const [i, p] of (sb.sides[0].players.length === 2 ? sb.games.at(-1).characters : []).entries()) {
      tonight.set(String(pair.set.slots[i === 0 ? pair.low : 1 - pair.low].entrant.id), p.map((c) => c.name));
    }
    learner.commit(sb);
  }
  if (!n.sets) return;
  say(`\n${kind[0].toUpperCase()}${kind.slice(1)}: ${n.sets} sets, ${(n.open / n.sets).toFixed(1)} open at a time`);
  say(`  named                                   ${pct(n.named, n.sets)}, ${n.first} of them from game 1`);
  say(`  reported by itself                      ${pct(n.reported, n.sets)}`);
  say(`  named the wrong set, or players swapped ${n.wrong} and ${n.sides}; ${n.badReport} would have been reported`);
  say(`  named with its set taken off the list   ${pct(n.empty, n.sets)}`);
  say(`  not on start.gg's list yet at game 1    ${n.notListed}`);
  say(`  by the rule before this one             ${pct(n.old, n.sets)}, ${n.oldWrong} wrong`);
  for (const line of odd) say(`    ${line}`);
}

const listOf = (chars) => chars.filter((c) => c.sets).map((c) => `${c.name} ${c.sets}`).join(", ");

/**
 * The sets matched by time and score that the clues are sure were another's, or
 * played the other way round: too doubtful to learn from.
 */
function doubtful(pairs, lucky) {
  const playerDb = barePlayers();
  addLucky(playerDb, pairs, lucky);
  const learner = learnerOf(playerDb);
  return new Map(pairs.flatMap((pair) => {
    const { guess } = nameIt(pair, playerDb, () => null);
    if (guess && (guess.set.setId !== String(pair.set.id) || guess.set.entrantIds[guess.flip ? 1 : 0] !== String(pair.set.slots[pair.low].entrant.id))) return [[pair, guess]];
    learner.commit(scoreboardOf(pair));
    return [];
  }));
}

function learn(all, lucky) {
  const out = doubtful(all, lucky);
  // start.gg calls everyone who has closed their account the same thing.
  const gone = (p) => p.set.slots.some((x) => x.entrant.participants.some((y) => y.player?.gamerTag === "Deleted user"));
  const pairs = all.filter((p) => !out.has(p) && !gone(p));
  for (const [p, guess] of out) say(`Left out: ${p.tournament.name}, ${p.set.displayScore}. The clues say ${nameOf(guess.set)} (${guess.why})`);
  const playerDb = new PlayerDb(playersFile(), NEVER);
  const before = new Map(playerDb.byTag().map((r) => [playerDb.refOf(r), listOf(playerDb.charactersOf(r))]));
  const learner = learnerOf(playerDb);
  let sets = 0;
  for (const pair of pairs) if (learner.commit(scoreboardOf(pair)).length) sets++;
  const rows = playerDb.byTag().map((r) => ({ tag: r.gamerTag, isNew: !before.has(playerDb.refOf(r)), was: before.get(playerDb.refOf(r)) ?? "", is: listOf(playerDb.charactersOf(r)) }))
    .filter((r) => r.is !== r.was);
  say(`\n${sets} sets not counted yet, ${rows.length} players`);
  for (const r of rows) say(`  ${r.tag}${r.isNew ? " (new to the list)" : ""}: ${r.is}${r.was ? `   (was ${r.was})` : ""}`);
  return { playerDb, rows };
}

/** Whether the app is up: it holds the player list in memory, and would write over this. */
async function appIsUp() {
  try {
    const res = await fetch(`http://127.0.0.1:${config.BRIDGE_PORT}/api/identity`, { signal: AbortSignal.timeout(3000) });
    return (await res.json())?.app === "slippi-bridge";
  } catch { return false; }
}

async function main() {
  if (!has("measure") && !has("learn")) return void say(fs.readFileSync(__filename, "utf8").match(/\/\*\*([\s\S]*?)\*\//)[1].replace(/^ \* ?/gm, ""));
  if (has("write") && (await appIsUp())) throw new Error("The app is running and holds the player list. Close it first");
  fs.mkdirSync(CACHE, { recursive: true });
  const folder = valuesOf("replays")[0] ?? path.dirname(config.SLP_FOLDER);
  const games = await readGames(folder, path.join(CACHE, "games.json"), say);
  const gg = new StartggClient(config);
  const link = await gg.resolveShortLink(config.BRACKETS.shortLink);
  if (!link.ok) throw new Error(link.error);
  const tournaments = await readBrackets(gg, { from: link.slug, more: valuesOf("tournament"), cacheDir: CACHE, refresh: has("refresh"), say, since: games[0]?.start ?? 0,
    wanted: (at) => games.some((g) => inNight(g.start, at / 1000)) });
  const { pairs, unclear } = pairUp(games, tournaments);
  say(`${games.length} games, ${tournaments.length} tournaments: ${pairs.length} sets matched for certain, ${unclear} left out as unclear`);
  if (has("measure")) {
    const lucky = await luckyMains(pairs, gg);
    for (const kind of ["singles", "doubles"]) measure(pairs, kind, lucky);
  }
  if (!has("learn")) return;
  const { playerDb, rows } = learn(pairs, await luckyMains(pairs, gg));
  if (!has("write")) return void say("\nNothing was saved. Add --write to save it.");
  if (!rows.length) return;
  const file = playersFile();
  const backup = file.replace(/\.json$/, `.before-learning-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`);
  fs.copyFileSync(file, backup);
  playerDb.saveNow();
  say(`\nSaved. The list as it was: ${backup}`);
}

main().then(() => process.exit(0), (err) => { say(`Stopped: ${err.message}`); process.exit(1); });
