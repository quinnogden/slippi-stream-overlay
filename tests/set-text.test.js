/**
 * Loading a set puts the right text on the scoreboard, and the picker offers
 * the right sets first.
 *
 * The scoreboard's best-of and [L] are derived, not typed, so a wrong rule is
 * on every set of the night before anyone notices:
 *
 *   - the series runs flex (shown "Flex") outside top 6 and Bo5 in it, and "top
 *     6" is start.gg's lPlacement ≤ 6 — losers top 8 (7th) is Flex, losers
 *     quarters (5th) is Bo5; doubles has its own rule (Bo3, Bo5 from grand
 *     finals), so a doubles set never gets the singles one;
 *   - [L] goes on the grand-finals player who came up through losers, and on
 *     both players in the reset;
 *   - an operator override always wins.
 *
 * The picker is how the operator actually chooses what goes on stream (sets are
 * picked as they become playable, not from start.gg's stream queue), so
 * playable-first ordering is the feature, not a nicety.
 */

const assert = require("assert");
const { bestOfLabel, losersMarks, firstTo, setIsWon, normalizeSetRules, mergeSetRules, setRulesError } = require("../app/lib/scoreboard/set-text");
const { ScoreboardStore } = require("../app/lib/scoreboard/store");
const { loadPayload, pickerList, pickStatus } = require("../app/lib/event/set-model");
const { buildBracket } = require("../app/lib/event/bracket-model");
const { eventFrom } = require("./helpers/fake-startgg");

let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err.message}`);
  }
}

const graphOf = (cap, ev) => {
  const { phaseGroup, sets } = eventFrom(cap, ev);
  return buildBracket(sets, { phaseGroupId: phaseGroup.id });
};
const byName = (graph, name) => Object.values(graph.sets).filter((s) => s.name === name);

console.log("set-text");

test("best-of: Flex until the loser is guaranteed top 6, then Bo5", () => {
  assert.strictEqual(bestOfLabel({ lPlacement: 9 }), "Flex");
  assert.strictEqual(bestOfLabel({ lPlacement: 7 }), "Flex", "losers top 8 is not top 6");
  assert.strictEqual(bestOfLabel({ lPlacement: 6 }), "Bo5");
  assert.strictEqual(bestOfLabel({ lPlacement: 5 }), "Bo5");
  assert.strictEqual(bestOfLabel({ lPlacement: 2 }), "Bo5");
  assert.strictEqual(bestOfLabel({ lPlacement: null }), "Flex", "unknown placement is not top 6");
  assert.strictEqual(bestOfLabel({}), "Flex");
});

test("best-of on a real bracket: losers top 8 Flex, winners semis and losers quarters Bo5", () => {
  const g = graphOf("hundred-acres-49", "singles");
  for (const s of byName(g, "Winners Quarter-Final")) assert.strictEqual(bestOfLabel(s), "Flex");
  for (const s of byName(g, "Losers Round 3")) assert.strictEqual(bestOfLabel(s), "Flex");
  for (const s of byName(g, "Losers Round 4")) assert.strictEqual(bestOfLabel(s), "Flex", "losers top 8 (7th)");
  for (const s of byName(g, "Winners Semi-Final")) assert.strictEqual(bestOfLabel(s), "Bo5");
  for (const s of byName(g, "Losers Quarter-Final")) assert.strictEqual(bestOfLabel(s), "Bo5", "losers quarters (5th)");
  assert.ok(byName(g, "Losers Quarter-Final").length, "fixture has a losers quarter-final");
});

test("best-of: override wins, and the thresholds/labels are configurable", () => {
  assert.strictEqual(bestOfLabel({ lPlacement: 9 }, { override: "Bo5" }), "Bo5");
  assert.strictEqual(bestOfLabel({ lPlacement: 2 }, { override: "Bo3" }), "Bo3");
  assert.strictEqual(bestOfLabel({ lPlacement: 13 }, { topN: 16 }), "Bo5");
  assert.strictEqual(bestOfLabel({ lPlacement: 13 }, { topN: undefined }), "Flex", "undefined option keeps the default");
  assert.strictEqual(bestOfLabel({ lPlacement: 3 }, { topLabel: "Best of 5" }), "Best of 5");
  assert.strictEqual(bestOfLabel({ lPlacement: 3 }, { override: "None" }), "", "None: no label, so the overlays hide it");
  assert.strictEqual(bestOfLabel({ lPlacement: 2 }, { topN: 0 }), "Flex", "a switch point of 0 never switches");
  assert.strictEqual(bestOfLabel({ lPlacement: 7 }, { topN: 8, defaultLabel: "Bo3" }), "Bo5", "Bo3 into Bo5 from top 8");
  assert.strictEqual(bestOfLabel({ lPlacement: 9 }, { topN: 8, defaultLabel: "Bo3" }), "Bo3");
});

test("a set is won by its format: Bo3 at 2, Bo5 at 3, Flex at 2–0 or 3", () => {
  const won = (label, a, b) => setIsWon(label, [a, b]);
  assert.ok(won("Bo3", 2, 1) && won("Bo3", 0, 2) && !won("Bo3", 1, 1));
  assert.ok(won("Bo5", 3, 2) && !won("Bo5", 2, 0) && !won("Bo5", 2, 2));
  assert.ok(won("Flex", 2, 0) && won("Flex", 0, 2), "Flex: a 2–0 sweep ends it");
  assert.ok(!won("Flex", 2, 1) && !won("Flex", 1, 2), "Flex: at 1–1 it became a Bo5, so 2–1 goes on");
  assert.ok(won("Flex", 3, 1) && won("Flex", 2, 3));
  assert.ok(!won("", 5, 0) && !won("Best of whatever", 3, 0), "no format, no rule");
  assert.deepStrictEqual([firstTo("Flex", [1, 0]), firstTo("Flex", [1, 1]), firstTo("Bo3", [1, 1]), firstTo("", [1, 1])], [2, 3, 2, null],
    "what the dock's Report says it's first to");
});

test("the rules are checked and normalised; a saved flat rule from before the split is the singles rule", () => {
  assert.deepStrictEqual(normalizeSetRules({ topN: "8", defaultLabel: "Bo3", topLabel: "nope" }), {
    singles: { topN: 8, topLabel: "Bo5", defaultLabel: "Bo3" },
    doubles: { topN: 2, topLabel: "Bo5", defaultLabel: "Bo3" },
    autoReport: false,
  });
  const cur = normalizeSetRules({});
  assert.deepStrictEqual(mergeSetRules(cur, { doubles: { topN: 4 }, autoReport: true }).doubles, { topN: 4, topLabel: "Bo5", defaultLabel: "Bo3" });
  assert.deepStrictEqual(mergeSetRules(cur, { doubles: { topN: 4 } }).singles, cur.singles, "a change to one kind leaves the other");
  assert.strictEqual(setRulesError({ singles: { topN: 7 } }) !== null, true, "7 isn't a switch point");
  assert.strictEqual(setRulesError({ doubles: { defaultLabel: "Bo7" } }) !== null, true);
  assert.strictEqual(setRulesError({ autoReport: "yes" }) !== null, true);
  assert.strictEqual(setRulesError({ singles: { topN: 0, defaultLabel: "Bo3", topLabel: "Bo5" }, doubles: { topN: 2 }, autoReport: true }), null);
});

test("singles and doubles each follow their own rule: Flex into Bo5 at top 6, Bo3 into Bo5 at grand finals", () => {
  const store = new ScoreboardStore();
  for (const [ev, name, label] of [
    ["singles", "Winners Round 2", "Flex"], ["singles", "Losers Quarter-Final", "Bo5"],
    ["doubles", "Losers Final", "Bo3"], ["doubles", "Grand Final", "Bo5"],
  ]) {
    const g = graphOf("hundred-acres-49", ev);
    store.loadSet(loadPayload(g, byName(g, name)[0].id));
    assert.strictEqual(store.scoreboard().bestOfLabel, label, `${ev} ${name}`);
  }
  const g = graphOf("hundred-acres-49", "singles");
  store.loadSet(loadPayload(g, byName(g, "Grand Final")[0].id));
  assert.strictEqual(store.scoreboard().bestOfLabel, "Bo5");
  store.setDoubles(true);
  assert.strictEqual(store.scoreboard().bestOfLabel, "Bo5", "doubles by hand: the doubles rule");
  store.setSetRules({ doubles: { topN: 0 } });
  assert.strictEqual(store.scoreboard().bestOfLabel, "Bo3", "and its own switch");
});

test("[L]: grand final marks the losers-side player only; the reset marks both; other sets neither", () => {
  const g = graphOf("hundred-acres-49", "singles");
  const gf = loadPayload(g, byName(g, "Grand Final")[0].id);
  const gfr = loadPayload(g, byName(g, "Grand Final Reset")[0].id);
  const lf = loadPayload(g, byName(g, "Losers Final")[0].id);
  assert.ok(gf.isGrandFinal && !gf.isReset);
  assert.ok(gfr.isReset && !gfr.isGrandFinal);
  assert.deepStrictEqual(losersMarks(gf), [false, true]);
  assert.deepStrictEqual(losersMarks(gfr), [true, true]);
  assert.deepStrictEqual(losersMarks(lf), [false, false]);
});

test("[L]: per-side override wins; null leaves that side derived", () => {
  const g = graphOf("hundred-acres-49", "singles");
  const gf = loadPayload(g, byName(g, "Grand Final")[0].id);
  assert.deepStrictEqual(losersMarks(gf, [true, null]), [true, true]);
  assert.deepStrictEqual(losersMarks(gf, [null, false]), [false, false]);
});

test("load payload: entrants, players and seeds carried; a DQ's -1 starts the scoreboard at 0", () => {
  const g = graphOf("hundred-acres-49", "singles");
  const dq = Object.values(g.sets).find((s) => s.dq);
  const p = loadPayload(g, dq.id);
  assert.ok(p.sides.every((s) => s.score >= 0));
  assert.ok(p.sides.every((s) => s.entrantId && s.players.length === 1 && s.players[0].playerId));
  assert.ok(p.sides.every((s) => typeof s.seed === "number"));
  assert.strictEqual(loadPayload(g, "no-such-set"), null);
});

test("load payload: doubles entrants carry both players", () => {
  const g = graphOf("hundred-acres-48", "doubles");
  const p = loadPayload(g, byName(g, "Grand Final")[0].id);
  assert.ok(p.sides.every((s) => s.players.length === 2));
});

test("picker: playable sets first, then waiting; finished ones only on request", () => {
  const g = graphOf("hundred-acres-51", "singles");
  const list = pickerList(g);
  const statuses = list.map((x) => x.status);
  const firstWaiting = statuses.indexOf("waiting");
  assert.ok(firstWaiting > 0, "some playable sets come first");
  assert.ok(statuses.slice(0, firstWaiting).every((s) => s === "playable"));
  assert.ok(statuses.slice(firstWaiting).every((s) => s === "waiting"));
  // Winners Round 1 (loser finishes 9th) ahead of a playable quarter-final that
  // only exists because of byes.
  assert.strictEqual(list[0].roundName, "Winners Round 1");
  assert.ok(list.every((x) => x.status !== "playable" || x.names.every(Boolean)));

  const done = graphOf("hundred-acres-49", "singles");
  assert.strictEqual(pickerList(done).length, 0, "a finished bracket offers nothing by default");
  assert.strictEqual(pickerList(done, { includeDone: true }).length, Object.keys(done.sets).length);
});

test("pickStatus: live sets are their own group, ahead of waiting ones", () => {
  const g = graphOf("hundred-acres-51", "singles");
  const set = g.sets[pickerList(g)[0].setId];
  assert.strictEqual(pickStatus(set), "playable");
  assert.strictEqual(pickStatus({ ...set, state: "live" }), "live");
  assert.strictEqual(pickStatus({ ...set, state: "done" }), "done");
  // Make one set live and confirm it sorts after playable, before waiting.
  set.state = "live";
  const statuses = pickerList(g).map((x) => x.status);
  const live = statuses.indexOf("live");
  assert.ok(live > statuses.lastIndexOf("playable") && live < statuses.indexOf("waiting"));
});

console.log(failed === 0 ? "set-text: all passed" : `set-text: ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
