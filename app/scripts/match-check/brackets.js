/**
 * brackets.js — the series' past tournaments from start.gg, for match-check.js:
 * each one's Melee singles and doubles events with every set. Read once and
 * kept in the cache folder. Only reads, in the background's budget.
 *
 *   rewind(sets, t)   the same sets as start.gg had them at a time (seconds):
 *                     no result that wasn't in, nobody in a set who hadn't got
 *                     there yet
 */

const fs = require("fs");
const path = require("path");
const { TOURNAMENT_OWNER_QUERY, PAST_TOURNAMENTS_QUERY } = require("../../lib/event/queries");

const MELEE = 1;
const KINDS = { 1: "singles", 5: "doubles" }; // start.gg's event types
const PAST = 60;
const SETTLED_S = 2 * 86400; // results are still being corrected before this

const must = (r, what) => {
  if (!r.ok) throw new Error(`${what}: ${r.error}`);
  return r;
};

async function readTournament(gg, t) {
  const events = [];
  for (const { slug } of must(await gg.listEvents(t.slug), t.slug).events) {
    const { event } = must(await gg.getEvent(slug, { background: true }), slug);
    const kind = KINDS[event?.type];
    if (!kind || Number(event.videogame?.id) !== MELEE) continue;
    const sets = [];
    for (const phase of event.phases ?? []) {
      for (const group of phase.phaseGroups?.nodes ?? []) sets.push(...must(await gg.getPhaseGroupSets(group.id, { background: true }), slug).sets);
    }
    events.push({ slug, name: event.name, kind, sets });
  }
  return { ...t, events };
}

/** Its start is its latest event's: some of them say 7am for the evening. */
async function bySlug(gg, slug) {
  const r = await gg.listEvents(slug);
  return r.ok ? { slug, name: r.name, startAt: Math.max(...r.events.map((e) => e.startAt)) } : null;
}

/**
 * @param {object} gg — the start.gg client
 * @param {{ from: string, more?: string[], cacheDir: string, since: number, wanted: (startAt: number) => boolean, refresh?: boolean, say: Function }} o —
 *   from: this week's tournament of the series: its owner's past ones are read, and the ones
 *   numbered below it (several people have run them); more: others by slug; since: the oldest replay (ms);
 *   wanted: whether there are any replays from around then (ms)
 * @returns {Promise<Array<{ slug, name, startAt, events: Array<{ slug, name, kind, sets }> }>>} oldest first
 */
async function readBrackets(gg, { from, more = [], cacheDir, since, wanted, refresh = false, say }) {
  const ask = async (query, vars) => must(await gg.backgroundQuery(query, vars, { fallback: true, lane: "bracket" }), "start.gg").data;
  const listFile = path.join(cacheDir, "tournaments.json");
  let list;
  try { list = refresh ? null : JSON.parse(fs.readFileSync(listFile, "utf8")); } catch { list = null; }
  const today = new Date().toISOString().slice(0, 10);
  if (!list || list.day !== today) {
    const owner = (await ask(TOURNAMENT_OWNER_QUERY, { slug: from })).tournament?.owner?.id;
    if (owner == null) throw new Error(`start.gg doesn't say who runs ${from}`);
    const nodes = (await ask(PAST_TOURNAMENTS_QUERY, { ownerId: String(owner), perPage: PAST })).tournaments.nodes;
    list = { day: today, tournaments: nodes.map((t) => ({ ...t, slug: t.slug.replace(/^tournament\//, "") })) };
    const [, series, number] = from.match(/^(.*\D)(\d+)$/) ?? [];
    for (let n = Number(number) - 1; n > 0; n--) {
      const slug = `${series}${n}`;
      if (list.tournaments.some((t) => t.slug === slug || t.slug.startsWith(`${slug}-`))) continue;
      const t = await bySlug(gg, slug);
      if (t && t.startAt * 1000 < since - 86400000) break;
      if (t) list.tournaments.push(t);
    }
    fs.writeFileSync(listFile, JSON.stringify(list));
  }
  const all = [...list.tournaments];
  for (const slug of more) {
    if (all.some((t) => t.slug === slug)) continue;
    const t = await bySlug(gg, slug);
    if (!t) throw new Error(`start.gg has no tournament ${slug}`);
    all.push(t);
  }
  const out = [];
  for (const t of all.filter((x) => wanted(x.startAt * 1000))) {
    const file = path.join(cacheDir, `${t.slug}.json`);
    if (!refresh && fs.existsSync(file)) {
      out.push(JSON.parse(fs.readFileSync(file, "utf8")));
      continue;
    }
    say(`Reading ${t.name} from start.gg`);
    try {
      const full = await readTournament(gg, t);
      if (Date.now() / 1000 - t.startAt > SETTLED_S) fs.writeFileSync(file, JSON.stringify(full));
      out.push(full);
    } catch (err) {
      say(`  left out: ${err.message}`);
    }
  }
  return out.sort((a, b) => a.startAt - b.startAt);
}

function rewind(sets, t) {
  const over = new Map(sets.map((s) => [String(s.id), s.completedAt != null && s.completedAt <= t]));
  return sets.map((s) => {
    if (over.get(String(s.id))) return s;
    const startedAt = s.startedAt != null && s.startedAt <= t ? s.startedAt : null;
    return {
      ...s, state: startedAt ? 2 : 1, winnerId: null, completedAt: null, displayScore: null, startedAt,
      slots: s.slots.map((x) => ({ ...x, standing: null, entrant: x.prereqType === "set" && over.get(String(x.prereqId)) === false ? null : x.entrant })),
    };
  });
}

module.exports = { readBrackets, rewind };
