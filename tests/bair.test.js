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
 * **A SAMUSUNG screen that disagrees with the dock, or goes blank.** The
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
 * **A replay that isn't the clip, or a bank that never empties.** ZAINITH
 * plays the clips saved on the gameplay channel, banked until it's shown:
 * the bank once the camera has come to rest on it, oldest first, and on
 * leaving only the clips that started playing are dumped. Each clip is
 * cropped three ways from the recorded frame, and the page names the clip's
 * players, not the scoreboard's.
 *
 * **A player TV that shows the wrong thing.** The stats channel covers the
 * cameras while the popup is up and gives them back when it goes; a camera
 * view asked for under it is the one that comes back; the cameras switch in
 * OBS on the page's clock, under its black, and a new set goes back to both.
 *
 * **The wrong game picture, or a channel changed under the operator.** The
 * mirror and our own player are black between games and the capture card stands in, picture
 * and sound together; the Auto switch goes from the player TV to the gameplay
 * and back with the game, and never leaves another channel.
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
// What a piece shows: its own text and art, not the copy its flap draws while it curls.
const ink = (node, out = []) => {
  if (node.nodeType === 3) { if (node.textContent.trim()) out.push(node.textContent); } else if (!node.classList.contains("bair-flap")) node.children.forEach((c) => ink(c, out));
  return out;
};
const stuck = (els) => [...els].filter((e) => !e.closest(".bair-flap"));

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
// The pages wait on setTimeout at Overlay.motion.ms(), which timeScale doesn't
// touch: at the sandbox's fallback tempo every page clock runs in real time.
const TEMPO = 0.15;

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
    const singles = eventFrom("hundred-acres-49", "singles");
    const graph = buildBracket(singles.sets, { phaseGroupId: singles.phaseGroup.id });
    const store = new ScoreboardStore();
    store.loadSet(loadPayload(graph, Object.values(graph.sets).find((s) => s.name === "Grand Final").id));
    store.clearScore();   // the capture's Grand Final comes finished, with its games
    store.recordGame({ winnerSide: 0, characters: [[{ codename: "marth", name: "Marth", skin: 1 }], [{ codename: "fox", name: "Fox", skin: 0 }]] });
    store.bump(0, 1);
    store.setCharacter(0, 0, { codename: "sheik", name: "Sheik", skin: 0 });
    const sb = store.scoreboard();
    assert.deepStrictEqual(P.playedBy(sb, 0, false), [c("marth", 1)]);
    assert.deepStrictEqual(P.playedBy(sb, 0, true), [c("marth", 1), c("sheik", 0)]);
  });

  // ── Tapes ──────────────────────────────────────────────────────────────────

  await test("tapes: seeded by the set and the side, so a corrected name keeps its tilt", () => {
    const sb = { setId: "92837465" };
    const look = (name, set = sb, side = 0) => P.tapeLook(name, "tag", P.seedFor(set, side, "tag"), 3);
    assert.deepStrictEqual(look("SAMUSUNG"), look("SAMUSUNG"), "the same tape printed two ways");
    assert.strictEqual(look("SAMUSUNG").tilt, look("SAMUSUNG2").tilt, "a corrected name tilted anew");
    assert.notStrictEqual(look("SAMUSUNG").tilt, look("SAMUSUNG", { setId: "11111111" }).tilt, "a new set kept the old tilt");
    assert.notStrictEqual(look("SAMUSUNG").tilt, look("SAMUSUNG", sb, 1).tilt, "both sides tilt the same");
    for (const set of ["1", "2", "3", "42", "preview_9_1_1"]) {
      assert.ok(Math.abs(look("X", { setId: set }).tilt) <= 3, "a tag past ±3°");
    }
    assert.strictEqual(P.tapeLook("[L]", "small", 1, 7).chars.map((x) => x.ch).join(""), "(L)", "the font has no square brackets");
    // An emoji or a CJK character prints about two letters wide, and is one piece however it's encoded.
    assert.strictEqual(P.tapeWidth("🔥AB", "tag"), P.tapeWidth("ABCD", "tag"));
    assert.strictEqual(P.tapeWidth("アイ", "tag"), P.tapeWidth("ABCD", "tag"));
    assert.strictEqual(P.tapeLook("É👍🏽", "tag", 1, 3).chars.length, 2);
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
    const page = await loadOverlay({ page: "bair/gameplay", htmlFile: path.join(__dirname, "..", "overlays", "bair", "gameplay.html"), nsps, tempo: TEMPO });
    const tv = await loadOverlay({ page: "bair/player-tv", htmlFile: path.join(__dirname, "..", "overlays", "bair", "player-tv.html"), nsps, tempo: TEMPO });
    // A laid piece's flap goes in the same task as its animations end: a frame between the two
    // showed the flap half taken down (its clip off, its back drawn over the piece), a blink.
    // And no clip and no part of the fold on the compositor: Chrome can draw a composited clip-path
    // animation's frame at an earlier keyframe as it ends (a laid tape blinked to a sliver of itself).
    const onCompositor = (pg) => pg.animations.filter(({ el, anim }) => {
      const k = anim.keyframes;
      const fold = k.some((f) => f.clipPath !== undefined) || (el.closest(".bair-flap") && k.some((f) => f.transform !== undefined));
      return fold && !k.every((f) => "--bair-main" in f);
    }).length;
    const torn = [];
    for (const [name, pg] of [["gameplay", page], ["player-tv", tv]]) {
      const push = pg.animations.push;
      pg.animations.push = function (rec) {
        const cancel = rec.anim.cancel;
        rec.anim.cancel = function () {
          const flap = rec.el.closest(".bair-flap");
          if (flap) queueMicrotask(() => { for (let n = flap; n; n = n.parentNode) if (n === pg.document.documentElement) return void torn.push(name); });
          return cancel.call(this);
        };
        return push.call(this, rec);
      };
    }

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
    const tags = page.$$(".bair-tape").map((t) => ink(t).join("").replace(/ /g, " "));
    const p = gf.sides.map((s) => s.players[0].tag.toUpperCase());
    assert.ok(tags.includes(p[0]) && tags.includes(p[1]), `the tags printed: ${tags.join(", ")}`);
    assert.deepStrictEqual(plain(bair.knobs.map((k) => k.value)), [2, 0]);
    assert.deepStrictEqual(plain(stuck(page.$$(".bair-sticker img")).map((i) => i.src)),
      ["/o/bair/stickers/marth_00.png", "/o/bair/stickers/sheik_00.png", "/o/bair/stickers/fox_00.png"]);
    assert.strictEqual(texts(page.$(".badge-edition")).join(""), "Nº 2", "the badge's number is fixed, whatever the tournament");

    // The player TV: the same set at its own sizes, each score lit on its readout.
    const tvTags = tv.$$(".bair-tape").map((t) => ink(t).join("").replace(/ /g, " "));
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
    // A label that isn't there gives its room to the tag, which prints bigger and stays in its place.
    for (const [win, G] of [[page.window, require("../overlays/bair/geometry").gameplay], [tv.window, require("../overlays/bair/geometry").playerTv]]) {
      for (const a of G.tapes) {
        const height = (tag, bits) => {
          const one = { ...sb, sides: sb.sides.map((sd) => ({ ...sd, losers: !!(bits & 1),
            players: [{ ...sd.players[0], tag, prefix: bits & 2 ? "TEAM" : "", pronoun: bits & 4 ? "they/them" : "" }] })) };
          const plan = win.BairLive.tapePlan(one, a), h = (t) => P.TAPE_SIZES[t.size].h;
          const own = P.tagSize(tag, a.maxW, a.sizes?.tag, a.sizes?.squeeze); // at the page's own size it keeps its line
          if (plan.tag.size !== own) assert.strictEqual(plan.tag.k, 1, `${tag} is condensed for size`);
          if (plan.tag.size !== own) for (const [what, t] of Object.entries(plan)) {
            assert.ok(t.y >= a.room.top && t.y + h(t) <= a.room.bottom, `${what} of ${tag} (${bits}) out of its room: ${t.y}–${t.y + h(t)}`);
          }
          if (plan.pronoun) assert.ok(a.edge === "left" ? plan.pronoun.x >= a.x : plan.pronoun.x + plan.pronoun.w <= a.x, "a pronoun longer than the tag runs onto the sticker");
          return h(plan.tag);
        };
        for (const tag of ["AL", "THISTLE", "COBBLESTONE"]) {
          const hs = [0, 1, 2, 3, 4, 5, 6, 7].map((bits) => height(tag, bits));
          assert.ok(hs.every((x) => x <= hs[0] && x >= hs[7]), `${tag}: ${hs.join(" ")}`);
        }
        assert.ok(height("AL", 0) > height("AL", 7), "a tag alone prints no bigger");
      }
    }
    assert.deepStrictEqual(plain(tv.window.BairPlayerTv.readouts.map(lit)), [2, 0].map((n) => [...P.SEGMENTS[n]].sort().join("")));
    assert.strictEqual(stuck(tv.$$(".bair-sticker img")).length, 3);

    // On the wall only the set picked wears its labels, and the set stacked on it (the gameplay
    // console and the player TV go back and forth between games); not knowing counts as picked.
    const labels = (pg) => pg.$$(".bair-tape, .bair-sticker").length;
    const until = async (fn, what) => { for (let i = 0; i < 300 && !fn(); i++) await sleep(5); assert.ok(fn(), what); };
    const channels = require("../app/lib/bair/channels").createChannels({ obs: {}, io: { emit() {} } }).snapshot().channels;
    relay.emit("bair_channel", { show: true, onAir: "den", moving: false, selected: "den", channels });
    await until(() => labels(page) === 0 && labels(tv) === 0, "the Den: no tapes or stickers on either set");
    assert.ok(page.$("body").classList.contains("away"), "the round window and badge fade");
    relay.emit("bair_channel", { show: true, onAir: "den", moving: true, selected: "gameplay", channels });
    await until(() => labels(page) === 7 && labels(tv) === 7, "landed on gameplay: its labels go back on, and the player TV's stacked on it");
    relay.emit("bair_channel", { show: true, onAir: "bracket", moving: false, selected: "bracket", channels });
    await until(() => labels(page) === 0 && labels(tv) === 0, "another channel: both peel");
    relay.emit("bair_channel", { show: false, onAir: null, moving: false, selected: null });
    await until(() => labels(tv) === 7, "OBS away: back on");
    await until(() => !page.$(".bair-flap") && !tv.$(".bair-flap"), "every piece laid");
    assert.deepStrictEqual(torn, [], "a flap still drawn after its animations were ended");
    assert.ok(page.animations.some(({ anim }) => anim.keyframes.some((f) => f.clipPath)), "no piece was laid with a clip");
    assert.strictEqual(onCompositor(page) + onCompositor(tv), 0, "a clip, or a part of a piece's fold, left to the compositor");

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

  await test("the player TV's cameras switch in OBS under the page's black; a new set goes back to both; the room goes over them", async () => {
    const { createPlayerTvCams, CAMS } = require("../app/lib/bair/player-tv-cams");
    const { ROOM_CAM } = require("../app/lib/bair/scenes");
    const { TV_FLIP, tvViews, playerTv } = require("../overlays/bair/geometry");
    const g = playerTv.cams.glass;
    assert.ok(Math.abs(g.w / g.h / (16 / 9) - 1) < 0.02, "a 16:9 camera fills the whole glass uncropped");
    assert.deepStrictEqual(tvViews().left, [g]);

    const store = new ScoreboardStore();
    const timers = [], calls = [], sent = [], vis = {};
    let roomMissing = false;
    const obs = { onConnected: () => {}, setSceneItemsEnabled: async (scene, on) => {
      calls.push(on);
      if (roomMissing && on[ROOM_CAM]) return { ok: false, error: "No scene items were found in the specified scene by that name or offset." };
      Object.assign(vis, on);
      return { ok: true };
    } };
    const cams = createPlayerTvCams({ store, obs, io: { emit: (ev, d) => sent.push(d) }, timers: { setTimeout: (fn, ms) => timers.push({ fn, ms }) && timers.length, clearTimeout: () => {} },
      log: { log() {}, warn() {}, error() {} } });
    cams.start();
    await sleep(1);
    const on = (v) => Object.keys(CAMS).filter((k) => vis[CAMS[k]]).join() === v && !vis[ROOM_CAM];
    const flush = async () => { timers.splice(0).forEach((t) => t.fn()); await sleep(1); };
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
    await flush();

    // The room (Ctrl+Alt+R): over the cameras, which stay as they were under it, and down again to them.
    cams.setView("right");
    await flush();
    assert.ok(cams.toggleRoom().ok);
    assert.strictEqual(sent.at(-1).view, "room");
    await flush();
    assert.ok(vis[ROOM_CAM] && vis[CAMS.right] && !vis[CAMS.both], "the room up, the right camera still under it");
    const roomSeq = sent.at(-1).seq;
    store.loadSet({ setId: "y", sides: [{ players: [{ tag: "C" }] }, { players: [{ tag: "D" }] }] });
    await sleep(1);
    assert.deepStrictEqual([sent.at(-1).view, sent.at(-1).seq], ["room", roomSeq], "a new set under the room: no flip, the room stays up");
    assert.ok(vis[ROOM_CAM] && vis[CAMS.both] && !vis[CAMS.right], "both cameras under it, for when it comes down");
    cams.toggleRoom();
    assert.strictEqual(sent.at(-1).view, "both", "down again: the cameras it covered");
    await flush();
    assert.ok(on("both"));
    // No room camera in OBS: the cameras stay, and the dock is told why.
    roomMissing = true;
    cams.toggleRoom();
    await flush();
    assert.match(sent.at(-1).error, /No "Part · Room cam" in OBS/);
    assert.ok(on("both"), "the cameras untouched");
    roomMissing = false;
    cams.toggleRoom();
    await flush();
    assert.strictEqual(sent.at(-1).error, null, "leaving the room clears it");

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
    let asks = 0, connected = null;
    const obsUp = { onObsEvent() {}, onConnected(fn) { connected = fn; }, scenes: async () => (asks++, { ok: true, scenes: ["Bair Gameplay"], program: null }),
      transitions: async () => ({ ok: true, current: null, transitions: [] }) };
    const ch = createChannels({ obs: obsUp, io: { emit() {} }, series: ha });
    ch.start();
    connected();
    await sleep(1);
    assert.strictEqual(asks, 0, "the channels ask OBS nothing");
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
    const page = await loadOverlay({ page: "bair/gameplay", htmlFile: path.join(__dirname, "..", "overlays", "bair", "gameplay.html"), nsps, tempo: TEMPO });
    const bair = page.window.BairGameplay;
    const shown = () => page.$$(".bair-layout").filter((l) => !l.classList.contains("off")).map((l) => (l.classList.contains("doubles") ? "doubles" : "singles"));
    const printed = (name) => page.$$(`.bair-layout.${name} .bair-tape`).map((t) => ink(t).join("").replace(/ /g, " "));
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

  await test("the SAMUSUNG bracket: the dock's own pages in every mode, scaled whole into the glass; a flip leaves only the new page", async () => {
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
    const page = await loadOverlay({ page: "bair/bracket", htmlFile: path.join(__dirname, "..", "overlays", "bair", "bracket.html"), nsps, tempo: TEMPO });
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

    // SHINEY's Auto title reads the same sections: a bracket under way is a break.
    const sign = P.soonSign({ tournament: store.tournament(), bracket: store.bracket(), scoreboard: store.scoreboard() });
    assert.strictEqual(sign.top, "BE RIGHT BACK");
    assert.strictEqual(sign.name, "BAIR NECESSITIES Nº 2", "the event, fixed: never the loaded tournament's name");
    assert.strictEqual(P.soonSign({ tournament: store.tournament(), bracket: null, scoreboard: { games: [] } }).top, "STARTING SOON");
    assert.strictEqual(P.soonSign({ bracket: null, scoreboard: { games: [] } }, "thanks").top, "THANKS FOR WATCHING", "a mode the dock picked wins");
  });

  await test("TOSHIBAIR: the casters' names stay on, on the wall as on air; the room camera flips the glass and peels them off", async () => {
    // The app's side: the room over the casters' camera, switched under the page's black.
    const { createCastersCam, SCENE: TOSHIBAIR } = require("../app/lib/bair/casters-cam");
    const { ROOM_CAM } = require("../app/lib/bair/scenes");
    const { TV_FLIP } = require("../overlays/bair/geometry");
    const timers = [], calls = [], sent = [];
    let roomAnswer = { ok: true };
    const camObs = { onConnected() {}, setSceneItemsEnabled: async (scene, on) => { calls.push([scene, on]); return on[ROOM_CAM] ? roomAnswer : { ok: true }; } };
    const cam = createCastersCam({ obs: camObs, io: { emit: (ev, d) => sent.push([ev, d]) }, log: { warn() {} },
      timers: { setTimeout: (fn, ms) => timers.push({ fn, ms }) && timers.length, clearTimeout() {} } });
    cam.start();
    assert.deepStrictEqual(sent.at(-1), ["bair_casters", { room: false, seq: 0, error: null }]);
    assert.ok(cam.toggleRoom().ok);
    assert.deepStrictEqual(sent.at(-1)[1], { room: true, seq: 1, error: null }, "the page hears at once, to flip");
    assert.deepStrictEqual(timers.map((t) => t.ms), [TV_FLIP.switchAtMs], "OBS switches under the page's black");
    roomAnswer = { ok: false, error: "No scene items were found in the specified scene by that name or offset." };
    timers.splice(0).forEach((t) => t.fn());
    await sleep(1);
    assert.deepStrictEqual(calls.at(-1), [TOSHIBAIR, { [ROOM_CAM]: true }]);
    assert.match(sent.at(-1)[1].error, /No "Part · Room cam" in OBS/, "no room camera in OBS: the dock is told");
    assert.ok(cam.setRoom(true).already);
    cam.toggleRoom();
    timers.splice(0).forEach((t) => t.fn());
    await sleep(1);
    assert.deepStrictEqual([calls.at(-1), sent.at(-1)[1].error], [[TOSHIBAIR, { [ROOM_CAM]: false }], null]);
    assert.match(createCastersCam({ obs: camObs, io: { emit() {} }, series: { isBair: () => false } }).setRoom(true).error, /Bair is off/);

    const store = new ScoreboardStore({ setText: { topN: 8, topLabel: "Bo5", defaultLabel: "Flex" } });
    store.setCasters([{ tag: "Rivet", prefix: "HNY", pronoun: "she/her" }, { tag: "Oatmeal", pronoun: "he/him" }]);
    const { io, nsps } = fakeIo();
    const relay = createOverlayChannel({ io, store });
    const page = await loadOverlay({ page: "bair/casters", htmlFile: path.join(__dirname, "..", "overlays", "bair", "casters.html"), nsps, tempo: TEMPO });
    const tags = () => page.$$(".bair-tape.tone-black").map((t) => ink(t).join("").replace(/\s/g, " "));
    const until = async (fn, what) => { for (let i = 0; i < 300 && !fn(); i++) await sleep(5); assert.ok(fn(), what); };

    const osdOn = () => !page.$(".tv-osd").classList.contains("off");
    const osd = () => page.$(".tv-osd").textContent;
    await until(() => tags().length === 2, "the names");
    relay.emit("bair_casters", { room: false, seq: 0, error: null });
    relay.emit("bair_channel", { show: true, onAir: "bracket", moving: false, selected: "bracket" });
    await until(() => tags().length === 0, "another channel picked: the names are off on the wall");
    relay.emit("bair_channel", { show: true, onAir: "bracket", moving: true, selected: "casters" });
    await until(() => tags().length === 2, "pushing in: the names go back on");
    relay.emit("bair_channel", { show: true, onAir: "casters", moving: false, selected: "casters" });
    await sleep(40);
    assert.ok(!osdOn(), "on air: no channel number, the glass hasn't changed");
    assert.deepStrictEqual(plain(tags()), ["RIVET", "OATMEAL"]);
    // The room: the glass changes channel, the names peel off, and its number once the picture locks.
    relay.emit("bair_casters", { room: true, seq: 1, error: null });
    await until(() => tags().length === 0, "the names peeled off for the room");
    await until(() => osdOn() && osd() === "CH 06ROOM", "the room's channel, once the picture locks");
    store.setCasters([{ tag: "Rivet", prefix: "HNY", pronoun: "she/her" }, { tag: "Oats", pronoun: "he/him" }]);
    await sleep(40);
    assert.strictEqual(tags().length, 0, "a name edit under the room waits for the casters");
    relay.emit("bair_casters", { room: false, seq: 2, error: null });
    await until(() => osd() === "CH 06COMMENTARY", "back to the casters: their channel");
    await until(() => tags().length === 2, "the names back on");
    assert.deepStrictEqual(plain(tags()), ["RIVET", "OATS"]);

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
  });

  await test("SHINEY's rotation: each row its own time, skipped ones passed over, Show for a full turn, off holds", () => {
    const { createRotation } = require("../app/lib/bair/soon-rotation");
    let clock = 0, due = null, changes = 0;
    const timers = { setTimeout: (fn, ms) => (due = { fn, at: clock + ms }), clearTimeout: () => { due = null; } };
    const pass = (sec) => { const to = clock + sec * 1000; while (due && due.at <= to) { const d = due; due = null; clock = d.at; d.fn(); } clock = to; };
    const r = createRotation({ timers, now: () => clock, onChange: () => changes++ });
    const rows = [{ id: "a" }, { id: "b", seconds: 20 }, { id: "c", skip: true }, { id: "d" }];
    const say = (over = {}) => r.update({ rows, auto: true, seconds: 10, ...over });
    say();
    r.start();
    assert.strictEqual(r.at, "a");
    pass(10);
    assert.strictEqual(r.at, "b");
    pass(19);
    assert.strictEqual(r.at, "b", "b has its own 20 seconds");
    pass(1);
    assert.strictEqual(r.at, "d", "c is skipped");
    r.show("c");
    pass(9);
    assert.strictEqual(r.at, "c", "a skipped row shown gets its full time");
    say({ rows: [rows[3], rows[2], rows[1], rows[0]] });
    assert.strictEqual(r.at, "c", "a reorder leaves what's up");
    pass(1);
    assert.strictEqual(r.at, "b", "and what was left of its turn; the rotation carries on from there");
    say({ auto: false });
    pass(600);
    assert.strictEqual(r.at, "b", "off: it holds");
    say();
    pass(19);
    assert.strictEqual(r.at, "b", "back on: a full turn");
    say({ rows: [rows[0], rows[2], rows[3]] });
    assert.strictEqual(r.at, "d", "deleted while up: the next one still here, past the skipped");
    const only = rows.map((x) => ({ ...x, skip: x.id !== "d" }));
    say({ rows: only });
    changes = 0;
    pass(60);
    assert.deepStrictEqual([r.at, changes], ["d", 0], "one row left to show: it stays, and nothing is sent");
    say({ rows: rows.map((x) => ({ ...x, skip: true })) });
    pass(10);
    assert.strictEqual(r.at, null, "every row skipped: nothing, once its turn is over");
    r.stop();
    assert.strictEqual(due, null);
    r.start("c");
    assert.strictEqual(r.at, "c", "what was held comes back");
  });

  await test("SHINEY: rows are saved, shown and ordered; an old file is converted; the video or the room clears the glass only once OBS shows it", async () => {
    const { createSoon, SCENE } = require("../app/lib/bair/soon");
    const { SOON_VIDEO, ROOM_CAM } = require("../app/lib/bair/scenes");
    const { TV_FLIP } = require("../overlays/bair/geometry");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "soon-"));
    const file = path.join(dir, "bair-soon.json"), slidesDir = path.join(dir, "slides"), videoDir = path.join(dir, "videos");
    const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
    const jpg = Buffer.from("ffd8ffe000104a46494600", "hex");
    fs.writeFileSync(path.join(dir, "logo.png"), png);
    fs.mkdirSync(videoDir);
    for (const f of ["trailer 10.mp4", "trailer 2.mp4", "notes.txt"]) fs.writeFileSync(path.join(videoDir, f), "");
    fs.writeFileSync(path.join(dir, "outside.mp4"), "");
    const calls = [];
    let obsAnswer = { ok: true };
    const media = { looping: true };   // the source's own settings, as OBS keeps them
    const obs = {
      onConnected: (fn) => { obs.connect = fn; },
      onObsEvent: (name, fn) => { if (name === "MediaInputPlaybackEnded") obs.ended = () => fn({ inputName: SOON_VIDEO }); },
      setSceneItemsEnabled: async (scene, on) => { calls.push([scene, on]); return obsAnswer; },
      inputSettings: async () => ({ ok: true, settings: { ...media } }),
      setInputSettings: async (name, s) => { calls.push([name, s]); Object.assign(media, s); return { ok: true }; },
      restartMedia: async (name) => { calls.push([name, "restart"]); return { ok: true }; },
    };
    let bair = true, clock = 0;
    const timers = [];
    // Only the glass's own switch: the rotations have a test of their own.
    const flush = async () => { timers.splice(0).filter((t) => t.ms === TV_FLIP.switchAtMs).forEach((t) => t.fn()); await sleep(5); };
    const make = () => createSoon({ obs, io: { emit() {} }, config: { BAIR_VIDEO_FOLDER: videoDir }, series: { isBair: () => bair, onChange() {} }, file, slidesDir,
      seed: [path.join(dir, "logo.png")], log: { log() {}, warn() {}, error() {} }, now: () => clock,
      timers: { setTimeout: (fn, ms) => timers.push({ fn, ms }) && timers.length, clearTimeout() {} } });

    const soon = make();
    soon.start();
    await flush();
    const items = () => soon.snapshot().screen.items;
    assert.deepStrictEqual(items().map((i) => i.image?.name ?? i.id), ["title", "logo"], "a first start: the title card and the logo");
    assert.match(soon.addPicture(Buffer.from("<svg/>"), "sneaky.png").error, /Not a picture/, "the name doesn't make it a picture");
    const { picture } = soon.addPicture(jpg, "sponsor.png");
    assert.match(picture.url, /^\/assets\/bair-slides\/[a-f0-9]{12}\.jpg$/, "the bytes pick the extension");
    const park = soon.saveItem({ list: "screen", heading: "  The   Park ", body: ["Open late", " "], image: picture, seconds: 20 });
    assert.deepStrictEqual([items()[2].heading, items()[2].body, items()[2].seconds], ["The Park", ["Open late"], 20]);
    assert.match(soon.saveItem({ list: "screen", heading: "" }).error, /Nothing to show/);
    assert.match(soon.saveItem({ list: "screen", heading: "x".repeat(81) }).error, /81 characters/, "too long is refused, never cut");
    assert.match(soon.saveItem({ list: "screen", image: { file: "../../config.js" } }).error, /isn't here/);
    assert.match(soon.saveItem({ list: "lines", text: "x", seconds: 1 }).error, /3 to 300/);
    assert.match(soon.removeItem({ list: "screen", id: "title" }).error, /not deleted/);
    assert.match(soon.order({ list: "screen", ids: ["title"] }).error, /every row/, "an order that drops one is refused");
    assert.ok(soon.order({ list: "screen", ids: [park.id, "title", items()[1].id] }).ok);

    // Show brings back the cards; a credit brings up the credits, from that row.
    const june = soon.saveItem({ list: "credits", role: "Bracket", names: ["June", "Moss"] });
    let r = soon.showItem({ list: "credits", id: june.id });
    assert.deepStrictEqual([r.mode, r.credits.jump], ["credits", { id: june.id, seq: 1 }]);
    r = soon.showItem({ list: "screen", id: park.id });
    assert.deepStrictEqual([r.mode, r.screen.at], ["auto", park.id]);
    assert.strictEqual(soon.set({ mode: "brb" }).screen.at, "title", "a title picked: its card is up");
    assert.match(soon.set({ mode: "later" }).error, /No mode/);
    assert.match(soon.set({ glass: "tv" }).error, /No glass/);

    // The video: from its folder only, loaded into OBS's source before it's shown.
    assert.deepStrictEqual(soon.videos().files, ["trailer 2.mp4", "trailer 10.mp4"]);
    for (const f of ["../outside.mp4", "notes.txt", "gone.mp4"]) assert.match(soon.setVideo({ file: f, show: true }).error, /No "/);
    timers.length = calls.length = 0;
    r = soon.setVideo({ file: "trailer 2.mp4", loop: false, show: true });
    assert.deepStrictEqual([r.glass, r.shown], ["video", false], "the cards stay up until OBS answers");
    assert.deepStrictEqual(timers.map((t) => t.ms), [TV_FLIP.switchAtMs], "OBS switches under the page's black");
    await flush();
    const full = path.join(videoDir, "trailer 2.mp4").replace(/\\/g, "/");
    assert.deepStrictEqual(calls, [[SOON_VIDEO, { is_local_file: true, local_file: full, looping: false }], [SCENE, { [SOON_VIDEO]: true }], [SCENE, { [ROOM_CAM]: false }]]);
    assert.strictEqual(soon.snapshot().shown, true, "OBS showed it: the glass clears");
    calls.length = 0;
    await obs.connect();
    assert.ok(!calls.some(([name]) => name === SOON_VIDEO), "OBS says hello again: the file isn't set twice, which would start it over");
    obs.ended();
    assert.strictEqual(soon.snapshot().glass, "video", "an end right after the change is the old video's");
    clock = 5000;
    soon.setVideo({ loop: true });
    await flush();
    clock = 10000;
    obs.ended();
    assert.strictEqual(soon.snapshot().glass, "video", "Loop on: it goes round");
    soon.setVideo({ loop: false });
    await flush();
    clock = 15000;
    obs.ended();
    assert.strictEqual(soon.snapshot().glass, "cards", "Loop off: the cards come back");
    await flush();
    // One picks the glass: the room turns the video off.
    soon.toggleRoom();
    calls.length = 0;
    await flush();
    assert.deepStrictEqual(calls, [[SCENE, { [ROOM_CAM]: true }], [SCENE, { [SOON_VIDEO]: false }]]);
    soon.toggleRoom();
    await flush();
    assert.deepStrictEqual([soon.snapshot().glass, soon.snapshot().shown], ["cards", false], "Ctrl+Alt+R again: the cards");
    // A missing source: the cards stay up and the dock is told why.
    obsAnswer = { ok: false, error: "No scene items were found in the specified scene by that name or offset." };
    soon.set({ glass: "video" });
    await flush();
    assert.strictEqual(soon.snapshot().shown, false);
    assert.match(soon.snapshot().error, /No "Bair Starting Soon · Video" in OBS/);
    obsAnswer = { ok: true };
    await obs.connect();
    assert.deepStrictEqual([soon.snapshot().shown, soon.snapshot().error], [true, null], "the next OBS connect tries again");

    // A restart: the order, and the row held with auto-scroll off. An upload never saved is swept.
    soon.addPicture(png, "never saved.png");
    soon.setList({ list: "screen", auto: false });
    soon.showItem({ list: "screen", id: park.id });
    const again = make();
    again.start();
    assert.deepStrictEqual([again.snapshot().screen.at, again.snapshot().screen.items[0].id], [park.id, park.id]);
    assert.strictEqual(again.snapshot().glass, "cards", "a restart puts the cards back");
    assert.strictEqual(fs.readdirSync(slidesDir).length, 2);
    assert.ok(again.removeItem({ list: "screen", id: park.id }).ok);
    assert.strictEqual(fs.readdirSync(slidesDir).length, 1, "a picture's file goes with its item");

    // A file from before the lists becomes rows, and is kept.
    const logo = fs.readdirSync(slidesDir)[0];
    const v1 = { mode: "credits", lines: ["Sponsor: The Park"], credits: ["Production: Ace, June", "Thank you"], slides: [{ id: "x", file: logo, name: "logo" }] };
    fs.writeFileSync(file, JSON.stringify(v1));
    const old = make().snapshot();
    assert.deepStrictEqual(old.screen.items.map((i) => i.image?.name ?? i.id), ["title", "logo"]);
    assert.deepStrictEqual([old.mode, old.lines.items[0].text], ["credits", "Sponsor: The Park"]);
    assert.deepStrictEqual(old.credits.items.map((c) => [c.role, c.names]), [["Production", ["Ace", "June"]], ["", ["Thank you"]]]);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, "bair-soon.v1.json"), "utf8")), v1);

    bair = false;
    calls.length = timers.length = 0;
    const away = make();
    away.start();
    assert.match(away.set({ glass: "room" }).error, /Bair is off/);
    assert.match(away.setVideo({ show: true }).error, /Bair is off/);
    assert.deepStrictEqual([calls, timers], [[], []], "Hundred Acres on: OBS asked nothing, nothing turning");
    fs.writeFileSync(file, "{");
    make();
    assert.ok(fs.existsSync(file + ".bad"), "an unreadable file is moved aside, not overwritten");
    assert.ok(fs.existsSync(path.join(slidesDir, logo)), "and its pictures are left alone");
  });

  await test("SHINEY's page: an item's three layouts, the lines, the credits' jump and hold, and the clear glass", async () => {
    const store = new ScoreboardStore();
    store.setCasters([{ tag: "Rivet" }]);
    store.setTournament({ name: "Bair Necessities #2", venueName: "The Park Arcade", startAt: Date.now() / 1000 + 3600 });
    const { io, nsps } = fakeIo();
    const relay = createOverlayChannel({ io, store });
    // Whether an item's text fits is counted, for the page and the dock alike.
    const { fit, litFor } = require("../overlays/bair/soon-fit");
    const short = fit({ heading: "FRIENDLIES", body: ["Setups 5 to 8"], image: null });
    assert.deepStrictEqual([short.fits, short.heading], [true, 168]);
    const long = Array(6).fill("word ".repeat(24).trim());
    assert.ok(fit({ heading: "RULES", body: long, image: null }).body < short.body, "more text, smaller");
    assert.ok(!fit({ heading: "RULES", body: long, image: {} }).fits, "beside a picture it's too long at the smallest that reads");
    const ink = (v) => [...Array(40).fill([0, 0, 0, 0]), ...Array(60).fill([v, v, v, 255])].flat();
    assert.deepStrictEqual([litFor(ink(20)), litFor(ink(250)), litFor(Array(100).fill([20, 20, 20, 255]).flat())], [true, false, false],
      "dark ink on nothing gets the cream glass; white ink (The Park) and a whole photo keep the dark");

    const page = await loadOverlay({ page: "bair/soon", htmlFile: path.join(__dirname, "..", "overlays", "bair", "soon.html"), nsps, tempo: TEMPO });
    const until = async (fn, what) => { for (let i = 0; i < 300 && !fn(); i++) await sleep(5); assert.ok(fn(), what); };
    const text = (sel) => page.$$(sel).map((n) => n.textContent);
    const image = { url: "/assets/bair-slides/a.png" };
    const SCREEN = [{ id: "title" }, { id: "text", heading: "Friendlies", body: ["Setups 5 to 8", "Ask a TO"], image: null },
      { id: "both", heading: "The Park", body: [], image }, { id: "pic", heading: "", body: [], image }];
    const LINES = [{ id: "l", text: "Sponsor: The Park" }];
    const CREDITS = [{ id: "c1", role: "Bracket", names: ["June", "Moss"] }, { id: "c2", role: "Production", names: ["Ace"], skip: true }, { id: "c3", role: "", names: ["Thank you"] }];
    let msg = { mode: "auto", glass: "cards", shown: false, error: null, seq: 0, screen: { at: "title", items: SCREEN }, lines: { at: null, items: LINES }, credits: { auto: true, jump: { id: null, seq: 0 }, items: CREDITS } };
    const say = (over) => { msg = { ...msg, ...over }; relay.emit("bair_soon", msg); };
    const up = (at) => say({ mode: "auto", screen: { at, items: SCREEN } });

    say({});
    await until(() => text(".sb-top")[0] === "STARTING SOON", "the title card");
    await until(() => text(".sb-rest")[0] === "BAIR NECESSITIES Nº 2", "no line up: the event, and no venue or start time of its own");
    say({ lines: { at: "l", items: LINES } });
    await until(() => text(".sb-lead")[0] === "SPONSOR", "a line, its role in gold");
    up("text");
    await until(() => text(".sb-heading")[0] === "FRIENDLIES", "text alone");
    assert.deepStrictEqual(plain(text(".sb-body div")), ["Setups 5 to 8", "Ask a TO"], "the body as typed: a password keeps its case");
    assert.ok(!page.$(".sb-item img"));
    up("both");
    await until(() => page.$(".sb-item.with-pic img") && text(".sb-heading")[0] === "THE PARK", "a picture beside its text");
    up("pic");
    await until(() => page.$(".sb-pic img") && !page.$(".sb-item"), "a picture alone");
    say({ screen: { at: null, items: SCREEN } });
    await until(() => text(".sb-top")[0] === "STARTING SOON", "every row skipped: the title card");

    say({ mode: "credits" });
    await until(() => text(".sb-credit").length === 3, "the credits");
    assert.deepStrictEqual(plain(text(".sb-credit")), ["JUNE", "MOSS", "THANK YOU"], "no casters of its own, and none skipped");
    const S = () => page.window.BairSoon.state();
    say({ credits: { ...msg.credits, jump: { id: "c3", seq: 1 } } });
    await until(() => S().credit === "c3" && S().rolling, "a jump: from that row, still rolling");
    say({ credits: { ...msg.credits, auto: false } });
    await until(() => !S().rolling, "auto-scroll off: it holds");

    const covered = () => S().covered;
    const osdText = () => (page.$(".tv-osd").classList.contains("off") ? "" : page.$(".tv-osd").textContent);
    const off = () => page.$(".sb-screen").classList.contains("off");
    say({ glass: "video", seq: 1, error: "OBS isn't connected" });
    await until(covered, "the glass changes channel");
    await until(() => !covered(), "and comes up");
    assert.ok(!off(), "asked for but not shown: the cards stay up");
    say({ shown: true, error: null });
    await until(off, "the video on: the glass clear for OBS's media source");
    say({ glass: "room", seq: 2 });
    await until(() => osdText() === "CH 02ROOM", "the room: its channel once the picture locks");
    assert.ok(off());
  });

  await test("A transition's settings wait until OBS has really switched to it: it answers the switch before it's done", async () => {
    const { ObsClient } = require("../app/lib/obs-client");
    // As the real OBS does (33.0.3): the switch is answered at once and made on
    // its UI thread a moment later. Until then the settings go to the old
    // transition: refused by a Fade, written over any other's.
    let current = "Fade", switches = true;
    const got = { "Bair Move": [], WebcamMove: [] }, order = [];
    const obs = new ObsClient(() => ({ enabled: true }));
    obs._connected = true;
    obs._obs.call = async (req, d) => {
      order.push(req);
      switch (req) {
        case "SetCurrentSceneTransition": if (switches) setTimeout(() => { current = d.transitionName; }, 25); return {};
        case "GetCurrentSceneTransition": return { transitionName: current };
        case "SetCurrentSceneTransitionSettings":
          if (current === "Fade") throw new Error("The current transition does not support custom settings.");
          got[current].push(d.transitionSettings);
          return {};
        case "SetCurrentSceneTransitionDuration": case "SetCurrentProgramScene": return {};
        default: throw new Error(`unexpected ${req}`);
      }
    };
    for (const from of ["Fade", "WebcamMove"]) {
      current = from;
      assert.deepStrictEqual(await obs.switchScene("Bair Den", "Bair Move", 900, { easing_match: 3 }), { ok: true });
      assert.strictEqual(order.at(-1), "SetCurrentProgramScene", "the scene goes last, with the easing in");
      current = from;
      assert.deepStrictEqual(await obs.setTransitionSettings("Bair Move", { curve_match: 0 }), { ok: true });
    }
    assert.strictEqual(got["Bair Move"].length, 4);
    assert.deepStrictEqual(got.WebcamMove, [], "the operator's own transition keeps its settings");
    // One that never comes is an error, not a hang.
    switches = false; current = "Fade";
    assert.match((await obs.switchScene("Bair Den", "Bair Move", 900, { easing_match: 3 })).error, /didn't switch to the transition "Bair Move"/);
  });

  await test("Close OBS: the clip buffer has really stopped before OBS is asked to close, and it comes back on", async () => {
    const { ObsClient } = require("../app/lib/obs-client");
    const { createObsClose } = require("../app/lib/obs-close");
    const { NAMES } = require("../app/lib/clips/feed");
    // Source Record 0.5.0 freezes OBS when it closes with the buffer running, and
    // the setting goes off before the output does.
    let settings = { replay_buffer: true, replay_duration: 15 }, running = true, streaming = false;
    const quiet = { log() {}, warn() {} };
    const mk = (clipper = { enabled: false }) => {
      const o = new ObsClient(() => clipper);
      o._connected = true;
      o._obs.call = async (req, d) => {
        switch (req) {
          case "GetSourceFilter": return { filterEnabled: true, filterSettings: { ...settings } };
          case "SetSourceFilterSettings":
            Object.assign(settings, d.filterSettings);
            if (settings.replay_buffer) running = true;
            else setTimeout(() => { running = false; }, 150);
            return {};
          case "SetSourceFilterEnabled": return {};
          case "GetOutputList": return { outputs: [{ outputName: `${NAMES.feed} - ${NAMES.filter}`, outputActive: running }] };
          case "GetStreamStatus": return { outputActive: streaming };
          case "GetRecordStatus": return { outputActive: false };
          default: throw new Error(`refused: ${req}`);
        }
      };
      return o;
    };
    let says = "closed";
    const asked = [];
    const closer = (obs, url = "ws://127.0.0.1:4455") => createObsClose({ obs, url: () => url, log: quiet, closeWindow: async (port) => { asked.push([port, running]); return says; } });
    const settle = () => new Promise((r) => setTimeout(r, 20));

    const obs = mk();
    const c = closer(obs);
    const [a, b] = await Promise.all([c.close(), c.close()]);
    assert.deepStrictEqual([a, b], [{ ok: true }, { ok: true }]);
    assert.deepStrictEqual(asked, [[4455, false]], "asked once, with the output stopped and not just the setting");
    assert.match((await obs.saveClip()).error, /OBS is closing/, "a clip saved now would start the buffer again");

    // OBS open again: on, even with the clipper off; one the operator turned off stays off.
    mk()._fresh({}); await settle();
    assert.strictEqual(settings.replay_buffer, true);
    Object.assign(settings, { replay_buffer: false });
    mk()._fresh({}); await settle();
    assert.strictEqual(settings.replay_buffer, false);

    // An OBS still loading takes the socket and refuses everything: waited out, or the feed reads as missing.
    settings = { replay_buffer: false, replay_duration: 15, slippi_app_closed_obs: true };
    const early = mk({ enabled: false, obsMonitor: true, obsUrl: "ws://127.0.0.1:4455" });
    early._connected = false;
    early._open = async () => {};
    const ready = early._obs.call;
    let refusals = 2;
    early._obs.call = async (req, d) => {
      if (refusals > 0) { refusals--; throw Object.assign(new Error("OBS is not ready to perform the request."), { code: 207 }); }
      return req === "GetVersion" ? {} : ready(req, d);
    };
    assert.deepStrictEqual(await early._connect(), { ok: true }); await settle();
    assert.strictEqual(settings.replay_buffer, true);
    early.close();

    // OBS stayed open: the buffer's back. Frozen: nothing more is asked of it.
    settings.replay_buffer = running = true; says = "open";
    assert.match((await closer(mk()).close()).error, /still open/);
    assert.deepStrictEqual([settings.replay_buffer, running], [true, true]);
    says = "frozen";
    assert.match((await closer(mk()).close()).error, /Task Manager/);
    assert.strictEqual(settings.replay_buffer, false);

    // Never mid-stream, never another PC's OBS.
    settings.replay_buffer = running = streaming = true; asked.length = 0;
    assert.match((await closer(mk()).close()).error, /Stop the stream first/);
    streaming = false;
    assert.match((await closer(mk(), "ws://100.64.0.9:4455").close()).error, /another PC/);
    assert.deepStrictEqual([asked, settings.replay_buffer], [[], true]);
  });

  await test("The clip feed: Source Record's path joins the library; shown, the bank plays oldest first, and only what started is dumped (ZAINITH, then the break)", async () => {
    const { ObsClient } = require("../app/lib/obs-client");
    const { createClipRecorder } = require("../app/lib/clip-recorder");
    const { createClipLibrary } = require("../app/lib/clips/library");
    const { createClipTv } = require("../app/lib/clips/clip-tv");
    const { createSeries } = require("../app/lib/series");
    const { NAMES } = require("../app/lib/clips/feed");
    // The real OBS client, its socket faked at obs-websocket's call() and events.
    const filter = { filterEnabled: true, filterSettings: { replay_buffer: true, replay_duration: 30 } };
    let program = "Gameplay", nextPath = null, mediaState = "OBS_MEDIA_STATE_PLAYING";
    const asked = [], speeds = [], cursors = [], told = [], cuts = [];
    // The two sources taking turns: which shows, and what each has.
    const players = { [NAMES.clip]: { id: 1, on: true, file: "" }, [NAMES.clipB]: { id: 2, on: true, file: "" } };
    const byId = (id) => Object.values(players).find((p) => p.id === id);
    const showing = () => Object.keys(players).filter((n) => players[n].on);
    // An 8×8 grey BMP: the hidden source's first frame is there.
    const bmp = Buffer.alloc(54 + 8 * 8 * 3, 128);
    bmp.write("BM", 0, "latin1"); bmp.writeUInt32LE(bmp.length, 2); bmp.writeUInt32LE(54, 10); bmp.writeUInt32LE(40, 14);
    bmp.writeInt32LE(8, 18); bmp.writeInt32LE(8, 22); bmp.writeUInt16LE(1, 26); bmp.writeUInt16LE(24, 28);
    const mkObs = () => {
      const o = new ObsClient(() => ({ enabled: true, autoStartBuffer: true }));
      o._connected = true;
      o._obs.call = (req, d) => call(o, req, d);
      return o;
    };
    const call = async (obs, req, d) => {
      switch (req) {
        case "GetSourceFilter": return { ...filter };
        case "CallVendorRequest":
          assert.deepStrictEqual([d.vendorName, d.requestType, d.requestData], ["source-record", "replay_buffer_save", { source: NAMES.feed, filter: NAMES.filter }]);
          setImmediate(() => obs._obs.emit("VendorEvent", { vendorName: "source-record", eventType: "replay_buffer_saved", eventData: { path: nextPath, source: NAMES.feed } }));
          return { responseData: { success: true } };
        case "GetInputSettings": return { inputSettings: { local_file: players[d.inputName].file } };
        case "SetInputSettings": {
          const p = players[d.inputName];
          const file = d.inputSettings.local_file;
          assert.ok(file != null, "every load names its file");
          if (file && p.on) throw new Error(`${d.inputName} loaded while it shows: a blank on air`);
          p.file = file;
          if (!file) return {};
          asked.push(path.basename(file));
          speeds.push(d.inputSettings.speed_percent);
          setImmediate(() => obs._obs.emit("MediaInputPlaybackStarted", { inputName: d.inputName }));
          return {};
        }
        case "GetSceneItemList":
          assert.strictEqual(d.sceneName, NAMES.playback);
          return { sceneItems: Object.entries(players).map(([sourceName, p]) => ({ sourceName, sceneItemId: p.id, sceneItemEnabled: p.on })) };
        case "GetSceneItemId": return { sceneItemId: players[d.sourceName].id };
        case "SetSceneItemEnabled": {
          const p = byId(d.sceneItemId);
          if (d.sceneItemEnabled && !p.on) cuts.push(d.sceneItemId);
          p.on = d.sceneItemEnabled;
          assert.ok(showing().length >= 1, "never a frame with neither source showing");
          return {};
        }
        case "GetSourceScreenshot": return { imageData: `data:image/bmp;base64,${bmp.toString("base64")}` };
        case "GetMediaInputStatus": return { mediaState, mediaCursor: 6400, mediaDuration: 15000 };
        case "SetMediaInputCursor": assert.ok(!players[d.inputName].on, "the seek is on the hidden source"); cursors.push(d.mediaCursor); return {};
        case "GetSceneList": return { scenes: [], currentProgramSceneName: program };
        case "GetInputList": return { inputs: [] };
        case "SetSourceFilterSettings": Object.assign(filter.filterSettings, d.filterSettings); return {};
        case "SetSourceFilterEnabled": filter.filterEnabled = d.filterEnabled; return {};
        default: throw new Error(`unexpected ${req}`);
      }
    };
    let obs = mkObs();
    const event = (ev, d) => obs._obs.emit(ev, d);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clips-"));
    const store = new ScoreboardStore({ setText: { topN: 8, topLabel: "Bo5", defaultLabel: "Flex" } });
    store.setPlayer(0, 0, { tag: "Rivet", prefix: "HNY" });
    store.setPlayer(1, 0, { tag: "Splice" });
    store.setCharacter(0, 0, { codename: "fox", name: "Fox", skin: 0 });
    const gone = new Set();
    const quiet = { log() {}, warn() {}, error() {} };
    let t = 1000, onAir = "playerTv", hear = null;
    const channels = { snapshot: () => ({ onAir, moving: false }), onChange: (fn) => { hear = fn; } };
    const series = createSeries({ file: path.join(dir, "series.json"), log: quiet });
    series.set("bair");
    const make = () => {
      const library = createClipLibrary({ store, file: path.join(dir, "clips.json"), exists: (f) => !gone.has(path.basename(f)), now: () => t, log: quiet });
      const tv = createClipTv({ obs, io: { emit: (ev, d) => told.push([ev, d]) }, library, channels, series, breakScene: () => "Break", file: path.join(dir, "clip-tv.json"), now: () => t, log: quiet });
      tv.start();
      return { library, tv };
    };
    let { library, tv } = make();
    const ctx = { obs, clipperSettings: { get: () => ({ notifySidePanel: false }) }, store, portMap: {}, io: { emit() {} }, state: { recentClips: [] } };
    let recorder = createClipRecorder(ctx, () => {}, library);
    const save = async (name, combo = null) => {
      nextPath = `C:/clips/${name}`;
      const r = await obs.saveClip();
      assert.deepStrictEqual(r, { ok: true, path: nextPath }, "the path from the plugin's event");
      recorder.recordClip(combo == null ? null : { moveCount: 5, damage: 60 }, { name: "", teamNum: combo == null ? null : combo + 1 }, r);
      await sleep(5); await tv.idle();
    };
    const settle = async () => { await sleep(5); await tv.idle(); };
    const end = async () => { t += 1000; event("MediaInputPlaybackEnded", { inputName: showing()[0] }); await settle(); };
    await settle();
    assert.deepStrictEqual(showing(), [NAMES.clip], "at connect, one source shows");

    // Any channel on air: every clip is the feed's, so every clip is banked.
    await save("c1.mp4");
    await save("c2.mp4", 1);
    await save("c3.mp4");
    assert.deepStrictEqual(asked, ["c1.mp4"], "the wall's loop starts with the first clip");
    assert.deepStrictEqual(plain(library.list().map((c) => [c.by, c.combo])), [["hand", null], ["clipper", 1], ["hand", null]]);
    await end();
    assert.deepStrictEqual(asked.slice(-1), ["c2.mp4"], "the wall plays on through the last 20");

    onAir = "replay";
    hear({ onAir: "replay", moving: true });
    await settle();
    assert.strictEqual(asked.length, 2, "still pushing in: the wall's clip plays on");
    hear({ onAir: "replay", moving: false });
    await settle();
    let s = tv.snapshot();
    assert.deepStrictEqual([asked.at(-1), s.playing, s.index, s.count], ["c1.mp4", "bank", 1, 3], "at rest: the bank, oldest first");
    assert.deepStrictEqual(plain(s.clip.sides.map((x) => [x.tag, x.character?.codename ?? null])), [["Rivet", "fox"], ["Splice", null]], "the names and characters at the save");
    await end();
    s = tv.snapshot();
    assert.deepStrictEqual([asked.at(-1), s.index, s.clip.combo], ["c2.mp4", 2, 1], "the next, with the combo's side");

    hear({ onAir: "replay", moving: true });   // leaving
    await settle();
    s = tv.snapshot();
    assert.deepStrictEqual([s.queued, s.banked, s.dumpOnSave], [3, 1, true], "leaving keeps the bank (c3 never shown); the next clip clears what was");
    assert.strictEqual(asked.at(-1), "c2.mp4", "the clip playing finishes");
    await end();
    assert.strictEqual(asked.at(-1), "c3.mp4", "then the wall's loop goes on from where it was");
    hear({ onAir: "replay", moving: false });
    await settle();
    assert.deepStrictEqual([asked.at(-1), tv.snapshot().count], ["c1.mp4", 3], "shown again with nothing new: the same bank again, from its first");
    hear({ onAir: "replay", moving: true });
    await settle();

    // Hundred Acres: the bank shows when the program scene is the Clips tab's break scene. A restart
    // reads the bank back; a file gone from disk is dropped.
    series.set("hundred-acres");
    await save("c4.mp4");
    gone.add("c3.mp4");
    obs = mkObs();
    ({ library, tv } = make());
    recorder = createClipRecorder(ctx, () => {}, library);
    await settle();
    assert.strictEqual(tv.snapshot().banked, 1, "c4 banked, c3 gone");
    const loaded = () => Object.values(players).filter((p) => p.file).map((p) => path.basename(p.file));
    assert.deepStrictEqual([loaded(), tv.snapshot().playing], [[], null], "Hundred Acres off the break: nothing plays, and what OBS still had is emptied");
    program = "Break";
    event("CurrentProgramSceneChanged", { sceneName: "Break" });
    await settle();
    s = tv.snapshot();
    assert.deepStrictEqual([asked.at(-1), s.playing, s.count], ["c4.mp4", "bank", 1], "the break: the bank (c1 and c2 cleared by c4, c3 gone from disk)");

    // On air, a new clip joins the bank and plays in its turn; ◀ ▶ step through it, looping.
    await save("c5.mp4");
    s = tv.snapshot();
    assert.deepStrictEqual([asked.at(-1), s.index, s.count, s.dumpOnSave], ["c4.mp4", 1, 2, false], "saved on air: banked, nothing cleared");
    await end();
    assert.strictEqual(asked.at(-1), "c5.mp4", "its turn");
    await tv.step(-1);
    assert.strictEqual(asked.at(-1), "c4.mp4", "back");
    await tv.step(-1);
    assert.strictEqual(asked.at(-1), "c5.mp4", "back from the first: the last");
    await tv.step(1);
    assert.strictEqual(asked.at(-1), "c4.mp4", "on from the last: the first");
    // Pressed again while the last press is loading: the newer press wins, and one source shows.
    await Promise.all([tv.step(1), tv.step(1)]);
    assert.deepStrictEqual([showing().length, path.basename(players[showing()[0]].file), tv.snapshot().clip.file], [1, "c4.mp4", "c4.mp4"], "on twice: c5, then c4");

    // Each change loads in the hidden source and cuts to it; the one taken off is emptied.
    assert.deepStrictEqual([showing().length, Object.values(players).filter((p) => p.file).length], [1, 1], "one shows, and only it has a clip");
    const before = cuts.length;
    // The speed: the same clip at the new speed in the other source, sent to where this one is; a new clip plays at 100%.
    let r = await tv.setSpeed("slower");
    assert.deepStrictEqual([r.ok, r.speed, speeds.at(-1), cursors.at(-1), asked.at(-1)], [true, 75, 75, 6400, "c4.mp4"], "slower, and back where it was");
    assert.strictEqual(cuts.length, before + 1, "a cut to the other source");
    await tv.setSpeed("slower"); await tv.setSpeed("slower"); r = await tv.setSpeed("slower");
    assert.deepStrictEqual([r.speed, r.already], [25, true], "25% is the slowest");
    r = await tv.setSpeed("normal");
    assert.strictEqual(r.speed, 100);
    // A clip that never moves (a file OBS can't decode) never ends either: the next plays. One paused in OBS stays.
    t += 2000;
    mediaState = "OBS_MEDIA_STATE_PAUSED";
    for (let i = 0; i < 5; i++) await tv.watch();
    assert.strictEqual(asked.at(-1), "c4.mp4", "paused: left alone");
    mediaState = "OBS_MEDIA_STATE_PLAYING";
    for (let i = 0; i < 4; i++) await tv.watch();
    assert.strictEqual(asked.at(-1), "c5.mp4", "stuck: on to the next");
    await tv.step(-1);
    await tv.setSpeed("faster");
    await end();
    assert.deepStrictEqual([asked.at(-1), speeds.at(-1), tv.snapshot().speed], ["c5.mp4", 100, 100], "the next clip at normal speed");
    assert.ok(told.some(([ev, d]) => ev === "clip_tv" && d.speed === 150), "the dock hears the speed");
    assert.ok(!told.some(([ev, d]) => ev === "bair_replay" && d.speed === 150), "ZAINITH's page hears nothing with Hundred Acres on");

    // Off the break the bank stays; the next clip clears what was shown. Clear empties it.
    program = "Gameplay";
    event("CurrentProgramSceneChanged", { sceneName: "Gameplay" });
    await settle();
    assert.strictEqual(tv.snapshot().queued, 2, "left: still there");
    await end();
    assert.deepStrictEqual(loaded(), [], "the clip playing finishes, then nothing plays");
    await save("c6.mp4");
    assert.deepStrictEqual(loaded(), [], "a clip saved off air doesn't start it");
    assert.deepStrictEqual(plain(JSON.parse(fs.readFileSync(path.join(dir, "clip-tv.json"), "utf8")).bank.map((b) => b.id.split("-").pop())), ["c6.mp4"], "the next clip starts a new bank");
    assert.deepStrictEqual([tv.clear().cleared, tv.snapshot().queued], [1, 0], "Clear empties it");
    assert.deepStrictEqual([tv.undoClear("queue").queued, tv.undoClear("queue").ok], [1, false], "Undo puts it back, once");
    tv.clear();
    // An empty queue on the break: the last 20 fill in, though they don't play off air.
    const go = async (scene) => { program = scene; event("CurrentProgramSceneChanged", { sceneName: scene }); await settle(); };
    await go("Break");
    assert.deepStrictEqual([loaded().length, tv.snapshot().playing], [1, "recent"], "an empty queue: the last 20");
    await go("Gameplay");
    // Auto-play on: the last 20 off air. Cleared, they stop, the queue and the library stay, and the next clip starts them again.
    tv.setLoop(true); await end();
    assert.deepStrictEqual([loaded().length, tv.snapshot().recent], [1, 5], "on: they play off air");
    r = tv.clearRecent(); await settle();
    assert.deepStrictEqual([r.cleared, r.recent, loaded(), library.list().length], [5, 0, [], 5], "cleared: they stop; no clip is forgotten");
    r = tv.undoClear("recent"); await settle();
    assert.deepStrictEqual([r.recent, loaded().length], [5, 1], "Undo: they're back, and play again");
    tv.clearRecent(); await settle();
    t += 1000;
    await save("c7.mp4");
    assert.deepStrictEqual([loaded(), tv.snapshot().recent], [["c7.mp4"], 1], "the next clip starts them again");
    tv.setLoop(false); await settle();
    assert.deepStrictEqual(loaded(), [], "off: they stop at once");
    onAir = "den"; series.set("bair"); tv.sync(); await settle();
    assert.deepStrictEqual([loaded(), tv.snapshot().loop], [["c7.mp4"], true], "Bair keeps its own: on, for the wall");
    series.set("hundred-acres"); tv.sync(); await settle();
    assert.deepStrictEqual(loaded(), [], "and Hundred Acres its own");
    tv.setLoop(true); await settle();
    const kept = JSON.parse(fs.readFileSync(path.join(dir, "clip-tv.json"), "utf8"));
    assert.deepStrictEqual([kept.loop, kept.recentSince > 0], [{ "hundred-acres": true, bair: true }, true], "both kept for a restart");
    // OBS loads another scene collection (each event has its own): its clip
    // sources are new, both shown and empty, with no InputRemoved for the old
    // ones. The player forgets what it had playing and starts again in them.
    for (const p of Object.values(players)) { p.on = true; p.file = ""; }
    event("CurrentSceneCollectionChanged", { sceneCollectionName: "Bair" });
    await settle();
    assert.strictEqual(showing().length, 1, "another collection: one source shows");
    assert.ok(players[showing()[0]].file, "another collection: the clips play again");

    // The feed's buffer off: nothing saved, the buffer started, and the operator told the combo was lost.
    filter.filterSettings = { replay_duration: 30 };
    r = await obs.saveClip();
    assert.ok(r.ok === false && /started it now/.test(r.error), `buffer off: ${JSON.stringify(r)}`);
    assert.strictEqual(filter.filterSettings.replay_buffer, true, "the buffer turned on");
  });

  await test("ZAINITH: the page names the clip's players under their cameras, the combo's marked; PLAY on air only", async () => {
    const store = new ScoreboardStore({ setText: { topN: 8, topLabel: "Bo5", defaultLabel: "Flex" } });
    const { io, nsps } = fakeIo();
    const relay = createOverlayChannel({ io, store });
    const page = await loadOverlay({ page: "bair/replay", htmlFile: path.join(__dirname, "..", "overlays", "bair", "replay.html"), nsps, tempo: TEMPO });
    const tags = () => page.$$(".bair-tape").map((t) => ink(t).join("").replace(/\s/g, " "));
    const until = async (fn, what) => { for (let i = 0; i < 300 && !fn(); i++) await sleep(5); assert.ok(fn(), what); };
    const por = { full: { url: "/assets/packs/full/fox_0.png", w: 1000, h: 1000, eye: [500, 300], k: 0.94, faces: "right" } };
    const clip = (id, combo) => ({ id, combo, sides: [
      { tag: "Rivet", prefix: "HNY", pronoun: "she/her", character: { codename: "fox", skin: 0 }, portraits: por },
      { tag: "Splice", prefix: "", pronoun: "", character: null, portraits: null }] });

    relay.emit("bair_channel", { show: true, onAir: "den", moving: false, selected: "den" });
    relay.emit("bair_replay", { playing: "recent", index: 2, count: 5, clip: clip("a", 0), banked: 0 });
    await until(() => page.$$(".zainith-por.l img").length === 1, "the character, off air too (the wall's ZAINITH)");
    assert.strictEqual(page.$$(".zainith-por.r img").length, 0, "no character: none");
    assert.deepStrictEqual(plain(page.$$(".zainith-n").map((n) => n.textContent)), ["2", "5"]);
    await sleep(40);
    assert.deepStrictEqual([tags().length, page.$("body").classList.contains("away")], [0, true], "on the wall: no names, the counter faded");
    const playOn = () => !page.$(".zainith-play").classList.contains("off");
    assert.ok(!playOn(), "off air: no PLAY");

    relay.emit("bair_channel", { show: true, onAir: "replay", moving: false, selected: "replay" });
    await until(() => tags().join(" ").includes("SPLICE"), "picked: the names");
    const all = tags().join(" ");
    for (const want of ["RIVET", "HNY", "SHE/HER", "COMBO", "SPLICE"]) assert.ok(all.includes(want), `${want} missing: ${all}`);
    await until(playOn, "come to rest: PLAY");
    relay.emit("bair_channel", { show: true, onAir: "replay", moving: true });
    await until(() => !playOn(), "leaving: PLAY goes");
    assert.ok(tags().join(" ").includes("SPLICE"), "the names stay");
  });

  // ── The Den ────────────────────────────────────────────────────────────────

  await test("the Den: every channel's scene on its set; each camera holds the wall's pieces and puts its own scene back where it is on air, at 1:1", async () => {
    const { den, FRAME } = require("../overlays/bair/geometry");
    const { denScenes } = require("../app/scripts/bair-obs");
    const { CHANNELS, WALL } = require("../app/lib/bair/scenes");
    const scenes = denScenes({ port: 5001 });
    // "Bair Den" is the wall at 1:1: the plate at the bottom, every set over it.
    const wall = scenes.find((s) => s.name === "Bair Den").plan;
    assert.deepStrictEqual(wall.map((p) => p.source).slice(0, 2), ["Bair Den · Screen black", "Bair · Den page"], "the plate at the bottom, every set over it");
    for (const c of CHANNELS.filter((x) => x.id !== "den")) {
      const item = wall.find((p) => p.source === c.scene).transform;
      assert.ok(!item.cropLeft && !item.cropTop && !item.cropRight && !item.cropBottom, `${c.label}: nested whole, uncropped`);
      const f = den.faces[c.id];
      assert.deepStrictEqual([item.positionX, item.positionY, FRAME.w * item.scaleX, FRAME.h * item.scaleY].map((n) => Math.round(n * 100) / 100),
        [f.x, f.y, f.w, Math.round(FRAME.h * f.w / FRAME.w * 100) / 100], `${c.label}: on its set's front`);
    }
    // Each camera holds the same pieces, never the wall nested whole: OBS draws a nested
    // scene into a canvas-sized texture first, so a zoomed wall was its TVs blown up.
    for (const c of CHANNELS) {
      const plan = scenes.find((s) => s.name === c.camera).plan;
      assert.ok(!plan.some((p) => p.source === WALL), `${c.label}: the wall nested whole`);
      assert.deepStrictEqual(plan.map((p) => p.source), wall.map((p) => p.source), `${c.label}: the same pieces in the same order, for Move to match by name`);
      const cam = den.cameras[c.id];
      // Every piece is where the wall put it, seen through this camera: one zoom of the whole wall.
      for (const [i, p] of plan.entries()) {
        const w = wall[i].transform, t = p.transform;
        for (const [got, want, what] of [[t.positionX, cam.x + cam.scale * w.positionX, "x"], [t.positionY, cam.y + cam.scale * w.positionY, "y"], [t.scaleX, cam.scale * w.scaleX, "scale"]]) {
          assert.ok(Math.abs(got - want) < 1e-6, `${c.label}: ${p.source}'s ${what} is ${got}, not ${want}`);
        }
      }
      if (c.id === "den") continue;
      const own = plan.find((p) => p.source === c.scene).transform;
      assert.ok(Math.abs(own.scaleX - 1) < 1e-9 && Math.abs(own.scaleY - 1) < 1e-9, `${c.label}: at ${own.scaleX}×, not 1:1`);
      assert.ok(Math.abs(own.positionX) < 0.01 && Math.abs(own.positionY) < 0.01, `${c.label}: lands at (${own.positionX}, ${own.positionY}), not (0, 0)`);
    }


    // The clip feed's crops (ZAINITH's and the Hundred Acres break's): each shows only its part of the
    // feed — the game, or that player's camera — in its hole, unstretched.
    const { replayScenes, replayHoles } = require("../app/scripts/bair-obs");
    const { feedScenes } = require("../app/scripts/clip-feed-obs");
    const { FEED, NAMES, highlightsHoles, cropsInto } = require("../app/lib/clips/feed");
    const inside = (r, o) => r.x >= o.x && r.y >= o.y && r.x + r.w <= o.x + o.w && r.y + r.h <= o.y + o.h;
    for (const [what, scenes, holes] of [["ZAINITH", replayScenes({ port: 5001 }).slice(0, 3), replayHoles()],
      ["the break", feedScenes({ game: "g", camLeft: "l", camRight: "r" }).slice(2, 5), highlightsHoles()]]) {
      for (const [i, part] of [FEED.game, ...FEED.cams].entries()) {
        const { source, transform: t } = scenes[i].plan[0];
        const hole = [holes.game, ...holes.cams][i];
        const from = { x: t.cropLeft, y: t.cropTop, w: FRAME.w - t.cropLeft - t.cropRight, h: FRAME.h - t.cropTop - t.cropBottom };
        assert.strictEqual(source, NAMES.playback);
        assert.ok(inside(from, part), `${what} crop ${i} reaches past its part of the feed: ${JSON.stringify(from)}`);
        assert.deepStrictEqual([t.positionX, t.positionY, t.boundsWidth, t.boundsHeight], [hole.x, hole.y, hole.w, hole.h]);
        assert.ok(Math.abs(from.w / from.h / (hole.w / hole.h) - 1) < 0.005, `${what} crop ${i} stretched`);
      }
    }

    // Hundred Acres' one camera (--cam-split): each half in a scene of its own at its camera's place,
    // fitted whole; the break's crop of that place stays inside the half's picture, so no empty edge
    // shows in the frame's hole. Built through the real buildScene against a stand-in OBS.
    const { buildScene, halfCrop } = require("../app/scripts/bair-obs");
    const split = feedScenes({ game: "g", camSplit: "PlayerCam" });
    const two = feedScenes({ game: "g", camLeft: "l", camRight: "r" });
    // A capture card with the game goes over the mirror, whose window stays up and black between games.
    const carded = feedScenes({ game: "g", gameCard: "card", camLeft: "l", camRight: "r" }).find((s) => s.name === "Clip Feed").plan;
    assert.deepStrictEqual(carded.slice(0, 2).map((p) => [p.source, p.hole]), [["g", carded[1].hole], ["card", carded[1].hole]]);
    assert.deepStrictEqual(split.slice(0, 2).map((sc) => sc.name), [NAMES.camHalves.left, NAMES.camHalves.right]);
    assert.deepStrictEqual(split[2].plan.map((x) => x.source), ["g", NAMES.camHalves.left, NAMES.camHalves.right], "the feed holds the game and both halves");
    assert.deepStrictEqual(split.slice(4).map((sc) => sc.plan), two.slice(2).map((sc) => sc.plan), "the break crops the feed the same either way");
    for (const w of [1920, 1281]) {
      const l = halfCrop({ w, h: 1080 }, "left"), r = halfCrop({ w, h: 1080 }, "right");
      assert.strictEqual((w - l.right) + (w - r.left), w, `a ${w}-wide camera's halves cover it once`);
    }
    const placed = {};
    const fake = {
      ensureScene: async () => ({ ok: true, created: true }),
      ensureSceneItem: async (scene, source) => ({ ok: true, sceneItemId: `${scene}/${source}`, created: true }),
      sceneItemTransform: async () => ({ ok: true, transform: { sourceWidth: 1920, sourceHeight: 1080, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } }),
      placeSceneItem: async (scene, id, t) => { placed[id] = t; return { ok: true }; },
    };
    const log = console.log; console.log = () => {};
    try { for (const sc of split.slice(0, 2)) await buildScene(fake, sc); } finally { console.log = log; }
    const crops = cropsInto(highlightsHoles());
    for (const [i, half] of ["left", "right"].entries()) {
      const t = placed[`${NAMES.camHalves[half]}/PlayerCam`];
      const slot = FEED.cams[i];
      assert.strictEqual(t.boundsType, "OBS_BOUNDS_SCALE_INNER", `the ${half} half is fitted, not stretched or trimmed`);
      assert.deepStrictEqual([t.positionX, t.positionY, t.boundsWidth, t.boundsHeight, t.boundsAlignment], [slot.x, slot.y, slot.w, slot.h, 0]);
      // The frame's camera hole (466×504) is wider than a half (960×1080): each half reaches into the
      // middle, the outer edge kept, far enough that its picture covers the break's crop with pixels to spare (the crop is rounded).
      const keep = 1920 - t.cropLeft - t.cropRight;
      assert.ok(keep > 960 && keep < 1100, `the ${half} half reaches a little into the middle: ${keep}`);
      assert.strictEqual(half === "left" ? t.cropLeft : t.cropRight, 0, "the outer edge is kept");
      const picW = slot.h * keep / 1080, pic = { x: slot.x + (slot.w - picW) / 2, y: slot.y, w: picW, h: slot.h };
      const c = crops.cams[i].from, pad = { x: c.x - 0.9, y: c.y, w: c.w + 1.8, h: c.h };
      assert.ok(inside(pad, pic), `the break's ${half} crop reaches past the half's picture: ${JSON.stringify(c)} vs ${JSON.stringify(pic)}`);
    }

    // The frame's defaults are the holes the script crops for, and each camera's hole runs to the clip's
    // plate: no strip of background between them.
    const css = fs.readFileSync(path.join(__dirname, "..", "overlays", "highlights", "highlights.css"), "utf8");
    const v = (name) => Number(css.match(new RegExp(`--${name}:\\s*(-?\\d+)px`))[1]);
    const { HIGHLIGHTS } = require("../app/lib/clips/feed");
    assert.deepStrictEqual([[v("clip-x"), v("clip-y"), v("clip-w"), v("clip-h")], [v("cam-y"), v("cam-w"), v("cam-h")], [v("cam-l-x"), v("cam-r-x")]],
      [HIGHLIGHTS.clip, HIGHLIGHTS.cam, HIGHLIGHTS.camx], "highlights.css's defaults are feed.js's HIGHLIGHTS");
    assert.strictEqual(v("cam-l-x") + v("cam-w"), v("clip-x") - v("frame-pad"), "the left camera meets the clip's plate");
    assert.strictEqual(v("cam-r-x"), v("clip-x") + v("clip-w") + v("frame-pad"), "and so does the right");
  });

  await test("channels: pull back to the wall, push into the set, rest on its scene; the stacked sets tilt; a late press retargets or is refused", async () => {
    const { createChannels, plan } = require("../app/lib/bair/channels");
    const { CHANNELS, MOVE } = require("../app/lib/bair/scenes");
    assert.deepStrictEqual(plan("Hundred Acres", "gameplay").map((x) => x.how), ["cut"], "from a scene that isn't Bair's: one cut");
    assert.deepStrictEqual(plan("Bair Den", "den"), []);
    // Retargeted onto the set stacked on this one while pulling back: from its camera, the tilt.
    assert.deepStrictEqual(plan("Zoom · Player TV", "gameplay").map((x) => `${x.how} ${x.hop ?? ""}`.trim()), ["move tilt", "rest"]);

    const handlers = {};
    const switches = [], hops = [];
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
      // As OBS does it: the transition starts, the program changes (a cut's at
      // once, a move's at its end), then it ends; a cut ends a moment after
      // its program change. A switch sent while one is still running swaps the
      // transition mid-way on the stream PC, so it fails here.
      switchScene: async (scene, transition, durationMs, settings) => {
        assert.ok(!program.active, `${transition}→${scene} sent while ${program.active} was still running`);
        switches.push(`${transition}→${scene}`);
        if (transition === MOVE) hops.push([durationMs, settings?.easing_match, settings?.easing_function_match]);
        program.active = transition;
        setImmediate(() => {
          emit("SceneTransitionStarted", { transitionName: transition });
          const cut = transition === "Cut";
          setTimeout(() => { program.scene = scene; emit("CurrentProgramSceneChanged", { sceneName: scene }); }, cut ? 0 : 15);
          setTimeout(() => { program.active = null; emit("SceneTransitionEnded", { transitionName: transition }); }, cut ? 8 : 16);
        });
        return { ok: true };
      },
    };
    const sent = [];
    // Each snapshot with where OBS was when it went out: whether a switch was still running.
    const ch = createChannels({ obs, io: { emit: (ev, s) => sent.push({ ...s, at: program.scene, active: program.active }) }, log: { log() {}, warn() {}, error() {} } });
    ch.start();
    await ch.refresh();
    assert.ok(ch.snapshot().ready && ch.snapshot().onAir === "gameplay");

    assert.strictEqual(ch.snapshot().selected, "gameplay");
    assert.ok(ch.change("casters").ok);
    assert.strictEqual(ch.snapshot().selected, "den", "pulling back: no set's labels");
    assert.ok(ch.change("bracket").retargeted, "still pulling back: where it goes changes");
    for (let i = 0; i < 200 && ch.snapshot().moving; i++) await sleep(1);
    assert.deepStrictEqual([...new Set(sent.map((x) => x.selected))], ["gameplay", "den", "bracket"], "the labels go on in the set it went to, never on the one first pressed");
    const landed = sent.find((x) => x.selected === "bracket");
    assert.ok(landed.at === "Zoom · Bracket" && !landed.active, `the labels wait for the push in to land: ${landed.at}, ${landed.active}`);
    assert.deepStrictEqual(switches, ["Cut→Zoom · Gameplay", `${MOVE}→Bair Den`, `${MOVE}→Zoom · Bracket`, "Cut→Bair Bracket"]);
    assert.deepStrictEqual(hops, [[900, 3, 3], [1150, 3, 4]], "a quick pull back (quartic in-out), a longer push in with a soft landing (quintic)");
    assert.deepStrictEqual(current, { name: "Fade", durationMs: 500 }, "the operator's transition put back");
    assert.strictEqual(sent.at(-1).onAir, "bracket");

    switches.length = 0;
    assert.ok(ch.change("den").ok);
    for (let i = 0; i < 200 && ch.snapshot().moving; i++) await sleep(1);
    assert.deepStrictEqual(switches, ["Cut→Zoom · Bracket", `${MOVE}→Bair Den`]);

    switches.length = 0;
    ch.change("gameplay");
    for (let i = 0; i < 200 && switches.length < 1; i++) await sleep(1);
    assert.ok(ch.change("bracket").queued && ch.change("den").queued, "pushing in: too late to turn, so the last press waits");
    assert.strictEqual(ch.snapshot().next, "den");
    for (let i = 0; i < 400 && ch.snapshot().moving; i++) await sleep(1);
    assert.deepStrictEqual(switches, [`${MOVE}→Zoom · Gameplay`, "Cut→Bair Gameplay", "Cut→Zoom · Gameplay", `${MOVE}→Bair Den`]);
    ch.change("gameplay");
    for (let i = 0; i < 200 && ch.snapshot().moving; i++) await sleep(1);

    // Gameplay ↔ player TV, stacked on the wall: one tilt from camera to camera, no wide shot.
    // The pair's labels stay on throughout: the selected set is the one it tilts to, never the Den.
    switches.length = 0; hops.length = 0; sent.length = 0;
    assert.ok(ch.change("playerTv").ok);
    for (let i = 0; i < 200 && ch.snapshot().moving; i++) await sleep(1);
    assert.deepStrictEqual(switches, ["Cut→Zoom · Gameplay", `${MOVE}→Zoom · Player TV`, "Cut→Bair Player TV"]);
    assert.deepStrictEqual(hops, [[700, 3, 2]], "a 700ms tilt, cubic in-out");
    assert.deepStrictEqual([...new Set(sent.map((x) => x.selected))], ["playerTv"], "never the Den: nothing peels");
    switches.length = 0;
    ch.change("gameplay");
    for (let i = 0; i < 200 && ch.snapshot().moving; i++) await sleep(1);
    assert.deepStrictEqual(switches, ["Cut→Zoom · Player TV", `${MOVE}→Zoom · Gameplay`, "Cut→Bair Gameplay"], "and back down");

    // No Move transition (the plugin broken on a new OBS): a fade straight there, cameras not needed.
    const real = CHANNELS.map((c) => c.scene);
    obs.scenes = async () => ({ ok: true, scenes: real, program: program.scene });
    obs.transitions = async () => ({ ok: true, current, transitions: [{ name: "Cut", kind: "cut_transition" }, { name: "Fade", kind: "fade_transition" }] });
    await ch.refresh();
    const s = ch.snapshot();
    assert.ok(s.ready && !s.moves, "ready without Move or the cameras");
    assert.match(s.problem, /fade, without the wall's zoom/);
    switches.length = 0;
    assert.ok(ch.change("bracket").ok);
    for (let i = 0; i < 200 && ch.snapshot().moving; i++) await sleep(1);
    assert.deepStrictEqual(switches, ["Fade→Bair Bracket"]);
    assert.strictEqual(ch.snapshot().onAir, "bracket");
  });

  await test("channels: one missing scene costs only itself, a failed move ends on a cut, and no answer at connect is asked again", async () => {
    const { createChannels, plan } = require("../app/lib/bair/channels");
    const { CHANNELS, MOVE } = require("../app/lib/bair/scenes");
    const without = (...names) => (s) => !names.includes(s);
    assert.deepStrictEqual(plan("Bair Gameplay", "bracket", true, without("Zoom · Bracket")).map((x) => `${x.how} ${x.scene}`), ["fade Bair Bracket"], "a camera missing on the way");
    assert.strictEqual(plan("Bair Gameplay", "playerTv", true, without("Zoom · Bracket")).length, 3, "…and not on this way");

    let program = "Bair Gameplay", failMove = false, answering = false;
    const handlers = {}, switches = [], waits = [], putBack = [];
    let frozen = false;
    const obs = {
      onObsEvent: (ev, fn) => { (handlers[ev] ||= []).push(fn); },
      onConnected: () => {},
      scenes: async () => (answering ? { ok: true, program, scenes: CHANNELS.flatMap((c) => [c.scene, c.camera]).filter((s) => s !== "Bair Casters") } : { ok: false, error: "OBS request failed: OBS didn't answer GetSceneList in 8s" }),
      transitions: async () => (frozen ? { ok: false, error: "OBS request failed: no" } : { ok: true, current: { name: "Stinger", durationMs: 700 }, transitions: [{ name: "Cut", kind: "cut_transition" }, { name: "Fade", kind: "fade_transition" }, { name: MOVE, kind: "move_transition" }] }),
      setTransition: async (name, ms) => { putBack.push([name, ms]); return { ok: true }; },
      switchScene: async (scene, transition) => {
        if (failMove && transition === MOVE) return { ok: false, error: "OBS request failed: no" };
        switches.push(`${transition}→${scene}`);
        program = scene;
        setImmediate(() => { for (const ev of ["SceneTransitionStarted", "SceneTransitionEnded"]) for (const fn of handlers[ev]) fn({}); });
        return { ok: true };
      },
    };
    // The retry's timer is run by hand; every other one is real.
    const timers = { setTimeout: (fn, ms) => (ms === 3000 ? waits.push(fn) && null : setTimeout(fn, ms)), clearTimeout };
    const ch = createChannels({ obs, io: { emit() {} }, timers, log: { log() {}, warn() {}, error() {} } });
    ch.start();
    await sleep(5);
    assert.ok(!ch.snapshot().ready && waits.length === 1, "no answer: asked again later");
    answering = true;
    waits.shift()();
    await sleep(5);
    const s = ch.snapshot();
    assert.ok(s.ready && /"Bair Casters"/.test(s.problem));
    assert.deepStrictEqual(s.missing, ["casters"]);
    assert.match(ch.change("casters").error, /no scene "Bair Casters"/);

    failMove = frozen = true;
    assert.ok(ch.change("bracket").ok, "the others still go");
    for (let i = 0; i < 200 && ch.snapshot().moving; i++) await sleep(1);
    assert.deepStrictEqual(switches, ["Cut→Zoom · Gameplay", "Cut→Bair Bracket"]);
    assert.strictEqual(ch.snapshot().onAir, "bracket");
    assert.strictEqual(ch.facts().error, null, "it got there: nothing to try again");
    assert.deepStrictEqual(putBack, [["Stinger", 700]], "the operator's transition put back, though OBS didn't say it this time");
  });

  await test("the game's source follows the game, and Auto only ever swaps the player TV and the gameplay", async () => {
    const { createChannels } = require("../app/lib/bair/channels");
    const { createGameSwitch, GONE_MS, END_MAX_MS, QUIET_MS } = require("../app/lib/bair/game-switch");
    const { createAutoChannel } = require("../app/lib/bair/auto-channel");
    const { CHANNELS } = require("../app/lib/bair/scenes");
    const { evaluate } = require("../app/lib/obs-health");
    const quiet = { log() {}, warn() {}, error() {} };
    const names = { mirror: "Slippi", card: "GameHDMI", cardAudio: "MeleeAudio" };

    // OBS: the program, the switched items, and the mirror's picture. No Move, so a change is one fade.
    let program = "Bair Player TV", level = 0, t = 1e6, grewAt = t, refuse = false;
    const handlers = {}, connect = [], item = {}, asked = [];
    const fire = (ev, d = {}) => (handlers[ev] || []).forEach((fn) => fn(d));
    const obs = {
      onObsEvent: (ev, fn) => { (handlers[ev] ||= []).push(fn); },
      onConnected: (fn) => connect.push(fn),
      collection: async () => ({ ok: true, name: "Bair" }),
      scenes: async () => ({ ok: true, program, scenes: CHANNELS.flatMap((c) => [c.scene, c.camera]) }),
      transitions: async () => ({ ok: true, current: { name: "Cut", durationMs: 0 }, transitions: [{ name: "Cut", kind: "cut_transition" }, { name: "Fade", kind: "fade_transition" }] }),
      setTransition: async () => ({ ok: true }),
      switchScene: async (scene) => {
        asked.push(scene);
        if (refuse) return { ok: false, error: "no" };
        program = scene;
        setImmediate(() => { fire("SceneTransitionStarted"); fire("SceneTransitionEnded"); });
        return { ok: true };
      },
      setSceneItemsEnabled: async (scene, on) => { for (const [k, v] of Object.entries(on)) item[`${scene}/${k}`] = v; return { ok: true }; },
      sourcePicture: async () => ({ ok: true, level }),
    };
    let isBair = true;
    const series = { isBair: () => isBair };
    const source = Object.assign(new (require("events"))(), { quietMs: () => t - grewAt });
    const channels = createChannels({ obs, io: { emit() {} }, series, log: quiet });
    const game = createGameSwitch({ obs, source, series, inputs: () => names, now: () => t, log: quiet });
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bair-auto-")), "bair-auto.json");
    const sent = [];
    const auto = createAutoChannel({ channels, gameSwitch: game, series, io: { emit: (ev, s) => sent.push([ev, s]) }, file, log: quiet });
    channels.start(); game.start(); auto.start();
    connect.forEach((fn) => fn({}));
    const settle = async () => { await sleep(5); for (let i = 0; i < 200 && channels.snapshot().moving; i++) await sleep(1); await sleep(5); };
    const look = async () => { await game.look(); await settle(); };
    const start = async () => { grewAt = t; source.emit("game-start", [], 1); await settle(); };
    const operator = async (scene) => { program = scene; fire("CurrentProgramSceneChanged", { sceneName: scene }); await settle(); };
    // All three together: the card's picture in both scenes and its sound, or none of them.
    const card = () => {
      const v = [item["Bair Gameplay/GameHDMI"], item["Clip Feed/GameHDMI"], item["Part · Sound/MeleeAudio"]];
      assert.ok(v.every((x) => x === v[0]), `the picture and the sound disagree: ${JSON.stringify(item)}`);
      return v[0];
    };
    await settle();
    assert.strictEqual(card(), true, "said at the connect: the card between games");
    assert.strictEqual(auto.snapshot().on, true);

    // A game: to Gameplay at once; the mirror once it has a picture, never its black window.
    await start();
    assert.strictEqual(program, "Bair Gameplay");
    await look();
    assert.strictEqual(card(), true, "the mirror is still black");
    level = 60;
    await look();
    assert.strictEqual(card(), false);
    // OBS's health checks the sound that's on, not the card's that's rightly off.
    const facts = (inMix) => ({ monitor: true, connected: true, connectedAt: 0, gameAudio: "MeleeAudio", sources: [],
      inputs: ["Slippi", "MeleeAudio"].map((name) => ({ name, inMix: name === inMix, levelDb: -20, lastLoudAt: t, firstSeenAt: 0, muted: false, volumeMul: 1 })) });
    const audio = (inMix) => evaluate(facts(inMix), { gameLive: true, gameSince: 0, gameInput: game.audioInput() }, t).issues.filter((i) => i.light === "audio").map((i) => i.id);
    assert.deepStrictEqual(audio("Slippi"), []);
    assert.deepStrictEqual(audio("MeleeAudio"), ["game-off-air"], "…and it does check it");
    // The player TV can't be held during a game.
    await operator("Bair Player TV");
    assert.strictEqual(program, "Bair Gameplay");
    // A mirror gone black mid-game gives way to the card, and comes back.
    level = 0; await look();
    assert.strictEqual(card(), false, "not for a moment's black");
    t += GONE_MS; grewAt = t; await look();
    assert.strictEqual(card(), true);
    level = 60; await look();
    assert.strictEqual(card(), false);

    // The end: held while the mirror shows its last moments, then the card and the player TV.
    source.emit("game-end", {});
    t += 1000; await look();
    assert.deepStrictEqual([card(), program], [false, "Bair Gameplay"]);
    level = 0; await look();
    assert.deepStrictEqual([card(), program], [true, "Bair Player TV"]);
    // A mirror stuck on its last frame doesn't hold it for ever.
    await start(); level = 60; await look();
    source.emit("game-end", {});
    t += END_MAX_MS; await look();
    assert.deepStrictEqual([card(), program], [true, "Bair Player TV"]);

    // Any other channel is never left: not at the start, not at the end, and Gameplay afterwards stays.
    for (const other of ["Bair Den", "Bair Casters"]) {
      await operator(other);
      await start(); await look();
      assert.deepStrictEqual([card(), program], [false, other], "the source still follows the game");
      source.emit("game-end", {}); t += END_MAX_MS; await look();
      assert.strictEqual(program, other);
      await operator("Bair Gameplay");
      assert.strictEqual(program, "Bair Gameplay", "that game's end was used up");
    }
    // …until the player TV is picked, with the game on.
    await operator("Bair Den");
    await start(); await look();
    await operator("Bair Player TV");
    assert.strictEqual(program, "Bair Gameplay");

    // A file that stops growing (a pause, a Wii reset) is no game: the card, no channel change, and the player TV holds.
    t += QUIET_MS; await look();
    assert.deepStrictEqual([card(), program], [true, "Bair Gameplay"]);
    await operator("Bair Player TV");
    assert.strictEqual(program, "Bair Player TV");
    grewAt = t; await look();
    assert.deepStrictEqual([card(), program], [false, "Bair Gameplay"], "it goes on");
    source.emit("game-end", {}); t += END_MAX_MS; await look();

    // OBS refusing the change isn't asked for ever.
    refuse = true; asked.length = 0;
    await start(); await look(); await look();
    assert.ok(asked.length <= 2, `asked ${asked.length} times`);
    refuse = false;
    source.emit("game-end", {}); t += END_MAX_MS; await look();

    // Off: the channel is the operator's, the source still follows; kept over a restart.
    await operator("Bair Player TV");
    assert.deepStrictEqual(auto.set(false), { ok: true, on: false });
    assert.deepStrictEqual(sent.at(-1), ["bair_auto", { on: false }]);
    await start(); await look();
    assert.deepStrictEqual([card(), program], [false, "Bair Player TV"]);
    assert.strictEqual(createAutoChannel({ channels, gameSwitch: game, series, io: { emit() {} }, file, log: quiet }).snapshot().on, false);
    assert.strictEqual(auto.set("yes").ok, false);
    // On again mid-game, it catches up.
    auto.set(true); await settle();
    assert.strictEqual(program, "Bair Gameplay");
    source.emit("game-end", {}); t += END_MAX_MS; await look();

    // Hundred Acres: nothing asked of OBS.
    isBair = false;
    for (const k of Object.keys(item)) delete item[k];
    asked.length = 0;
    await start(); await look(); await game.sync();
    source.emit("game-end", {}); t += END_MAX_MS; await look();
    assert.deepStrictEqual([item, asked, game.audioInput()], [{}, [], null]);
    assert.match(auto.set(true).error, /Bair is off/);

    // The script's side: the mirror in "Part · Sound" for its sound, wholly off the frame.
    const { soundScene } = require("../app/scripts/bair-obs");
    const plan = soundScene({ audio: ["MeleeAudio", "Yeti"], mirror: "Slippi" }).plan;
    assert.deepStrictEqual(plan.map((p) => p.source), ["MeleeAudio", "Yeti", "Slippi"]);
    assert.ok(plan[2].transform.positionX >= 1920);
    assert.strictEqual(soundScene({ audio: ["MeleeAudio"] }).plan.length, 1, "no card, no mirror's sound");
  });

  await test("the scenes from before take their new names with everything in them, and every scene is told as Bair's and has its place in the list", async () => {
    const { bairNecessities, connected } = require("./helpers/fake-obs");
    const { renameOld, denScenes, replayScenes } = require("../app/scripts/bair-obs");
    const { SCENE_ORDER, OLD_NAMES, isBairScene, CHANNELS } = require("../app/lib/bair/scenes");
    const w = bairNecessities();
    const now = structuredClone(w.scenes);
    const old = Object.fromEntries(Object.entries(OLD_NAMES).map(([a, b]) => [b, a]));
    w.scenes = Object.fromEntries(Object.entries(w.scenes).map(([n, items]) => [old[n] ?? n, items.map((i) => ({ ...i, source: old[i.source] ?? i.source }))]));
    assert.ok(w.scenes["Bair Audio"] && !w.scenes["Part · Sound"], "a collection from before");
    const obs = await connected(w);
    const { log, warn } = console; console.log = console.warn = () => {};
    try {
      const names = Object.keys(w.scenes);
      const after = await renameOld(obs, names, true);
      assert.deepStrictEqual(Object.keys(w.scenes), names, "a dry run changes nothing");
      assert.deepStrictEqual((await renameOld(obs, names)).sort(), after.sort());
      assert.deepStrictEqual(w.scenes, now, "same items, same places, nested under the new names");
      const did = w.did.length;
      await renameOld(obs, Object.keys(w.scenes));
      w.scenes["Bair Audio"] = [];
      await renameOld(obs, Object.keys(w.scenes));
      assert.strictEqual(w.did.length, did, "nothing to do the second time, and never one name onto another");
    } finally { Object.assign(console, { log, warn }); obs.close(); }

    assert.strictEqual(new Set(SCENE_ORDER).size, SCENE_ORDER.length);
    assert.deepStrictEqual(SCENE_ORDER.slice(0, CHANNELS.length), CHANNELS.map((c) => c.scene), "what goes on air is at the top");
    for (const s of [...SCENE_ORDER, ...denScenes({ port: 1 }).map((x) => x.name), ...replayScenes({ port: 1 }).map((x) => x.name), ...Object.values(OLD_NAMES)]) {
      assert.ok(SCENE_ORDER.includes(s) && isBairScene(s), s);
    }
    for (const s of ["Game", "Player", "Clip Feed", "", null]) assert.ok(!isBairScene(s), String(s));
  });

  await test("our own player in the mirror's place: put in OBS by the script, one of the two on, the capture card between games, and Auto along with it", async () => {
    const { bairNecessities, connected, OWN } = require("./helpers/fake-obs");
    const { buildScene, soundScene, gameplayScene, feedPicture } = require("../app/scripts/bair-obs");
    const { feedScenes } = require("../app/scripts/clip-feed-obs");
    const { createGameSwitch } = require("../app/lib/bair/game-switch");
    const { createAutoChannel } = require("../app/lib/bair/auto-channel");
    const { OWN_PLAYER: { picture: PIC, sound: SND } } = require("../app/lib/bair/scenes");
    const { HOLD_MS } = require("../app/lib/console/players");
    const quiet = { log() {}, warn() {}, error() {} };
    const w = bairNecessities();
    w.plugins = OWN;
    const obs = await connected(w);
    const build = async (...scenes) => {
      const { log } = console; console.log = () => {};
      try { for (const s of scenes) await buildScene(obs, s); } finally { console.log = log; }
    };
    const script = (wii) => build(soundScene({ audio: ["MeleeAudio", "CommentaryMic"], mirror: "Slippi", wii }),
      gameplayScene({ game: "Slippi", gameCard: "GameHDMI", wii, port: 5001 }), feedPicture({ game: "Slippi", wii }));
    const order = (scene) => w.scenes[scene].map((i) => i.source);
    const place = (scene, n) => { const { sourceWidth, sourceHeight, width, height, ...at } = w.item(scene, n).at; return at; };

    // ── The script ──
    await script("main");
    assert.deepStrictEqual(order("Clip Feed"), ["Slippi", PIC, "GameHDMI", "Player1Cam", "Player2Cam"], "under the card");
    const inGameplay = order("Bair Gameplay").filter((n) => ["Slippi", PIC, "GameHDMI"].includes(n));
    assert.deepStrictEqual(inGameplay, ["Slippi", PIC, "GameHDMI"]);
    for (const scene of ["Bair Gameplay", "Clip Feed"]) assert.deepStrictEqual(place(scene, PIC), place(scene, "Slippi"), `placed as the mirror in ${scene}`);
    assert.deepStrictEqual([w.inputs[PIC].kind, w.inputs[PIC].settings, w.inputs[SND].kind, w.inputs[SND].settings, w.inputs[SND].volume],
      ["wii_player", { wii: "main", sound: false }, "wii_player_sound", { wii: "main" }, 0.444], "the picture brings no sound of its own; the sound is as loud as the mirror's");
    const state = () => {
      const on = (scene, n) => Boolean(w.item(scene, n)?.enabled);
      const pics = (n) => { const v = [on("Bair Gameplay", n), on("Clip Feed", n)]; assert.strictEqual(v[0], v[1], `${n}: the two scenes disagree`); return v[0]; };
      const both = (what, a, b) => { assert.strictEqual(a, b, `${what}: the picture and the sound disagree`); return a; };
      return [both("the mirror", pics("Slippi"), on("Part · Sound", "Slippi")) && "mirror", both("the player", pics(PIC), on("Part · Sound", SND)) && "player",
        both("the card", pics("GameHDMI"), on("Part · Sound", "MeleeAudio")) && "card"].filter(Boolean).join();
    };
    const clipSound = () => w.filters["Clip Feed"]["Clip Feed · Buffer"].settings.audio_source;
    assert.deepStrictEqual([state(), clipSound()], ["mirror,card", "Slippi"], "nothing of it on until the app says");
    w.inputs[SND].volume = 0.3; // the operator's
    await script("main");
    assert.deepStrictEqual([order("Clip Feed").length, w.inputs[SND].volume], [5, 0.3], "a second run makes nothing twice, and leaves the volume");
    // The clip feed's own script keeps it where it is.
    const feedPlan = feedScenes({ game: "Slippi", gameCard: "GameHDMI", gamePlayer: PIC, camLeft: "Player1Cam", camRight: "Player2Cam" }).find((s) => s.name === "Clip Feed");
    await build(feedPlan);
    assert.deepStrictEqual([order("Clip Feed"), state()], [["Slippi", PIC, "GameHDMI", "Player1Cam", "Player2Cam"], "mirror,card"]);

    // ── The app ──
    let t = 1e6, grewAt = t, ours = true, over = null, nick = "main", made = true, told = 0;
    const source = Object.assign(new (require("events"))(), { quietMs: () => t - grewAt });
    const game = createGameSwitch({ obs, source, now: () => t, log: quiet, series: { isBair: () => true },
      inputs: () => ({ mirror: "Slippi", card: "GameHDMI", cardAudio: "MeleeAudio", clipAudio: "Slippi", ...(made ? { player: PIC, playerSound: SND } : {}) }),
      uses: () => ours, nick: () => nick, overAt: () => over, changed: () => { told++; } });
    // Auto on channels of its own: what it asks for is all that matters here.
    let onAir = "playerTv";
    const went = [], hears = [];
    const channels = { snapshot: () => ({ ready: true, moving: false, onAir }), change: (id) => { onAir = id; went.push(id); return { ok: true }; }, onChange: (fn) => hears.push(fn) };
    const auto = createAutoChannel({ channels, gameSwitch: game, io: { emit() {} }, file: path.join(os.tmpdir(), "no-such-bair-auto.json"), log: quiet });
    game.start(); auto.start();
    w.dark.add(PIC).add("Slippi");
    assert.strictEqual(game.ready(), null, "not known before OBS has said");
    const look = async () => { await game.look(); await sleep(15); };
    const start = async () => { grewAt = t; source.emit("game-start", [], 1); await look(); };
    await game.sync();
    assert.deepStrictEqual([state(), clipSound(), game.ready(), told, game.ownPicture()], ["player,card", SND, true, 1, PIC], "the mirror off everywhere: both would be heard");
    assert.strictEqual(game.audioInput(), "MeleeAudio");

    // A game: Gameplay at once, the player's picture once there is one.
    await start();
    assert.deepStrictEqual([state(), went], ["player,card", ["gameplay"]], "still black: the card stays");
    w.dark.delete(PIC); await look();
    assert.deepStrictEqual([state(), game.audioInput()], ["player", SND]);
    // The file ends first: the player still has GAME! to show. Then it ends, and OBS holds its last picture: the card goes over that.
    t += 60_000; source.emit("game-end", {});
    t += 1000; await look();
    assert.deepStrictEqual([state(), went], ["player", ["gameplay"]], "its end is still to be seen");
    t += 500; over = t; await look();
    assert.deepStrictEqual([state(), went], ["player,card", ["gameplay", "playerTv"]], "over the held picture, not after it's black");

    // The next game: the held picture of the last one is not a picture of this one.
    t += 1000; await start();
    assert.strictEqual(state(), "player,card");
    t += HOLD_MS; grewAt = t; await look();
    assert.strictEqual(state(), "player");
    // The player dies mid-game: the card, until the next one has caught up.
    over = t; await look();
    t += 2000; grewAt = t; await look();
    assert.strictEqual(state(), "player,card");
    w.dark.add(PIC); t += HOLD_MS; grewAt = t; await look();
    assert.strictEqual(state(), "player,card");
    w.dark.delete(PIC); await look();
    assert.deepStrictEqual([state(), onAir], ["player", "gameplay"], "back, and the channel never moved");

    // Turned over to the mirror in the dock, and back; its nickname changed.
    ours = false; await game.sync();
    assert.deepStrictEqual([state(), clipSound(), game.ownPicture()], ["mirror", "Slippi", null]);
    ours = true; nick = "stream"; await game.sync();
    assert.deepStrictEqual([state(), clipSound(), w.inputs[PIC].settings.wii, w.inputs[SND].settings.wii], ["player", SND, "stream", "stream"]);

    // A collection with none of it is the mirror's, whatever the dock says, and the app is told.
    made = false; ours = true;
    await script(null);
    await game.sync();
    assert.deepStrictEqual([game.ready(), told, game.ownPicture()], [false, 2, null]);
    assert.ok(![...order("Clip Feed"), ...order("Bair Gameplay"), ...order("Part · Sound")].some((n) => /Wii player/.test(n)), "taken out, or its black would lie over the mirror");
    w.dark.delete("Slippi"); await look();
    assert.strictEqual(state(), "mirror");
    obs.close();
  });

  console.log(failed === 0 ? "bair: all passed" : `bair: ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
