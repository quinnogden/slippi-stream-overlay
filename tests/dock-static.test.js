/**
 * dock-static.test.js
 *
 * The dock's wiring, checked without running it — each a way the dock fails
 * silently, at the desk, mid-event:
 *
 *   - every element the script looks up by id exists in the page (a missing
 *     one throws inside a render, and the dock keeps showing stale values);
 *   - every /api route it calls exists, with the method it uses (a 404 comes
 *     back as a toast at best, and as nothing at all from a fire-and-forget);
 *   - it loads nothing from off the app, and every file it loads is there
 *     (the fonts are self-hosted so venue wifi can't restyle the console);
 *   - every block in the catalogue is in the page once, under its own name,
 *     and nothing in the page is missing from the catalogue (it could never be
 *     put up); the clipper form covers every setting;
 *   - the pages each series ships with, and the ready-made ones, are usable and
 *     name only its blocks;
 *   - every icon a key names is drawn (one that isn't is a blank key);
 *   - the next-step line says the right thing for each state of a set;
 *   - every key that opens a block names a real one (it would do nothing).
 *
 * Usage: node tests/dock-static.test.js
 */

const assert = require("assert");
const fs     = require("fs");
const path   = require("path");

const { resolveOverlayPath } = require("../app/lib/server/overlays");
const { FIELDS: CLIPPER_FIELDS } = require("../app/lib/clipper-settings");
const Blocks = require("../app/public/dock/blocks");
const { SERIES } = require("../app/lib/series");
const { CHANNELS } = require("../app/lib/bair/scenes");

const ROOT = path.resolve(__dirname, "..");
const DOCK = path.join(ROOT, "app", "public", "dock");
const API  = path.join(ROOT, "app", "lib", "server", "api");
const html = fs.readFileSync(path.join(DOCK, "index.html"), "utf8");
const js   = ["dock.js", "pages.js"].map((f) => fs.readFileSync(path.join(DOCK, f), "utf8")).join("\n");
const css  = fs.readFileSync(path.join(DOCK, "dock.css"), "utf8");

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

console.log("dock-static");

const declared = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));

test("every id the script looks up exists in the page", () => {
  const looked = new Set([
    ...[...js.matchAll(/\$\("([^"]+)"\)/g)].map((m) => m[1]),
    ...[...js.matchAll(/getElementById\("([^"]+)"\)/g)].map((m) => m[1]),
  ]);
  assert.ok(looked.size > 30, `only ${looked.size} lookups found — did the pattern stop matching?`);
  const missing = [...looked].filter((id) => !declared.has(id));
  assert.deepStrictEqual(missing, [], `read but never declared: ${missing.join(", ")}`);
});

test("every block and scoreboard key in the catalogue is in the page once, and the page has no others", () => {
  const inPage = (attr) => [...html.matchAll(new RegExp(`\\b${attr}="([^"]+)"`, "g"))].map((m) => m[1]).sort();
  const ids = (list) => list.map((x) => x.id).sort();
  assert.deepStrictEqual(inPage("data-block"), ids(Blocks.BLOCKS));
  assert.deepStrictEqual(inPage("data-score-key"), ids(Blocks.KEYS));
});

test("a block's header is its name in All blocks, and is what it folds by", () => {
  const text = (s) => s.replace(/&amp;/g, "&").replace(/<[^>]+>/g, "").trim();
  const heads = new Map([...html.matchAll(/data-block="([^"]+)"[^>]*>\s*<div class="card-head">\s*<span class="label">([\s\S]*?)<\/span>/g)]
    .map((m) => [m[1], text(m[2])]));
  const wrong = Blocks.BLOCKS.filter((b) => heads.get(b.id) !== b.name)
    .map((b) => `${b.id}: "${heads.get(b.id)}", not "${b.name}"`);
  assert.deepStrictEqual(wrong, []);
});

test("every /api route the dock calls exists, with the method it uses", () => {
  const routes = new Set();
  for (const f of fs.readdirSync(API)) {
    const src = fs.readFileSync(path.join(API, f), "utf8");
    for (const m of src.matchAll(/app\.(get|post)\("(\/api\/[^"]+)"/g)) routes.add(`${m[1].toUpperCase()} ${m[2]}`);
  }
  // api(path) is a GET, api(path, body) a POST; act() always posts.
  const calls = new Set();
  for (const m of js.matchAll(/\b(api|act)\(\s*"(\/api\/[^"?]+)(?:\?[^"]*)?"([^;]*)/g)) {
    const post = m[1] === "act" || /^\s*(\+[^,]*\))?\s*,/.test(m[3]) || /^\s*,/.test(m[3]);
    calls.add(`${post ? "POST" : "GET"} ${m[2]}`);
  }
  assert.ok(calls.size >= 15, `only ${calls.size} calls found — did the pattern stop matching?`);
  const missing = [...calls].filter((c) => !routes.has(c));
  assert.deepStrictEqual(missing, [], `the dock calls routes the app doesn't have: ${missing.join(", ")}`);
});

test("the page loads nothing from off the app, and every file it loads is there", () => {
  const urls = [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(urls.length >= 5);
  for (const u of urls) {
    assert.ok(u.startsWith("/") && !u.startsWith("//"), `${u} isn't served by the app`);
    if (u.startsWith("/socket.io/")) continue;
    const file = u.startsWith("/dock/")
      ? path.join(DOCK, u.slice("/dock/".length))
      : resolveOverlayPath(u, { overlaysDir: path.join(ROOT, "overlays") });
    assert.ok(file && fs.existsSync(file), `${u} doesn't resolve to a file`);
  }
  const fonts = [...css.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]).filter((u) => !u.startsWith("data:")); // the icons are drawn inline
  assert.strictEqual(fonts.length, 3, "three font faces: Sign, Text, Mono");
  for (const f of fonts) {
    assert.ok(f.startsWith("./fonts/"), `${f} isn't self-hosted`);
    assert.ok(fs.existsSync(path.join(DOCK, f)), `${f} is missing`);
  }
  assert.ok(!/@import/.test(css), "no @import — the dock's stylesheet pulls nothing in");
});

test("the clipper form covers every setting but the switches drawn by hand", () => {
  const block = /const CLIP_FIELDS = \[([\s\S]*?)\n  \];/.exec(js)[1];
  const keys = [...block.matchAll(/\{ key: "([^"]+)"/g)].map((m) => m[1]).sort();
  // Applied at once, so not in the form: the clipper's switch and the OBS card's own.
  const byHand = { enabled: "clip-enabled", obsMonitor: "obs-monitor", obsExpectRecording: "obs-expect-rec", obsGameAudio: "obs-game-audio" };
  const settings = Object.keys(CLIPPER_FIELDS).filter((k) => !(k in byHand)).sort();
  assert.deepStrictEqual(keys, settings);
  for (const id of [...Object.values(byHand), "clip-fields", "obs-fields"]) assert.ok(declared.has(id), `#${id} is missing`);
  const dup = keys.filter((k) => declared.has(`clip-${k}`));
  assert.deepStrictEqual(dup, [], `generated AND hand-written: ${dup.join(", ")}`);
});

test("every key that stands in for another names one that exists", () => {
  const proxies = [...html.matchAll(/data-proxy="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(proxies.length >= 4, `only ${proxies.length} proxies`);
  // The channel keys are drawn from the app's list of channels, as bair-key-<channel>.
  const channels = CHANNELS.map((c) => `bair-key-${c.id}`);
  const missing = proxies.filter((id) => !declared.has(id) && !channels.includes(id));
  assert.deepStrictEqual(missing, [], `proxies for keys that aren't in the page: ${missing.join(", ")}`);
  // CSS the sandbox can't check: what a folded block and one on Main keys leave out.
  assert.match(css, /\.card\.folded > :not\(\.card-head\) \{ display: none; \}/);
  assert.match(css, /\.card\.short \[data-more\] \{ display: none; \}/);
});

test("every key and fix that opens a block names a real one", () => {
  const health = fs.readFileSync(path.join(ROOT, "app", "lib", "obs-health.js"), "utf8");
  const named = [html.matchAll(/data-open="([^"]+)"/g), js.matchAll(/openBlock\("([^"]+)"\)/g), js.matchAll(/openKey\("[^"]+", "([^"]+)"\)/g), health.matchAll(/toBlock\("([^"]+)"/g)]
    .map((found) => [...found].map((m) => m[1]));
  assert.ok(named.every((ids) => ids.length), "a pattern stopped matching");
  const real = Blocks.BLOCKS.map((b) => b.id);
  assert.deepStrictEqual(named.flat().filter((id) => !real.includes(id)), []);
});

test("the pages each series ships with are usable, and name only blocks and keys that series has", () => {
  assert.deepStrictEqual(Blocks.SERIES, SERIES);
  for (const series of SERIES) {
    const has = (list) => new Set(list.filter((x) => !x.series || x.series === series).map((x) => x.id));
    const layout = Blocks.shipped(series);
    assert.strictEqual(Blocks.layoutError(layout), null, series);
    const helpers = Blocks.HELPERS.map((p, i) => ({ id: `p${i}`, name: p.name, follow: null, blocks: p.blocks }));
    assert.strictEqual(Blocks.layoutError({ keys: [], pages: helpers }), null, "ready-made pages");
    const onPages = [...layout.pages, ...helpers].flatMap((p) => p.blocks.map((b) => b.id));
    assert.deepStrictEqual(onPages.filter((id) => !has(Blocks.BLOCKS).has(id)), [], `${series}: blocks it doesn't have`);
    assert.deepStrictEqual(layout.keys.filter((id) => !has(Blocks.KEYS).has(id)), [], `${series}: keys it doesn't have`);
  }
});

test("every icon a key names is drawn", () => {
  const named = [...(html + js).matchAll(/\bico-([a-z]+)/g), ...js.matchAll(/iconKey\("([a-z]+)"/g)].map((m) => m[1]);
  assert.ok(named.length > 40, `only ${named.length} icons found — did the pattern stop matching?`);
  const drawn = [...css.matchAll(/^\.ico-([a-z]+) \{ --glyph: var\(--i-\1\); \}/gm)].map((m) => m[1]).filter((n) => css.includes(`  --i-${n}: url(`));
  assert.deepStrictEqual([...new Set(named)].filter((n) => !drawn.includes(n)), []);
});

test("the next step, for each state of a set", () => {
  const set = { event: true, named: true, fromStartgg: true, canReport: true };
  const says = (s) => { const { text, press, open } = Blocks.nextStep(s); return [text, press || open].filter(Boolean).join(" > "); };
  const table = [
    [{}, "Load tonight's event to see its sets. > event"],
    [{ event: true }, "Pick the next set from Up next. > upnext"],
    [{ ...set, canStart: true }, "Press Start when the players sit down. > start"],
    [{ ...set, canStart: true, auto: true }, "Waiting for the next game. − and + fix a wrong score."],
    [{ ...set, live: true }, "Game on. The score changes by itself when it ends."],
    // A point on the wrong player is worse than a set not marked started.
    [{ ...set, live: true, guessed: true, canStart: true }, "Game on, but the ports are a guess. Wrong? Press Swap ports."],
    [{ ...set, won: true }, "The set is over. Send it to start.gg. > report"],
    [{ ...set, won: true, live: true }, "The set is over. Send it to start.gg. > report"], // a friendly before the next set
    [{ ...set, won: true, counting: true }, "Reporting by itself. Cancel is at the top."],
    [{ ...set, won: true, canReport: false }, "The set is over, but it can't be reported yet."],
    [{ ...set, won: true, reported: true }, "Reported. Pick the next set from Up next. > upnext"],
    [{ ...set, unruled: true }, "Press Report once the set is over. > report"],
    [{ event: true, hands: { state: "unsure" } }, "Which set is this? Tap it at the top."],
    [{ event: true, hands: { state: "down", down: "Standing down" } }, "Standing down."],
    [{ ...set, live: true, hands: { state: "asking" } }, "Is it still this set? Answer at the top."],
    [{ ...set, won: true, reported: true, hands: { state: "done" } }, "Over. The scoreboard clears by itself after the stats, or when a game starts."],
    [{ ...set, won: true, hands: { state: "named", retrying: { error: "out" } } }, "It couldn't be reported. Trying again every minute."],
    [{ named: true, won: true }, "The set is over. Nothing to report: it was typed in. > upnext"],
    [{ crew: { winner: null, empty: ["SALTY"] } }, "Send in a player for SALTY. > crew"],
    [{ crew: { winner: "SALTY", empty: ["Acres"] } }, "SALTY wins the crew battle. > crew"],
  ];
  assert.deepStrictEqual(table.map(([s]) => says(s)), table.map(([, want]) => want));
});

test("no innerHTML anywhere in the script", () => {
  // Tags and names come from start.gg and from whoever typed them.
  assert.ok(!/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML\s*\(/.test(js));
});

// Squeezed for a phone (lib/server/squeeze.js): a byte wrong is a dock that doesn't open there, and works here.
async function squeezed() {
  const express = require("../app/node_modules/express");
  const { squeeze } = require("../app/lib/server/squeeze");
  const name = "a phone gets every file whole, squeezed; this PC gets them as they are";
  const serve = (here) => new Promise((ok) => {
    const app = express();
    app.use(squeeze({ here: () => here }));
    app.get("/api/x", (req, res) => (req.query.no ? res.status(409).json({ ok: false }) : res.json({ ok: true })));
    app.use(express.static(ROOT));
    const s = app.listen(0, "127.0.0.1", () => ok(s));
  });
  const servers = [await serve(false), await serve(true)];
  try {
    const [phone, pc] = servers.map((s) => async (url) => {
      const r = await fetch(`http://127.0.0.1:${s.address().port}${url}`);
      return { status: r.status, how: r.headers.get("content-encoding"), etag: r.headers.get("etag"), body: Buffer.from(await r.arrayBuffer()) };
    });
    const icon = fs.readdirSync(path.join(ROOT, "overlays/assets/icons")).find((f) => f.endsWith(".png"));
    for (const [url, how] of [["/app/public/dock/dock.js", "gzip"], ["/app/public/dock/index.html", "gzip"], [`/overlays/assets/icons/${icon}`, null]]) {
      const [a, b] = [await phone(url), await pc(url)];
      const file = fs.readFileSync(path.join(ROOT, url));
      assert.ok(a.body.equals(file) && b.body.equals(file), url);
      assert.deepStrictEqual([a.how, b.how], [how, null], url);
    }
    // As a browser asks again: fetch() would add no-cache to it.
    const { etag } = await phone("/app/public/dock/dock.js");
    const again = await new Promise((ok, no) => require("http").get({ port: servers[0].address().port, host: "127.0.0.1", path: "/app/public/dock/dock.js",
      headers: { "If-None-Match": etag, "Accept-Encoding": "gzip" } }, (r) => { r.resume(); ok(r.statusCode); }).on("error", no));
    assert.strictEqual(again, 304, "nothing is sent twice");
    assert.deepStrictEqual([await phone("/api/x"), await phone("/api/x?no=1")].map((r) => [r.status, JSON.parse(r.body).ok]), [[200, true], [409, false]]);
    console.log(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err.message}`);
  } finally {
    for (const s of servers) s.close();
  }
}

squeezed().then(() => {
  console.log(failed === 0 ? "dock-static: all passed" : `dock-static: ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
});
