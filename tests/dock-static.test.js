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
 *   - every tab has a panel, and the clipper form covers every setting;
 *   - the pages each series ships with are usable, and name only its blocks.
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

const ROOT = path.resolve(__dirname, "..");
const DOCK = path.join(ROOT, "app", "public", "dock");
const API  = path.join(ROOT, "app", "lib", "server", "api");
const html = fs.readFileSync(path.join(DOCK, "index.html"), "utf8");
const js   = fs.readFileSync(path.join(DOCK, "dock.js"), "utf8");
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

test("every tab has a panel, and the script knows exactly these tabs", () => {
  const tabs = [...html.matchAll(/data-tab="([^"]+)"/g)].map((m) => m[1]);
  const listed = JSON.parse(/const TABS = (\[[^\]]*\])/.exec(js)[1].replace(/'/g, '"'));
  assert.deepStrictEqual(tabs, listed);
  for (const t of tabs) assert.ok(declared.has(`panel-${t}`), `tab ${t} has no #panel-${t}`);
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
  const fonts = [...css.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]);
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

test("every folded key presses a key that exists, and every foldable card has a header to fold to", () => {
  const proxies = [...html.matchAll(/data-proxy="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(proxies.length >= 8, `only ${proxies.length} proxies`);
  const missing = proxies.filter((id) => !declared.has(id));
  assert.deepStrictEqual(missing, [], `proxies for keys that aren't in the page: ${missing.join(", ")}`);
  const keys = [...html.matchAll(/data-fold="([^"]+)"/g)].map((m) => m[1]);
  assert.strictEqual(new Set(keys).size, keys.length, "fold keys are unique — two cards would share a state");
  for (const m of html.matchAll(/data-fold="([^"]+)">\s*<div class="card-head">\s*<span class="label">/g)) keys.splice(keys.indexOf(m[1]), 1);
  assert.deepStrictEqual(keys, [], `cards whose header doesn't open on a label: ${keys.join(", ")}`);
  // CSS the sandbox can't check: folded, the strip swaps Doubles for its keys.
  assert.match(css, /\.strip\.folded \.mode-key \{ display: none; \}/);
  assert.match(css, /\.strip:not\(\.folded\) \.strip-fold-keys \{ display: none; \}/);
  assert.match(css, /\.card\.folded > :not\(\.card-head\) \{ display: none; \}/);
});

test("the pages each series ships with are usable, and name only blocks and keys that series has", () => {
  assert.deepStrictEqual(Blocks.SERIES, SERIES);
  for (const series of SERIES) {
    const has = (list) => new Set(list.filter((x) => !x.series || x.series === series).map((x) => x.id));
    const layout = Blocks.shipped(series);
    assert.strictEqual(Blocks.layoutError(layout), null, series);
    const onPages = layout.pages.flatMap((p) => p.blocks.map((b) => b.id));
    assert.deepStrictEqual(onPages.filter((id) => !has(Blocks.BLOCKS).has(id)), [], `${series}: blocks it doesn't have`);
    assert.deepStrictEqual(layout.keys.filter((id) => !has(Blocks.KEYS).has(id)), [], `${series}: keys it doesn't have`);
  }
});

test("no innerHTML anywhere in the script", () => {
  // Tags and names come from start.gg and from whoever typed them.
  assert.ok(!/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML\s*\(/.test(js));
});

console.log(failed === 0 ? "dock-static: all passed" : `dock-static: ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
