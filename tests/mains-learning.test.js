/**
 * mains-learning.test.js
 *
 * What a player played, learned into the player DB at the end of their set
 * (app/lib/players/mains-learning.js), driven through the real game
 * modes, port map, store and PlayerDb — the path a set takes on stream.
 *
 * A wrong learned main is quiet and compounding: the next set opens on the
 * wrong character, and game 1's ports are matched against it, so the point
 * goes to the wrong player with nothing on the dock looking off. Pinned:
 *
 *   - what's learned is what each side played under the mapping the set
 *     *ended* with — a port swap made mid-game teaches the corrected players,
 *     not game 1's guess;
 *   - handwarmers and manual games teach nothing; nor does a typed name with no
 *     record, or a doubles team nobody can say which partner is which of;
 *   - report-then-load learns once;
 *   - and the loop closes: the next set opens on the learned main, and game
 *     1's ports are matched by character even with the players on "backwards"
 *     ports.
 *
 * And the Player list's Fill in characters (app/lib/players/fill-mains.js),
 * which writes the same field from LuckyStats: a player with a character is
 * never changed, a tag two people share is never used, and an answer goes to
 * the player it's about, whatever order it came in.
 *
 * Usage: node tests/mains-learning.test.js
 */

const assert = require("assert");
const fs     = require("fs");
const os     = require("os");
const path   = require("path");

const { ScoreboardStore } = require("../app/lib/scoreboard/store");
const { PortMap } = require("../app/lib/ports/port-map");
const { createState } = require("../app/lib/state");
const { createModes } = require("../app/lib/modes");
const { PlayerDb } = require("../app/lib/players/player-db");
const { createMainsLearning, mainsPlayed } = require("../app/lib/players/mains-learning");
const { createFillMains } = require("../app/lib/players/fill-mains");
const { CHAR_MAP, characterByName } = require("../app/lib/char_map");

const log = console.log.bind(console);
console.log = () => {};   // the modes' own logging; failures still print
console.warn = () => {};

let failed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
async function run([name, fn]) {
  try {
    await fn();
    log(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err.stack.split("\n").slice(0, 3).join("\n       ")}`);
  }
}

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "mains-learning-"));
let fileNo = 0;

const id = (codename) => Number(Object.keys(CHAR_MAP).find((k) => CHAR_MAP[k].codename === codename));
/** A slippi-js player entry. Port is 0-based, as slippi-js has it. */
const raw = (port, codename, skin = 0, teamId) => ({ playerIndex: port, characterId: id(codename), characterColor: skin, teamId });

function rig(records = []) {
  const file = path.join(TMP, `players-${++fileNo}.json`);
  fs.writeFileSync(file, JSON.stringify(records));
  const ctx = {
    store: new ScoreboardStore(),
    portMap: new PortMap(),
    state: createState(),
    io: { emit() {} },
    playerDb: new PlayerDb(file, { debounceMs: 5 }),
  };
  const modes = createModes(ctx);
  const learned = [];
  const learning = createMainsLearning({ store: ctx.store, playerDb: ctx.playerDb, log: (m) => learned.push(m) });
  return { ...ctx, modes, learning, learned };
}

/** The DB's learned mains for a start.gg player, as [name, skin] pairs. */
const learnedOf = (db, playerId) => db.find({ playerId })?.learnedMains ?? null;

/** The DB's preferred main, as event-service.js prefills it. */
function mainFromDb(db, playerId) {
  const rec = db.find({ playerId });
  const m = rec && db.preferredMain(rec);
  return m ? characterByName(m.name, m.skin) : null;
}

/** A load as event-service.js does one: close the outgoing set, then read the DB. */
function loadSingles(r, setId, left, right) {
  r.store.closeSet();
  r.store.loadSet({
    setId, roundName: "Winners Round 1", lPlacement: 17,
    sides: [
      { entrantId: `E-${left}`, players: [{ playerId: left, tag: left, main: mainFromDb(r.playerDb, left) }] },
      { entrantId: `E-${right}`, players: [{ playerId: right, tag: right, main: mainFromDb(r.playerDb, right) }] },
    ],
  });
}

const win = (r, port, isHandwarmer = false) => r.modes.onGameEnd({ winnerPlayerIndex: port, isHandwarmer });

log("mains-learning");

test("a port swap mid-game teaches the corrected players, not game 1's guess", () => {
  const r = rig();
  loadSingles(r, "1001", "Lefty", "Righty");          // nobody's main is known yet
  // Righty (Marth) is on port 1, Lefty (Fox) on port 4: positional puts Marth on the left.
  r.modes.onGameStart([raw(0, "marth"), raw(3, "fox", 2)]);
  assert.strictEqual(r.portMap.method, "positional");
  r.modes.swapPorts();                                 // the operator sees it and fixes it
  win(r, 3);                                           // Lefty's Fox takes game 1
  r.modes.onGameStart([raw(0, "sheik"), raw(3, "fox", 2)]);
  win(r, 0);                                           // Righty's Sheik takes game 2
  r.modes.onGameStart([raw(0, "jigglypuff"), raw(3, "pichu")]);
  win(r, 0, true);                                     // a handwarmer: nothing recorded
  assert.deepStrictEqual(r.store.scoreboard().sides.map((s) => s.score), [1, 1]);

  r.store.clearSet();                                  // the set leaves the scoreboard
  assert.deepStrictEqual(learnedOf(r.playerDb, "Lefty"), [["Fox", 2]]);
  // One game each on Marth and Sheik: the later one leads.
  assert.deepStrictEqual(learnedOf(r.playerDb, "Righty"), [["Sheik", 0], ["Marth", 0]]);
  assert.strictEqual(r.learned.length, 1);
});

test("the most-played character leads, with its latest costume", () => {
  const sb = {
    isDoubles: false,
    sides: [{ players: [{ tag: "A" }] }, { players: [{ tag: "B" }] }],
    games: [
      { winnerSide: 0, manual: false, characters: [[{ name: "Falco", skin: 0 }], [{ name: "Marth", skin: 1 }]] },
      { winnerSide: 1, manual: false, characters: [[{ name: "Fox", skin: 0 }], [{ name: "Marth", skin: 4 }]] },
      { winnerSide: 0, manual: false, characters: [[{ name: "Falco", skin: 3 }], [{ name: "Marth", skin: 4 }]] },
      { winnerSide: 0, manual: true, characters: null },
    ],
  };
  const [a, b] = mainsPlayed(sb);
  // Learned in this order, so the most-played ends up first in the DB.
  assert.deepStrictEqual(a.chars, [{ name: "Fox", skin: 0 }, { name: "Falco", skin: 3 }]);
  assert.deepStrictEqual(b.chars, [{ name: "Marth", skin: 4 }]);
});

test("report, then the next load: learned once", () => {
  const r = rig();
  let calls = 0;
  const learnSet = r.playerDb.learnSet.bind(r.playerDb);
  r.playerDb.learnSet = (...a) => { calls++; return learnSet(...a); };
  loadSingles(r, "1001", "Lefty", "Righty");
  r.modes.onGameStart([raw(0, "fox"), raw(1, "marth")]);
  win(r, 0);
  r.learning.commit(undefined, "reported");
  assert.strictEqual(calls, 2);
  loadSingles(r, "1002", "Lefty", "Other");
  assert.strictEqual(calls, 2, "loading the next set doesn't learn the reported one again");
  assert.strictEqual(r.learned.length, 1);

  // The app restarts with a reported set still on the scoreboard, and the next one is loaded.
  r.modes.onGameStart([raw(0, "fox"), raw(1, "peach")]);
  win(r, 0);
  r.learning.commit(undefined, "reported");
  const again = createMainsLearning({ store: r.store, playerDb: r.playerDb, log() {} });
  assert.deepStrictEqual(again.commit(), []);
  assert.strictEqual(r.playerDb.charactersOf(r.playerDb.find({ playerId: "Lefty" }))[0].sets, 2, "one for each set");
});

test("nothing is learned from manual games, doubles, or a typed name with no record", () => {
  const r = rig([{ prefix: "", gamerTag: "Known", name: "", mains: { ssbm: [] } }]);

  loadSingles(r, "1001", "Lefty", "Righty");
  r.store.bump(0, 1);                                  // the score typed in by hand
  r.store.bump(1, 1);
  r.store.clearSet();
  assert.strictEqual(learnedOf(r.playerDb, "Lefty"), null, "manual games carry no characters");

  r.store.loadSet({
    setId: "2001",
    sides: [
      { entrantId: "E1", players: [{ playerId: "D1", tag: "D1" }, { playerId: "D2", tag: "D2" }] },
      { entrantId: "E2", players: [{ playerId: "D3", tag: "D3" }, { playerId: "D4", tag: "D4" }] },
    ],
  });
  r.modes.onGameStart([raw(0, "fox", 0, 0), raw(1, "falco", 0, 0), raw(2, "marth", 0, 1), raw(3, "sheik", 0, 1)]);
  win(r, 0);
  r.store.clearSet();
  assert.ok(["D1", "D2", "D3", "D4"].every((p) => !r.playerDb.find({ playerId: p })),
    "four people nobody knows: which partner a port is would be a guess");

  // A manual set: names typed into the strip.
  r.store.setPlayer(0, 0, { tag: "Known" });
  r.store.setPlayer(1, 0, { tag: "Typo" });
  r.modes.onGameStart([raw(0, "peach"), raw(1, "samus")]);
  win(r, 1);
  const size = r.playerDb.size;
  r.store.clearSet();
  assert.deepStrictEqual(r.playerDb.find({ tag: "Known" }).learnedMains, [["Peach", 0]], "a typed name in the list learns");
  assert.strictEqual(r.playerDb.size, size, "a typed name that isn't doesn't become a player");
});

test("doubles teaches a team once it's clear which partner is which, and each under their own name tag", () => {
  const known = (tag, name) => ({ gamerTag: tag, prefix: "", startggPlayerId: tag, mains: { ssbm: [] }, learnedMains: name ? [[name, 0]] : [],
    ...(name && { played: { chars: { [name]: { sets: 6, skins: { 0: 6 } } }, tags: {} } }) });
  const r = rig([known("D1", "Fox"), known("D2", "Peach"), known("D3", "Fox"), known("D4", "Fox")]);
  r.store.loadSet({ setId: "2002", sides: [
    { entrantId: "E1", players: [{ playerId: "D1", tag: "D1" }, { playerId: "D2", tag: "D2" }] },
    { entrantId: "E2", players: [{ playerId: "D3", tag: "D3" }, { playerId: "D4", tag: "D4" }] },
  ] });
  // D2's Peach is on the team's lower port, D1's Fox under a tag; the other two are both Fox players.
  const replay = { file: "C:/x.slp" };
  r.modes.onGameStart([raw(0, "peach", 0, 0), { ...raw(1, "fox", 2, 0), nametag: "DEE" }, raw(2, "fox", 0, 1), raw(3, "marth", 0, 1)]);
  r.modes.onGameEnd({ winnerPlayerIndex: 0, isHandwarmer: false, replay });
  r.store.clearSet();
  const played = (tag) => r.playerDb.find({ playerId: tag }).played;
  assert.deepStrictEqual(played("D1"), { chars: { Fox: { sets: 7, skins: { 0: 6, 2: 1 } } }, tags: { DEE: 1 }, ids: ["2002"] });
  assert.deepStrictEqual(played("D2"), { chars: { Peach: { sets: 7, skins: { 0: 7 } } }, tags: {}, ids: ["2002"] });
  for (const p of ["D3", "D4"]) assert.deepStrictEqual(Object.keys(played(p).chars), ["Fox"], "either could have been the Marth");
});

test("the loop closes: the next set opens on the learned main and game 1 matches by character", () => {
  const r = rig();
  loadSingles(r, "1001", "Lefty", "Righty");
  r.modes.onGameStart([raw(0, "fox"), raw(1, "marth")]);  // positional, and right this time
  win(r, 0);
  r.modes.onGameStart([raw(0, "fox"), raw(1, "marth")]);
  win(r, 0);

  loadSingles(r, "1002", "Righty", "Lefty");              // they meet again, sides the other way
  const sb = r.store.scoreboard();
  assert.strictEqual(sb.sides[0].players[0].character.codename, "marth", "Righty opens on Marth");
  assert.strictEqual(sb.sides[1].players[0].character.codename, "fox", "Lefty opens on Fox");

  // Lefty's Fox on the lower port: positional would put him on the left.
  r.modes.onGameStart([raw(0, "fox"), raw(3, "marth")]);
  assert.strictEqual(r.portMap.method, "character");
  win(r, 0);
  assert.deepStrictEqual(r.store.scoreboard().sides.map((s) => s.score), [0, 1], "Lefty's win goes to Lefty's side");
});

/** start.gg and LuckyStats as Fill in characters asks them: two events' entrants, and mains by user id. */
function fillRig(records, { entrants = {}, mains, reverse = false, here = [], second = {}, enabled = true }) {
  const r = rig(records);
  const said = [];
  r.store.setTournament({ slug: "tournament/now", eventSlug: "tournament/now/event/singles" });
  const asked = [];
  const fill = createFillMains({
    playerDb: r.playerDb, store: r.store, event: { players: () => here }, emit() {}, log: (m) => said.push(m),
    startgg: { backgroundQuery: async (q, v) => {
      if (/tournamentOwner/.test(q)) return { ok: true, data: { tournament: { owner: { id: 1 } } } };
      if (/pastTournaments/.test(q)) return { ok: true, data: { tournaments: { nodes: [{ slug: "tournament/now" }, { slug: "tournament/before" }] } } };
      if (/playerUsers/.test(q)) return { ok: true, data: Object.fromEntries([...q.matchAll(/(p\d+): player\(id: (\d+)\)/g)].map(([, a, pid]) => [a, { id: pid, user: { id: `9${pid}` } }])) };
      const nodes = (entrants[v.slug] ?? []).map(([pid, tag]) => ({ participants: [{ gamerTag: tag, player: { id: pid, gamerTag: tag, user: { id: `9${pid}` } } }] }));
      return { ok: true, data: { tournament: { events: [{ entrants: { pageInfo: { totalPages: 1 }, nodes } }] } } };
    } },
    lucky: { enabled, players: async (ids) => {
      asked.push(...ids);
      if (r.down) return { ok: false, error: "no answer" };
      const players = ids.map((u) => ({ startggUserId: u, characterName: mains[u] ?? null, secondaryCharacter: second[u] ?? null }));
      return { ok: true, data: { players: reverse ? players.reverse() : players } };
    } },
  });
  const done = async () => {
    fill.start();
    while (fill.snapshot().running) await new Promise((go) => setTimeout(go, 2));
    return fill.snapshot().result;
  };
  const mainOf = (tag) => r.playerDb.preferredMain(r.playerDb.find({ tag }))?.name ?? null;
  return Object.assign(r, { fill, done, mainOf, asked, said });
}

test("fill in characters: each answer lands on its own player, and nobody who has a character is changed", async () => {
  const r = fillRig([
    { gamerTag: "Ann", prefix: "", mains: { ssbm: [] } },
    { gamerTag: "Bo", prefix: "", mains: { ssbm: [] }, startggPlayerId: "22" },
    { gamerTag: "Cy", prefix: "", mains: { ssbm: [["Marth", 2, ""]] }, startggPlayerId: "33" },
    { gamerTag: "Di", prefix: "", mains: { ssbm: [] }, learnedMains: [["Falco", 1]], startggPlayerId: "44" },
    { gamerTag: "Ed", prefix: "", mains: { ssbm: [] } },
  ], {
    entrants: { before: [["11", "ann"], ["33", "Cy"], ["44", "Di"]] },
    mains: { 911: "Fox", 922: "Game & Watch", 933: "Peach", 944: "Peach" },
    reverse: true,
  });
  const result = await r.done();
  assert.strictEqual(result.error, null);
  assert.deepStrictEqual(["Ann", "Bo", "Cy", "Di", "Ed"].map(r.mainOf), ["Fox", "Mr. Game & Watch", "Marth", "Falco", null]);
  assert.deepStrictEqual(r.asked.sort(), ["911", "922"], "only the ones with no character are looked up");
  assert.strictEqual(r.playerDb.find({ tag: "Ann" }).startggPlayerId, "11", "and the start.gg id is kept with it");
  assert.deepStrictEqual(result.notFound, ["Ed"]);
  r.playerDb.learnSet(r.playerDb.find({ tag: "Ann" }), { chars: [{ name: "Sheik", skin: 0 }] });
  assert.strictEqual(r.mainOf("Ann"), "Sheik", "a set played on stream comes before it: it isn't a pin");
});

test("fill in characters: a tag two people share is never used", async () => {
  const none = { prefix: "", mains: { ssbm: [] } };
  const r = fillRig([
    { ...none, gamerTag: "Sam" },                                             // two Sams have entered
    { ...none, gamerTag: "Kit" }, { ...none, gamerTag: "Kit", prefix: "X" },  // two Kits on the list
    { ...none, gamerTag: "Old" }, { gamerTag: "New", prefix: "", mains: { ssbm: [["Fox", 0, ""]] }, startggPlayerId: "77" }, // Old's player is on the list as New
  ], {
    entrants: { now: [["55", "Sam"], ["66", "Kit"], ["77", "Old"]], before: [["56", "Sam"]] },
    mains: { 955: "Fox", 956: "Marth", 966: "Peach", 977: "Yoshi" },
  });
  const result = await r.done();
  assert.deepStrictEqual(result.filled, []);
  assert.deepStrictEqual([...result.shared].sort(), ["Kit", "Kit", "Old", "Sam"]);
  assert.deepStrictEqual(["Sam", "Kit", "Old", "New"].map(r.mainOf), [null, null, null, "Fox"]);
});

test("an event's players are looked up as they turn up, each once: a main for those with none, and a second one beside what they've played", async () => {
  const known = (tag, id) => ({ gamerTag: tag, prefix: "", mains: { ssbm: [["Marth", 2, ""]] }, startggPlayerId: id });
  const here = [{ playerId: "11", tag: "Ann", prefix: "" }, { playerId: "22", tag: "Bo", prefix: "" }];
  const r = fillRig([known("Bo", "22"), known("Zed", "99")], { here, mains: { 911: "Fox", 922: "Marth", 933: "Peach" }, second: { 911: "Falco", 922: "Pikachu" } });
  r.down = true;
  await r.fill.lookUp();
  assert.deepStrictEqual([r.mainOf("Ann"), r.fill.snapshot().result], [null, null], "nothing said on the dock when it doesn't answer");
  await r.fill.lookUp();
  assert.strictEqual(r.asked.length, 2, "nor is it asked again at once");

  here.push({ playerId: "44", tag: "Zed", prefix: "" }); // another Zed than the one on the list
  const s = fillRig([known("Bo", "22"), known("Zed", "99")], { here, mains: { 911: "Fox", 922: "Pikachu", 933: "Peach", 944: "Ness" }, second: { 911: "Falco" } });
  await s.fill.lookUp();
  const chars = (tag) => s.playerDb.knownOf(s.playerDb.find({ tag })).characters.map((c) => c.name);
  assert.deepStrictEqual([chars("Ann"), chars("Bo")], [["Fox", "Falco"], ["Marth", "Pikachu"]]);
  assert.deepStrictEqual(s.playerDb.charactersOf(s.playerDb.find({ tag: "Bo" })).map((c) => c.name), ["Marth"], "LuckyStats' word is weighed, not listed");
  assert.deepStrictEqual(chars("Zed"), ["Marth"]);
  here.push({ playerId: "33", tag: "Cy", prefix: "" });
  await s.fill.lookUp();
  await s.fill.lookUp();
  assert.deepStrictEqual(s.asked, ["911", "922", "944", "933"], "each once, and nobody who isn't entered");

  const off = fillRig([], { here, mains: {}, enabled: false });
  await off.fill.lookUp();
  assert.deepStrictEqual([off.asked, off.said], [[], []], "no key: not a word");
});

(async () => {
  for (const t of tests) await run(t);
  fs.rmSync(TMP, { recursive: true, force: true });
  log(failed === 0 ? "mains-learning: all passed" : `mains-learning: ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
