/**
 * stand-ins.js — the offline app's world, shared by screenshots.js (the
 * README's images) and ../bair-showcase/ (the Bair pages, played by hand).
 *
 * The scrubbed hundred-acres-51 capture (tests/fixtures/startgg/) with its
 * "Player<n>" tags renamed to invented ones and served by tests' fake start.gg,
 * a throwaway player file in the OS temp folder, start.gg's stats queries
 * answered from invented records, and luckystats stood in for by its scrubbed
 * fixture. No network, and app/data/ and stats-cache/ are never written.
 */

const fs   = require("fs");
const os   = require("os");
const path = require("path");

const REPO = path.resolve(__dirname, "..", "..", "..");

// ── The capture, renamed ──────────────────────────────────────────────────────
// Seed → tag, as the images have always shown them; the capture's "Player<n>"
// numbering isn't seed order, so SEED_TAG says which n holds each seed.
const SEED_NAMES = {
  1: "Thistle", 2: "Bramble", 3: "Juniper", 4: "Wrenfield", 5: "Mossback", 6: "Pinecone",
  7: "Cobblestone", 8: "Larkspur", 9: "Heronwood", 10: "Fennel", 11: "Emberly", 12: "Hazelnut",
  13: "Marten", 14: "Tamarack", 15: "Bluebell", 16: "Driftwood", 17: "Saltmarsh", 18: "Willowby",
  19: "Quillfeather", 20: "Sagebrush", 21: "Briarpatch", 22: "Acorn", 23: "Bracken", 24: "Kestrel",
  25: "Cloverleaf", 26: "Alderman", 27: "Lichen", 28: "Hollowlog", 29: "Fernhollow",
};
const SEED_TAG = {
  1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 10, 8: 7, 9: 12, 10: 8, 11: 13, 12: 17, 13: 11, 14: 9, 15: 15,
  16: 16, 17: 18, 18: 14, 19: 23, 20: 20, 21: 21, 22: 24, 23: 28, 24: 25, 25: 19, 26: 22, 27: 29, 28: 27, 29: 26,
};
const TAG = { 30: "Sparrow", 31: "Thornbury", 32: "Osprey" };   // doubles only
for (const [seed, n] of Object.entries(SEED_TAG)) TAG[n] = SEED_NAMES[seed];
const PREFIX = ["TRAIL", "CAMP", "RNGR", "GROVE", "MOSS", "PEAK", "FERN", "LODGE", "CREEK"];   // Team1…

const CAPTURE = "screenshots-51";
const capture = fs.readFileSync(path.join(REPO, "tests", "fixtures", "startgg", "hundred-acres-51.final.json"), "utf8")
  .replace(/\bPlayer(\d+)\b/g, (m, n) => TAG[n] ?? m)
  .replace(/\bTeam(\d+)\b/g, (m, n) => PREFIX[n - 1] ?? m);
// fake-startgg reads tests/fixtures/startgg/<name>.json; hand it the renamed
// copy instead of writing one into the fixtures.
const readFileSync = fs.readFileSync;
fs.readFileSync = function (file, ...rest) {
  return String(file).endsWith(`${CAPTURE}.json`) ? capture : readFileSync.call(this, file, ...rest);
};
const { fakeStartgg, rewind } = require(path.join(REPO, "tests", "helpers", "fake-startgg.js"));

// ── The player file ───────────────────────────────────────────────────────────
const MAINS = {
  Thistle: ["Fox", 0], Bramble: ["Marth", 0], Juniper: ["Pikachu", 0], Wrenfield: ["Falco", 0],
  Mossback: ["Peach", 0], Pinecone: ["Yoshi", 0], Cobblestone: ["Sheik", 0], Larkspur: ["Captain Falcon", 0],
  Heronwood: ["Jigglypuff", 0], Fennel: ["Ice Climbers", 0], Emberly: ["Samus", 0], Hazelnut: ["Luigi", 0],
  Marten: ["Dr. Mario", 0], Tamarack: ["Ganondorf", 0], Bluebell: ["Zelda", 0], Driftwood: ["Link", 0],
  Saltmarsh: ["Donkey Kong", 0], Willowby: ["Young Link", 0], Quillfeather: ["Mewtwo", 0], Sagebrush: ["Ness", 0],
  Briarpatch: ["Roy", 0], Acorn: ["Pichu", 0], Bracken: ["Kirby", 0], Kestrel: ["Falco", 1],
  Cloverleaf: ["Mario", 0], Alderman: ["Bowser", 0], Lichen: ["Mr. Game & Watch", 0], Hollowlog: ["Fox", 2],
  Fernhollow: ["Marth", 2],
};
const PRONOUN = { Thistle: "he/him", Bramble: "she/her", Mossback: "she/her", Kestrel: "he/him", Juniper: "they/them" };

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "offline-app-"));
const playersFile = path.join(TMP, "players.json");
fs.writeFileSync(playersFile, JSON.stringify(Object.entries(MAINS).map(([tag, [main, skin]]) => ({
  prefix: "", gamerTag: tag, name: "", pronoun: PRONOUN[tag] ?? "", mains: { ssbm: [[main, skin, ""]] },
})), null, 2));

// ── The side panel's stats ────────────────────────────────────────────────────
// Invented, and kept roughly consistent with each other: the two Grand Final
// players' past placements and their head-to-head.
const GF_AT = 1790907283;                                  // the capture's Grand Final start
const weeksAgo = (w) => GF_AT - w * 7 * 86400;
// [tournament, placement, entrants, weeks ago], newest first.
const PLACEMENTS = {
  Thistle: [["Hundred Acres #50", 1, 38, 1], ["Hundred Acres #49", 2, 41, 2], ["Hundred Acres #48", 1, 36, 3],
            ["Saltmarsh Showdown 3", 5, 112, 4], ["Hundred Acres #46", 1, 40, 5]],
  Bramble: [["Hundred Acres #50", 2, 38, 1], ["Hundred Acres #49", 1, 41, 2], ["Hundred Acres #48", 3, 36, 3],
            ["Hundred Acres #46", 2, 40, 5], ["Timberline Open 2", 4, 57, 14]],
};
// Thistle vs Bramble, newest first: [tournament, round, Thistle's games, Bramble's, weeks ago].
const H2H = [
  ["Hundred Acres #50", "Grand Final", 3, 1, 1],
  ["Hundred Acres #49", "Grand Final Reset", 1, 3, 2],
  ["Hundred Acres #49", "Grand Final", 2, 3, 2],
  ["Hundred Acres #49", "Winners Final", 3, 1, 2],
  ["Hundred Acres #48", "Winners Semi-Final", 2, 1, 3],
  ["Hundred Acres #46", "Grand Final", 3, 0, 5],
  ["Hundred Acres #45", "Losers Final", 2, 3, 6],
  ["Hundred Acres #43", "Winners Final", 1, 3, 8],
  ["Hundred Acres #42", "Grand Final", 3, 2, 9],
  ["Hundred Acres #40", "Winners Semi-Final", 2, 0, 11],
  ["Timberline Open 2", "Losers Quarter-Final", 1, 2, 14],
].map(([tournament, round, t, b, w], i) => ({
  id: 990001 + i, tournament, round, games: [t, b], at: weeksAgo(w) + 6 * 3600 - i * 600,
  entrants: [9900010 + i * 10 + 1, 9900010 + i * 10 + 2], winner: t > b ? 0 : 1,
}));

// Player id → tag, from the renamed capture.
const TAG_OF = {};
for (const s of Object.values(JSON.parse(capture).phaseGroupSets).flat()) {
  for (const slot of s.slots ?? []) {
    for (const p of slot.entrant?.participants ?? []) if (p.player?.id) TAG_OF[p.player.id] = p.gamerTag;
  }
}

/**
 * start.gg's stats queries (lib/stats/queries.js), answered: the player cards
 * from PLACEMENTS plus each player's run through this event from the capture,
 * the histories and head-to-head pills from H2H. Anything else is refused, as
 * fake-startgg does.
 */
function statsAnswers(eventSets) {
  const pidOf = (tag) => Object.keys(TAG_OF).find((id) => TAG_OF[id] === tag);
  const pair = [pidOf("Thistle"), pidOf("Bramble")];
  return async (q, vars = {}) => {
    if (q.includes("recentStandings")) {
      const data = {};
      for (const [, i, id] of q.matchAll(/p(\d+): player\(id: (\d+)\)/g)) {
        data[`p${i}`] = {
          id, user: { id: `77${id}` },
          recentStandings: (PLACEMENTS[TAG_OF[id]] ?? []).map(([name, placement, numEntrants, w], n) => ({
            placement, isFinal: true,
            container: { id: 980000 + n, name: "Melee Singles", numEntrants, startAt: weeksAgo(w), isOnline: false, tournament: { name } },
          })),
        };
      }
      // The run: this event's sets finished before the Grand Final began.
      if (q.includes("ev: event(")) {
        data.ev = { id: 100006, type: 1, sets: { nodes: eventSets().filter((s) => s.state === 3 && s.completedAt < GF_AT) } };
      }
      return { ok: true, data };
    }
    if (q.includes("playerSets")) {
      const nodes = !pair.includes(String(vars.id)) || vars.page > 1 ? [] : H2H.map((s) => ({
        id: s.id, winnerId: s.entrants[s.winner], completedAt: s.at, state: 3, displayScore: "",
        event: { id: s.id, startAt: s.at, videogame: { id: 1 } },
        slots: s.entrants.map((e, side) => ({ entrant: { id: e, participants: [{ player: { id: pair[side] } }] } })),
      }));
      return { ok: true, data: { player: { id: vars.id, sets: { pageInfo: { total: nodes.length, totalPages: 1 }, nodes } } } };
    }
    if (/s\d+: set\(id:/.test(q)) {
      const data = {};
      for (const [, i, id] of q.matchAll(/s(\d+): set\(id: (\d+)\)/g)) {
        const s = H2H.find((x) => String(x.id) === id);
        if (!s) continue;
        data[`s${i}`] = {
          id: s.id, completedAt: s.at, fullRoundText: s.round, winnerId: s.entrants[s.winner],
          event: { name: "Melee Singles", startAt: s.at, isOnline: false, tournament: { name: s.tournament } },
          slots: s.entrants.map((e, side) => ({ entrant: { id: e }, standing: { stats: { score: { value: s.games[side] } } } })),
        };
      }
      return { ok: true, data };
    }
    return { ok: false, error: "screenshots: query not answered" };
  };
}

/**
 * luckystats.gg, stood in for by the scrubbed fixture tests/ use: renamed
 * Region, a rank in it, and a closer projection than the fixture's 96%. No
 * images — the class shows as text and the Region gets its pin, as when they
 * can't be saved.
 */
function luckyStandIn() {
  const fixture = readFileSync(path.join(REPO, "tests", "fixtures", "luckystats", "pair.json"), "utf8");
  return {
    enabled: true,
    async players(ids) {
      const body = JSON.parse(fixture);
      body.players = body.players.slice(0, ids.length).map((p, i) => ({
        ...p, startggUserId: ids[i], regionRank: [3, 7][i],
        displayRegion: { ...p.displayRegion, name: "Timberline Melee" },
      }));
      body.matchup.order = ids;
      body.matchup.winProbability.glickoOnly = { player1: 0.614, player2: 0.386 };
      return { ok: true, data: body };
    },
    badge: async () => null,
    regionArt: async () => null,
  };
}

const EVENT = "tournament/hundred-acres-51/event/melee-singles-flex-bo5";

module.exports = { CAPTURE, capture, EVENT, fakeStartgg, rewind, readFileSync, TMP, playersFile, statsAnswers, luckyStandIn };
