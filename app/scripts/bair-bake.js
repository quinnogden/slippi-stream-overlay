#!/usr/bin/env node
/**
 * bair-bake.js — render the Bair Necessities pages' static art to images.
 *
 *   node scripts/bair-bake.js              everything
 *   node scripts/bair-bake.js textures     the stickers, the glass's dust and the grain tiles
 *   node scripts/bair-bake.js plates       the plates (they use the textures: bake those first)
 *   node scripts/bair-bake.js plates kodiak bracket   only the plates whose file names have one of these in them
 *
 * The sources are overlays/bair/bake/*.html, drawn from overlays/bair/geometry.js
 * and parts.js. Each is opened in headless Edge (or Chrome) from a small server
 * of its own, so the pages use the same urls as in OBS (/o/…, /assets/…). A
 * plate is a screenshot with a transparent background; the textures come back
 * from a canvas as data urls in the page's text. Everything it writes is
 * committed (docs/BAIR.md, decision 23), so this only runs when the art changes.
 *
 * BAIR_BROWSER=<path> picks the browser.
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { spawnSync } = require("child_process");

const REPO = path.resolve(__dirname, "../..");
const OVERLAYS = path.join(REPO, "overlays");
const BAIR = path.join(OVERLAYS, "bair");
const { gameplay, gameplayDoubles, bracket } = require(path.join(BAIR, "geometry.js"));
const { knobGeom } = require(path.join(BAIR, "parts.js"));

const card = gameplay.card;
const dcard = gameplayDoubles.card;
const PLATES = [
  { page: "gameplay-singles.html", out: "plates/gameplay-singles.png", w: 1920, h: 1080 },
  { page: "gameplay-doubles.html", out: "plates/gameplay-doubles.png", w: 1920, h: 1080 },
  { page: "player-tv.html", out: "plates/player-tv.png", w: 1920, h: 1080 },
  { page: "bracket.html", out: "plates/bracket.png", w: 1920, h: 1080 },
  { page: "casters-tv.html", out: "plates/casters-tv.png", w: 1920, h: 1080 },
  { page: "replay-tv.html", out: "plates/replay-tv.png", w: 1920, h: 1080 },
  // The Den checks its screens against geometry.js first: a mismatch stops the bake (check).
  { page: "den.html", out: "plates/den.png", w: 1920, h: 1080, check: true },
  { page: "part.html?part=kodiak-glass", out: "plates/kodiak-glass.png", w: bracket.glass.w, h: bracket.glass.h },
  { page: "part.html?part=card-glass-dark", out: "plates/card-glass-dark.png", w: card.w - card.lip * 2, h: card.h - card.lip * 2 },
  { page: "part.html?part=card-glass-bright", out: "plates/card-glass-bright.png", w: card.w - card.lip * 2, h: card.h - card.lip * 2 },
  { page: "part.html?part=card-glass-dark-doubles", out: "plates/card-glass-dark-doubles.png", w: dcard.w - dcard.lip * 2, h: dcard.h - dcard.lip * 2 },
  { page: "part.html?part=card-glass-bright-doubles", out: "plates/card-glass-bright-doubles.png", w: dcard.w - dcard.lip * 2, h: dcard.h - dcard.lip * 2 },
  { page: "part.html?part=knob-top", out: "plates/knob-top.png", w: knobGeom(gameplay.knobs[0].size).D, h: knobGeom(gameplay.knobs[0].size).D },
  { page: "part.html?part=badge-grain", out: "plates/badge-grain.png", w: 256, h: 64 },
];

const BROWSERS = [
  process.env.BAIR_BROWSER,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/usr/bin/microsoft-edge", "/usr/bin/google-chrome", "/usr/bin/chromium",
].filter(Boolean);

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".ttf": "font/ttf", ".woff2": "font/woff2",
};

/** /o/… and /assets/… as the app serves them, plus the icon list textures.html asks for. */
function serve() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split("?")[0]);
    if (url === "/bake/icons.json") {
      const icons = fs.readdirSync(path.join(OVERLAYS, "assets", "icons")).filter((f) => f.endsWith(".png"));
      res.writeHead(200, { "Content-Type": MIME[".json"] });
      return res.end(JSON.stringify(icons));
    }
    const root = url.startsWith("/assets/") ? path.join(OVERLAYS, "assets") : url.startsWith("/o/") ? OVERLAYS : null;
    const rel = url.startsWith("/assets/") ? url.slice("/assets/".length) : url.slice("/o/".length);
    const file = root && path.resolve(root, rel);
    if (!file || !file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(server)));
}

function browser() {
  const found = BROWSERS.find((b) => fs.existsSync(b));
  if (!found) throw new Error("no Edge or Chrome found; set BAIR_BROWSER to one");
  return found;
}

/** Run the browser headless on a url with extra flags; its own throwaway profile, never the user's. */
function headless(exe, url, flags) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "bair-bake-"));
  try {
    // spawnSync blocks the event loop, and the server answering the browser
    // lives on it, so the browser runs from a child Node that waits on it.
    const args = ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
      "--force-device-scale-factor=1", `--user-data-dir=${profile}`, ...flags, url];
    return spawnSync(exe, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, timeout: 120000 });
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

async function main() {
  const what = process.argv[2] || "all";
  if (!["all", "textures", "plates"].includes(what)) {
    console.error("usage: node scripts/bair-bake.js [all|textures|plates]");
    process.exit(2);
  }
  const exe = browser();
  // The server runs in a child process so the browser (spawnSync) can reach it.
  const { fork } = require("child_process");
  const child = fork(__filename, ["--serve"], { stdio: ["ignore", "pipe", "inherit", "ipc"] });
  const port = await new Promise((ok) => child.on("message", (m) => ok(m.port)));
  const base = `http://127.0.0.1:${port}/o/bair/bake/`;
  let failed = false;
  try {
    if (what !== "plates") failed = bakeTextures(exe, base) || failed;
    if (what !== "textures") failed = bakePlates(exe, base, process.argv.slice(3)) || failed;
  } finally {
    child.kill();
  }
  process.exit(failed ? 1 : 0);
}

function bakeTextures(exe, base) {
  const r = headless(exe, base + "textures.html", ["--virtual-time-budget=60000", "--dump-dom"]);
  const m = /<pre id="out">([\s\S]*?)<\/pre>/.exec(r.stdout || "");
  const text = m ? m[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&") : "";
  let files;
  try { files = JSON.parse(text); } catch { files = null; }
  if (!files || files.error) {
    console.error("textures: the page didn't finish", files?.error ?? (r.stderr || "").slice(-2000));
    return true;
  }
  for (const [rel, url] of Object.entries(files)) {
    const file = path.join(BAIR, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(url.replace(/^data:image\/png;base64,/, ""), "base64"));
  }
  console.log(`textures: ${Object.keys(files).length} images`);
  return false;
}

function bakePlates(exe, base, only = []) {
  let failed = false;
  for (const p of PLATES.filter((x) => !only.length || only.some((o) => x.out.includes(o)))) {
    const file = path.join(BAIR, p.out);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (p.check) {
      const d = headless(exe, base + p.page, ["--virtual-time-budget=10000", `--window-size=${p.w},${p.h}`, "--dump-dom"]);
      const err = /data-bake-error="([^"]*)"/.exec(d.stdout || "");
      if (err || d.status !== 0) {
        console.error(`${p.out}: ${err ? err[1].replace(/&quot;/g, '"') : "the page didn't load"}`);
        failed = true;
        continue;
      }
    }
    const r = headless(exe, base + p.page, [
      "--virtual-time-budget=10000", "--default-background-color=00000000",
      `--window-size=${p.w},${p.h}`, `--screenshot=${file}`,
    ]);
    if (r.status !== 0 || !fs.existsSync(file)) {
      console.error(`${p.out}: no screenshot`, (r.stderr || "").slice(-1500));
      failed = true;
    } else {
      console.log(`${p.out}: ${p.w}×${p.h}`);
    }
  }
  return failed;
}

if (process.argv[2] === "--serve") {
  serve().then((server) => process.send({ port: server.address().port }));
} else {
  main().catch((err) => { console.error(err); process.exit(1); });
}
