/**
 * side-panel.test.js
 *
 * The side panel (overlays/side-panel/) run headlessly against the real
 * store, the real overlay channel and the real overlay client — every state
 * it sees is one the app would send, built from a captured tournament.
 *
 * Two families of failure, both of which look healthy on stream:
 *
 * **The rotation flashing the logo.** Slot 0 is always the tournament logo,
 * and a rotation restart starts from slot 0. Loading a set is not one update
 * but several (the scoreboard, then the stats saying "loading", then the
 * cards, then the head-to-head), and each can change which slots have
 * content. Restarting on every change flashed the logo 3–5 times per set
 * load. The rule: restart only when the panel ON SCREEN has dropped out —
 * and then it must restart, or that panel is stranded under the next one.
 *
 * **A healthy-looking card with the wrong numbers on it.** The stats are keyed
 * by start.gg player id and must be oriented against the columns as they are
 * NOW (Switch Sides moves the players, not the stats); a record for any other
 * pair — the previous set's, answered late — must show nothing; a set
 * reported as a bare winner reads W/L on the winner's side; doubles shows no
 * player cards or head-to-head.
 *
 * **The panel open onto no camera** when the Wii on stream has none, or closed
 * over the camera when it has one.
 *
 * **The stats cards stuck on one look, or on screen twice.** Last Game must
 * take its next look each time it comes on, and both stats cards stand down
 * while the stats popup itself is up.
 *
 * Usage: node tests/side-panel.test.js
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const { ScoreboardStore } = require("../app/lib/scoreboard/store");
const { Setups, MAIN } = require("../app/lib/setups/setups");
const { createOverlayChannel } = require("../app/lib/overlay/channel");
const { loadPayload } = require("../app/lib/event/set-model");
const { buildBracket } = require("../app/lib/event/bracket-model");
const N = require("../app/lib/stats/normalize");
const { buildSetView } = require("../app/lib/set-stats/set-view");
const { eventFrom } = require("./helpers/fake-startgg");
const { loadOverlay, fakeIo, texts, sleep, fire } = require("./helpers/overlay-sandbox");

let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err.stack.split("\n").slice(0, 4).join("\n       ")}`);
  }
}

// ── Real material: a captured singles event and its doubles event ────────────

const singles = eventFrom("hundred-acres-49", "singles");
const graph = buildBracket(singles.sets, { phaseGroupId: singles.phaseGroup.id });
const setNamed = (g, name) => Object.values(g.sets).find((s) => s.name === name).id;
const GRAND_FINAL  = loadPayload(graph, setNamed(graph, "Grand Final"));   // Player1 vs Player2
const LOSERS_FINAL = loadPayload(graph, setNamed(graph, "Losers Final"));  // Player2 vs Player3
const doublesEv = eventFrom("hundred-acres-49", "doubles");
const dgraph = buildBracket(doublesEv.sets, { phaseGroupId: doublesEv.phaseGroup.id });
const DOUBLES = loadPayload(dgraph, Object.keys(dgraph.sets)[0]);

const pidsOf = (payload) => payload.sides.map((s) => s.players[0].playerId);

// A real luckystats.gg answer (scrubbed), for start.gg users 9001 and 9002.
const LUCKY_PAIR = () => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "luckystats", "pair.json"), "utf8"));

/** The snapshot's `lucky` section for a pair, through the real normalizer. */
function luckyFor(payload, { pair = null } = {}) {
  const [a, b] = pidsOf(payload);
  const { ratings, matchup } = N.luckyFromResponse(LUCKY_PAIR(), { 9001: a, 9002: b });
  // As lib/stats/index.js leaves them: luckystats' image urls swapped for the app's copies.
  for (const r of Object.values(ratings)) {
    r.badge = r.classKey ? `/assets/luckystats/class-${r.classKey}.svg` : null;
    r.regionIcon = r.regionImage ? "/assets/luckystats/region-0123456789abcdef.jpg" : null;
    delete r.classSvg;
    delete r.regionImage;
  }
  return { players: pair ?? [a, b], state: "done", ratings, matchup };
}

/**
 * A `player_stats` snapshot as lib/stats/index.js emits it for a pair. The
 * runs and the event's finished sets are the real normalizers over the
 * captured event; the histories and the head-to-head (start.gg reads that
 * aren't captured) are written in the documented shape.
 */
function statsFor(payload, { cards = "done", h2h = "done", wins = [22, 8], h2hPair = null, lucky = null, rivalry = null } = {}) {
  const [a, b] = pidsOf(payload);
  const player = (pid, i) => ({
    playerId: pid,
    name: payload.sides[i].players[0].tag,
    state: cards,
    history: cards === "done" ? [{ tournament: `Hundred Acres #${48 - i}`, event: "Melee Singles", placement: 1 + i, entrants: 30 }] : [],
    run: cards === "done" ? N.runFromEventSets(singles.sets, pid) : [],
  });
  return {
    enabled: true,
    event: { id: "1", slug: "tournament/x/event/y", name: "Melee Singles", singles: true },
    players: { [a]: player(a, 0), [b]: player(b, 1) },
    h2h: {
      players: h2hPair ?? [b, a],   // deliberately not in column order
      state: h2h,
      wins: h2h === "done" ? { [a]: wins[0], [b]: wins[1] } : {},
      total: h2h === "done" ? wins[0] + wins[1] : 0,
      rivalry,
      recent: h2h === "done" ? [
        { tournament: "HA #48", round: "Grand Final", completedAt: 1789701909, winner: a, scores: { [a]: 3, [b]: 1 } },
        { tournament: "HA #37", round: "Winners Final", completedAt: 1781000000, winner: b, scores: { [a]: null, [b]: null } },
      ] : [],
    },
    lucky: lucky === true ? luckyFor(payload) : lucky,
    completedSets: { state: "done", sets: N.completedFromEventSets(singles.sets).slice(0, 12) },
    updatedAt: 0,
  };
}

/**
 * A Slippi game recorded on the scoreboard, and the stats popup's numbers for
 * the set rebuilt through the real set-view.js. Each port's numbers are
 * game-stats.js's shape, written out (reading .slp files is set-stats' to check).
 */
const portStats = (port, o = {}) => ({ port, characterId: 2, costume: 0, kills: 4, damage: 400, opk: 5, dpo: 18, neutral: 20, counter: 5,
  punish: 70, combo: 6, earliest: 90, avgkill: 110, lcancel: 85, ipm: 400, sd: 0, stocksLeft: 2, maxDeficit: 0, ...o });
function playGame(store, winnerSide, file) {
  const read = { ok: true, complete: true, stageId: 31, seconds: 200, players: {
    0: portStats(0, winnerSide === 0 ? {} : { stocksLeft: 0, kills: 2 }),
    3: portStats(3, { characterId: 9, ...(winnerSide === 1 ? {} : { stocksLeft: 0, kills: 2 }) }) } };
  store.recordGame({ winnerSide, replay: { file, players: [[{ port: 0 }], [{ port: 3 }]] } });
  played.set(file, read);
  store.setSetStats(buildSetView(store.scoreboard(), (f) => played.get(f)));
}
const played = new Map();

/** Wait until `cond()` holds, rather than a fixed sleep. */
async function until(cond, what, ms = 1000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return;
    await sleep(2);
  }
  assert.fail(`timed out waiting for: ${what}`);
}

/** The store, the channel and the page, with `payload` on the scoreboard. */
async function setup(payload, stats = statsFor(payload), { camera = true } = {}) {
  const store = new ScoreboardStore({ setText: { topN: 8, topLabel: "Bo5", defaultLabel: "Flex" } });
  store.setTournament({ name: "Hundred Acres #49", eventName: "Melee Singles", eventSlug: "tournament/x/event/y" });
  store.loadSet(payload);
  const { io, nsps } = fakeIo();
  const setups = new Setups();
  setups.add({ id: MAIN, name: "Main", store });
  setups.setOnAir(MAIN, [], camera);
  const channel = createOverlayChannel({ io, setups });
  if (stats) channel.emit("player_stats", stats);
  const page = await loadOverlay({ page: "side-panel", nsps });
  await until(() => page.window.SidePanel && page.window.SidePanel.rotator._current, "ready → rotation started");
  const sp = page.window.SidePanel;

  // Every panel that actually fades in, and every restart.
  const transitions = [];
  const restarts = [];
  const origTo = sp.rotator._transitionTo.bind(sp.rotator);
  sp.rotator._transitionTo = (id, done) => { transitions.push(id); return origTo(id, done); };
  const origRestart = sp.rotator.restart.bind(sp.rotator);
  sp.rotator.restart = () => { restarts.push(1); return origRestart(); };

  /** A change in the store, carried to the page as the app carries it. */
  const settle = () => sleep(15);
  return { store, setups, channel, page, sp, transitions, restarts, settle };
}

const visibleText = (page, sel) => texts(page.$(sel));
const plain = (v) => JSON.parse(JSON.stringify(v)); // the page's arrays are another realm's

(async () => {
  console.log("side-panel");

  // ── Rotation ───────────────────────────────────────────────────────────────

  await test("the rotation starts on the logo and every panel with content is in it", async () => {
    const { sp } = await setup(GRAND_FINAL);
    assert.strictEqual(sp.rotator._current, "logo-primary");
    assert.deepStrictEqual(plain(sp.rotator._slots),
      ["logo-primary", "player-1", "player-2", "recent-sets", "logo-sponsor", "completed-sets"]);
  });

  await test("steady: the same state and stats again disturb nothing", async () => {
    const { store, channel, transitions, restarts, settle } = await setup(GRAND_FINAL);
    channel.emit("player_stats", statsFor(GRAND_FINAL));
    store.setCasters([{ tag: "Mic" }]); // another section changing
    await settle();
    assert.deepStrictEqual(transitions, []);
    assert.strictEqual(restarts.length, 0);
  });

  /** A set load as the app delivers it: the scoreboard, then the stats module's three emits. */
  async function loadSetBurst({ store, channel, settle }, payload) {
    store.loadSet(payload);
    await settle();
    channel.emit("player_stats", statsFor(payload, { cards: "loading", h2h: "loading" }));
    await settle();
    channel.emit("player_stats", statsFor(payload, { h2h: "loading" }));
    await settle();
    channel.emit("player_stats", statsFor(payload, { wins: [5, 9] }));
    await settle();
  }

  await test("loading a set with the logo on screen never flashes the logo again", async () => {
    const env = await setup(GRAND_FINAL);
    await loadSetBurst(env, LOSERS_FINAL);
    await sleep(30);
    assert.strictEqual(env.transitions.filter((t) => t === "logo-primary").length, 0, `transitions: ${env.transitions}`);
    assert.strictEqual(env.restarts.length, 0);
    assert.ok(env.sp.rotator._slots.includes("recent-sets"), "the new pair's head-to-head joined the rotation");
  });

  await test("loading a set with a player card on screen restarts once (that card can't stay up)", async () => {
    const env = await setup(GRAND_FINAL);
    env.sp.rotator._advance(); // → player-1
    await sleep(30);
    assert.strictEqual(env.sp.rotator._current, "player-1");
    env.transitions.length = 0;
    await loadSetBurst(env, LOSERS_FINAL);
    await sleep(30);
    assert.ok(env.restarts.length >= 1, "player-1 dropped out of the rotation but it never restarted — it would be stranded on screen");
    assert.strictEqual(env.transitions.filter((t) => t === "logo-primary").length, 1, `transitions: ${env.transitions}`);
    // Stranded panels: after the restart only the visible panel may be showing.
    const shown = ["#panel-player-1", "#panel-player-2", "#panel-recent-sets", "#panel-completed-sets", ".logo-sponsor"]
      .filter((sel) => env.page.$(sel).style.opacity === "1" || env.page.$(sel).getAnimations().length > 0);
    assert.deepStrictEqual(shown, [], "a panel other than the visible one is still on screen");
  });

  await test("Switch Sides changes no slot, so it moves nothing in the rotation", async () => {
    const env = await setup(GRAND_FINAL);
    env.sp.rotator._advance();
    await sleep(30);
    env.transitions.length = 0;
    env.store.switchSides();
    await env.settle();
    assert.deepStrictEqual(env.transitions, []);
    assert.strictEqual(env.restarts.length, 0);
  });

  // ── What the panels say ────────────────────────────────────────────────────

  await test("the head-to-head is oriented by player id, and Switch Sides flips it", async () => {
    const env = await setup(GRAND_FINAL);
    assert.ok(visibleText(env.page, "#panel-recent-sets").includes("22 – 8"),
      `tally ${visibleText(env.page, "#panel-recent-sets")} — want 22 – 8 (Player1 left)`);
    env.store.switchSides();
    await env.settle();
    assert.ok(visibleText(env.page, "#panel-recent-sets").includes("8 – 22"), "after Switch Sides the tally didn't follow the players");
    const names = env.page.$$("#panel-recent-sets .h2h-name").map((n) => n.textContent);
    assert.deepStrictEqual(names, ["Player2", "Player1"]);
  });

  await test("a set reported as a bare winner reads W/L on the winner's side", async () => {
    const env = await setup(GRAND_FINAL);
    const pills = env.page.$$("#panel-recent-sets .recent-set-pill");
    const labels = pills.map((p) => p.querySelectorAll(".pill-score-val").map((x) => x.textContent));
    assert.deepStrictEqual(labels, [["3", "1"], ["L", "W"]]);
  });

  await test("another pair's head-to-head, or one still loading, shows nothing", async () => {
    const env = await setup(GRAND_FINAL);
    const [a] = pidsOf(GRAND_FINAL);
    env.channel.emit("player_stats", statsFor(GRAND_FINAL, { h2hPair: [a, "424242"] }));
    await env.settle();
    assert.strictEqual(env.sp.h2hView(), null, "a record for a different pair was drawn under these names");
    assert.ok(!env.sp.rotator._slots.includes("recent-sets"));
    env.channel.emit("player_stats", statsFor(GRAND_FINAL, { h2h: "loading" }));
    await env.settle();
    assert.strictEqual(env.sp.h2hView(), null);
  });

  await test("player cards carry the scoreboard's tag, prefix and character, and the run from the event", async () => {
    const env = await setup(LOSERS_FINAL);
    env.store.setCharacter(0, 0, { codename: "falco", name: "Falco", skin: 0 });
    await env.settle();
    assert.deepStrictEqual(visibleText(env.page, "#panel-player-1 .player-identity"), ["Team1 ", "Player2", "FALCO"]);
    const runRows = env.page.$$("#panel-player-1 .run-list .panel-pill");
    assert.strictEqual(runRows.length, Math.min(5, N.runFromEventSets(singles.sets, pidsOf(LOSERS_FINAL)[0]).length));
    assert.ok(runRows.length > 0);
  });

  await test("the head-to-head's rivalry line: a run of three or more by name, else how long they've been meeting", async () => {
    const [a, b] = pidsOf(GRAND_FINAL);
    const note = () => env.page.$("#panel-recent-sets .h2h-note")?.textContent ?? null;
    const rivalry = (streak, events = 6) => statsFor(GRAND_FINAL, { rivalry: { streak, events, firstAt: 1561939200, lastAt: 1789701909 } });
    const env = await setup(GRAND_FINAL, rivalry({ player: b, n: 4 }));
    const tagOf = (pid) => GRAND_FINAL.sides.find((sd) => String(sd.players[0].playerId) === String(pid)).players[0].tag;
    assert.strictEqual(note(), `${tagOf(b)} has won the last 4`);
    env.channel.emit("player_stats", rivalry({ player: a, n: 2 }));
    await env.settle();
    assert.strictEqual(note(), "30 sets at 6 events since 2019", "a run of two was called a streak");
    env.channel.emit("player_stats", rivalry({ player: a, n: 2 }, 1));
    await env.settle();
    assert.strictEqual(note(), null, "a line with nothing to say was drawn");
  });

  // ── luckystats.gg ──────────────────────────────────────────────────────────

  const pct = (p) => `${(p * 100).toFixed(1)}%`;

  await test("the win projection sits on the head-to-head, only with luckystats for this pair", async () => {
    const env = await setup(GRAND_FINAL, statsFor(GRAND_FINAL, { lucky: true }));
    assert.ok(env.page.$("#panel-recent-sets .prob-bar"), "no probability bar on the head-to-head");
    assert.strictEqual(env.page.$("#panel-recent-sets .lucky-credit").style.display, "");
    const [a] = pidsOf(GRAND_FINAL);
    env.channel.emit("player_stats", statsFor(GRAND_FINAL, { lucky: luckyFor(GRAND_FINAL, { pair: [a, "424242"] }) }));
    await env.settle();
    assert.strictEqual(env.sp.projectionView(), null, "another pair's projection was drawn under these names");
    assert.ok(env.page.$("#panel-recent-sets .prob-bar") === null, "a bar was drawn for another pair");
    assert.strictEqual(env.page.$("#panel-recent-sets .lucky-credit").style.display, "none", "credited data that isn't there");
    assert.ok(env.sp.rotator._slots.includes("recent-sets"), "the record went with the projection");
  });

  await test("the win projection is oriented by player id, and Switch Sides flips it", async () => {
    const env = await setup(GRAND_FINAL, statsFor(GRAND_FINAL, { lucky: true }));
    const p = LUCKY_PAIR().matchup.winProbability.glickoOnly; // player1 is the left column's player
    const shown = () => env.page.$$("#panel-recent-sets .prob-pct").map((el) => el.textContent);
    const elo = () => env.page.$$("#panel-recent-sets .prob-elo-val").map((el) => el.textContent);
    const [e1, e2] = LUCKY_PAIR().players.map((pl) => String(Math.round(pl.elo)));
    assert.deepStrictEqual(shown(), [pct(p.player1), pct(p.player2)]);
    assert.deepStrictEqual(elo(), [e1, e2], "each player's Elo isn't under their percentage");
    assert.strictEqual(env.page.$("#panel-recent-sets .prob-bar").style["--p"], pct(p.player1));
    env.store.switchSides();
    await env.settle();
    assert.deepStrictEqual(shown(), [pct(p.player2), pct(p.player1)], "after Switch Sides the projection didn't follow the players");
    assert.deepStrictEqual(elo(), [e2, e1], "after Switch Sides the Elo didn't follow the players");
    assert.strictEqual(env.page.$("#panel-recent-sets .prob-bar").style["--p"], pct(p.player2));
  });

  await test("two players who have never met get no head-to-head card, even with a projection", async () => {
    const env = await setup(GRAND_FINAL, statsFor(GRAND_FINAL, { wins: [0, 0], lucky: true }));
    assert.ok(env.sp.projectionView(), "the projection is there to show");
    assert.ok(!env.sp.rotator._slots.includes("recent-sets"), "a head-to-head with no sets joined the rotation");
  });

  await test("player cards: the Lucky Rank under the character, class and region boxed beside the tag — credited, and none of it without luckystats", async () => {
    const env = await setup(GRAND_FINAL, statsFor(GRAND_FINAL, { lucky: true }));
    assert.deepStrictEqual(visibleText(env.page, "#panel-player-1 .player-rank"), ["#167"]);
    assert.deepStrictEqual(visibleText(env.page, "#panel-player-1 .player-lucky"), ["Class", "Regional Threat", "Region", "Region A Melee", "#2"]);
    assert.deepStrictEqual(visibleText(env.page, "#panel-player-2 .player-rank"), ["#355"]);
    assert.strictEqual(env.page.$("#panel-player-1 .lucky-icon.region img").src, "/assets/luckystats/region-0123456789abcdef.jpg");
    assert.strictEqual(env.page.$("#panel-player-1 .lucky-icon.class img").src, "/assets/luckystats/class-regional-threat.svg");
    assert.strictEqual(env.page.$("#panel-player-1 .lucky-credit").style.display, "");
    // Their best rating in words (the fixture's DEF+ 152), never its name; 41 games is too few to rate.
    assert.strictEqual(env.page.$("#panel-player-1 .player-skill").textContent, "52% harder to kill than the average player");
    assert.strictEqual(env.page.$("#panel-player-2 .player-skill").style.display, "none", "a rating from too few games was shown");
    assert.deepStrictEqual([...env.sp.skillLine({ neu: 105, opk: 110, def: 98, ovr: 131 })],
      ["Takes ", "1.3×", " as many stocks per stock lost as the average player"], "no standout: the overall rating");
    assert.strictEqual(env.sp.skillLine({ neu: 90, opk: 101, def: 99, ovr: 95 }), null, "a player was rated below average on stream");
    env.channel.emit("player_stats", statsFor(GRAND_FINAL));
    await env.settle();
    assert.strictEqual(env.page.$("#panel-player-1 .player-skill").style.display, "none");
    assert.deepStrictEqual(visibleText(env.page, "#panel-player-1 .player-rank"), []);
    assert.deepStrictEqual(visibleText(env.page, "#panel-player-1 .player-lucky"), []);
    assert.strictEqual(env.page.$("#panel-player-1 .player-lucky").style.display, "none", "an empty box was left on the card");
    assert.strictEqual(env.page.$("#panel-player-1 .lucky-credit").style.display, "none", "credited data that isn't there");
  });

  await test("player cards: the region rank beside the region's name, and a pin for a region with no artwork", async () => {
    const lucky = luckyFor(GRAND_FINAL);
    const [a, b] = pidsOf(GRAND_FINAL);
    lucky.ratings[a].regionRank = 1;
    Object.assign(lucky.ratings[b], { rank: null, className: null, badge: null, region: "Region A", regionIcon: null });
    const env = await setup(GRAND_FINAL, statsFor(GRAND_FINAL, { lucky }));
    assert.deepStrictEqual(visibleText(env.page, "#panel-player-1 .player-lucky"), ["Class", "Regional Threat", "Region", "Region A Melee", "#1"]);
    // Unranked, on no public Region: no rank, no class row, the region with a pin.
    assert.deepStrictEqual(visibleText(env.page, "#panel-player-2 .player-rank"), []);
    assert.deepStrictEqual(visibleText(env.page, "#panel-player-2 .player-lucky"), ["Region", "Region A"]);
    assert.ok(env.page.$("#panel-player-2 .lucky-icon.region.none"), "no pin where the artwork would be");
  });

  await test("player cards: whatever luckystats lacks takes no room — no rank line, row, box or broken image", async () => {
    const lucky = luckyFor(GRAND_FINAL);
    const [a, b] = pidsOf(GRAND_FINAL);
    Object.assign(lucky.ratings[a], { className: null, badge: null, region: null, regionIcon: null, regionRank: null });
    Object.assign(lucky.ratings[b], { rank: null, region: null, regionIcon: null });
    const env = await setup(GRAND_FINAL, statsFor(GRAND_FINAL, { lucky }));
    // A rank and nothing else: the rank, the credit, and no box.
    assert.deepStrictEqual(visibleText(env.page, "#panel-player-1 .player-rank"), ["#167"]);
    assert.strictEqual(env.page.$("#panel-player-1 .player-lucky").style.display, "none", "an empty box was left beside the tag");
    assert.strictEqual(env.page.$("#panel-player-1 .lucky-credit").style.display, "");
    // A class and nothing else: no rank line, and the box holds the one row.
    assert.strictEqual(env.page.$("#panel-player-2 .player-rank").style.display, "none", "an empty rank line was left");
    assert.deepStrictEqual(visibleText(env.page, "#panel-player-2 .player-lucky"), ["Class", "Ranked"]);
    // A badge that fails to load leaves its slot empty, not a broken image.
    fire(env.page.$("#panel-player-2 .lucky-icon.class img"), "error");
    assert.ok(env.page.$("#panel-player-2 .lucky-icon.class img") === null, "a broken badge was left on the card");
    assert.ok(env.page.$("#panel-player-2 .lucky-icon.class.none"));
  });

  await test("Just Finished is the event's real finished sets, newest first", async () => {
    const env = await setup(GRAND_FINAL);
    const rows = env.page.$$("#panel-completed-sets .completed-set-pill");
    assert.strictEqual(rows.length, 8);
    assert.deepStrictEqual(texts(rows[0]).filter((t) => /Player/.test(t)), ["Player2", "Player1"]);
  });

  await test("with no player camera the surface closes over the cutout and there's room for more; the card on screen stays, and the camera opens it again", async () => {
    const env = await setup(GRAND_FINAL);
    const rows = (sel) => env.page.$$(sel).length;
    const now = () => [env.page.document.body.classList.contains("tall"), rows("#panel-completed-sets .completed-set-pill"), rows("#panel-player-1 .run-list .panel-pill")];
    const open = now();
    assert.deepStrictEqual([open[0], open[1]], [false, 8]);
    env.sp.rotator._advance(); // → player-1
    await sleep(30);
    env.transitions.length = 0;
    env.setups.setOnAir(MAIN, [], false);
    await until(() => now()[0], "the panel tall");
    assert.deepStrictEqual(now().slice(0, 2), [true, 11]);
    assert.ok(now()[2] >= open[2]);
    env.setups.setOnAir(MAIN);
    await until(() => !now()[0], "open again");
    assert.deepStrictEqual(now(), open);
    assert.deepStrictEqual([env.sp.rotator._current, env.transitions, env.restarts.length], ["player-1", [], 0]);
    // A page that loads while there's none starts tall.
    const late = await setup(GRAND_FINAL, undefined, { camera: false });
    assert.ok(late.page.document.body.classList.contains("tall"));
    assert.strictEqual(late.page.$$("#panel-completed-sets .completed-set-pill").length, 11);
  });

  await test("doubles: no player cards, no head-to-head and no win projection", async () => {
    // luckystats for the very ids in the columns: only the doubles shape keeps it off.
    const env = await setup(DOUBLES, { ...statsFor(GRAND_FINAL), players: {}, h2h: null, lucky: luckyFor(DOUBLES) });
    assert.deepStrictEqual(plain(env.sp.rotator._slots), ["logo-primary", "logo-sponsor", "completed-sets"]);
    assert.strictEqual(env.sp.projectionView(), null);
  });

  await test("crew battle: the logos and the two rosters only — the player in lit, the eliminated greyed", async () => {
    const env = await setup(GRAND_FINAL); // the stats for the set before stay sent
    env.store.startCrew({ stocksEach: 3, teams: [
      { name: "ACRES", members: [{ tag: "Zodd" }, { tag: "Redd", main: { codename: "falco", name: "Falco", skin: 0 } }] },
      { name: "SALTY", members: [{ tag: "Nav" }, { tag: "Yung John" }] },
    ] });
    const ids = env.store.scoreboard().crew.teams.map((t) => t.members.map((m) => m.id));
    env.store.crewPick(0, ids[0][0]);
    env.store.crewPick(1, ids[1][0]);
    env.store.crewApplyGame({ winnerSide: 0, winnerStocks: 2,
      characters: [[{ codename: "fox", name: "Fox", skin: 1 }], [{ codename: "marth", name: "Marth", skin: 0 }]] });
    await env.settle();
    assert.deepStrictEqual(plain(env.sp.rotator._slots), ["logo-primary", "crew-1", "logo-sponsor", "crew-2"]);

    const rows = (n) => env.page.$$(`#panel-crew-${n} .crew-member`).map((r) => ({
      status: ["active", "in", "out"].filter((c) => r.classList.contains(c)).join(","),
      text: texts(r).join(" "),
      icon: r.querySelector("img") ? r.querySelector("img").getAttribute("src") : null,
    }));
    assert.deepStrictEqual(rows(1), [
      { status: "active", text: "Zodd 2", icon: "/assets/icons/chara_2_fox_01.png" },   // what he played
      { status: "in", text: "Redd 3", icon: "/assets/icons/chara_2_falco_00.png" },     // his main
    ]);
    assert.deepStrictEqual(rows(2), [
      { status: "out", text: "Nav 0", icon: "/assets/icons/chara_2_marth_00.png" },
      { status: "in", text: "Yung John 3", icon: null },
    ]);
    assert.deepStrictEqual(texts(env.page.$("#panel-crew-1 .crew-head")), ["ACRES", "5", "Stocks"]);
    assert.deepStrictEqual(texts(env.page.$("#panel-crew-2 .crew-head")), ["SALTY", "3", "Stocks"]);

    // Switch Sides: each roster goes with its column.
    env.store.switchSides();
    await env.settle();
    assert.deepStrictEqual(texts(env.page.$("#panel-crew-1 .crew-head")), ["SALTY", "3", "Stocks"]);

    // Ended, it's the set's rotation again — no rosters left in it.
    env.store.clearSet();
    await env.settle();
    assert.ok(!env.sp.rotator._slots.some((id) => id.startsWith("crew-")), "a roster stayed in the rotation");
  });

  // ── The stats cards ────────────────────────────────────────────────────────

  await test("stats cards: Last Game takes its next look each time it comes on; Set Recap from the second game; neither while the popup is up", async () => {
    const env = await setup(GRAND_FINAL);
    env.store.clearScore(); // from 0–0: the captured final is already won
    playGame(env.store, 0, "g1.slp");
    await env.settle();
    assert.ok(env.sp.rotator._slots.includes("last-game"), "a counted game, and no Last Game card");
    assert.ok(!env.sp.rotator._slots.includes("set-recap"), "a recap of one game is that game again");

    const looks = [];
    for (let i = 0; i < 4; i++) {
      env.sp.rotator._transitionTo("logo-primary", () => {});
      env.sp.rotator._transitionTo("last-game", () => {});
      looks.push(env.page.$("#panel-last-game").dataset.look);
    }
    assert.deepStrictEqual(looks, ["story", "reel", "box", "story"], "the card didn't take the next look each time it came on");
    assert.ok(visibleText(env.page, "#panel-last-game").includes("Game 1"), "the card isn't about the game just played");

    playGame(env.store, 1, "g2.slp");
    await env.settle();
    assert.ok(env.sp.rotator._slots.includes("set-recap"), "two counted games, and no Set Recap");
    assert.ok(visibleText(env.page, "#panel-set-recap").includes("The Set So Far"));

    // The popup up shows the same numbers: the cards stand down until it's gone.
    env.store.setStatsShot({ shown: true, mode: "game" });
    await env.settle();
    assert.ok(!env.sp.rotator._slots.some((id) => id === "last-game" || id === "set-recap"), "a stats card stayed in the rotation under the popup");
    env.store.setStatsShot({ shown: false });
    await env.settle();
    assert.ok(env.sp.rotator._slots.includes("last-game"));
  });

  await test("a card that can't be populated never comes on: nothing under its title, a draw that throws, data of a shape nobody expected", async () => {
    const env = await setup(GRAND_FINAL);
    env.store.clearScore();
    playGame(env.store, 0, "g1.slp");
    await env.settle();
    const good = env.store.setStats();
    const others = ["player-1", "player-2", "recent-sets", "completed-sets"];
    const slots = () => plain(env.sp.rotator._slots);

    // Counted, but with no number, callout or summary to draw: a title over nothing.
    env.store.setSetStats({ ...good, rows: {}, insights: { game: [], set: [] }, stories: { game: [], set: [] } });
    await env.settle();
    assert.ok(!slots().includes("last-game"), "an empty Last Game card is in the rotation");
    env.sp.rotator._transitionTo("last-game", () => {});
    assert.notStrictEqual(env.sp.rotator._current, "last-game", "an empty card came on screen");

    // Its renderer throws on the data (facts that aren't a list): emptied, out, and the rest rotate on.
    const errors = [];
    const err = env.page.window.console.error;
    env.page.window.console.error = (...a) => errors.push(a.join(" "));
    env.store.setSetStats({ ...good, facts: { game: {}, set: {} } });
    await env.settle();
    assert.ok(!slots().includes("last-game"), "a card that couldn't be drawn stayed in the rotation");
    assert.ok(errors.some((e) => e.includes("last-game")), "…and nobody was told");
    assert.ok(others.every((id) => slots().includes(id)), "one card's failure took the others out");
    env.store.setSetStats(good);
    await env.settle();
    assert.ok(slots().includes("last-game"), "drawn again once its data changes");
    assert.ok(visibleText(env.page, "#panel-last-game").includes("Game 1"));

    // A head-to-head of an unexpected shape costs that card, not the panel.
    const odd = statsFor(GRAND_FINAL);
    odd.h2h.recent = { not: "a list" };
    env.channel.emit("player_stats", odd);
    await env.settle();
    env.page.window.console.error = err;
    assert.ok(!slots().includes("recent-sets"));
    assert.ok(["player-1", "player-2", "completed-sets", "last-game"].every((id) => slots().includes(id)));
  });

  await test("no stats at all (no token, nothing loaded) still rotates the logos", async () => {
    const env = await setup(GRAND_FINAL, null);
    assert.deepStrictEqual(plain(env.sp.rotator._slots), ["logo-primary", "logo-sponsor"]);
  });

  await test("the header shows the tournament name, and follows a change", async () => {
    const env = await setup(GRAND_FINAL);
    assert.strictEqual(env.page.$(".tournament-name").textContent, "Hundred Acres #49");
    env.store.setTournament({ name: "Hundred Acres #50", eventSlug: "tournament/x/event/z" });
    await env.settle();
    assert.strictEqual(env.page.$(".tournament-name").textContent, "Hundred Acres #50");
    assert.ok(env.page.animations.some(({ el }) => el.classList.contains("tournament-name")),
      "the name swapped rather than cut");
  });

  await test("clip toasts queue: a second clip waits, a third replaces the second", async () => {
    const env = await setup(GRAND_FINAL);
    const toast = env.page.$(".clip-toast");
    env.channel.emit("slippi_clip_saved", { playerName: "Player1", moveCount: 5, damage: 41.2 });
    env.channel.emit("slippi_clip_saved", { playerName: "Player2", moveCount: 4, damage: 30 });
    env.channel.emit("slippi_clip_saved", { playerName: "Player3", moveCount: 6, damage: 55 });
    assert.strictEqual(toast.querySelector(".clip-toast-detail").textContent, "Player1 · 5 moves, 41%");
    // The moves only: each toast's blur is an animation of its own (Overlay.motion.play).
    const moving = toast.getAnimations().filter((a) => a.keyframes.some((k) => k.transform));
    assert.strictEqual(moving.length, 1, "two toasts animating at once");
    await sleep(80);
    assert.strictEqual(toast.querySelector(".clip-toast-detail").textContent, "Player3 · 6 moves, 55%",
      "the queued clip shown next wasn't the newest");
  });

  console.log(failed === 0 ? "side-panel: all passed" : `side-panel: ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
