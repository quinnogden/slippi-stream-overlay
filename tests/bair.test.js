/**
 * bair.test.js
 *
 * The Bair Necessities pages (overlays/bair/, docs/BAIR.md). Three failures
 * that look healthy on stream:
 *
 * **A sticker stack that isn't what was played.** The newest character goes
 * on top, at most three; a character played again goes back on top; a
 * costume change keeps its sticker. A sticker never slides: it keeps its
 * spot while it's on, and a new one never lands on a spot that's taken.
 *
 * **A tape that prints differently.** Its tilt and jitter are seeded from the
 * set and the side — never the text — so every source and every reload print
 * the same tape, and a name corrected mid-set reprints at the same tilt.
 *
 * **The screen card emptied by the stats popup.** No Bair scene shows the
 * popup (decision 22), so the screen card ignores the check that stands the
 * side panel's stats cards down: pressing Stats must not take Last Game off
 * the Bair screen.
 *
 * **A doubles set on the singles panel, or both layouts' cameras at once.**
 * The gameplay page redraws its panel for a doubles set (two team screens,
 * each team's tags, its colour on the lip, no stickers) and back; the bottom
 * team's hole overlaps the singles screen's, so the app turns OBS's cameras
 * over with it (lib/bair/gameplay-cams.js): the incoming layout's on as the
 * page's crossfade starts, the outgoing off as it ends.
 *
 * **A KODIAK screen that disagrees with the dock, or goes blank.** The
 * bracket draws the app's own pages (decision 13), so the cards on the glass
 * are the page the dock shows, in every mode the dock can put up (decision
 * 14), and a channel flip leaves the new page and nothing of the old.
 *
 * **A camera that misses its set, or a channel change that hangs.** Each
 * Den camera is the wall scaled until its set's scene is back where it is on
 * air at 1:1 (what OBS composes from the script's two transforms), so the
 * rest on the real scene is no jump. A change pulls back, then pushes in; a
 * press while it pulls back changes where it goes, one while it pushes in is
 * refused, and the operator's transition is put back after.
 *
 * **A player TV that shows the wrong thing.** The stats channel covers the
 * cameras while the popup is up and gives them back when it goes; a camera
 * view asked for under it is the one that comes back; the cameras switch in
 * OBS on the page's clock, under its black, and a new set goes back to both.
 *
 * Usage: node tests/bair.test.js
 */

const assert = require("assert");
const path = require("path");

const P = require("../overlays/bair/parts");
const { ScoreboardStore } = require("../app/lib/scoreboard/store");
const { createOverlayChannel } = require("../app/lib/overlay/channel");
const { loadPayload } = require("../app/lib/event/set-model");
const { buildBracket } = require("../app/lib/event/bracket-model");
const { buildSetView } = require("../app/lib/set-stats/set-view");
const fs = require("fs");
const os = require("os");
const { EventService } = require("../app/lib/event/event-service");
const { createBracketFeed } = require("../app/lib/event/bracket-feed");
const { createBracketDirector } = require("../app/lib/event/bracket-director");
const { PlayerDb, serialize } = require("../app/lib/players/player-db");
const Layout = require("../overlays/bracket/layout");
const { eventFrom, fakeStartgg } = require("./helpers/fake-startgg");
const { loadOverlay, fakeIo, texts, sleep } = require("./helpers/overlay-sandbox");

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

const c = (codename, skin = 0) => ({ codename, skin });
const plain = (v) => JSON.parse(JSON.stringify(v)); // the page's arrays are another realm's
const tops = (stack) => stack.map((s) => s.codename);

(async () => {
  console.log("bair");

  // ── Stickers ───────────────────────────────────────────────────────────────

  await test("stickers: the newest on top, three at most, a returning character back on top", () => {
    assert.deepStrictEqual(tops(P.stickerStack([c("marth"), c("sheik")])), ["marth", "sheik"]);
    assert.deepStrictEqual(tops(P.stickerStack([c("marth"), c("marth"), c("sheik")])), ["marth", "sheik"]);
    assert.deepStrictEqual(tops(P.stickerStack([c("marth"), c("sheik"), c("marth")])), ["sheik", "marth"]);
    assert.deepStrictEqual(tops(P.stickerStack([c("fox"), c("falco"), c("marth"), c("sheik")])), ["falco", "marth", "sheik"]);
  });

  await test("stickers: a costume change keeps its sticker; a sticker keeps its spot and none share one", () => {
    const skin = P.stickerStack([c("fox", 0), c("fox", 2)]);
    assert.strictEqual(skin.length, 1);
    assert.strictEqual(skin[0].skin, 2);
    assert.strictEqual(skin[0].n, 0, "a costume change slapped a new sticker");

    const played = [c("fox"), c("falco"), c("marth"), c("falco"), c("sheik"), c("peach")];
    const spotOf = {};
    for (let i = 1; i <= played.length; i++) {
      const stack = P.stickerStack(played.slice(0, i));
      const spots = stack.map((s) => s.spot);
      assert.strictEqual(new Set(spots).size, spots.length, `two stickers on one spot after ${i} games`);
      for (const s of stack) {
        const key = `${s.codename}#${s.n}`;
        if (key in spotOf) assert.strictEqual(s.spot, spotOf[key], `${key} slid`);
        spotOf[key] = s.spot;
      }
    }
  });

  await test("stickers: what a side played is its recorded games', then the live game's; manual games have none", () => {
    const sb = {
      games: [
        { characters: [[{ codename: "marth", skin: 1 }], [{ codename: "fox", skin: 0 }]] },
        { characters: null, manual: true },
      ],
      sides: [{ players: [{ character: { codename: "sheik", skin: 0 } }] }, { players: [{ character: { codename: "fox", skin: 0 } }] }],
    };
    assert.deepStrictEqual(P.playedBy(sb, 0, false), [c("marth", 1)]);
    assert.deepStrictEqual(P.playedBy(sb, 0, true), [c("marth", 1), c("sheik", 0)]);
  });

  // ── Tapes ──────────────────────────────────────────────────────────────────

  await test("tapes: seeded by the set and the side, so a corrected name keeps its tilt", () => {
    const sb = { setId: "92837465" };
    const look = (name, set = sb, side = 0) => P.tapeLook(name, "tag", P.seedFor(set, side, "tag"), 3);
    assert.deepStrictEqual(look("KODIAK"), look("KODIAK"), "the same tape printed two ways");
    assert.strictEqual(look("KODIAK").tilt, look("KODIAK2").tilt, "a corrected name tilted anew");
    assert.notStrictEqual(look("KODIAK").tilt, look("KODIAK", { setId: "11111111" }).tilt, "a new set kept the old tilt");
    assert.notStrictEqual(look("KODIAK").tilt, look("KODIAK", sb, 1).tilt, "both sides tilt the same");
    for (const set of ["1", "2", "3", "42", "preview_9_1_1"]) {
      assert.ok(Math.abs(look("X", { setId: set }).tilt) <= 3, "a tag past ±3°");
    }
    assert.strictEqual(P.tapeLook("[L]", "small", 1, 7).chars.map((x) => x.ch).join(""), "(L)", "the font has no square brackets");
    // An emoji or a CJK character prints about two letters wide, and is one piece however it's encoded.
    assert.strictEqual(P.tapeWidth("🔥AB", "tag"), P.tapeWidth("ABCD", "tag"));
    assert.strictEqual(P.tapeWidth("アイ", "tag"), P.tapeWidth("ABCD", "tag"));
    assert.strictEqual(P.tapeLook("É👍🏽", "tag", 1, 3).chars.length, 2);
    // The badge's edition: the name's last number, unless it's a year or an id.
    assert.deepStrictEqual(["Bair Necessities #007", "Bair Necessities 2027", "Bair Necessities", "#12345678901234567890"].map(P.editionOf), ["7", "2027", "", ""]);
  });

  // ── The OBS script ─────────────────────────────────────────────────────────

  await test("OBS: each source is cropped to its hole's shape, so a camera never spills into the other's hole", () => {
    const { coverCrop } = require("../app/scripts/bair-obs");
    const G = require("../overlays/bair/geometry");
    const aspect = (src, c) => (src.w - c.left - c.right) / (src.h - c.top - c.bottom);
    const cam = { w: 1920, h: 1080 };
    for (const hole of [...G.splitCams(G.gameplay.cams), ...G.splitCams(G.playerTv.cams)]) {
      const c = coverCrop(cam, hole);
      assert.ok(Math.abs(aspect(cam, c) / (hole.w / hole.h) - 1) < 0.005, `a ${hole.w}×${hole.h} hole cropped to ${aspect(cam, c)}`);
      assert.strictEqual(c.left - c.right <= 1 && c.right - c.left <= 1, true, "the crop isn't from the middle");
      // An operator's framing at the right shape survives a re-run.
      const framed = { left: c.left + 40, right: c.right - 40, top: 0, bottom: 0 };
      assert.deepStrictEqual(coverCrop(cam, hole, framed), framed);
    }
    // The game: the capture card's bars borrowed from another scene, then trimmed to Melee's frame.
    const game = G.gameplay.game;
    const c = coverCrop(cam, game, { left: 240, right: 240, top: 0, bottom: 0 });
    assert.ok(c.left >= 240 && c.right >= 240, "the borrowed crop was undone");
    assert.ok(Math.abs(aspect(cam, c) / (game.w / game.h) - 1) <= 0.02);
  });

  // ── The page ───────────────────────────────────────────────────────────────

  await test("the gameplay page and the player TV draw the set, and the stats popup can't empty the screen card", async () => {
    const singles = eventFrom("hundred-acres-49", "singles");
    const graph = buildBracket(singles.sets, { phaseGroupId: singles.phaseGroup.id });
    const gf = loadPayload(graph, Object.values(graph.sets).find((s) => s.name === "Grand Final").id);
    const store = new ScoreboardStore({ setText: { topN: 8, topLabel: "Bo5", defaultLabel: "Flex" } });
    store.setTournament({ name: "Bair Necessities #3", eventName: "Melee Singles", eventSlug: "tournament/x/event/y" });
    store.loadSet(gf);
    store.clearScore();   // the capture's Grand Final comes finished, with its games
    const { io, nsps } = fakeIo();
    const relay = createOverlayChannel({ io, store });
    const page = await loadOverlay({ page: "bair/gameplay", htmlFile: path.join(__dirname, "..", "overlays", "bair", "gameplay.html"), nsps });
    const tv = await loadOverlay({ page: "bair/player-tv", htmlFile: path.join(__dirname, "..", "overlays", "bair", "player-tv.html"), nsps });

    // Two games, with the stats popup's numbers for them, as the app builds them.
    const reads = new Map();
    const port = (p, o) => ({ port: p, characterId: 2, costume: 0, kills: 4, damage: 400, opk: 5, dpo: 18, neutral: 20, counter: 5,
      punish: 70, combo: 6, earliest: 90, avgkill: 110, lcancel: 85, ipm: 400, sd: 0, stocksLeft: 2, maxDeficit: 0, ...o });
    for (const [file, left] of [["a.slp", "marth"], ["b.slp", "sheik"]]) {
      reads.set(file, { ok: true, complete: true, stageId: 31, seconds: 200, players: { 0: port(0), 3: port(3, { stocksLeft: 0, kills: 2 }) } });
      store.recordGame({ winnerSide: 0, characters: [[{ codename: left, name: left, skin: 0 }], [{ codename: "fox", name: "Fox", skin: 0 }]],
        replay: { file, players: [[{ port: 0 }], [{ port: 3 }]] } });
    }
    store.setSetStats(buildSetView(store.scoreboard(), (f) => reads.get(f)));
    await sleep(15);

    const bair = page.window.BairGameplay;
    const tags = page.$$(".bair-tape.size-tag, .bair-tape.size-small").map((t) => texts(t).join("").replace(/ /g, " "));
    const p = gf.sides.map((s) => s.players[0].tag.toUpperCase());
    assert.ok(tags.includes(p[0]) && tags.includes(p[1]), `the tags printed: ${tags.join(", ")}`);
    assert.deepStrictEqual(plain(bair.knobs.map((k) => k.value)), [2, 0]);
    assert.deepStrictEqual(plain(page.$$(".bair-sticker img").map((i) => i.src)),
      ["/o/bair/stickers/marth_00.png", "/o/bair/stickers/sheik_00.png", "/o/bair/stickers/fox_00.png"]);
    assert.strictEqual(texts(page.$(".badge-edition")).join(""), "Nº 3");

    // The player TV: the same set at its own sizes, each score lit on its readout.
    const tvTags = tv.$$(".bair-tape.size-xl, .bair-tape.size-tag").map((t) => texts(t).join("").replace(/ /g, " "));
    assert.ok(tvTags.includes(p[0]) && tvTags.includes(p[1]), `the TV's tags printed: ${tvTags.join(", ")}`);
    const lit = (r) => "abcdefg".split("").filter((k) => r.segs[k].getAttribute("fill") === "#66DACB").join("");
    // A 20-character tag (start.gg's limit) on both sides: every tape fits its letters,
    // stays on its own side of the limit and in its bounds, on both pages.
    const sb = store.scoreboard();
    const long = { ...sb, sides: sb.sides.map((sd) => ({ ...sd, losers: true,
      players: [{ ...sd.players[0], tag: "MMMMMMMMMMMMMMMMMMMM", prefix: "TEAMNAME", pronoun: "they/them" }] })) };
    for (const [win, G] of [[page.window, require("../overlays/bair/geometry").gameplay], [tv.window, require("../overlays/bair/geometry").playerTv]]) {
      for (const a of G.tapes) {
        const plan = win.BairLive.tapePlan(long, a);
        assert.deepStrictEqual(Object.keys(plan).sort(), ["losers", "prefix", "pronoun", "tag"]);
        const [lo, hi] = a.bounds ?? [4, 1916];
        for (const [what, t] of Object.entries(plan)) {
          assert.ok(P.TAPE_SIZES[t.size].px * 2 + (P.tapeWidth(t.text, t.size) - P.TAPE_SIZES[t.size].px * 2) * t.k <= t.w + 0.5, `${what} cut off`);
          assert.ok(t.x >= lo && t.x + t.w <= hi, `${what} off its bounds: ${t.x}–${t.x + t.w}`);
          if (what !== "tag") assert.ok(a.edge === "left" ? t.x + t.w <= a.limit : t.x >= a.limit, `${what} past the limit`);
        }
      }
    }
    assert.deepStrictEqual(plain(tv.window.BairPlayerTv.readouts.map(lit)), [2, 0].map((n) => [...P.SEGMENTS[n]].sort().join("")));
    assert.strictEqual(tv.$$(".bair-sticker img").length, 3);

    const slots = () => bair.screen.cards.rotator._slots;
    assert.ok(slots().includes("last-game"), `no Last Game in ${slots().join(", ")}`);
    store.setStatsShot({ shown: true, mode: "game" });
    await sleep(15);
    assert.ok(slots().includes("last-game") && slots().includes("set-recap"), "the popup took a stats card off the Bair screen");

    // The player TV: the stats channel over the cameras while the popup is up.
    const st = () => plain(tv.window.BairPlayerTv.state());
    for (let i = 0; i < 100 && st().shown !== "stats"; i++) await sleep(10);   // the channel change
    assert.strictEqual(st().shown, "stats");
    assert.strictEqual(tv.$$(".ts-row").length, 8, "eight rows of numbers");
    const who = texts(tv.$(".ts-who")).join(" ");
    assert.ok(who.includes(p[0]) && who.includes(p[1]), `the names over the rows: ${who}`);
    relay.emit("bair_tv", { view: "left", seq: 1 });
    await sleep(15);
    assert.strictEqual(st().shown, "stats", "a camera asked for under the stats waits for them to go");
    store.setStatsShot({ shown: false, mode: "game" });
    for (let i = 0; i < 100 && st().shown !== "left"; i++) await sleep(10);
    assert.strictEqual(st().shown, "left", "the stats gone, the camera asked for");
    assert.ok(tv.$(".tv-divider").classList.contains("off"), "one camera on the whole glass: no divider");
  });

  await test("the player TV's cameras switch in OBS under the page's black; a new set goes back to both", async () => {
    const { createPlayerTvCams, CAMS } = require("../app/lib/bair/player-tv-cams");
    const { TV_FLIP, tvViews, playerTv } = require("../overlays/bair/geometry");
    const g = playerTv.cams.glass;
    assert.ok(Math.abs(g.w / g.h / (16 / 9) - 1) < 0.02, "a 16:9 camera fills the whole glass uncropped");
    assert.deepStrictEqual(tvViews().left, [g]);

    const store = new ScoreboardStore();
    const timers = [], calls = [], sent = [];
    const obs = { onConnected: () => {}, setSceneItemsEnabled: async (scene, on) => { calls.push(on); return { ok: true }; } };
    const cams = createPlayerTvCams({ store, obs, io: { emit: (ev, d) => sent.push(d) }, timers: { setTimeout: (fn, ms) => timers.push({ fn, ms }) && timers.length, clearTimeout: () => {} } });
    cams.start();
    const on = (v) => Object.keys(CAMS).filter((k) => calls.at(-1)[CAMS[k]]).join() === v;
    assert.ok(on("both"), "both at the start");
    assert.ok(cams.setView("right").ok);
    assert.strictEqual(sent.at(-1).view, "right");
    assert.deepStrictEqual(timers.map((t) => t.ms), [TV_FLIP.switchAtMs], "switched under the page's black, not before");
    timers.splice(0).forEach((t) => t.fn());
    await sleep(1);
    assert.ok(on("right"));
    assert.ok(cams.setView("right").already);
    assert.match(cams.setView("p1").error, /No view/);
    store.loadSet({ setId: "x", sides: [{ players: [{ tag: "A" }] }, { players: [{ tag: "B" }] }] });
    assert.strictEqual(sent.at(-1).view, "both", "a new set: both cameras again");

    // Hundred Acres on (lib/series.js): nothing of Bair's asks OBS anything, and its keys say why.
    const { createChannels } = require("../app/lib/bair/channels");
    const { createGameplayCams } = require("../app/lib/bair/gameplay-cams");
    const ha = { isBair: () => false };
    calls.length = 0;
    const off = createPlayerTvCams({ store, obs, io: { emit() {} }, series: ha, timers: { setTimeout() {}, clearTimeout() {} } });
    off.start();
    createGameplayCams({ store, obs, series: ha }).start();
    await sleep(1);
    assert.deepStrictEqual(calls, [], "no camera switched in OBS");
    assert.match(off.setView("left").error, /Bair is off/);
    const obsUp = { onObsEvent() {}, onConnected() {}, scenes: async () => ({ ok: true, scenes: ["Bair Gameplay"], program: null }),
      transitions: async () => ({ ok: true, current: null, transitions: [] }) };
    const ch = createChannels({ obs: obsUp, io: { emit() {} }, series: ha });
    await ch.refresh();
    assert.strictEqual(ch.snapshot().show, false, "no channel row");
    assert.match(ch.change("bracket").error, /Bair is off/);
  });

  await test("doubles: the page redraws its panel for the teams and back, and OBS's cameras turn over on the page's clock", async () => {
    const store = new ScoreboardStore({ setText: { topN: 8, topLabel: "Bo5", defaultLabel: "Flex" } });
    store.setPlayer(0, 0, { tag: "Zain" });
    store.setPlayer(1, 0, { tag: "Cody" });
    const { io, nsps } = fakeIo();
    createOverlayChannel({ io, store });
    const page = await loadOverlay({ page: "bair/gameplay", htmlFile: path.join(__dirname, "..", "overlays", "bair", "gameplay.html"), nsps });
    const bair = page.window.BairGameplay;
    const shown = () => page.$$(".bair-layout").filter((l) => !l.classList.contains("off")).map((l) => (l.classList.contains("doubles") ? "doubles" : "singles"));
    const printed = (name) => page.$$(`.bair-layout.${name} .bair-tape`).map((t) => texts(t).join("").replace(/ /g, " "));
    assert.deepStrictEqual(shown(), ["singles"]);
    // A change peels, crossfades, then slaps the new tapes on (about half a second here).
    const settle = async (want) => {
      for (let i = 0; i < 150 && !(shown().join() === want && !page.$(".bair-layout.going")); i++) await sleep(10);
      await sleep(30);
      assert.deepStrictEqual(shown(), [want]);
    };

    // The OBS side, on a clock the test turns.
    const { createGameplayCams, CAMS } = require("../app/lib/bair/gameplay-cams");
    const { LAYOUT_SWAP } = require("../overlays/bair/geometry");
    const timers = [];
    const calls = [];
    const obs = { onConnected: (fn) => { obs.connect = fn; }, setSceneItemsEnabled: async (scene, on) => { calls.push(on); return { ok: true }; } };
    createGameplayCams({ store, obs, timers: { setTimeout: (fn, ms) => timers.push({ fn, ms }), clearTimeout: () => {} } }).start();
    assert.deepStrictEqual(calls.splice(0), [{ [CAMS.singles]: true, [CAMS.doubles]: false }], "the layout said at the start");

    store.setDoubles(true);
    [["Alder", "Tincan"], ["Bramble", "Pike"]].forEach((tags, side) => tags.forEach((tag, i) => store.setPlayer(side, i, { tag })));
    store.setSideColor(1, "#1565C0");
    store.setOverrides({ losers: [false, true] });
    await settle("doubles");
    assert.deepStrictEqual(printed("doubles").sort(), ["(L)", "ALDER/", "BRAMBLE/", "PIKE", "TINCAN"]);
    assert.strictEqual(page.$$(".bair-layout.doubles .bair-sticker").length, 0);
    assert.deepStrictEqual(plain(bair.layouts.doubles.lips.map((l) => l.color)), [null, "#1565C0"], "a colour only once Slippi says it");
    assert.deepStrictEqual(timers.map((t) => t.ms), [LAYOUT_SWAP.peelMs, LAYOUT_SWAP.peelMs + LAYOUT_SWAP.fadeMs]);
    timers.splice(0).forEach((t) => t.fn());
    assert.deepStrictEqual(calls.splice(0), [{ [CAMS.doubles]: true }, { [CAMS.singles]: false }], "the incoming on first, the outgoing off after");
    obs.connect();
    assert.deepStrictEqual(calls.splice(0), [{ [CAMS.singles]: false, [CAMS.doubles]: true }], "a reconnect says it at once");

    // Two 20-character tags a team: both fit their tapes, the row clear of the knob and on the panel.
    const G = require("../overlays/bair/geometry").gameplayDoubles;
    const long = { ...store.scoreboard() };
    long.sides = long.sides.map((sd) => ({ ...sd, losers: true, players: sd.players.map((p) => ({ ...p, tag: "MMMMMMMMMMMMMMMMMMMM" })) }));
    for (const a of G.tapes) {
      const plan = page.window.BairLive.tapePlan(long, a);
      assert.deepStrictEqual(Object.keys(plan).sort(), ["losers", "tag", "tag2"]);
      for (const [what, t] of Object.entries(plan)) {
        assert.ok(P.TAPE_SIZES[t.size].px * 2 + (P.tapeWidth(t.text, t.size) - P.TAPE_SIZES[t.size].px * 2) * t.k <= t.w + 0.5, `${what} cut off`);
        assert.ok(t.x >= a.bounds[0] && t.x + t.w <= G.knobs[a.side].x - 4, `${what} off its row: ${t.x}–${t.x + t.w}`);
      }
    }

    store.setDoubles(false);
    await settle("singles");
    assert.deepStrictEqual(printed("doubles"), [], "the teams' tapes peeled with their layout");
    assert.ok(printed("singles").includes("ALDER"), `the singles tapes: ${printed("singles").join(", ")}`);
  });

  // ── The bracket ────────────────────────────────────────────────────────────

  await test("the KODIAK bracket: the dock's own pages in every mode, scaled whole into the glass; a flip leaves only the new page", async () => {
    const G = require("../overlays/bair/geometry").bracket;
    const k = G.board.w / Layout.VIEWPORT.w;
    assert.ok(G.board.x + Layout.VIEWPORT.w * k <= G.glass.w && G.board.y + Layout.VIEWPORT.h * k <= G.glass.h, "the board overflows the glass");

    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bair-")), "players.json");
    fs.writeFileSync(file, serialize([], "\r\n"));
    const store = new ScoreboardStore({ setText: { topN: 8, topLabel: "Bo5", defaultLabel: "Flex" } });
    const config = { BRACKETS: { shortLink: "x", events: { singles: { match: ["melee", "singles"] }, doubles: { match: ["melee", "doubles"] } } } };
    const playerDb = new PlayerDb(file, { debounceMs: 60000 });
    const event = new EventService({ config, startgg: fakeStartgg("hundred-acres-50"), store, playerDb }, { log: () => {} });
    createBracketFeed({ event, store, playerDb }).start();
    const director = createBracketDirector({ store, timers: { setTimeout: () => 1, clearTimeout: () => {} } });
    director.start();
    await event.switchEvent("singles");
    const { io, nsps } = fakeIo();
    createOverlayChannel({ io, store });
    const page = await loadOverlay({ page: "bair/bracket", htmlFile: path.join(__dirname, "..", "overlays", "bair", "bracket.html"), nsps });
    const cards = () => page.$$(".kd-board .kd-card").length;
    const up = () => store.bracket().pages[store.view().bracketView].find((p) => p.key === store.bracketShot().page);
    const settled = async (want, what) => {
      for (let i = 0; i < 100 && cards() !== want; i++) await sleep(5);
      assert.strictEqual(cards(), want, what);
    };

    await settled(up().setIds.length, "the page up, card for card");
    assert.strictEqual(page.$(".kd-view").textContent, "TOP 8");
    store.setBracketView("full");
    await sleep(1);
    assert.strictEqual(page.$(".kd-view").textContent, "TOP 8", "the old picture stays until the flip's swap");
    await settled(up().setIds.length, "after the flip, the new page and nothing of the old");
    assert.strictEqual(page.$(".kd-view").textContent, "BRACKET");
    assert.ok(page.$$(".kd-dots i").length === store.bracket().pages.full.length && page.$$(".kd-dots i.on").length === 1);

    director.command({ action: "pan", dir: "right" });
    await settled(Layout.prunedView(store.bracket(), "full").setIds.length, "the Board: the whole (pruned) view");
    assert.ok(page.$(".kd-dots").classList.contains("empty"), "page dots on the Board");
    store.setBracketView("upnext");
    await settled(store.bracket().pages.upnext[0]?.setIds.length ?? 0, "Up Next");

    // The Den's deck reads the same sections: a bracket under way is a break.
    const sign = P.denSign({ tournament: store.tournament(), bracket: store.bracket(), scoreboard: store.scoreboard() });
    assert.strictEqual(sign.top, "BE RIGHT BACK");
    assert.match(sign.name, /^HUNDRED ACRES Nº 50 /, `the name, its # printed Nº (${sign.name})`);
    assert.strictEqual(P.denSign({ tournament: store.tournament(), bracket: null, scoreboard: { games: [] } }).top, "STARTING SOON");
  });

  await test("BRUIN: the casters' names go on once the camera has come to rest on it, and off when it leaves", async () => {
    const store = new ScoreboardStore({ setText: { topN: 8, topLabel: "Bo5", defaultLabel: "Flex" } });
    store.setCasters([{ tag: "Rivet", prefix: "HNY", pronoun: "she/her" }, { tag: "Oatmeal", pronoun: "he/him" }]);
    const { io, nsps } = fakeIo();
    const relay = createOverlayChannel({ io, store });
    const page = await loadOverlay({ page: "bair/casters", htmlFile: path.join(__dirname, "..", "overlays", "bair", "casters.html"), nsps });
    const tags = () => page.$$(".bair-tape.tone-black").map((t) => texts(t).join("").replace(/\s/g, " "));
    const until = async (fn, what) => { for (let i = 0; i < 300 && !fn(); i++) await sleep(5); assert.ok(fn(), what); };

    await until(() => tags().length === 2, "no word from OBS: the names just stay on");
    relay.emit("bair_channel", { show: true, onAir: "bracket", moving: false });
    await until(() => tags().length === 0, "off air: none");
    relay.emit("bair_channel", { show: true, onAir: "casters", moving: true });
    await sleep(20);
    assert.strictEqual(tags().length, 0, "still pushing in: none yet (the wall's BRUIN has none)");
    relay.emit("bair_channel", { show: true, onAir: "casters", moving: false });
    await until(() => tags().length === 2, "come to rest: both names");
    assert.deepStrictEqual(plain(tags()), ["RIVET", "OATMEAL"]);

    // Four casters, two a side a size down: every tape in its bounds, the strips clear of the other name.
    store.setCasters(["Rivet", "Oatmeal", "MMMMMMMMMMMMMMMMMMMM", "June"].map((tag) => ({ tag, prefix: "TEAMNAME", pronoun: "they/them" })));
    await until(() => tags().length === 4, "four names");
    const { casters } = require("../overlays/bair/geometry");
    const board = { setId: "x", sides: store.casters().map((c) => ({ players: [c] })) };
    casters.tapes.four.forEach((a, i) => {
      for (const [what, t] of Object.entries(page.window.BairLive.tapePlan(board, { ...a, side: i }))) {
        assert.ok(t.x >= a.bounds[0] && t.x + t.w <= a.bounds[1], `caster ${i} ${what} off its bounds: ${t.x}-${t.x + t.w}`);
        if (what !== "tag") assert.ok(a.edge === "left" ? t.x + t.w <= a.limit : t.x >= a.limit, `caster ${i} ${what} past the limit`);
      }
    });
    relay.emit("bair_channel", { show: true, onAir: null, moving: true });
    await until(() => tags().length === 0, "going off air: off at once");
  });

  // ── The Den ────────────────────────────────────────────────────────────────

  await test("the Den: each camera puts its set's scene back where it is on air, at 1:1", () => {
    const { den, FRAME } = require("../overlays/bair/geometry");
    const { denScenes } = require("../app/scripts/bair-obs");
    const { CHANNELS, WALL } = require("../app/lib/bair/scenes");
    const scenes = denScenes({ replays: true, port: 5001 });
    const wall = scenes.find((s) => s.name === WALL).plan;
    // OBS: a cropped item's top-left is its crop's corner; a nested scene's item is the parent's transform composed.
    for (const c of CHANNELS.filter((x) => x.id !== "den")) {
      const item = wall.find((p) => p.source === c.scene).transform;
      const cam = scenes.find((s) => s.name === c.camera).plan[0].transform;
      const inner = den.nested[c.id].inner;
      const scale = item.scaleX * cam.scaleX;
      const x = cam.positionX + item.positionX * cam.scaleX, y = cam.positionY + item.positionY * cam.scaleY;
      assert.ok(Math.abs(scale - 1) < 1e-9, `${c.label}: at ${scale}×, not 1:1`);
      assert.ok(Math.abs(x - inner.x) < 0.01 && Math.abs(y - inner.y) < 0.01, `${c.label}: lands at (${x}, ${y}), not (${inner.x}, ${inner.y})`);
      assert.deepStrictEqual([item.cropLeft, item.cropTop, FRAME.w - item.cropRight - item.cropLeft, FRAME.h - item.cropBottom - item.cropTop],
        [inner.x, inner.y, inner.w, inner.h], `${c.label}: shows exactly its glass`);
    }
    const den1 = scenes.find((s) => s.name === "Bair Den").plan[0];
    assert.ok(den1.source === WALL && den1.transform.scaleX === 1 && den1.transform.positionX === 0);
    assert.deepStrictEqual(wall.map((p) => p.source).slice(-3), ["Bair · Den page", "Bair Gameplay", "Bair Player TV"], "the page over the feeds, the nested sets over the page");

    const { nextPlaylist, MAX } = require("../app/lib/bair/den-replays");
    const on = (n) => ({ value: `c${n}.mp4` });
    const list = nextPlaylist(Array.from({ length: MAX }, (_, i) => on(i)), "c1.mp4", (f) => f !== "c3.mp4");
    assert.deepStrictEqual(list.map((e) => e.value), [0, 2, ...Array.from({ length: MAX - 4 }, (_, i) => i + 4), 1].map((n) => `c${n}.mp4`),
      "a clip saved again moves to the end, a deleted one drops, the newest MAX");
  });

  await test("channels: pull back to the wall, push into the set, rest on its scene; a late press retargets or is refused", async () => {
    const { createChannels, plan } = require("../app/lib/bair/channels");
    const { CHANNELS, MOVE } = require("../app/lib/bair/scenes");
    assert.deepStrictEqual(plan("Hundred Acres", "gameplay").map((x) => x.how), ["cut"], "from a scene that isn't Bair's: one cut");
    assert.deepStrictEqual(plan("Bair Den", "den"), []);

    const handlers = {};
    const switches = [];
    let current = { name: "Fade", durationMs: 500 };
    const program = { scene: "Bair Gameplay" };
    const emit = (ev, d) => (handlers[ev] || []).forEach((fn) => fn(d));
    const obs = {
      onObsEvent: (ev, fn) => { (handlers[ev] ||= []).push(fn); },
      onConnected: () => {},
      scenes: async () => ({ ok: true, scenes: CHANNELS.flatMap((c) => [c.scene, c.camera]), program: program.scene }),
      transitions: async () => ({ ok: true, current, transitions: [
        { name: "Cut", kind: "cut_transition" }, { name: "Fade", kind: "fade_transition" }, { name: MOVE, kind: "move_transition" }] }),
      setTransition: async (name, durationMs) => { current = { name, durationMs }; return { ok: true }; },
      switchScene: async (scene, transition, durationMs) => {
        switches.push(`${transition}→${scene}`);
        setImmediate(() => {
          program.scene = scene;
          emit("CurrentProgramSceneChanged", { sceneName: scene });
          if (transition !== "Cut") setTimeout(() => emit("SceneTransitionEnded", {}), 15);
        });
        return { ok: true };
      },
    };
    const sent = [];
    const ch = createChannels({ obs, io: { emit: (ev, s) => sent.push(s) }, log: { log() {}, warn() {}, error() {} } });
    ch.start();
    await ch.refresh();
    assert.ok(ch.snapshot().ready && ch.snapshot().onAir === "gameplay");

    assert.ok(ch.change("playerTv").ok);
    assert.ok(ch.change("bracket").retargeted, "still pulling back: where it goes changes");
    for (let i = 0; i < 200 && ch.snapshot().moving; i++) await sleep(1);
    assert.deepStrictEqual(switches, ["Cut→Bair Den · Gameplay camera", `${MOVE}→Bair Den`, `${MOVE}→Bair Den · Bracket camera`, "Fade→Bair Bracket"]);
    assert.deepStrictEqual(current, { name: "Fade", durationMs: 500 }, "the operator's transition put back");
    assert.strictEqual(sent.at(-1).onAir, "bracket");

    switches.length = 0;
    assert.ok(ch.change("den").ok);
    for (let i = 0; i < 200 && ch.snapshot().moving; i++) await sleep(1);
    assert.deepStrictEqual(switches, ["Cut→Bair Den · Bracket camera", `${MOVE}→Bair Den`]);

    switches.length = 0;
    ch.change("gameplay");
    for (let i = 0; i < 200 && switches.length < 1; i++) await sleep(1);
    const late = ch.change("playerTv");
    assert.match(String(late.error), /Already moving into Gameplay/, `pushing in: refused (${JSON.stringify(late)})`);
    for (let i = 0; i < 200 && ch.snapshot().moving; i++) await sleep(1);
    assert.deepStrictEqual(switches, [`${MOVE}→Bair Den · Gameplay camera`, "Cut→Bair Gameplay"]);
  });

  console.log(failed === 0 ? "bair: all passed" : `bair: ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
