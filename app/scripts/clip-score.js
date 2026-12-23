/**
 * clip-score.js — rank a folder of replays by the combo score, the one the
 * live clipper uses, to check its weights against your own taste.
 *
 *   node app/scripts/clip-score.js <folder>                  every singles game in it, searched recursively
 *     --limit N          the newest N games only
 *     --since 2026-10-01 games played on or after this date
 *     --top N            how many to list (default 30)
 *     --bar 10.5         the bar to judge at (default the default grade's, Solid 10.5)
 *     --all              score every punish, not only the ones that killed
 *     --csv out.csv      write every scored punish, with an empty "label" column
 *     --labels in.csv    that file with labels typed in (g/good or b/bad): reports
 *                        how many of each pass at every grade, scored afresh
 *
 * Read-only: it opens replays and writes only the --csv file. The score is
 * lib/combo-score.js, the function the live detector calls, so what this
 * ranks is what would be clipped. "clipped" is the live clipper as the Clips
 * tab has it saved (clipper-settings.json): its grade, or the old limits when
 * that toggle is on. "oldLimits" is the old limits at their saved values either way.
 *
 * Only two-human games of a minute or longer are read (CPU and handwarmer games
 * would skew the kill percents). About half a second a game.
 */

"use strict";

const fs = require("fs");
const path = require("path");

const { slippi } = require("../lib/slippi");
const { scoreInGame, limitsInGame, GRADES, DEFAULT_BAR, KILL_PERCENT } = require("../lib/combo-score");
const { barOf } = require("../lib/combo-detector");
const { ClipperSettings } = require("../lib/clipper-settings");
const { LEDGE_X, moveName } = require("../lib/set-stats/fun-stats");
const { CHAR_MAP } = require("../lib/char_map");

const FPS = 60;
const MIN_GAME_FRAMES = 60 * FPS;

// ── arguments ───────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const opts = { folder: null, limit: 0, since: null, top: 30, bar: DEFAULT_BAR, all: false, csv: null, labels: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) die(`${a} needs a value`);
      return argv[++i];
    };
    if (a === "--limit") opts.limit = Number(next());
    else if (a === "--since") opts.since = new Date(next());
    else if (a === "--top") opts.top = Number(next());
    else if (a === "--bar") opts.bar = Number(next());
    else if (a === "--all") opts.all = true;
    else if (a === "--csv") opts.csv = next();
    else if (a === "--labels") opts.labels = next();
    else if (a.startsWith("--")) die(`unknown option ${a}`);
    else opts.folder = a;
  }
  if (!opts.folder) die("usage: node app/scripts/clip-score.js <folder> [--limit N] [--since date] [--top N] [--bar N] [--all] [--csv out.csv] [--labels in.csv]");
  if (!fs.existsSync(opts.folder)) die(`no such folder: ${opts.folder}`);
  if (opts.since && Number.isNaN(opts.since.getTime())) die("--since needs a date like 2026-10-01");
  for (const k of ["limit", "top", "bar"]) if (!Number.isFinite(opts[k]) || opts[k] < 0) die(`--${k} needs a number`);
  return opts;
}

function die(msg) {
  console.error(msg);
  process.exit(1);
}

// ── replays ─────────────────────────────────────────────────────────────────

function findReplays(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) findReplays(p, out);
    else if (e.name.toLowerCase().endsWith(".slp")) out.push({ file: p, mtime: fs.statSync(p).mtimeMs });
  }
  return out;
}

const charName = (id) => CHAR_MAP[id]?.display ?? `#${id}`;
const clock = (frame) => {
  const s = Math.max(0, Math.floor(frame / FPS));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const idOf = (file, c) => `${path.basename(file)}#${c.startFrame}#${c.playerIndex}`;

/** Score every finished punish in one game, or null when the game isn't one to read. */
function readGame(file, opts, clip) {
  const { SlippiGame } = slippi();
  const game = new SlippiGame(file);
  const settings = game.getSettings();
  if (!settings || settings.players.length !== 2 || settings.players.some((p) => p.type !== 0)) return null;
  if (opts.since) {
    const at = game.getMetadata()?.startAt;
    if (!at || new Date(at) < opts.since) return null;
  }
  if ((game.getLatestFrame()?.frame ?? 0) < MIN_GAME_FRAMES) return null;

  const conversions = game.getStats()?.conversions ?? [];
  const charOf = (idx) => settings.players.find((p) => p.playerIndex === idx)?.characterId;
  const rows = [];
  for (const c of conversions) {
    if (c.endFrame == null || c.lastHitBy == null) continue;
    if (!opts.all && c.didKill !== true) continue;
    const s = scoreInGame(game, c, LEDGE_X);
    const oldLimits = limitsInGame(game, c, clip.settings, LEDGE_X).ok;
    const attacker = charOf(c.lastHitBy);
    const codename = CHAR_MAP[attacker]?.codename;
    rows.push({
      id: idOf(file, c),
      file,
      // The combo the score judged, not slippi-js's whole punish.
      start: s.comboStart ?? c.startFrame,
      end: c.endFrame,
      attacker,
      victim: charOf(c.playerIndex),
      didKill: c.didKill === true,
      moves: (c.moves ?? []).filter((m) => s.comboStart == null || m.frame >= s.comboStart)
        .map((m) => moveName(m.moveId, codename) ?? `#${m.moveId}`),
      damage: s.comboStart == null ? Math.round((c.currentPercent ?? 0) - (c.startPercent ?? 0)) : s.comboDamage,
      ...s,
      oldLimits,
      clipped: clip.settings.clipRule === "limits" ? oldLimits : s.score >= clip.bar,
    });
  }
  return rows;
}

// ── labels ──────────────────────────────────────────────────────────────────

const CSV_COLUMNS = ["id", "label", "score", "grade", "H", "D", "K", "E", "hits", "why", "clipped", "start", "kill", "attacker", "victim", "killPercent", "damage", "moves", "file"];

function csvField(v) {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function writeCsv(file, rows, labels = new Map()) {
  const lines = [CSV_COLUMNS.join(",")];
  for (const r of rows) {
    lines.push([
      r.id, labels.get(r.id) === "good" ? "g" : labels.get(r.id) === "bad" ? "b" : "", r.score, r.grade ?? "", r.H, r.D, r.K, r.E, r.hits, r.why ?? "", r.clipped ? "yes" : "", clock(r.start), clock(r.end),
      charName(r.attacker), charName(r.victim), r.killPercent ?? "", r.damage, r.moves.join(" / "), r.file,
    ].map(csvField).join(","));
  }
  // A label for a punish outside this scan (an earlier run over other games)
  // is kept as a bare line, so rewriting the file never loses a rating.
  const inScan = new Set(rows.map((r) => r.id));
  for (const [id, label] of labels) {
    if (!inScan.has(id)) lines.push([id, label === "good" ? "g" : "b"].map(csvField).join(","));
  }
  // Atomic: the rater rewrites this after every rating.
  fs.writeFileSync(`${file}.tmp`, lines.join("\r\n") + "\r\n", "utf8");
  fs.renameSync(`${file}.tmp`, file);
}

/** Parse our own CSV back (quoted fields, doubled quotes); Excel keeps the shape. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((f) => f.trim()));
}

/** id → "good" | "bad", from a CSV this script wrote with labels typed in. */
function readLabels(file) {
  const [head, ...body] = parseCsv(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
  const idCol = head.indexOf("id");
  const labelCol = head.indexOf("label");
  if (idCol < 0 || labelCol < 0) die(`${file} has no "id" and "label" columns`);
  const labels = new Map();
  for (const r of body) {
    const l = (r[labelCol] ?? "").trim().toLowerCase();
    if (["g", "good", "y", "yes", "1", "+"].includes(l)) labels.set(r[idCol], "good");
    else if (["b", "bad", "n", "no", "0", "-"].includes(l)) labels.set(r[idCol], "bad");
  }
  return labels;
}

// ── report ──────────────────────────────────────────────────────────────────

function line(r) {
  const grade = (r.grade ?? "-").padEnd(6);
  const who = `${charName(r.attacker)} > ${charName(r.victim)}`;
  const at = r.killPercent != null ? ` at ${r.killPercent}%` : ` ${r.damage}%`;
  const terms = `[H ${r.H} D ${r.D} K ${r.K} E ${r.E}]`;
  return `${r.score.toFixed(2).padStart(6)} ${grade} ${r.clipped ? "clip" : "    "}  ${clock(r.start)}-${clock(r.end)}  ${who}${at}  ${terms}  ${r.moves.join(", ")}  · ${path.basename(r.file)}`;
}

function medianKillPercents(rows) {
  const by = new Map();
  for (const r of rows) {
    if (!r.didKill || r.killPercent == null) continue;
    if (!by.has(r.victim)) by.set(r.victim, []);
    by.get(r.victim).push(r.killPercent);
  }
  const out = {};
  for (const [victim, list] of by) {
    if (list.length < 15) continue;
    list.sort((a, b) => a - b);
    out[victim] = list[Math.floor(list.length / 2)];
  }
  return out;
}

/** Score every punish in the folder's newest games (opts: folder, limit, since, all). */
function scanFolder(opts) {
  const settings = new ClipperSettings(null).get();
  const bar = barOf(settings.clipGrade);

  const files = findReplays(opts.folder).sort((a, b) => b.mtime - a.mtime);
  const rows = [];
  let games = 0;
  let skipped = 0;
  const t0 = Date.now();
  for (const { file } of files) {
    if (opts.limit && games >= opts.limit) break;
    let got = null;
    try {
      got = readGame(file, opts, { settings, bar });
    } catch (e) {
      got = null;
    }
    if (!got) { skipped++; continue; }
    games++;
    rows.push(...got);
    if (games % 25 === 0) process.stderr.write(`\r  ${games} games read…`);
  }
  process.stderr.write("\r" + " ".repeat(30) + "\r");
  if (!games) die("no two-human games of a minute or longer found");
  return { rows, games, skipped, settings, seconds: Math.round((Date.now() - t0) / 1000) };
}

/** How many good and bad clips each grade lets through. */
function labelReport(rows, labels, settings) {
  const judged = rows.filter((r) => labels.has(r.id));
  const good = judged.filter((r) => labels.get(r.id) === "good");
  const bad = judged.filter((r) => labels.get(r.id) === "bad");
  const count = (name, pass) => ({ name, good: good.filter(pass).length, bad: bad.filter(pass).length });
  return {
    good: good.length,
    bad: bad.length,
    rules: [
      ...GRADES.map((g) => count(`${g.name} ${g.bar}+`, (r) => r.score >= g.bar)),
      ...(settings ? [count(`Old limits (${settings.minMoves} hits, ${settings.minDamage}%)`, (r) => r.oldLimits)] : []),
    ],
  };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { rows, games, skipped, settings, seconds } = scanFolder(opts);

  const perGame = (n) => (n / games).toFixed(2);
  const what = opts.all ? "punishes" : "kills";
  console.log(`\n${games} games (${skipped} files skipped), ${rows.length} ${what}, ${seconds} s`);
  console.log(`What gets clipped: ${settings.clipRule === "limits" ? "old limits" : `grade (${settings.clipGrade})`}: ${perGame(rows.filter((r) => r.clipped).length)} clips a game\n`);

  console.log("Clips a game by grade:");
  for (const g of GRADES) {
    const pass = rows.filter((r) => r.score >= g.bar);
    console.log(`  ${g.name.padEnd(7)} ${String(g.bar).padStart(3)}+  ${perGame(pass.length)}`);
  }

  const ranked = [...rows].sort((a, b) => b.score - a.score);
  console.log(`\nTop ${Math.min(opts.top, ranked.length)}:`);
  for (const r of ranked.slice(0, opts.top)) console.log("  " + line(r));

  const above = ranked.filter((r) => r.score >= opts.bar).slice(-10);
  const below = ranked.filter((r) => r.score < opts.bar).slice(0, 10);
  console.log(`\nJust over the bar (${opts.bar}): the weakest that would be clipped`);
  for (const r of above) console.log("  " + line(r));
  console.log(`\nJust under it: the best that wouldn't`);
  for (const r of below) console.log("  " + line(r));

  const medians = medianKillPercents(rows);
  const fresh = Object.entries(medians).map(([id, pct]) => `${id}: ${pct}`).join(", ");
  const changed = Object.entries(medians).filter(([id, pct]) => KILL_PERCENT[id] !== pct);
  console.log(`\nMedian kill percent by victim (15+ deaths): ${Object.entries(medians).map(([id, pct]) => `${charName(Number(id))} ${pct}`).join(", ") || "too few kills"}`);
  if (changed.length) console.log(`  differs from KILL_PERCENT in lib/combo-score.js; to use these: { ${fresh} }`);

  if (opts.csv) {
    writeCsv(opts.csv, ranked);
    console.log(`\nWrote ${ranked.length} rows to ${opts.csv}. Type g or b in the "label" column, then run again with --labels.`);
  }

  if (opts.labels) {
    const labels = readLabels(opts.labels);
    const report = labelReport(rows, labels, settings);
    const missing = [...labels.keys()].filter((id) => !rows.some((r) => r.id === id)).length;
    console.log(`\nAgainst your labels (${report.good} good, ${report.bad} bad; ${missing} labelled rows not in this scan):`);
    for (const rule of report.rules) {
      console.log(`  ${rule.name.padEnd(28)} clips ${String(rule.good).padStart(3)} of ${report.good} good, ${String(rule.bad).padStart(3)} of ${report.bad} bad`);
    }
    const wrong = [
      ...rows.filter((r) => labels.get(r.id) === "good" && r.score < opts.bar).map((r) => ["good, missed", r]),
      ...rows.filter((r) => labels.get(r.id) === "bad" && r.score >= opts.bar).map((r) => ["bad, clipped", r]),
    ];
    if (wrong.length) {
      console.log(`\n  Wrong at the bar (${opts.bar}):`);
      for (const [why, r] of wrong) console.log(`  ${why.padEnd(13)} ${line(r)}`);
    }
  }
}

if (require.main === module) main();

module.exports = { scanFolder, labelReport, writeCsv, readLabels, die, charName, clock };
