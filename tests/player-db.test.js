/**
 * The player database stays a file TSH can read back, and the app's own
 * additions never clobber what the operator typed.
 *
 * local_players.json is shared ground: each machine has its own, the operator
 * has hand-edited it for years, and the rollback plan is handing it back to
 * TSH. So the failures that matter are quiet ones —
 *
 *   - a field this app doesn't know about dropped on the first save;
 *   - TSH's odd-but-real shapes (`mains` as the string "{}", null prefix/name,
 *     the fresh-install `{}` stub) crashing a read or getting "fixed";
 *   - every save rewriting the whole file (non-ASCII unescaped, LF for CRLF),
 *     which turns one learned main into a 200-record diff;
 *   - start.gg data overwriting a pronoun or twitter typed by hand.
 *
 * Records here are synthetic; the real file stays out of the repo.
 */

const assert = require("assert");
const fs     = require("fs");
const os     = require("os");
const path   = require("path");

const { PlayerDb, serialize } = require("../app/lib/players/player-db");

let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err.stack.split("\n").slice(0, 3).join("\n       ")}`);
  }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "player-db-"));
let n = 0;
/** Write `records` the way TSH would (indent 2, ASCII-escaped, CRLF) and open it. */
function dbWith(records, { raw } = {}) {
  const file = path.join(dir, `players-${++n}.json`);
  fs.writeFileSync(file, raw ?? serialize(records, "\r\n"));
  return { file, db: new PlayerDb(file, { debounceMs: 1 }) };
}

const RECORDS = [
  {
    prefix: "Team1", gamerTag: "Ålpha", name: "Real Name", twitter: "alpha_tw", pronoun: "she/her",
    custom_textbox: "", mains: { ssbm: [["Fox", 2, ""], ["Falco", 0, ""]] },
    country_code: "US", state_code: "CA", some_future_tsh_field: { kept: true },
  },
  { prefix: null, gamerTag: "Bravo 🎮", name: null, twitter: "", pronoun: "", custom_textbox: "",
    mains: "{}", country_code: "", state_code: "" },
  { prefix: "", gamerTag: "Charlie", name: "", twitter: "", pronoun: "he/him", custom_textbox: "",
    mains: { ssbm: [] }, country_code: "", state_code: "" },
];

console.log("player-db");

test("an unchanged save is byte-identical to TSH's own file (escapes, CRLF, key order)", () => {
  const { file, db } = dbWith(RECORDS);
  const before = fs.readFileSync(file);
  db.saveNow();
  assert.strictEqual(Buffer.compare(before, fs.readFileSync(file)), 0);
  assert.ok(fs.readFileSync(file, "utf8").includes("\\u00c5lpha"), "non-ASCII escaped as Python does");
  assert.ok(fs.readFileSync(file, "utf8").includes("\\ud83c\\udfae"), "astral as a surrogate pair");
});

test("a change touches only its record; unknown fields round-trip", () => {
  const { file, db } = dbWith(RECORDS);
  db.learnSet(db.find({ tag: "Charlie" }), { chars: [{ name: "Marth", skin: 3 }], tag: "CHAR" });
  db.saveNow();
  const after = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepStrictEqual(after[0], RECORDS[0], "other records untouched, future field kept");
  assert.deepStrictEqual(after[1], RECORDS[1], "mains: \"{}\" left as TSH wrote it");
  assert.deepStrictEqual(after[2].learnedMains, [["Marth", 3]]);
  assert.deepStrictEqual(after[2].played, { chars: { Marth: { sets: 1, skins: { 3: 1 } } }, tags: { CHAR: 1 }, ids: [] });
});

test("the fresh-install {} stub and a missing file read as empty, and can be written to", () => {
  const stub = dbWith(null, { raw: "{}" });
  assert.strictEqual(stub.db.size, 0);
  stub.db.upsert({ playerId: 77, tag: "New" });
  stub.db.saveNow();
  assert.strictEqual(JSON.parse(fs.readFileSync(stub.file, "utf8"))[0].gamerTag, "New");
  const missing = new PlayerDb(path.join(dir, "nope", "players.json"));
  assert.strictEqual(missing.size, 0);
  assert.strictEqual(missing.find({ tag: "x" }), null);
});

test("find: start.gg id first, then prefix+tag, then bare tag — case-insensitive", () => {
  const { db } = dbWith(RECORDS);
  const alpha = db.find({ tag: "ålpha", prefix: "team1" });
  assert.strictEqual(alpha?.gamerTag, "Ålpha");
  assert.strictEqual(db.find({ tag: "Ålpha", prefix: "Other" }), alpha, "a new sponsor still finds them");
  db.upsert({ playerId: "123", tag: "Ålpha", prefix: "Team1" });
  assert.strictEqual(db.find({ playerId: 123, tag: "Renamed" }), alpha, "a tag change is followed by id");
  assert.strictEqual(db.find({ tag: "Bravo 🎮" })?.prefix, null, "null prefix tolerated");
});

test("upsert fills only what's missing — never a hand-typed field", () => {
  const { db } = dbWith(RECORDS);
  const rec = db.upsert({ playerId: "9", tag: "Charlie", prefix: "Sponsor" });
  assert.strictEqual(rec.pronoun, "he/him");
  assert.strictEqual(rec.prefix, "Sponsor", "empty prefix filled");
  db.upsert({ playerId: "9", tag: "Charlie", prefix: "OtherSponsor" });
  assert.strictEqual(rec.prefix, "Sponsor", "a set prefix is not overwritten");
  const fresh = db.upsert({ playerId: "10", tag: "Delta" });
  assert.deepStrictEqual(Object.keys(fresh).slice(0, 4), ["prefix", "gamerTag", "name", "mains"]);
  assert.strictEqual(db.size, 4);
});

/** Sets played, each on one character: play(db, rec, "Fox", 2) or play(db, rec, ["Fox", "Marth"]). */
const play = (db, rec, names, skin = 0, tag = null) => db.learnSet(rec, { chars: [names].flat().map((name) => ({ name, skin })), tag });

test("a player's sets open on what they play most; one pinned by hand stays first until it's unpinned", () => {
  const { file, db } = dbWith(RECORDS);
  const alpha = db.find({ tag: "Ålpha" });
  assert.deepStrictEqual(db.preferredMain(alpha), { name: "Fox", skin: 2 });
  db.setMain(alpha, { name: "Falco", skin: 3 });
  assert.deepStrictEqual(db.preferredMain(alpha), { name: "Falco", skin: 3 }, "set by hand, nothing learned");
  assert.deepStrictEqual(alpha.mains.ssbm, [["Falco", 3, ""], ["Fox", 2, ""]], "first, one entry per character, TSH's shape");
  for (let i = 0; i < 3; i++) play(db, alpha, "Sheik", 1);
  assert.deepStrictEqual(db.preferredMain(alpha), { name: "Falco", skin: 3 }, "whatever they play");
  db.flush();
  const reread = new PlayerDb(file);
  assert.deepStrictEqual(reread.preferredMain(reread.find({ tag: "Ålpha" })), { name: "Falco", skin: 3 }, "and after a restart");
  db.unpin(alpha);
  assert.deepStrictEqual(db.preferredMain(alpha), { name: "Sheik", skin: 1 }, "unpinned: the most played");
  play(db, alpha, "Marth", 0);
  assert.deepStrictEqual(db.preferredMain(alpha), { name: "Sheik", skin: 1 }, "one set on another doesn't change it");
  assert.deepStrictEqual(db.charactersOf(alpha).map((c) => [c.name, c.sets]), [["Sheik", 3], ["Marth", 1], ["Falco", 0], ["Fox", 0]]);
  play(db, alpha, "Marth", 2);
  play(db, alpha, "Marth", 2);
  assert.deepStrictEqual(db.preferredMain(alpha), { name: "Marth", skin: 2 }, "level: the one played last, in its last costume");
  assert.strictEqual(db.preferredMain(db.find({ tag: "Bravo 🎮" })), null, "mains: \"{}\" is no main");
  const bravo = db.find({ tag: "Bravo 🎮" });
  db.setMain(bravo, { name: "Peach", skin: 1 });
  assert.deepStrictEqual(bravo.mains, { ssbm: [["Peach", 1, ""]] }, "a record with TSH's \"{}\" gets a real mains list");
});

test("a pin from before becomes the first stored main, below what Slippi learns", () => {
  const { file, db } = dbWith([
    { ...RECORDS[0], pinnedMain: ["Sheik", 0] },
    { ...RECORDS[2], pinnedMain: ["Marth", 2], learnedMains: [["Fox", 0]] },
    RECORDS[1],
  ]);
  const alpha = db.find({ tag: "Ålpha" });
  assert.ok(!("pinnedMain" in alpha));
  assert.deepStrictEqual(alpha.mains.ssbm, [["Sheik", 0, ""], ["Fox", 2, ""], ["Falco", 0, ""]]);
  assert.deepStrictEqual(db.preferredMain(db.find({ tag: "Charlie" })), { name: "Fox", skin: 0 }, "learned beats the old pin");
  db.flush();
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.ok(saved.every((r) => !("pinnedMain" in r)), "and the file no longer has it");
  assert.deepStrictEqual(saved[1].mains.ssbm[0], ["Marth", 2, ""]);
});

test("learned mains: newest first, one entry per character, at most five", () => {
  const { db } = dbWith(RECORDS);
  const c = db.find({ tag: "Charlie" });
  for (const name of ["Fox", "Marth", "Peach", "Sheik", "Falco", "Puff"]) play(db, c, name);
  play(db, c, "Peach", 4);
  assert.deepStrictEqual(c.learnedMains, [["Peach", 4], ["Puff", 0], ["Falco", 0], ["Sheik", 0], ["Marth", 0]]);
  assert.strictEqual(db.charactersOf(c).length, 6, "and none is forgotten");
});

test("a set counts once for each character in it, with its costume and the name tag", () => {
  const { db } = dbWith(RECORDS);
  const c = db.find({ tag: "Charlie" });
  play(db, c, ["Fox", "Marth"], 1, "CHAR");
  play(db, c, "Marth", 3);
  assert.deepStrictEqual(c.played, { chars: { Fox: { sets: 1, skins: { 1: 1 } }, Marth: { sets: 2, skins: { 1: 1, 3: 1 } } }, tags: { CHAR: 1 }, ids: [] });
  play(db, db.find({ tag: "Ålpha" }), "Fox", 0, "CHAR");
  assert.strictEqual(db.tagSets("CHAR"), 2, "a tag two people play under is counted for both");
  assert.strictEqual(db.tagSets("NEW"), 0);
});

test("what the matching weighs: sets played, a list's say-so, LuckyStats and the pin", () => {
  const { db } = dbWith(RECORDS);
  const c = db.find({ tag: "Charlie" });
  const weights = (rec) => Object.fromEntries(db.knownOf(rec).characters.map((x) => [x.name, x.weight]));
  assert.deepStrictEqual(weights(null), {}, "nobody on the list");
  db.setLucky(c, ["Marth", "Fox", "Peach"]);
  assert.deepStrictEqual(weights(c), { Marth: 2, Fox: .7 }, "its first two");
  play(db, c, "Fox", 1);
  play(db, c, "Fox", 1);
  assert.deepStrictEqual(weights(c), { Fox: 2.7, Marth: 2 }, "on top of what they've played");
  db.setMain(c, { name: "Fox", skin: 1 });
  assert.strictEqual(weights(c).Fox, 4.7);
  assert.deepStrictEqual(db.knownOf(c).characters[0].skins, { 1: 2 });
  assert.deepStrictEqual(db.charactersOf(c).map((x) => x.name), ["Fox"], "LuckyStats' never shows as something they've played here");
  db.setLucky(c, []);
  assert.ok(!("lucky" in c));
});

test("characters added and taken off by hand", () => {
  const { db } = dbWith(RECORDS);
  const alpha = db.find({ tag: "Ålpha" });
  const names = () => db.charactersOf(alpha).map((c) => c.name);
  db.addCharacter(alpha, { name: "Pikachu", skin: 1 });
  db.addCharacter(alpha, { name: "Fox", skin: 0 });
  assert.deepStrictEqual(alpha.mains.ssbm, [["Fox", 2, ""], ["Falco", 0, ""], ["Pikachu", 1, ""]], "at the end, and one they have is left alone");
  play(db, alpha, "Falco");
  db.setMain(alpha, { name: "Pikachu", skin: 1 });
  assert.deepStrictEqual(names(), ["Pikachu", "Falco", "Fox"]);
  db.removeCharacter(alpha, "Pikachu");
  assert.deepStrictEqual(names(), ["Falco", "Fox"]);
  assert.ok(!db.charactersOf(alpha).some((c) => c.pinned), "the pin goes with it, and doesn't move to the next");
  db.removeCharacter(alpha, "Falco");
  assert.deepStrictEqual(names(), ["Fox"], "a played one goes with its count");
  const bravo = db.find({ tag: "Bravo 🎮" });
  db.removeCharacter(bravo, "Fox");
  assert.deepStrictEqual(db.charactersOf(bravo), [], "mains: \"{}\" is no list to take from");
});

test("what a set taught can be taken back whole", () => {
  const { db } = dbWith(RECORDS);
  const c = db.find({ tag: "Charlie" });
  play(db, c, "Fox", 1, "CHAR");
  const was = db.mainsOf(c);
  play(db, c, "Marth", 0, "CHAR");
  db.putMains(c, was);
  assert.strictEqual(db.mainsOf(c), was);
  assert.strictEqual(db.tagSets("CHAR"), 1);
});

test("flush writes only when something is pending", () => {
  const { file, db } = dbWith(RECORDS);
  fs.writeFileSync(file, "sentinel");
  db.flush();
  assert.strictEqual(fs.readFileSync(file, "utf8"), "sentinel", "no pending change, no write");
  db.update(db.find({ tag: "Charlie" }), { twitter: "c_tw" });
  db.flush();
  assert.strictEqual(JSON.parse(fs.readFileSync(file, "utf8"))[2].twitter, "c_tw");
  assert.ok(!fs.existsSync(`${file}.tmp`));
});

fs.rmSync(dir, { recursive: true, force: true });
console.log(failed === 0 ? "player-db: all passed" : `player-db: ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
