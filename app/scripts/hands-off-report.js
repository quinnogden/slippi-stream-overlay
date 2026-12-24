/**
 * hands-off-report.js — how well the app would have named the sets by itself.
 *
 *   node scripts/hands-off-report.js             the last event watched
 *   node scripts/hands-off-report.js --all       every event watched
 *   node scripts/hands-off-report.js <file>      another log
 *
 * Reads data/hands-off-trial.jsonl (lib/hands-off/trial.js), which puts what
 * the app would have done beside what the operator loaded. Read-only.
 */

const fs = require("fs");
const path = require("path");

/** Every game that counted, start and end together: { event, at, ports, verdict, setId, …, truth: board at the end, reportedBefore }. */
function gamesOf(lines) {
  const out = [];
  let open = null;
  for (const l of lines) {
    if (l.t === "start") open = l.on ? null : l; // with hands-off on, the scoreboard is the app's own answer
    else if (l.t === "end" && open) {
      if (!l.handwarmer && l.winnerPort != null) out.push({ ...open, truth: l.board, reportedBefore: l.reportedBefore });
      open = null;
    }
  }
  return out;
}

/**
 * One game: "right" | "wrong" | "sides" (the set was right, the ports weren't)
 * | "unsure" (it would have asked, and the set was on its list) | "missed" (it
 * wasn't) | "friendly-caught" | "friendly-fooled" | "friendly-asked".
 */
function mark(g) {
  const real = g.truth.setId != null && !g.reportedBefore;
  if (!real) return g.verdict === "named" ? "friendly-fooled" : g.verdict === "friendly" || g.verdict === "none" ? "friendly-caught" : "friendly-asked";
  if (g.verdict !== "named") return g.options.some((o) => o.setId === g.truth.setId) ? "unsure" : "missed";
  if (g.setId !== g.truth.setId) return "wrong";
  const first = g.options.find((o) => o.setId === g.setId)?.entrantIds[g.flip ? 1 : 0];
  return g.truth.byPort[g.ports[0].port] === first ? "right" : "sides";
}

/** The same game by the rule before the clues were weighed (trial.js oldRule). */
const byOldRule = (g) => ({ ...g, verdict: g.old ? "named" : "unsure", setId: g.old?.setId ?? null, flip: g.old?.flip ?? null });

/** A set goes by the first game that named it, or its first when none did; every friendly counts by itself. */
function summarise(games) {
  const seen = new Map(); // set → its row
  const rows = [];
  for (const g of games) {
    const row = { g, mark: mark(g) };
    if (!row.mark.startsWith("friendly")) {
      const key = `${g.event}|${g.truth.setId}`;
      const first = seen.get(key);
      if (first && first.g.verdict !== "named" && g.verdict === "named") Object.assign(first, row);
      if (first) continue;
      seen.set(key, row);
    }
    rows.push(row);
  }
  const count = (...marks) => rows.filter((r) => marks.includes(r.mark)).length;
  return { rows, sets: seen.size, right: count("right"), wrong: count("wrong", "sides"), asked: count("unsure"), missed: count("missed"),
    others: rows.length - seen.size, fooled: count("friendly-fooled"), othersAsked: count("friendly-asked") };
}

function print(event, s, old) {
  const pct = (n, of) => (of ? ` (${Math.round((100 * n) / of)}%)` : "");
  console.log(`\n${event || "no event"}`);
  console.log(`  Sets on the scoreboard        ${s.sets}`);
  console.log(`    named, and right            ${s.right}${pct(s.right, s.sets)}`);
  console.log(`    named, and WRONG            ${s.wrong}${pct(s.wrong, s.sets)}`);
  console.log(`    would have asked            ${s.asked}${pct(s.asked, s.sets)}`);
  console.log(`    not even on its list        ${s.missed}${pct(s.missed, s.sets)}`);
  if (old) console.log(`  By the rule before this one     ${old.right} right, ${old.wrong} wrong`);
  console.log(`  Games with no set to play for ${s.others}  (friendlies, or a set nobody loaded)`);
  console.log(`    taken for a bracket set     ${s.fooled}${pct(s.fooled, s.others)}`);
  console.log(`    would have asked            ${s.othersAsked}${pct(s.othersAsked, s.others)}`);
  const odd = s.rows.filter((r) => ["wrong", "sides", "missed", "friendly-fooled"].includes(r.mark));
  if (!odd.length) return;
  console.log("  Worth a look");
  for (const { g, mark: m } of odd) {
    const time = new Date(g.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const said = g.setId ? g.options.find((o) => o.setId === g.setId).names.join(" vs ") : g.why;
    const was = m === "friendly-fooled" ? "nothing loaded" : `it was ${g.truth.names.join(" vs ")}`;
    console.log(`    ${time}  ${g.ports.map((p) => p.name).join(" vs ")}: said ${said}; ${m === "sides" ? "right set, wrong ports" : was}`);
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--")) ?? path.join(__dirname, "..", "data", "hands-off-trial.jsonl");
  if (!fs.existsSync(file)) {
    console.log(`Nothing watched yet (${file})`);
    process.exit(0);
  }
  const lines = fs.readFileSync(file, "utf8").split("\n").flatMap((l) => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } });
  const games = gamesOf(lines);
  const events = [...new Set(games.map((g) => g.event))];
  if (!events.length) console.log("No finished games in the log yet");
  for (const e of args.includes("--all") ? events : events.slice(-1)) {
    const those = games.filter((g) => g.event === e);
    print(e, summarise(those), those.some((g) => "old" in g) ? summarise(those.map(byOldRule)) : null);
  }
}

module.exports = { gamesOf, mark, summarise, byOldRule };
