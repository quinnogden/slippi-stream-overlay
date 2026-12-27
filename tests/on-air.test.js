/**
 * Which Wii is on stream (app/lib/setups/on-air.js), and what the setup script
 * makes for it in OBS (app/scripts/side-setup-obs.js).
 *
 * Every failure here is in front of viewers:
 *
 *   - **One Wii's game under another's names.** OBS can refuse, stall or vanish at
 *     any step of a change; whichever it is, the picture, the sound and the overlays
 *     must be of the same Wii after it, and again once OBS is back.
 *   - **The wrong mirror.** `side2`'s window ends in something that starts like
 *     `side`'s, and a capture left to itself takes any mirror it finds.
 *   - **A black picture put on stream by accident**: a mirror that isn't open.
 *   - **A clip of the wrong game**, or under the wrong names, just after a change.
 *   - **Several at once**: a game in another's place, two games heard at once, or one
 *     Wii's names beside another's picture while they trade places.
 *   - **The camera** still on over a tall side panel, or gone from a Wii that should have it.
 *   - **Main alone** having anything changed in OBS.
 *   - **The scene switcher** cutting to a black game, away from a break, off a set being played, or
 *     taking away what the operator put on; and fighting the OBS plugin it replaced.
 *   - **Our own player and the mirror** of one Wii both shown, both heard, or neither, after
 *     the dock turns one over to the other.
 *   - **The script** turning something on, or up, in a collection that's live.
 *
 * OBS is helpers/fake-obs.js, under the real ObsClient; the setups are the real ones.
 */

const assert = require("assert");
const path   = require("path");

const { createOnAir, windowOf } = require("../app/lib/setups/on-air");
const { plan, build } = require("../app/scripts/side-setup-obs");
const { createMirrors } = require("../app/lib/console/mirrors");
const { createMulti } = require("../app/lib/setups/multi");
const { createObsScene } = require("../app/lib/obs-scene");
const { createSceneSwitcher, BREAK_MS, WON_MS, IDLE_MS, MIN_MS, START_MS } = require("../app/lib/setups/scene-switcher");
const { layout } = require("../overlays/multi/geometry");
const { createManage } = require("../app/lib/setups/manage");
const { checkWiisInObs, checkPlayer } = require("../app/scripts/side-setup-check");
const { byId, look } = require("../streamdeck/src/commands.js");
const { createClipRecorder } = require("../app/lib/clip-recorder");
const { createClipLibrary } = require("../app/lib/clips/library");
const { createSeries } = require("../app/lib/series");
const { hundredAcres, connected, mirrorWindow, OWN } = require("./helpers/fake-obs");
const sandbox = require("./helpers/overlay-sandbox");
const { PORTS, rig, routes, dock, until, load, play, tick, wait, wire, cleanUp } = require("./helpers/setups-rig");

let failed = 0;
const say = console.log;
console.log = console.warn = console.error = () => {};
async function test(name, fn) {
  try {
    await fn();
    say(`  ok   ${name}`);
  } catch (err) {
    failed++;
    say(`  FAIL ${name}\n       ${err.stack.split("\n").slice(0, +process.env.LINES_ || 5).join("\n       ")}`);
  }
}

const HA = "MeleeTournament(HundredAcres)";
const SIDES = [{ id: "side", nick: "side" }];
const FOUR = ["side", "side2", "side3"].map((id) => ({ id, nick: id }));

/** The app with Main and `sides`, and OBS as the script leaves it. */
async function stage({ sides = SIDES, scripted = true, isOpen = () => true, look, w = hundredAcres(), now, idle, player = false, over = {}, rest } = {}) {
  let names = {};
  if (scripted) {
    const s = await connected(w, { script: true });
    const p = await plan(s, { sides, mainNick: "main", feedAudio: "MeleeAudio", player });
    await build(s, p, () => {});
    names = { [HA]: p.names };
    s.close();
  }
  w.did.length = 0;
  const r = await rig();
  for (const s of sides) r.side(s.id);
  const obs = await connected(w);
  const said = [];
  const multi = createMulti({ setups: r.setups, shut: (s) => air.mirrorShut(s), own: (s) => (air.ownPlayer(s) ? { over: over[s.id] ?? null, lit: () => air.lit(s) } : null), emit: r.channel.emit, ...(idle ? { idle, now } : {}) });
  const air = createOnAir({
    setups: r.setups, obs, multi, coverMs: 0, panelMs: 20, names: (c) => names[c] ?? {}, nickOf: (s) => s.id, mirrors: { isOpen, look }, darkMs: 5, feedMs: 5,
    bracketOps: () => r.bracketOps, popupMs: 0, log: (m) => said.push(m), rest, ...(now ? { now } : {}),
  });
  air.start();
  return { ...r, w, obs, air, multi, said, names, over, done() { obs.close(); r.done(); } };
}
const GAME = ["Slippi", "MeleeAudio", "Slippi · Sound"];
const SIDE = ["Slippi side", "Slippi side · Sound"];
const inGame = (w) => w.on("GameScene").sort();
const inFeed = (w) => w.scenes["Clip Feed"].filter((i) => i.source.startsWith("Slippi") && i.at.positionX === 0).map((i) => i.source);
const clipSound = (w) => w.filters["Clip Feed"]["Clip Feed · Buffer"].settings.audio_source;
/** The picture, the sound and the overlays are of the same Wii. */
function whole(s, ov) {
  const id = s.setups.onAir.id;
  assert.deepStrictEqual(inGame(s.w), (id === "main" ? GAME : [picture(id), `${picture(id)} · Sound`]).slice().sort(), `OBS shows ${id} and nothing else`);
  ov?.shows(s.setups.onAir);
}
const picture = (id) => (id === "main" ? "Slippi" : `Slippi ${id}`);
/** Several on stream: each game in its own place, only the big one heard, and the page beside them saying so. */
function wholeSeveral(s, ids, page) {
  const { cells } = layout(ids.length);
  const [big] = ids;
  const sounds = big === "main" ? ["Slippi · Sound", "MeleeAudio"] : [`${picture(big)} · Sound`];
  assert.deepStrictEqual(s.setups.onStream.map((x) => x.id), ids);
  assert.deepStrictEqual(s.w.on("Multi").sort(), [...ids.map(picture), ...sounds, "CommentaryMic", "Multi · Page"].sort());
  ids.forEach((id, i) => {
    const t = s.w.item("Multi", picture(id)).at;
    assert.deepStrictEqual([t.positionX, t.positionY, t.boundsWidth, t.boundsHeight], under(cells[i].game), `${id} is in place ${i}`);
  });
  if (!page) return;
  const m = page.events.filter(([e]) => e === "multi").at(-1)[1];
  assert.deepStrictEqual([m.covered, m.cells.map((c) => c.id)], [false, ids]);
  for (const c of m.cells) assert.deepStrictEqual(c.scoreboard.sides.map((x) => x.players[0].tag), s.setups.get(c.id).store.scoreboard().sides.map((x) => x.players[0].tag), c.id);
}
/** Where a game's picture is for its hole in the page: a little under the edge all round, so nothing beside it shows. */
const under = ({ x, y, w, h }) => [x - 3, y - 3, w + 6, h + 6];
const multiOf = (page) => page.events.filter(([e]) => e === "multi").map(([, m]) => m);

(async () => {
  say("on-air");

  await test("putting a Wii on stream changes its picture, its sound, the overlays, the tab and the scene, and Main comes back the same way", async () => {
    const s = await stage();
    const { main } = s.setups;
    const side = s.setups.get("side");
    await load(main, s.open[0]);
    await load(side, s.open[1]);
    const ov = s.page("/overlay");
    await tick();
    const marked = [];
    s.bracketOps.markLoaded = async (id) => { marked.push(id); };
    // What viewers have as OBS is told each thing: the overlays turn only once the game has.
    const seen = [];
    s.w.before = (request, d) => { if (request === "SetSceneItemEnabled" || request === "SetCurrentProgramScene") seen.push([request === "SetCurrentProgramScene" ? d.sceneName : d.sceneItemEnabled, s.setups.onAir.id]); };
    assert.deepStrictEqual(await s.air.put({ id: "side" }), { ok: true });
    await tick();
    whole(s, ov);
    assert.deepStrictEqual(seen, [[true, "main"], [true, "main"], [false, "main"], [false, "main"], [false, "main"], ["Game", "side"]], "on before off, the overlays after, the scene last");
    assert.deepStrictEqual([s.w.program, s.setups.open.id, marked], ["Game", "side", [s.open[1]]]);
    await until(() => clipSound(s.w) === "Slippi side · Sound", "the clip feed's sound");
    assert.deepStrictEqual(inFeed(s.w), ["Slippi side"]);
    assert.ok(s.w.item("Clip Feed", "Slippi").enabled, "Main's is still drawn, past the edge, so it stays hooked");

    s.w.did.length = 0;
    assert.deepStrictEqual(await s.air.put({ id: "side" }), { ok: true, already: true });
    assert.deepStrictEqual(s.w.did, [], "the one on stream already: nothing");
    s.w.program = "Player";
    assert.ok((await s.air.put({ id: "main" })).ok);
    await tick();
    whole(s, ov);
    assert.deepStrictEqual([s.w.program, s.setups.open.id], ["Game", "main"]);
    await until(() => clipSound(s.w) === "MeleeAudio", "the clips' sound for Main, as it was");
    assert.deepStrictEqual(inFeed(s.w), ["Slippi"]);
    s.done();
  });

  await test("OBS refusing, stalling or going away at any step leaves one Wii up, whole", async () => {
    // How many changes a good one makes in the scene.
    const { w: count, ...good } = await stage();
    await good.air.put({ id: "side" });
    const steps = count.did.filter(([q]) => q === "SetSceneItemEnabled").length;
    good.done();
    assert.ok(steps >= 5);
    const trouble = {
      refuses: () => { throw new Error("no"); },
      stalls: () => new Promise(() => {}),
      "goes away": (w) => { w.drop(); },
    };
    for (const [what, act] of Object.entries(trouble)) {
      for (let k = 1; k <= steps; k++) {
        const s = await stage();
        const ov = s.page("/overlay");
        let n = 0;
        s.w.before = (request) => (request === "SetSceneItemEnabled" && ++n === k ? act(s.w) : undefined);
        const r = await s.air.put({ id: "side" });
        s.w.before = null;
        await tick();
        const at = `${what} at change ${k}`;
        assert.strictEqual(r.ok, false, at);
        assert.match(r.error, /Main is still up/, at);
        assert.deepStrictEqual([s.setups.onAir.id, s.setups.open.id, s.w.program], ["main", "main", "Player"], at);
        ov.shows(s.setups.main);
        if (what === "goes away") {
          assert.match(s.air.problem(), /partway/, `${at}: the dock says so`);
          await s.obs._connect(); // OBS is back
          await until(() => s.air.problem() === null, `${at}: matched again`);
        }
        whole(s, ov);
        assert.ok((await s.air.put({ id: "side" })).ok, `${at}: and the next press works`);
        whole(s);
        s.done();
      }
    }
  });

  await test("something missing in OBS is found before anything has moved", async () => {
    const s = await stage({ sides: [...SIDES, { id: "side2", nick: "side2" }] });
    s.w.scenes.GameScene = s.w.scenes.GameScene.filter((i) => i.source !== "Slippi side · Sound");
    const r = await s.air.put({ id: "side" });
    assert.match(r.error, /no "Slippi side · Sound" in "GameScene"/);
    assert.deepStrictEqual(s.w.did.filter(([q]) => /Enabled|Program/.test(q)), []);
    assert.ok((await s.air.put({ id: "side2" })).ok, "another Wii's missing item is no matter");
    s.w.collection = "Another";
    assert.match((await s.air.put({ id: "side" })).error, /isn't set up/);
    assert.ok((await s.air.put({ id: "main" })).ok, "Main can always come back");
    s.done();
  });

  await test("with OBS not connected the overlays change and it says so; OBS is matched when it's back, its scene left alone", async () => {
    const s = await stage();
    const ov = s.page("/overlay");
    s.w.drop();
    const r = await s.air.put({ id: "side" });
    assert.ok(r.ok);
    assert.match(r.warning, /OBS isn't connected/);
    await tick();
    ov.shows(s.setups.get("side"));
    await s.obs._connect();
    await until(() => inGame(s.w).join() === SIDE.join(), "OBS shows side");
    await until(() => inFeed(s.w).join() === "Slippi side", "so does the clip feed");
    assert.strictEqual(s.w.program, "Player");
    // Pressed again, now there's an OBS to cut.
    assert.ok((await s.air.put({ id: "side" })).ok);
    assert.strictEqual(s.w.program, "Game");
    s.done();
  });

  await test("a cut OBS refuses is said, and the same press again makes it, once", async () => {
    const s = await stage({ sides: FOUR });
    assert.ok((await s.air.put({ id: "main", beside: ["side"] })).ok);
    for (const [to, scene] of [[{ id: "main" }, "Game"], [{ id: "side", beside: ["main"] }, "Multi"]]) {
      const from = s.w.program;
      s.w.before = (q) => { if (q === "SetCurrentProgramScene") throw new Error("no"); };
      for (let i = 0; i < 2; i++) assert.match((await s.air.put(to)).warning, /didn't cut to .*press it again/, `${scene}, press ${i}`);
      assert.strictEqual(s.w.program, from);
      s.w.before = null;
      assert.doesNotMatch((await s.air.put(to)).warning ?? "", /cut/);
      assert.strictEqual(s.w.program, scene);
      // Elsewhere by hand since: the scene is the operator's again.
      s.w.program = "Player";
      assert.deepStrictEqual([await s.air.put(to), s.w.program], [{ ok: true, already: true }, "Player"]);
      s.w.program = scene;
    }
    s.done();
  });

  await test("each capture takes its own Wii's mirror, never one that's called nearly the same, and none rather than another's", async () => {
    const windows = [mirrorWindow("side2"), mirrorWindow("FPS#3A 60 - 100%")];
    assert.strictEqual(windowOf([{ title: "a | side2" }, { title: "Slippi (3) - Playback" }], "side"), undefined);
    const s = await stage({ sides: [...SIDES, { id: "side2", nick: "side2" }], w: hundredAcres({ windows }) });
    await s.air.sync();
    const of = (name) => s.w.inputs[name].settings;
    const nicks = () => ["Slippi", "Slippi · Sound", "Slippi side", "Slippi side · Sound", "Slippi side2", "Slippi side2 · Sound"].map((n) => /\| (\w+):/.exec(of(n).window ?? "")?.[1] ?? null);
    assert.deepStrictEqual(nicks().slice(2), [null, null, "side2", "side2"]);
    assert.ok(Object.entries(s.w.inputs).filter(([n]) => n.startsWith("Slippi") && n !== "SlippiWindow").every(([, i]) => i.settings.priority === 1), "its title has to match, Main's too");
    // The others open, and Slippi has been updated since.
    s.w.windows.push(mirrorWindow("Side", "3.8.0"), mirrorWindow("main", "3.8.0"));
    await s.air.mirrorsChanged();
    assert.deepStrictEqual(nicks(), ["main", "main", "Side", "Side", "side2", "side2"]);
    s.w.did.length = 0;
    await s.air.mirrorsChanged();
    assert.deepStrictEqual(s.w.did, [], "a capture that's right is left alone: setting it again would hook the game again");
    s.done();
  });

  await test("a closed mirror isn't put on stream without an answer", async () => {
    let open = false;
    const s = await stage({ isOpen: (nick) => nick !== "side" || open });
    const r = await s.air.put({ id: "side" });
    assert.deepStrictEqual([r.ok, r.confirm, s.setups.onAir.id, s.w.did.length], [false, true, "main", 0]);
    assert.ok((await s.air.put({ id: "side", sure: true })).ok);
    assert.ok((await s.air.put({ id: "main" })).ok);
    open = true;
    assert.ok((await s.air.put({ id: "side" })).ok);
    s.done();

    // Opened, or closed, since it was last looked at: the press looks again.
    let known = false, really = true;
    const late = await stage({ isOpen: () => known, look: async () => { known = really; } });
    assert.ok((await late.air.put({ id: "side" })).ok);
    await late.air.put({ id: "main" });
    really = false;
    assert.ok((await late.air.put({ id: "side" })).confirm);
    late.done();
  });

  await test("a clip feed OBS won't change is tried again, and no clip is saved from it meanwhile", async () => {
    const t = { now: 1e9 };
    const s = await stage({ now: () => t.now });
    let refusing = true;
    s.w.before = (q, d) => { if (refusing && q === "SetSceneItemTransform" && d.sceneName === "Clip Feed") throw new Error("no"); };
    assert.ok((await s.air.put({ id: "side" })).ok, "it never holds up the change itself");
    t.now += 60000;
    await until(() => /another Wii's game/.test(s.air.clipHold() ?? ""), "clips to be held");
    refusing = false;
    await until(() => clipSound(s.w) === "Slippi side · Sound", "the feed to come right");
    assert.deepStrictEqual(inFeed(s.w), ["Slippi side"]);
    await until(() => /still holds the last/.test(s.air.clipHold() ?? ""), "the buffer to be waited out");
    t.now += 16000;
    assert.strictEqual(s.air.clipHold(), null);

    // Two changes close together: the feed ends on the later one's, however slow the first was.
    let first = true;
    s.w.before = (q, d) => { if (first && q === "SetSceneItemTransform" && d.sceneName === "Clip Feed") { first = false; return wait(20); } };
    await s.air.put({ id: "main" });
    await s.air.put({ id: "side" });
    await wait(60);
    assert.deepStrictEqual([inFeed(s.w), clipSound(s.w)], [["Slippi side"], "Slippi side · Sound"]);
    s.done();
  });

  await test("an open mirror with a game on that's still black in OBS gets a moment, then asks", async () => {
    const s = await stage();
    const side = s.setups.get("side");
    s.w.dark.add("Slippi side");
    assert.ok((await s.air.put({ id: "side" })).ok, "between games nothing says what it should show");
    await s.air.put({ id: "main" });
    side.source.emit("game-start", PORTS, 31);
    await wait(20); // the clip feed follows
    s.w.did.length = 0;
    const r = await s.air.put({ id: "side" });
    assert.deepStrictEqual([r.confirm, /still black/.test(r.error), s.setups.onAir.id, s.w.did], [true, true, "main", []]);
    assert.ok((await s.air.put({ id: "side", sure: true })).ok);
    await s.air.put({ id: "main" });
    setTimeout(() => s.w.dark.clear(), 8); // OBS takes a second or two to find a mirror just opened
    assert.ok((await s.air.put({ id: "side" })).ok);
    whole(s);
    s.done();
  });

  await test("two looks at the mirrors at once are one", async () => {
    let reads = 0;
    const m = createMirrors({ wanted: () => true, onChange() {}, read: async () => { reads++; await wait(5); return ["side"]; } });
    await Promise.all([m.look(), m.look()]);
    assert.deepStrictEqual([reads, m.isOpen("Side"), m.isOpen("side2")], [1, true, false]);
  });

  await test("presses made together end on the last one", async () => {
    const s = await stage({ sides: [...SIDES, { id: "side2", nick: "side2" }] });
    s.w.before = () => wait(1);
    const all = await Promise.all(["side", "side2", "main", "side"].map((id) => s.air.put({ id })));
    assert.ok(all.every((r) => r.ok));
    assert.strictEqual(s.setups.onAir.id, "side");
    whole(s);
    s.done();
  });

  await test("a popup that's up comes down first, and a change of Wii never reaches a page in halves", async () => {
    const s = await stage();
    await load(s.setups.main, s.open[0]);
    await load(s.setups.get("side"), s.open[1]);
    s.store.setStatsShot({ shown: true, mode: "game" });
    let shownAt = null;
    s.w.before = (request) => { if (request === "SetSceneItemEnabled") shownAt ??= s.store.statsShot().shown; };
    assert.ok(s.store.statsShot().shown);
    await s.air.put({ id: "side" });
    assert.strictEqual(shownAt, false);
    s.done();
  });

  await test("clips are of the Wii on stream, under its names, and none is saved while the buffer still holds the last one's game", async () => {
    let t = 1e6;
    const s = await stage({ now: () => t });
    const side = s.setups.get("side");
    await load(s.setups.main, s.open[0]);
    await load(side, s.open[1]);
    const library = createClipLibrary({ store: s.store, file: path.join(s.dataDir, "clips.json"), exists: () => true });
    let saves = 0;
    const clipObs = { saveClip: async () => ({ ok: true, path: `C:\\clips\\${++saves}.mp4` }) };
    const sent = [];
    const recorder = createClipRecorder({ ...s.setups.main.ctx, io: { emit: (e, p) => sent.push([e, p]) }, obs: clipObs,
      clipperSettings: { get: () => ({ enabled: true, maxClipsPerGame: 0, cooldownSec: 0, saveDelayMs: 0, notifySidePanel: true }) } },
    () => {}, library, { hold: s.air.clipHold, onAir: () => s.setups.onAir });
    s.shared.clipRecorder = recorder;
    const combo = { playerIndex: 0, moveCount: 5, damage: 60, durationSec: 3, didKill: true };

    await s.air.put({ id: "side" });
    play(side, 0);
    side.source.emit("game-start", [{ playerIndex: 0, characterId: 2, characterColor: 0 }, { playerIndex: 1, characterId: 9, characterColor: 0 }], 31);
    side.source.emit("highlight", combo);
    const refused = await recorder.saveNow();
    await wait(10);
    assert.deepStrictEqual([saves, refused.ok], [0, false]);
    assert.match(refused.error, /still holds the last Wii's game: 15 seconds/);
    t += 15000;
    side.source.emit("highlight", combo);
    await until(() => library.list().length === 1, "a clip");
    const [clip] = library.list();
    const on = side.store.scoreboard();
    assert.deepStrictEqual([clip.setId, clip.sides.map((x) => x.tag)], [s.open[1], on.sides.map((x) => x.players[0].tag)]);
    assert.strictEqual(sent.find(([e]) => e === "slippi_clip_saved")[1].playerName, on.sides[side.ctx.portMap.sideOf(0)].players[0].tag);
    s.done();
  });

  await test("with Main alone, or a collection the script never saw, nothing is changed in OBS", async () => {
    const alone = await stage({ sides: [], scripted: false });
    await alone.air.sync();
    await alone.air.mirrorsChanged();
    assert.deepStrictEqual(alone.w.did, []);
    alone.done();
    const s = await stage({ scripted: false });
    await s.air.sync();
    assert.strictEqual(s.air.problem(), null);
    assert.match((await s.air.put({ id: "side" })).error, /isn't set up/);
    assert.deepStrictEqual([s.w.did, s.setups.onAir.id], [[], "main"]);
    s.done();
    // Where it did run, Main's captures only take the window they're given, so they're kept right with no other Wii left.
    const left = await stage({ sides: [] });
    left.w.windows.splice(0, 9, mirrorWindow("main", "3.9.0"));
    await left.air.sync();
    assert.match(left.w.inputs.Slippi.settings.window, /3\.9\.0/);
    left.done();
  });

  await test("Bair puts Main back on stream first, and waits when OBS won't", async () => {
    const s = await stage();
    const series = createSeries({ file: path.join(s.dataDir, "series.json") });
    const web = await routes(s, { onAir: s.air, series });
    await s.air.put({ id: "side" });
    s.w.program = "Player";
    s.w.before = (q) => { if (q === "SetSceneItemEnabled") throw new Error("no"); };
    const no = await web.press("/api/theme", { pack: "bair" });
    assert.deepStrictEqual([no.status, series.isBair(), s.setups.onAir.id], [409, false, "side"]);
    s.w.before = null;
    assert.ok((await web.press("/api/theme", { pack: "bair" })).ok);
    assert.deepStrictEqual([series.isBair(), s.setups.onAir.id, s.w.program], [true, "main", "Player"], "its scene is left alone");
    whole(s);
    web.close();
    s.done();
  });

  await test("the dock's keys put a Wii on stream, and ask about a closed mirror", async () => {
    const s = await stage({ isOpen: (nick) => nick !== "side" });
    const d = await dock(s, { onAir: s.air });
    await until(() => d.$("#air-row").querySelectorAll("button").length === 5, "a key each, No cam for the side, Several and Auto");
    const lit = () => d.$("#air-row").querySelectorAll("button").filter((b) => b.classList.contains("lit")).map((b) => b.textContent);
    assert.deepStrictEqual(lit(), ["Main"]);
    d.click(d.$("#air-row"), "side");
    await until(() => /mirror isn't open/.test(d.$("#air-confirm").textContent), "the question");
    assert.strictEqual(s.setups.onAir.id, "main");
    d.click(d.$("#air-confirm"), "Put it on");
    await until(() => { d.manage.publish(); return lit().join() === "side"; }, "side's key lit");
    assert.ok(d.$("#off-air").hidden, "its tab came with it");
    whole(s);
    // Without the camera: nothing to ask, its game is on already. Coming from Main the question
    // about its mirror keeps that choice, and its own key brings the camera back.
    await until(() => !d.key(d.$("#air-row"), "No cam").disabled, "OBS is done");
    d.click(d.$("#air-row"), "No cam");
    await until(() => { d.manage.publish(); return lit().join() === "No cam"; }, "side with no camera");
    assert.strictEqual(s.setups.camera, false);
    d.click(d.$("#air-row"), "Main");
    await until(() => { d.manage.publish(); return lit().join() === "Main"; }, "Main");
    await until(() => !d.key(d.$("#air-row"), "No cam").disabled, "OBS is done");
    d.click(d.$("#air-row"), "No cam");
    await until(() => /mirror isn't open/.test(d.$("#air-confirm").textContent), "the question again");
    d.click(d.$("#air-confirm"), "Put it on");
    await until(() => { d.manage.publish(); return lit().join() === "No cam"; }, "still with no camera");
    await until(() => !d.key(d.$("#air-row"), "side").disabled, "OBS is done");
    d.click(d.$("#air-row"), "side");
    await until(() => { d.manage.publish(); return lit().join() === "side"; }, "the camera back");
    d.close();
    s.done();
  });

  await test("several at once: each game in its own place with its own set, the big one heard, and nothing looked up or clipped", async () => {
    const s = await stage({ sides: FOUR });
    const all = s.setups.all();
    for (let i = 0; i < all.length; i++) await load(all[i], s.open[i]);
    const page = s.page("/overlay");
    assert.deepStrictEqual(await s.air.put({ id: "side", beside: ["main", "side3"] }), { ok: true });
    await tick();
    wholeSeveral(s, ["side", "main", "side3"], page);
    page.shows(s.setups.get("side"));
    assert.deepStrictEqual([s.w.program, s.setups.open.id], ["Multi", "side"]);
    assert.ok(multiOf(page).every((m) => !m.covered), "that scene wasn't on, so there was nothing to hide");
    // A game on each: scored, and nothing more.
    for (const x of s.setups.onStream) play(x, 0);
    await tick();
    assert.deepStrictEqual(multiOf(page).at(-1).cells.map((c) => c.scoreboard.sides.reduce((n, x) => n + x.score, 0)), [1, 1, 1]);
    assert.deepStrictEqual(s.read, [], "no replay is read for stats");
    assert.match(s.air.clipHold(), /several Wiis/);

    // Trading places on air: covered before anything moves, and shown again once the names are right.
    const order = [];
    s.w.before = (q) => { if (/^SetSceneItem/.test(q)) order.push(multiOf(page).at(-1).covered); };
    const sent = multiOf(page).length;
    assert.ok((await s.air.put({ id: "main", beside: ["side", "side3"] })).ok);
    await tick();
    assert.ok(order.length && order.every(Boolean), "nothing moves in view");
    assert.deepStrictEqual(multiOf(page).slice(sent).map((m) => [m.covered, m.cells[0].id]), [[true, "side"], [false, "main"]], "one message down, one up");
    wholeSeveral(s, ["main", "side", "side3"], page);
    // A small one more: the open tab is left where it is.
    s.setups.setOpen("side3");
    assert.ok((await s.air.put({ id: "main", beside: ["side", "side3", "side2"] })).ok);
    await tick();
    wholeSeveral(s, ["main", "side", "side3", "side2"], page);
    assert.strictEqual(s.setups.open.id, "side3");
    // And one alone again: the last picture of them is left whole for OBS to fade out of.
    s.w.before = null;
    assert.ok((await s.air.put({ id: "side2" })).ok);
    await tick();
    assert.deepStrictEqual([s.w.program, inGame(s.w), s.setups.beside], ["Game", ["Slippi side2", "Slippi side2 · Sound"], []]);
    assert.strictEqual(multiOf(page).at(-1).cells.length, 4);
    assert.strictEqual(s.w.on("Multi").filter((n) => /^Slippi( side\d?)?$/.test(n)).length, 4);
    s.done();
  });

  await test("OBS refusing, stalling or going away partway through several leaves what was on, each game in its old place", async () => {
    const from = { id: "main", beside: ["side", "side2"] }, to = { id: "side2", beside: ["main", "side", "side3"] };
    const { w: count, ...good } = await stage({ sides: FOUR });
    assert.ok((await good.air.put(from)).ok);
    count.did.length = 0;
    assert.ok((await good.air.put(to)).ok);
    const changes = (q) => q === "SetSceneItemEnabled" || q === "SetSceneItemTransform";
    const steps = count.did.filter(([q, scene]) => changes(q) && scene !== "Clip Feed").length;
    good.done();
    assert.ok(steps >= 8, `${steps} steps`);
    const trouble = { refuses: () => { throw new Error("no"); }, stalls: () => new Promise(() => {}), "goes away": (w) => { w.drop(); } };
    await Promise.all(Object.entries(trouble).map(async ([what, act]) => {
      for (let k = 1; k <= steps; k++) {
        const s = await stage({ sides: FOUR });
        const page = s.page("/overlay");
        assert.ok((await s.air.put(from)).ok);
        await wait(5); // the clip feed's part of it
        let n = 0;
        s.w.before = (q) => (changes(q) && ++n === k ? act(s.w) : undefined);
        const r = await s.air.put(to);
        s.w.before = null;
        await tick();
        const at = `${what} at change ${k}`;
        assert.strictEqual(r.ok, false, at);
        assert.match(r.error, /Nothing changed/, at);
        if (what === "goes away") {
          await s.obs._connect();
          await until(() => s.air.problem() === null, `${at}: matched again`);
        }
        wholeSeveral(s, ["main", "side", "side2"], page);
        s.done();
      }
    }));
  });

  await test("between games a Wii among several has its score card, not a black picture", async () => {
    const playing = new Set(["main", "side"]);
    let t = 0;
    const s = await stage({ sides: FOUR, now: () => t, idle: (x) => !playing.has(x.id) });
    const page = s.page("/overlay");
    assert.ok((await s.air.put({ id: "main", beside: ["side", "side2"] })).ok);
    const after = async (ms) => { t += ms; s.multi.look(); await tick(); return multiOf(page).at(-1).cells.map((c) => c.card); };
    assert.deepStrictEqual(await after(0), [false, false, true], "one put on between games has it at once");
    playing.delete("side"); playing.add("side2");
    assert.deepStrictEqual(await after(500), [false, false, true], "the mirror is still showing the end, and hasn't got the start");
    assert.deepStrictEqual(await after(2000), [false, true, false]);
    playing.add("side");
    await after(500);
    playing.delete("side");
    assert.deepStrictEqual(await after(1200), [false, true, false], "a game that never got going");
    assert.deepStrictEqual(await after(2000), [false, true, false]);
    // Our own player's goes by its picture: a card over the game's last one as it ends, and off once there's one of the next.
    s.w.inputs[picture("side2")] = { kind: "wii_player", volume: 1, settings: { wii: "side2" } };
    await s.air.sync();
    const settled = async (ms) => { await after(ms); await wait(30); return after(0); };
    playing.delete("side2"); playing.delete("main");
    await after(0);
    assert.deepStrictEqual(await after(1900), [true, true, false], "the app has read side2's end; its picture hasn't got there");
    s.over.side2 = t;
    assert.deepStrictEqual(await after(100), [true, true, true], "now it has");
    playing.add("side2");
    assert.deepStrictEqual(await settled(1000), [true, true, true], "a picture this soon is still the last game's");
    s.w.dark.add(picture("side2"));
    assert.deepStrictEqual(await settled(3000), [true, true, true], "a game with no picture yet");
    s.w.dark.delete(picture("side2"));
    assert.deepStrictEqual(await settled(300), [true, true, false], "its first picture");
    s.w.dark.add(picture("side2"));
    assert.deepStrictEqual(await settled(3000), [true, true, false], "a black moment in a game is the game's");
    // An end the app never heard of (the player was started again by hand): the card comes all the same.
    playing.delete("side2");
    await after(0);
    assert.deepStrictEqual(await after(3000), [true, true, false]);
    assert.deepStrictEqual(await after(3500), [true, true, true]);
    s.done();
  });

  await test("a closed mirror has a score card among several, without a question; what OBS lacks for several is said", async () => {
    let shut = true;
    const s = await stage({ sides: FOUR, isOpen: (nick) => nick !== "side" || !shut });
    const page = s.page("/overlay");
    assert.deepStrictEqual((await s.air.put({ id: "main", beside: ["side"] })).ok, true);
    await tick();
    const cards = () => multiOf(page).at(-1).cells.map((c) => c.card);
    assert.deepStrictEqual(cards(), [false, true]);
    shut = false;
    s.multi.soon(); // as index.js does when a mirror opens
    await tick();
    assert.deepStrictEqual(cards(), [false, false]);
    delete s.names[HA].multi;
    s.w.did.length = 0;
    assert.match((await s.air.put({ id: "side2", beside: ["side"] })).error, /no scene for several yet/);
    assert.deepStrictEqual(s.w.did, []);
    s.done();
  });

  await test("/o/multi draws each Wii's own set, and turns to another only behind its curtain", async () => {
    const s = await stage({ sides: FOUR, isOpen: (nick) => nick !== "side" });
    const all = s.setups.all();
    for (let i = 0; i < all.length; i++) await load(all[i], s.open[i]);
    play(s.setups.main, 0);
    assert.ok((await s.air.put({ id: "main", beside: ["side", "side2", "side3"] })).ok);
    await tick();
    const page = await sandbox.loadOverlay({ page: "multi", nsps: s.net.nsps });
    const drawn = () => [...page.$$(".cell")].map((c) => { const i = c.querySelector(".info"); return [...i.querySelectorAll(".tag"), ...i.querySelectorAll(".round")].map((e) => e.textContent).join("|"); });
    const want = () => s.setups.onStream.map((x) => { const sb = x.store.scoreboard(); return [...sb.sides.map((y) => y.players[0].tag), sb.round].join("|"); });
    await until(() => drawn().join() === want().join(), "each Wii's own names and round");
    assert.deepStrictEqual([...page.$$(".card")].map((c) => c.classList.contains("off")), [true, false, true, true], "side's mirror is closed");
    assert.ok(new Set(drawn()).size === 4);

    // One made a friendlies setup says that, in place of two blank names and 0–0.
    const said = () => [...page.$$(".cell")].map((c) => { const i = c.querySelector(".info"); return i.classList.contains("nobody") ? i.querySelector(".idle").textContent : ""; });
    all[2].setTracking(false);
    await until(() => said().join() === ",,Friendlies,", "friendlies in its own cell");
    all[2].setTracking(true);
    await until(() => said().join() === ",,Between sets,", "and between sets again");
    await load(all[2], s.open[2]);
    await until(() => drawn().join() === want().join(), "its set back");

    const was = drawn().join();
    s.multi.cover(true);
    s.setups.setOnAir("side3", ["side", "side2", "main"]);
    await sandbox.sleep(1);
    assert.ok(page.document.body.classList.contains("covered"));
    s.multi.cover(false);
    await until(() => !page.document.body.classList.contains("covered"), "shown again");
    assert.notStrictEqual(drawn().join(), was);
    assert.strictEqual(drawn().join(), want().join(), "right the moment it lifts");
    page.close?.();
    s.done();
  });

  await test("the dock picks several, puts them on together, and then changes them where they are", async () => {
    const s = await stage({ sides: FOUR.slice(0, 2) });
    const d = await dock(s, { onAir: s.air });
    const line = d.$("#air-several");
    await until(() => line.querySelectorAll(".air-pair").length === 3, "a pair of keys each");
    assert.ok(line.hidden);
    const lit = () => line.querySelectorAll(".air-pair").map((p) => p.querySelectorAll("button").map((b) => (b.classList.contains("lit") ? 1 : 0)).join(""));
    const pair = (i) => line.querySelectorAll(".air-pair")[i];
    d.click(d.$("#air-row"), "Several");
    assert.deepStrictEqual([line.hidden, lit()], [false, ["11", "10", "10"]], "the one on stream big, the rest beside it");
    d.click(pair(1), "Big");
    d.click(pair(2), "side2");
    assert.deepStrictEqual(lit(), ["10", "11", "00"]);
    assert.deepStrictEqual([s.setups.onAir.id, s.setups.beside], ["main", []], "nothing on stream has changed yet");
    d.click(line, "Show them");
    const now = () => { d.manage.publish(); return s.setups.onStream.map((x) => x.id).join(); };
    await until(() => now() === "side,main" && lit().join() === "10,11,00" && !s.air.snapshot().changing, "both on, side big");
    assert.ok(!line.hidden && d.key(line, "Show them").hidden, "the line stays, and changes them now");
    assert.ok(d.key(pair(0), "Main").disabled && d.key(pair(1), "side").disabled, "neither can be taken off two");
    assert.ok(d.$("#off-air").hidden);
    await until(() => !d.key(pair(0), "Big").disabled, "OBS is done");
    d.click(pair(0), "Big");
    await until(() => now() === "main,side", "they trade places");
    await until(() => !d.key(d.$("#air-row"), "Main").disabled, "OBS is done");
    d.click(d.$("#air-row"), "Main");
    await until(() => now() === "main" && line.hidden, "Main by itself");
    d.close();
    s.done();
  });

  await test("the Stream Deck's keys do what the dock's do, from the state the dock is sent", async () => {
    const shut = new Set();
    const s = await stage({ sides: FOUR.slice(0, 2), isOpen: (nick) => !shut.has(nick) });
    const manage = createManage(s.shared, { log: () => {}, mirrors: { isOpen: (nick) => !shut.has(nick.replace("slp-", "")) }, onAir: s.air });
    const web = await routes(s, { manage, onAir: s.air });
    const press = async (id) => {
      const state = { setups: wire(manage.view()) };
      const l = look(byId(id), state);
      assert.ok(l.enabled, `${id}: ${l.title}`);
      const { path: url, body } = byId(id).send(state);
      const r = await web.press(url, body, { tab: s.setups.open.id });
      return [r.status, s.setups.onStream.map((x) => x.id).join(), s.setups.camera, s.setups.open.id];
    };
    assert.deepStrictEqual(await press("tabSide2"), [200, "main", true, "side2"]);
    assert.deepStrictEqual(await press("airSide"), [200, "side", true, "side"]);
    assert.deepStrictEqual(await press("bareSide"), [200, "side", false, "side"]);
    assert.deepStrictEqual(await press("smallMain"), [200, "side,main", false, "side"]);
    assert.deepStrictEqual(await press("bigSide2"), [200, "side2,side,main", false, "side2"]);
    wholeSeveral(s, ["side2", "side", "main"]);
    assert.deepStrictEqual(await press("smallMain"), [200, "side2,side", false, "side2"]);
    assert.deepStrictEqual(await press("smallSide"), [200, "side2", false, "side2"], "back to one, with no camera as it was");
    shut.add("side");
    assert.deepStrictEqual(await press("airSide"), [200, "side", true, "side"], "the plugin asked already");
    assert.deepStrictEqual(await press("airMain"), [200, "main", true, "main"]);
    web.close();
    s.done();
  });

  // The camera's items, as they are in OBS: [in Game, in Player, the players bar, the popup's own source, the clip feed's cameras].
  const cam = (w) => [w.item("Game", "PlayerCamScene"), w.item("Player", "PlayerCamScene"), w.item("Player", "PlayerTSH"), w.item("Player", "Stats · No camera"),
    w.item("Clip Feed", "Clip Feed · Cam left"), w.item("Clip Feed", "Clip Feed · Cam right")].map((i) => (i.enabled ? 1 : 0)).join("");
  const WITH = "111011", BARE = "000100";

  await test("a side with no camera: the camera and the players bar go, the popup gets its own source, and any Wii with the camera puts it all back", async () => {
    const s = await stage({ sides: FOUR.slice(0, 2) });
    const page = s.page("/overlay");
    const camera = () => page.mirror.state.camera;
    assert.deepStrictEqual([cam(s.w), camera()], [WITH, undefined]);
    const seen = [];
    s.w.before = (q, d) => { if (q === "SetSceneItemEnabled" && d.sceneName === "Game") seen.push([d.sceneItemEnabled, camera()]); };
    assert.ok((await s.air.put({ id: "side", camera: false })).ok);
    await tick();
    assert.deepStrictEqual([camera(), s.setups.camera, page.resyncs], [false, false, 0]);
    whole(s);
    await until(() => cam(s.w) === BARE, "all of the camera's gone");
    assert.deepStrictEqual(seen, [[false, false]], "in the scene on stream it goes once the panel has closed over it");
    await until(() => clipSound(s.w) === "Slippi side · Sound", "the clip feed is done");
    s.w.did.length = 0;
    assert.deepStrictEqual(await s.air.put({ id: "side", camera: false }), { ok: true, already: true });
    await s.air.sync();
    assert.deepStrictEqual(s.w.did.filter(([q]) => q === "SetSceneItemEnabled"), [], "OBS is right already");

    // The same Wii with it, and without it again: the game is the same, so clips go on.
    s.w.before = null;
    seen.length = 0;
    s.w.before = (q, d) => { if (q === "SetSceneItemEnabled" && d.sceneName === "Game") seen.push([d.sceneItemEnabled, camera()]); };
    assert.ok((await s.air.put({ id: "side" })).ok);
    await tick();
    assert.deepStrictEqual(seen, [[true, false]], "the camera is on before the panel opens onto it");
    await until(() => cam(s.w) === WITH, "all of it back");
    assert.strictEqual(camera(), true);
    for (const back of ["main", "side2"]) {
      await s.air.put({ id: "side", camera: false });
      await until(() => cam(s.w) === BARE, "gone again");
      assert.ok((await s.air.put({ id: back })).ok);
      await until(() => cam(s.w) === WITH, `${back} has it`);
    }
    // Back again before the camera has gone: it stays.
    await s.air.put({ id: "side", camera: false });
    await s.air.put({ id: "side" });
    await wait(40);
    assert.strictEqual(cam(s.w), WITH);
    assert.ok((await s.air.put({ id: "main", camera: false })).ok);
    assert.deepStrictEqual([s.setups.camera, cam(s.w)], [true, WITH], "Main always has the camera");
    s.done();
  });

  await test("the camera is left alone unless it was taken off, a change of it holds up no clip, and one OBS refuses leaves it as it was", async () => {
    let t = 1e6;
    const s = await stage({ now: () => t });
    // Hidden by the operator, for a reason of their own.
    s.w.item("Player", "PlayerTSH").enabled = false;
    await s.air.put({ id: "side" });
    await s.air.sync();
    assert.strictEqual(s.w.item("Player", "PlayerTSH").enabled, false);
    s.w.item("Player", "PlayerTSH").enabled = true;
    t += 15000;
    assert.strictEqual(s.air.clipHold(), null);
    let no = 0;
    s.w.before = (q, d) => { if (q === "SetSceneItemEnabled" && !d.sceneItemEnabled && !no++) throw new Error("no"); };
    const r = await s.air.put({ id: "side", camera: false });
    s.w.before = null;
    assert.match(r.error, /^Nothing changed: .*Try again/);
    await wait(40);
    assert.deepStrictEqual([s.setups.camera, cam(s.w)], [true, WITH]);
    assert.ok((await s.air.put({ id: "side", camera: false })).ok);
    assert.strictEqual(s.air.clipHold(), null, "the buffer holds the same game");
    // OBS comes back with everything on.
    await until(() => cam(s.w) === BARE, "gone");
    s.w.item("Game", "PlayerCamScene").enabled = s.w.item("Player", "PlayerTSH").enabled = true;
    await s.air.sync();
    assert.strictEqual(cam(s.w), BARE);
    s.done();
  });

  await test("OBS not answering while the camera is put back is said, never a Wii up without it", async () => {
    const s = await stage();
    assert.ok((await s.air.put({ id: "side", camera: false })).ok);
    await until(() => cam(s.w) === BARE, "the camera gone");
    // The one read that says whether the camera was taken off.
    let mute = true;
    s.w.before = (q, d) => { if (mute && q === "GetSceneItemList" && d.sceneName === "Player") throw new Error("busy"); };
    const r = await s.air.put({ id: "side", camera: true });
    assert.ok(!r.ok && /busy/.test(r.error), JSON.stringify(r));
    assert.deepStrictEqual([s.setups.camera, cam(s.w)], [false, BARE]);
    mute = false;
    assert.ok((await s.air.put({ id: "side", camera: true })).ok);
    assert.strictEqual(s.setups.camera, true);
    await until(() => cam(s.w) === WITH, "all of it back");
    s.done();
  });

  await test("a collection set up before there was a no-camera look says so, and loses nothing else", async () => {
    const s = await stage();
    delete s.names[HA].noCam;
    const r = await s.air.put({ id: "side", camera: false });
    assert.match(r.error, /without the camera yet/);
    assert.deepStrictEqual([s.setups.onAir.id, s.w.did], ["main", []]);
    assert.ok((await s.air.put({ id: "side" })).ok);
    s.done();
    // OBS has no such scene, or not what goes in it: the rest of the script still runs.
    for (const lose of [(w) => { delete w.scenes.Player; }, (w) => { w.scenes.Player = w.scenes.Player.filter((i) => i.source !== "PlayerTSH"); }]) {
      const w = hundredAcres();
      lose(w);
      const obs = await connected(w, { script: true });
      const p = await plan(obs, { sides: SIDES, mainNick: "main", feedAudio: "MeleeAudio" });
      assert.ok(!p.names.noCam && p.names.wiis.side && /without the camera/.test(p.warnings.join()));
      obs.close();
    }
  });

  await test("preflight finds what OBS has lost of it", async () => {
    const s = await stage();
    const was = { sides: [{ id: "side", name: "Side", folder: "/slp/side" }] };
    const sock = s.w.newSocket();
    const look = async (names = s.names[HA], w = was) => {
      const rows = await checkWiisInObs({ was: w, names, collection: HA, feed: "Clip Feed", call: (q, d) => sock.call(q, d) });
      return rows.map((r) => `${r.status} ${r.label}: ${r.detail}`);
    };
    assert.deepStrictEqual((await look()).map((x) => x.slice(0, 17)), ["PASS Wiis in OBS:"], "as the script leaves it");
    assert.deepStrictEqual(await look({}, { sides: [] }), [], "Main alone has nothing to look for");
    assert.match((await look({}))[0], /^WARN .*only Main can go on stream/);
    assert.match((await look(undefined, { sides: [...was.sides, { id: "side2", name: "Back", folder: "/slp/side2" }] }))[0], /^WARN .*Back added since/);
    const only = async (re, what) => { const r = await look(); assert.ok(r.length === 1 && re.test(r[0]), `${what}: ${r.join(" | ")}`); };
    const without = async (scene, source, re) => {
      const kept = s.w.scenes[scene];
      s.w.scenes[scene] = kept.filter((i) => i.source !== source);
      const r = await look();
      assert.ok(r.some((x) => x.startsWith("WARN") && re.test(x)), `${source} gone from ${scene}: ${r.join(" | ")}`);
      s.w.scenes[scene] = kept;
    };
    await without("GameScene", "Slippi side", /"GameScene" has lost "Slippi side"/);
    await without("Multi", "Slippi side · Sound", /"Multi" has lost "Slippi side · Sound"/);
    await without("Player", "Stats · No camera", /"Player" has lost/);
    await without("Clip Feed", "Slippi side", /clips can't show/);
    s.w.inputs.Slippi.settings.capture_audio = true;
    assert.ok((await look()).some((x) => /heard twice/.test(x)), "Main's picture brings its sound again");
    s.w.inputs.Slippi.settings.capture_audio = false;
    await only(/^PASS/, "all of it back");
    const { Multi, ...rest } = s.w.scenes;
    s.w.scenes = rest;
    assert.ok((await look()).some((x) => /no scene "Multi"/.test(x)));
    s.done();
  });

  await test("preflight looks for our own player where one is set up, for Main alone too", async () => {
    const w = hundredAcres();
    const s = await stage({ sides: [], w, player: true });
    const sock = w.newSocket();
    const look = async (names) => (await checkWiisInObs({ was: { sides: [] }, names, collection: HA, feed: "Clip Feed", call: (q, d) => sock.call(q, d), player: true })).map((r) => `${r.status} ${r.detail}`);
    assert.match((await look(s.names[HA])).join(), /^WARN OBS doesn't have its plugin$/);
    w.plugins = OWN;
    assert.match((await look(s.names[HA])).join(), /^WARN it has no picture of Main/);
    s.done();
    const t = await stage({ sides: [], w: Object.assign(hundredAcres(), { plugins: OWN }), player: true });
    const has = t.w.newSocket();
    const again = async () => (await checkWiisInObs({ was: { sides: [] }, names: t.names[HA], collection: HA, feed: "Clip Feed", call: (q, d) => has.call(q, d), player: true })).map((r) => `${r.status} ${r.detail}`);
    assert.match((await again()).join(), /^PASS/);
    t.w.scenes.GameScene = t.w.scenes.GameScene.filter((i) => i.source !== "Wii player main");
    assert.match((await again()).join(), /^WARN "GameScene" has lost "Wii player main"$/);
    t.done();
    const why = () => "Our own player isn't where WII_PLAYER says";
    assert.deepStrictEqual(checkPlayer({ was: { main: {}, sides: [] }, player: null, missing: why }), []);
    assert.strictEqual(checkPlayer({ was: { main: { player: true }, sides: [] }, player: null, missing: why })[0].status, "FAIL");
    assert.strictEqual(checkPlayer({ was: { main: {}, sides: [] }, player: {}, missing: why })[0].status, "WARN");
    assert.strictEqual(checkPlayer({ was: { main: { player: true }, sides: [] }, player: {}, missing: () => null })[0].status, "PASS");
  });

  await test("the script says what it will do, does only that, and turns nothing on or up", async () => {
    const w = hundredAcres();
    const obs = await connected(w, { script: true });
    const on = w.on("GameScene");
    const o = { sides: SIDES, mainNick: "main", feedAudio: "MeleeAudio" };
    const p = await plan(obs, o);
    assert.deepStrictEqual(w.did, [], "nothing changes while it looks");
    // Watched through every step: side never seen or heard, Main never lost.
    w.before = () => {
      const now = w.on("GameScene");
      assert.ok(!now.some((n) => n.startsWith("Slippi side")) && now.includes("Slippi"), now.join());
      assert.ok(w.inputs.Slippi.settings.capture_audio || now.includes("Slippi · Sound"), "Main is always heard");
    };
    await build(obs, p, () => {});
    w.before = null;
    assert.deepStrictEqual(w.on("GameScene"), [...on, "Slippi · Sound"]);
    assert.deepStrictEqual([w.inputs["Slippi · Sound"].volume, w.inputs["Slippi side · Sound"].volume, w.inputs.Slippi.settings.capture_audio], [0.778, 0.778, false]);
    const at = (scene, n) => { const { positionX, cropLeft, cropRight, boundsWidth } = w.item(scene, n).at; return { positionX, cropLeft, cropRight, boundsWidth }; };
    assert.deepStrictEqual(at("GameScene", "Slippi side"), at("GameScene", "Slippi"));
    assert.deepStrictEqual(at("Clip Feed", "Slippi side"), { ...at("Clip Feed", "Slippi"), positionX: 1920 });

    // The scene for several: every game in it and nothing heard but the mics Game has, the page over them all.
    assert.deepStrictEqual(w.scenes.Multi.map((i) => i.source), ["Slippi", "Slippi · Sound", "MeleeAudio", "Slippi side", "Slippi side · Sound", "CommentaryMic", "Multi · Page"]);
    assert.deepStrictEqual(w.on("Multi"), ["CommentaryMic", "Multi · Page"]);
    assert.strictEqual(w.inputs["Multi · Page"].settings.url, "http://localhost:5001/o/multi");
    // The popup by itself, for a Wii with no camera: there, and off.
    assert.deepStrictEqual([w.item("Player", "Stats · No camera").enabled, w.inputs["Stats · No camera"].settings.url], [false, "http://localhost:5001/o/set-stats"]);
    assert.strictEqual(w.scenes.Player.at(-1).source, "Stats · No camera", "over the rest");

    // Again, with one more Wii and side on stream: what's on stays on.
    w.item("GameScene", "Slippi side").enabled = w.item("GameScene", "Slippi side · Sound").enabled = true;
    for (const n of GAME) w.item("GameScene", n).enabled = false;
    w.item("Clip Feed", "Slippi side").at.positionX = 0;
    const before = w.on("GameScene");
    const count = Object.keys(w.inputs).length;
    await build(obs, await plan(obs, { ...o, sides: [...SIDES, { id: "side2", nick: "side2" }], onAir: "side" }), () => {});
    assert.deepStrictEqual([w.on("GameScene"), Object.keys(w.inputs).length, w.item("Clip Feed", "Slippi side").at.positionX], [before, count + 2, 0]);
    assert.strictEqual(w.scenes.Multi.at(-1).source, "Multi · Page", "still on top of the new one");
    await assert.rejects(plan(obs, { ...o, opts: { gameScene: "Nope" } }), /no scene "Nope"/);
    w.scenes.Multi = [w.scenes.Player[0]];
    await assert.rejects(plan(obs, o), /already has a scene called "Multi"/);
    obs.close();
  });

  await test("our own player's sources are made for every Wii, off, and left out when OBS doesn't have the plugin", async () => {
    const w = hundredAcres();
    const obs = await connected(w, { script: true });
    const o = { sides: [], mainNick: "main", feedAudio: "MeleeAudio", player: true };
    const without = await plan(obs, o);
    assert.match(without.warnings.join(), /doesn't have our own player's plugin/);
    assert.ok(!without.names.wiis.main.own && !without.steps.some((s) => /Wii player/.test(s.say)));
    w.plugins = OWN;
    // One switched off stays off: it isn't copied.
    w.filters.Slippi.Gain = { kind: "gain_filter", settings: { db: 2 } };
    w.filters.Slippi["Audio Monitor"].enabled = false;
    const was = w.on("GameScene");
    const p = await plan(obs, o);
    assert.deepStrictEqual(p.names.wiis.main.own, { picture: "Wii player main", sound: "Wii player main · Sound" });
    assert.deepStrictEqual([p.names.multi, w.did], [undefined, []], "Main alone gets no scene for several");
    await build(obs, p, () => {});
    assert.deepStrictEqual(w.on("GameScene"), [...was, "Slippi · Sound"], "none of it on");
    const [pic, snd] = [w.inputs["Wii player main"], w.inputs["Wii player main · Sound"]];
    assert.deepStrictEqual([pic.kind, pic.settings, snd.kind, snd.settings, snd.volume], ["wii_player", { wii: "main", sound: false }, "wii_player_sound", { wii: "main" }, 0.778]);
    assert.deepStrictEqual(Object.keys(w.filters["Wii player main · Sound"]), ["Gain"]);
    const at = (scene, n) => { const { positionX, cropLeft, cropRight, boundsWidth } = w.item(scene, n).at; return { positionX, cropLeft, cropRight, boundsWidth }; };
    assert.deepStrictEqual(at("GameScene", "Wii player main"), at("GameScene", "Slippi"));
    assert.deepStrictEqual(at("Clip Feed", "Wii player main"), { ...at("Clip Feed", "Slippi"), positionX: 1920 });
    assert.ok(w.scenes.GameScene.findIndex((i) => i.source === "Wii player main") < w.scenes.GameScene.findIndex((i) => i.source === "MeleeAudio"), "where Main's picture is in the stack");

    // Run again with Main on it, and a Wii added: what's on stays on, and the mirror stays off.
    for (const n of ["Slippi", "Slippi · Sound"]) w.item("GameScene", n).enabled = false;
    for (const n of ["Wii player main", "Wii player main · Sound"]) w.item("GameScene", n).enabled = true;
    w.item("Clip Feed", "Wii player main").at.positionX = 0;
    w.item("Clip Feed", "Slippi").at.positionX = 1920;
    const on = w.on("GameScene");
    await build(obs, await plan(obs, { ...o, sides: SIDES }), () => {});
    assert.deepStrictEqual([w.on("GameScene"), w.item("Clip Feed", "Wii player main").at.positionX, w.item("Clip Feed", "Slippi").at.positionX], [on, 0, 1920]);
    assert.deepStrictEqual(w.on("Multi"), ["CommentaryMic", "Multi · Page"]);
    for (const n of ["Wii player main", "Wii player side", "Wii player side · Sound"]) assert.ok(w.item("Multi", n), `${n} is in Multi`);
    const count = w.did.length;
    await build(obs, await plan(obs, { ...o, sides: SIDES }), () => {});
    assert.ok(!w.did.slice(count).some(([q]) => /^Create/.test(q)), "a third time makes nothing");
    obs.close();
  });

  await test("a Wii turned over to our own player has its picture, sound and clips from it alone, wherever it's shown, and the mirror's back after", async () => {
    const w = hundredAcres();
    w.plugins = OWN;
    const s = await stage({ sides: FOUR, w, player: true, isOpen: (nick) => nick !== "side" });
    await s.air.sync();
    assert.deepStrictEqual(inGame(w), GAME.slice().sort(), "nobody chose it: as it was");
    const set = async (id, player) => { s.setups.get(id).player = player; await s.air.sync(); await wait(20); };
    const own = (id) => [`Wii player ${id}`, `Wii player ${id} · Sound`];
    const feedNow = () => w.scenes["Clip Feed"].filter((i) => !i.source.startsWith("Clip Feed") && i.at.positionX === 0).map((i) => i.source);

    await set("main", true);
    assert.deepStrictEqual(inGame(w), [...own("main"), "MeleeAudio"].sort());
    assert.deepStrictEqual([feedNow(), clipSound(w)], [["Wii player main"], "MeleeAudio"]);
    assert.ok(w.scenes["Clip Feed"].every((i) => i.enabled), "the mirror is still drawn, off the feed's edge");
    assert.deepStrictEqual([s.air.audioInput("Slippi"), s.air.audioInput("MeleeAudio"), s.air.mirrorOpen(s.setups.main)], ["Wii player main · Sound", null, null]);

    // Its own mirror is closed: with our player there's nothing to ask about.
    await set("side", true);
    assert.deepStrictEqual(await s.air.put({ id: "side" }).then((r) => r.ok), true);
    await wait(20);
    assert.deepStrictEqual([inGame(w), feedNow(), clipSound(w)], [own("side"), ["Wii player side"], "Wii player side · Sound"]);
    assert.ok((await s.air.put({ id: "side", beside: ["side2", "main"] })).ok, "one of the three on its mirror");
    assert.deepStrictEqual(w.on("Multi").sort(), ["CommentaryMic", "Multi · Page", "Slippi side2", "Wii player main", "Wii player side", "Wii player side · Sound"].sort());
    layout(3).cells.forEach((c, i) => assert.strictEqual(w.item("Multi", ["Wii player side", "Slippi side2", "Wii player main"][i]).at.positionX, under(c.game)[0]));

    // Back to the mirror while it's one of several.
    await set("main", false);
    assert.deepStrictEqual(w.on("Multi").filter((n) => /main|^Slippi$/.test(n)), ["Slippi"]);
    assert.ok((await s.air.put({ id: "main" })).ok);
    await wait(20);
    assert.deepStrictEqual([inGame(w), feedNow(), clipSound(w)], [GAME.slice().sort(), ["Slippi"], "MeleeAudio"]);

    // OBS refuses halfway: the one that was on stays up, whole.
    let n = 0;
    s.setups.main.player = true;
    w.before = (q) => { if (q === "SetSceneItemEnabled" && ++n === 3) throw new Error("no"); };
    await s.air.sync();
    w.before = null;
    assert.deepStrictEqual(inGame(w), GAME.slice().sort());
    assert.match(s.air.problem(), /isn't showing Main right/);
    await until(() => inGame(w).includes("Wii player main") && !inGame(w).includes("Slippi"), "put right by itself");

    // A collection the script gave no player's sources keeps its mirror.
    delete s.names[HA].wiis.main.own;
    assert.deepStrictEqual([s.air.ownReady(s.setups.main), s.air.ownReady(s.setups.get("side"))], [false, true]);
    s.done();
  });

  /** The stage with the scene switcher on it, its clock run by hand. */
  const switching = async (o = {}) => {
    const s = await stage({ sides: FOUR, ...o });
    s.t = 1e9;
    const scenes = createSceneSwitcher({ setups: s.setups, onAir: s.air, obs: s.obs, now: () => s.t, log: (m) => s.said.push(m),
      program: () => (s.off ? null : s.w.program), mainPicture: () => "Slippi", file: path.join(s.dataDir, "scene-switcher.json"), ...o.scenes });
    for (const x of s.setups.all()) x.source.quietMs = () => 0;
    scenes.start();
    await s.air.sync(); // as the connect does
    s.w.did.length = 0;
    /** `ms` go by, looked at as often as the app does; how it ends up. */
    const later = async (ms = 0) => {
      for (const end = s.t + ms; ; s.t = Math.min(end, s.t + 500)) { await scenes.look(); await scenes.pick(); if (s.t >= end) break; }
      return [s.w.program, ...s.setups.onStream.map((x) => x.id)];
    };
    const start = (id) => s.setups.get(id).source.emit("game-start", PORTS, 31);
    const end = (id, winner = 0) => s.setups.get(id).source.emit("game-end", { winnerPlayerIndex: winner, isHandwarmer: false, replay: { file: path.join(s.dataDir, `${id}-${s.t}.slp`), startMs: s.t, lastFrame: 9000, stageId: 31 } });
    return { ...s, s, scenes, later, start, end, set t(v) { s.t = v; }, get t() { return s.t; } };
  };
  const cuts = (w) => w.did.filter(([q]) => q === "SetCurrentProgramScene").map(([, scene]) => scene);

  await test("the player camera is on between games: by the picture, and only from Game and Player", async () => {
    const x = await switching({ sides: SIDES });
    const { w } = x;
    w.dark.add("Slippi");
    assert.deepStrictEqual(await x.later(5000), ["Player", "main"]);
    x.start("main");
    assert.deepStrictEqual(await x.later(3000), ["Player", "main"], "a game with no picture yet isn't shown");
    w.dark.delete("Slippi");
    assert.deepStrictEqual(await x.later(500), ["Game", "main"]);
    w.dark.add("Slippi");
    assert.deepStrictEqual(await x.later(3000), ["Game", "main"], "a black moment in a game");
    w.dark.delete("Slippi");
    await x.later(3000);
    x.end("main");
    assert.deepStrictEqual(await x.later(3000), ["Game", "main"], "the mirror is still showing its end");
    w.dark.add("Slippi");
    assert.deepStrictEqual(await x.later(1500), ["Player", "main"]);
    assert.deepStrictEqual(cuts(w), ["Game", "Player"], "one cut each");
    // On any other scene it does nothing, whatever the picture does.
    w.scenes.Break = []; w.program = "Break"; w.dark.clear();
    assert.deepStrictEqual(await x.later(5000), ["Break", "main"]);
    w.program = "Player";
    assert.deepStrictEqual(await x.later(500), ["Game", "main"]);
    // A friendlies setup's games aren't read, and its picture is all it takes.
    x.setups.main.setTracking(false);
    w.dark.add("Slippi");
    assert.deepStrictEqual(await x.later(1500), ["Player", "main"]);
    // OBS not answering is no picture going black.
    w.program = "Game"; w.before = (q) => (q === "GetSourceScreenshot" ? new Promise(() => {}) : null);
    assert.deepStrictEqual(await x.later(1000), ["Game", "main"]);
    // Nor is a capture that isn't there; one OBS can't draw is.
    const refuse = (code) => (q) => { if (q === "GetSourceScreenshot") throw Object.assign(new Error("no"), { code }); };
    w.before = refuse(600);
    assert.deepStrictEqual(await x.later(3000), ["Game", "main"]);
    w.before = refuse(702);
    assert.deepStrictEqual(await x.later(3000), ["Player", "main"]);
    w.program = "Game"; w.before = null; w.dark.clear();
    // A Wii on without the camera goes there too: that's where its stats popup is.
    const side = x.setups.get("side");
    await load(side, x.open[1]);
    assert.ok((await x.air.put({ id: "side", camera: false })).ok);
    w.dark.add("Slippi side");
    assert.deepStrictEqual(await x.later(5000), ["Player", "side"]);
    assert.ok(w.on("Player").includes("Stats · No camera") && !w.on("Player").includes("PlayerCamScene"));
    w.dark.delete("Slippi side");
    assert.deepStrictEqual(await x.later(500), ["Game", "side"]);
    assert.ok((await x.air.put({ id: "main" })).ok);
    w.dark.add("Slippi"); w.program = "Game";
    // Off, or with the plugin it replaced loaded in OBS, it leaves the scene alone.
    assert.ok(x.scenes.set({ playerCam: false }).ok);
    assert.deepStrictEqual(await x.later(5000), ["Game", "main"]);
    x.scenes.set({ playerCam: true });
    w.hotkeys.push("startSwitcherHotkey");
    w.drop();
    await until(() => x.scenes.snapshot().plugin, "the plugin seen", 8000);
    assert.deepStrictEqual(await x.later(5000), ["Game", "main"]);
    x.done();
  });

  await test("our own player's game ends straight to the camera, over its last picture, and a Wii with no game on isn't put on as a black one", async () => {
    let over = null;
    const x = await switching({ sides: SIDES, rest: (s) => x.scenes.rest(s), scenes: { overAt: () => over } });
    const { w } = x;
    x.start("main");
    assert.deepStrictEqual(await x.later(500), ["Game", "main"]);
    x.end("main");
    assert.deepStrictEqual(await x.later(2000), ["Game", "main"], "GAME! is still playing out");
    over = x.t;
    assert.deepStrictEqual(await x.later(0), ["Player", "main"], "at once, with a picture still up");
    assert.deepStrictEqual(await x.later(3000), ["Player", "main"], "and that picture isn't a new game's");
    x.start("main");
    w.dark.add("Slippi");
    assert.deepStrictEqual(await x.later(2000), ["Player", "main"], "no picture of it yet");
    w.dark.delete("Slippi");
    assert.deepStrictEqual(await x.later(500), ["Game", "main"]);
    // The next one is on before the last one's picture has gone: it's shown.
    x.end("main"); over = x.t; x.start("main");
    assert.deepStrictEqual(await x.later(1000), ["Game", "main"]);
    over = null;

    const n = cuts(w).length;
    assert.ok((await x.air.put({ id: "side" })).ok);
    assert.deepStrictEqual([w.program, cuts(w).slice(n)], ["Player", ["Player"]], "side has no game on");
    assert.ok((await x.air.put({ id: "main" })).ok);
    assert.strictEqual(w.program, "Game");
    x.scenes.set({ playerCam: false });
    assert.ok((await x.air.put({ id: "side" })).ok);
    assert.strictEqual(w.program, "Game", "nothing would bring it back from the camera");
    x.done();
  });

  await test("auto overlay: the Wiis with a set being played are on stream, and nothing else is", async () => {
    const x = await switching();
    const { w, setups } = x, side = setups.get("side"), side3 = setups.get("side3");
    await load(setups.main, x.open[0]); await load(side, x.open[1]); await load(side3, x.open[2]);
    x.start("main"); x.start("side");
    assert.deepStrictEqual(await x.later(20000), ["Game", "main"], "off until it's turned on");
    assert.ok(x.scenes.set({ overlay: true }).ok);
    assert.deepStrictEqual(await x.later(1000), ["Multi", "main", "side"]);
    wholeSeveral(x, ["main", "side"]);
    assert.strictEqual(setups.open.id, "main", "the dock's tab is left where it is");
    // A Wii with no names, and one being used for friendlies, aren't sets.
    x.start("side2");
    side3.setTracking(false); x.start("side3");
    assert.deepStrictEqual(await x.later(20000), ["Multi", "main", "side"]);
    // Nor is a game on a set already reported, or one whose file stopped growing.
    x.end("side3"); await x.later(); side3.setTracking(true); await load(side3, x.open[2]);
    x.start("side3"); side3.store.markReported(side3.store.scoreboard().setId);
    assert.ok(side3.store.scoreboard().reported);
    assert.deepStrictEqual(await x.later(20000), ["Multi", "main", "side"]);
    x.end("side3"); await x.later(); side3.store.clearSet(); await load(side3, x.open[2]);
    side3.source.quietMs = () => 90000; x.start("side3");
    assert.deepStrictEqual(await x.later(20000), ["Multi", "main", "side"]);
    x.end("side3"); await x.later(); side3.source.quietMs = () => 0; x.start("side3");
    assert.deepStrictEqual(await x.later(START_MS - 500), ["Multi", "main", "side"], "a moment for its picture and its names");
    assert.deepStrictEqual(await x.later(1000), ["Multi", "main", "side", "side3"]);
    // Between games it's waited for, with others playing; past a real break it isn't.
    x.end("main");
    assert.deepStrictEqual(await x.later(BREAK_MS - 1000), ["Multi", "main", "side", "side3"]);
    assert.deepStrictEqual(await x.later(1500), ["Multi", "side", "side3"], "Main's player camera isn't gone to: others are playing");
    x.start("main");
    assert.deepStrictEqual(await x.later(MIN_MS), ["Multi", "main", "side", "side3"], "back, and big");
    // One change is seen before the next.
    await x.later(MIN_MS); x.end("side3"); side3.store.clearSet();
    assert.deepStrictEqual(await x.later(1000), ["Multi", "main", "side"]);
    await load(side3, x.open[2]); x.start("side3");
    assert.deepStrictEqual(await x.later(MIN_MS - 2000), ["Multi", "main", "side"]);
    assert.deepStrictEqual(await x.later(2000), ["Multi", "main", "side", "side3"]);
    // Won: seen for a moment, then off.
    x.end("side"); x.start("side"); x.end("side"); x.start("side"); x.end("side");
    assert.ok(side.store.scoreboard().isWon);
    assert.deepStrictEqual(await x.later(WON_MS - 1000), ["Multi", "main", "side", "side3"]);
    assert.deepStrictEqual(await x.later(1500), ["Multi", "main", "side3"]);
    x.end("main"); await x.later(BREAK_MS + 1000);
    assert.deepStrictEqual([w.program, setups.onStream.map((s) => s.id).join(), setups.camera, setups.open.id], ["Game", "side3", false, "main"], "one by itself, without Main's camera");
    whole(x);
    // Everybody's between games: nothing changes, until it's plain nobody is coming back.
    x.end("side3"); w.dark.add("Slippi"); w.dark.add("Slippi side3");
    assert.deepStrictEqual(await x.later(IDLE_MS - 1000), ["Player", "side3"], "where its stats popup is, still without the camera");
    assert.deepStrictEqual(await x.later(1500), ["Player", "main"]);
    assert.ok(setups.camera && !cuts(w).slice(-1).includes("Game"), "straight to the camera, not by way of a black game");
    whole(x);
    x.done();
  });

  await test("a Wii shown by our own player has no mirror to be closed: it goes on by itself and by hand, and follows its nickname; the others still find their windows", async () => {
    const x = await switching({ isOpen: (nick) => nick === "side3" });
    const { w, setups } = x;
    for (const id of ["main", "side", "side2"]) {
      w.inputs[picture(id)] = { kind: "wii_player", volume: 1, settings: { wii: id === "side" ? "an old name" : id } };
      w.inputs[`${picture(id)} · Sound`] = { kind: "wii_player_sound", volume: 1, settings: { wii: id } };
    }
    w.windows.push(mirrorWindow("side3"));
    w.inputs["Slippi side3"].settings.window = "";
    await x.air.sync();
    assert.deepStrictEqual(["main", "side", "side2"].map((id) => w.inputs[picture(id)].settings), [{ wii: "main" }, { wii: "side", cushion: 30 }, { wii: "side2", cushion: 30 }]);
    assert.deepStrictEqual(w.inputs[`${picture("side2")} · Sound`].settings, { wii: "side2", cushion: 30 }, "the picture and the sound share it");
    assert.strictEqual(w.inputs["Slippi side3"].settings.window, mirrorWindow("side3"));
    const manage = createManage(x.shared, { log: () => {}, mirrors: { isOpen: () => false }, onAir: x.air });
    assert.deepStrictEqual(setups.all().map((s) => x.air.mirrorOpen(s)), [null, null, null, true]);
    assert.strictEqual(manage.view().setups[1].mirror, null, "the dock says nothing of a mirror");

    for (const [i, s] of setups.all().entries()) await load(s, x.open[i]);
    x.scenes.set({ overlay: true });
    for (const s of setups.all().slice(0, 3)) x.start(s.id);
    assert.deepStrictEqual(await x.later(MIN_MS), ["Multi", "main", "side", "side2"]);
    whole(x);
    assert.ok((await x.air.put({ id: "side" })).ok, "nothing to ask about");
    whole(x);
    x.done();
  });

  await test("auto overlay leaves alone what the operator put on, a break, a popup and a closed mirror; and says why it's waiting", async () => {
    let shut = "side2";
    const x = await switching({ isOpen: (nick) => nick !== shut });
    const { w, setups } = x, side = setups.get("side");
    for (const [i, s] of setups.all().entries()) await load(s, x.open[i]);
    x.scenes.set({ overlay: true });
    for (const s of setups.all().slice(0, 3)) x.start(s.id);
    assert.deepStrictEqual(await x.later(MIN_MS), ["Multi", "main", "side"], "side2 has no mirror to show");
    shut = "side";
    assert.deepStrictEqual(await x.later(MIN_MS + 500), ["Multi", "main", "side2"], "closing one takes it off, opening one puts it on");
    shut = null;
    // On another scene: not until it's back.
    w.scenes.Break = []; w.program = "Break";
    assert.deepStrictEqual(await x.later(20000), ["Break", "main", "side2"]);
    assert.match(x.scenes.snapshot().note, /OBS is on "Break"/);
    w.program = "Multi";
    // The popup is let finish.
    const shot = setups.main.store.statsShot.bind(setups.main.store);
    setups.main.store.statsShot = () => ({ ...shot(), shown: true, since: x.t });
    assert.deepStrictEqual(await x.later(20000), ["Multi", "main", "side2"]);
    delete setups.main.store.statsShot;
    // OBS refuses: what was on stays, it's said, and tried again after a while.
    w.asked = 0;
    w.before = (q) => { if (/^SetSceneItem/.test(q)) { w.asked++; throw new Error("it said no"); } };
    assert.deepStrictEqual(await x.later(5000), ["Multi", "main", "side2"]);
    assert.match(x.scenes.snapshot().note, /isn't on yet: .*it said no/);
    const asked = w.asked;
    assert.deepStrictEqual(await x.later(5000), ["Multi", "main", "side2"]);
    assert.strictEqual(w.asked, asked, "not over and over");
    w.before = null;
    assert.deepStrictEqual(await x.later(16000), ["Multi", "main", "side", "side2"]);
    assert.strictEqual(x.scenes.snapshot().note, null);
    // By hand: that's what stays on, and it's off after a restart too.
    assert.ok((await x.air.put({ id: "side", camera: true })).ok);
    assert.strictEqual(x.scenes.snapshot().overlay, false);
    assert.deepStrictEqual(await x.later(60000), ["Game", "side"]);
    const again = createSceneSwitcher({ setups, onAir: x.air, obs: x.obs, program: () => null, mainPicture: () => null, file: path.join(x.dataDir, "scene-switcher.json"), log: () => {} });
    assert.deepStrictEqual([again.snapshot().overlay, again.snapshot().playerCam], [false, true]);
    // …and with the camera, since that's how it was put on.
    x.scenes.set({ overlay: true });
    assert.deepStrictEqual(await x.later(MIN_MS), ["Multi", "main", "side", "side2"]);
    x.end("main"); x.end("side2");
    await x.later(BREAK_MS + 20000);
    assert.deepStrictEqual([setups.onStream.map((s) => s.id), setups.camera], [["side"], true]);
    x.off = x.s.off = true;
    x.start("main");
    assert.deepStrictEqual((await x.later(20000)).slice(1), ["side"], "nothing is guessed with OBS gone");
    x.done();
  });

  await test("back from a break with several on, Auto has them all shown again, not one of them alone", async () => {
    const x = await switching({ sides: SIDES });
    const { w, setups } = x;
    await load(setups.main, x.open[0]); await load(setups.get("side"), x.open[1]);
    x.scenes.set({ overlay: true });
    x.start("main"); x.start("side");
    assert.deepStrictEqual(await x.later(MIN_MS), ["Multi", "main", "side"]);
    // Out of it by hand, straight to one game: that's what the operator wants to see.
    w.program = "Game";
    assert.deepStrictEqual(await x.later(5000), ["Game", "main", "side"]);
    w.scenes.Bracket = []; w.program = "Bracket";
    assert.deepStrictEqual(await x.later(5000), ["Bracket", "main", "side"]);
    w.program = "Game";
    assert.deepStrictEqual(await x.later(1000), ["Multi", "main", "side"]);
    // Off, nothing is changed for them.
    x.scenes.set({ overlay: false });
    w.program = "Bracket"; await x.later(1000);
    w.program = "Game";
    assert.deepStrictEqual(await x.later(5000), ["Game", "main", "side"]);
    x.done();
  });

  await test("a stats popup that stays until it's taken down holds Auto for a minute, not for good", async () => {
    const x = await switching({ sides: SIDES });
    const { setups } = x, side = setups.get("side");
    await load(setups.main, x.open[0]); await load(side, x.open[1]);
    x.scenes.set({ overlay: true });
    x.start("side");
    assert.deepStrictEqual(await x.later(BREAK_MS + MIN_MS), ["Game", "side"]);
    x.end("side");
    const shot = side.store.statsShot.bind(side.store), since = x.t;
    side.store.statsShot = () => ({ ...shot(), shown: true, since });
    x.start("main");
    assert.deepStrictEqual((await x.later(50000)).slice(1), ["side"]);
    assert.deepStrictEqual((await x.later(15000)).slice(1), ["main"]);
    x.done();
  });

  await test("a cut is asked for once: a transition longer than the looks between is left to end", async () => {
    const x = await switching({ sides: SIDES });
    const { w } = x;
    let t = 0;
    const obsScene = createObsScene({ obs: x.obs, io: { emit() {} }, now: () => t });
    obsScene.start();
    const s = createSceneSwitcher({ setups: x.setups, onAir: x.air, obs: x.obs, now: () => t, log: () => {}, mainPicture: () => "Slippi",
      program: () => obsScene.snapshot().program, changing: obsScene.changing });
    const later = async (ms) => { for (const end = t + ms; t < end;) { t += 500; await s.look(); await s.pick(); } };
    w.program = "Player"; w.moves = true;
    w.socket.emit("CurrentProgramSceneChanged", { sceneName: "Player" });
    await later(3000); // OBS's Move takes a second, and the scene is only told at its end
    assert.deepStrictEqual(cuts(w), ["Game"], "asked again, it starts over and never ends");
    w.land();
    await later(3000);
    assert.deepStrictEqual(cuts(w), ["Game"]);
    // The operator's own, on its way to the break: nothing cuts across it.
    w.dark.add("Slippi");
    w.landing = "Player"; w.socket.emit("SceneTransitionStarted", {});
    await later(3000);
    assert.deepStrictEqual(cuts(w), ["Game"]);
    // An end that never came doesn't stop it for good.
    await later(10000);
    assert.deepStrictEqual(cuts(w), ["Game", "Player"]);
    x.done();
  });

  await test("what OBS refused is put right by itself: a change left half done, and a cut that never came", async () => {
    const x = await switching({ sides: SIDES });
    const { w, setups } = x;
    await load(setups.main, x.open[0]); await load(setups.get("side"), x.open[1]);
    // Its sound won't come on, and by then its picture won't go off again.
    let sets = 0;
    w.before = (q) => { if (/^SetSceneItemEnabled/.test(q) && ++sets > 1) throw Object.assign(new Error("no"), { code: 600 }); };
    assert.strictEqual((await x.air.put({ id: "side", camera: true })).ok, false);
    assert.ok(w.on("GameScene").includes("Slippi side"), "a mix of the two");
    w.before = null;
    await until(() => !x.air.problem(), "OBS put right");
    whole(x);
    // The auto overlay's own cut, with nobody there to press it again.
    x.scenes.set({ overlay: true });
    w.before = (q) => { if (q === "SetCurrentProgramScene") throw Object.assign(new Error("no"), { code: 600 }); };
    x.start("main"); x.start("side");
    assert.deepStrictEqual(await x.later(MIN_MS), ["Player", "main", "side"]);
    assert.match(x.scenes.snapshot().note, /OBS didn't cut/);
    w.before = null;
    assert.deepStrictEqual(await x.later(6000), ["Multi", "main", "side"]);
    assert.strictEqual(x.scenes.snapshot().note, null);
    // A scene picked in OBS by hand isn't a cut that never came.
    w.program = "Player";
    assert.deepStrictEqual(await x.later(20000), ["Player", "main", "side"]);
    // …nor one picked while a cut was still being tried.
    w.program = "Multi"; x.scenes.set({ playerCam: false });
    w.before = (q) => { if (q === "SetCurrentProgramScene") throw Object.assign(new Error("no"), { code: 600 }); };
    setups.get("side").store.clearSet();
    assert.deepStrictEqual(await x.later(2000), ["Multi", "main"]);
    w.before = null; w.program = "Player";
    assert.deepStrictEqual(await x.later(20000), ["Player", "main"]);
    x.done();
  });

  await test("the dock turns the scene switcher's two halves on and off, and says what's in its way", async () => {
    const x = await switching();
    const d = await dock(x, { onAir: x.air, scenes: x.scenes });
    const auto = () => d.key(d.$("#air-row"), "Auto");
    await until(() => auto() && !auto().hidden, "the Auto key");
    d.click(d.$("#air-row"), "Auto");
    await until(() => { d.manage.publish(); return auto().classList.contains("lit"); }, "it's on");
    assert.ok(x.scenes.snapshot().overlay && d.$("#scenes-overlay").checked);
    x.w.scenes.Break = []; x.w.program = "Break";
    await x.later();
    await until(() => { d.manage.publish(); return /Auto: OBS is on "Break"/.test(d.$("#air-note").textContent) && !d.$("#air-note").hidden; }, "what it's waiting for");
    x.w.program = "Game";
    d.click(d.$("#air-row"), "side");
    await until(() => { d.manage.publish(); return !auto().classList.contains("lit"); }, "off, by a press on a Wii");
    d.$("#scenes-cam").checked = false;
    sandbox.fire(d.$("#scenes-cam"), "change");
    await until(() => !x.scenes.snapshot().playerCam, "the camera's switch");
    assert.strictEqual((await d.press("/api/setups/auto", { overlay: "yes" })).status, 409);
    d.close();
    x.done();
  });

  await wait(20);
  cleanUp();
  say(failed ? `\n${failed} failed.` : "\nAll passed.");
  process.exit(failed ? 1 : 0);
})();
