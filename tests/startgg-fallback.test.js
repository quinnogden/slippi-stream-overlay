/**
 * start.gg reads fall back to the keyless web endpoint; writes never do.
 *
 * The bracket and the set picker are read by the app itself, so a spent rate
 * limit or a missing token would otherwise blank the bracket mid-event. The fallback covers that — and it must stay narrow, because each way
 * it could widen is silent:
 *
 *   - a mutation (report, start) sent keyless would be refused by start.gg at
 *     best and attributed to nobody at worst — it must never fall back;
 *   - a rejected token (401/403) falling back would hide an expired token until
 *     the first report of the night fails;
 *   - during a 429 cooldown, a paged read must not stall 30s between pages.
 *
 * And two things about the budget and the report that fail as quietly: the
 * bracket's reads queued behind a stats crawl (Up next a minute late), and a
 * report's answer — a list of sets — read as one set, or a report that went
 * through called a failure because a field beside it did.
 *
 * No network: axios is stubbed, resolved from the app's own folder so this
 * patches the same module instance startgg-client.js uses.
 */

const assert = require("assert");
const path   = require("path");

const axios = require(require.resolve("axios", { paths: [path.join(__dirname, "..", "app", "lib")] }));
const StartggClient = require("../app/lib/startgg-client");

const OFFICIAL = "https://api.start.gg/gql/alpha";
const WEB      = "https://www.start.gg/api/-/gql";

let failed = 0;
async function test(name, fn) {
  const realPost = axios.post;
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err.message}`);
  } finally {
    axios.post = realPost;
  }
}

/** Stub axios.post with per-endpoint behaviour; returns the call log. */
function stub(handlers) {
  const calls = [];
  axios.post = async (url, body, cfg) => {
    calls.push({ url, body, headers: cfg?.headers ?? {} });
    const h = handlers[url];
    if (!h) throw new Error(`unexpected POST ${url}`);
    return h(body, calls.length);
  };
  return calls;
}
const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { response: { status } });
const eventData = { data: { data: { event: { id: 1, name: "Melee Singles", phases: [] } } } };

(async () => {
  console.log("startgg-fallback");

  await test("no token: a read goes to the web endpoint with TSH's headers", async () => {
    const calls = stub({ [WEB]: async () => eventData });
    const gg = new StartggClient({ STARTGG_TOKEN: "" });
    const r = await gg.getEvent("tournament/t/event/e");
    assert.ok(r.ok && r.event.name === "Melee Singles");
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].url, WEB);
    assert.strictEqual(calls[0].headers["client-version"], "20");
    assert.strictEqual(calls[0].headers.Authorization, undefined, "never sends a token there");
  });

  await test("no token: mutations refuse without any request", async () => {
    const calls = stub({});
    const gg = new StartggClient({ STARTGG_TOKEN: "" });
    for (const r of await Promise.all([gg.reportSet(1, 2), gg.getSetState(1), gg.startSet(1), gg.sendScore(1, [{ gameNum: 1, winnerId: "2" }]), gg.resetSet(1)])) {
      assert.strictEqual(r.ok, false);
      assert.match(r.error, /token not configured/);
    }
    assert.strictEqual(calls.length, 0);
  });

  await test("token + 429 on a read: answered from the web endpoint", async () => {
    const calls = stub({
      [OFFICIAL]: async () => { throw httpError(429); },
      [WEB]: async () => eventData,
    });
    const gg = new StartggClient({ STARTGG_TOKEN: "tok" });
    const r = await gg.getEvent("tournament/t/event/e");
    assert.ok(r.ok);
    assert.deepStrictEqual(calls.map((c) => c.url), [OFFICIAL, WEB]);
  });

  await test("token + 429 on a mutation: no fallback, the rate-limit error comes back", async () => {
    const calls = stub({ [OFFICIAL]: async () => { throw httpError(429); } });
    const gg = new StartggClient({ STARTGG_TOKEN: "tok" });
    const r = await gg.reportSet(1, 2);
    assert.strictEqual(r.ok, false);
    assert.ok(r.rateLimited);
    const live = await gg.sendScore(1, [{ gameNum: 1, winnerId: "2" }]);
    assert.ok(live.rateLimited);
    assert.deepStrictEqual(calls.map((c) => c.url), [OFFICIAL, OFFICIAL]);
  });

  await test("a score during the set names no winner: with one, start.gg would end the set", async () => {
    const calls = stub({ [OFFICIAL]: async () => ({ data: { data: { reportBracketSet: [{ id: 1, state: 2 }] } } }) });
    const gg = new StartggClient({ STARTGG_TOKEN: "tok" });
    const games = [{ gameNum: 1, winnerId: "2" }];
    assert.deepStrictEqual(await gg.sendScore(1, games), { ok: true, state: 2 });
    assert.deepStrictEqual(calls[0].body.variables, { setId: "1", gameData: games });
    assert.ok(!/winnerId/.test(calls[0].body.query));
    assert.strictEqual((await gg.sendScore(1, [])).ok, false, "start.gg ignores an empty list: the old score would stay");
    assert.strictEqual(calls.length, 1);
  });

  await test("token rejected (401): no fallback — an expired token must surface", async () => {
    const calls = stub({ [OFFICIAL]: async () => { throw httpError(401); } });
    const gg = new StartggClient({ STARTGG_TOKEN: "tok" });
    const r = await gg.getEvent("tournament/t/event/e");
    assert.strictEqual(r.ok, false);
    assert.match(r.error, /rejected the token/);
    assert.deepStrictEqual(calls.map((c) => c.url), [OFFICIAL]);
  });

  await test("5xx, and the web endpoint fails too: the original error, not the fallback's", async () => {
    stub({
      [OFFICIAL]: async () => { throw httpError(502); },
      [WEB]: async () => { throw httpError(403); },
    });
    const gg = new StartggClient({ STARTGG_TOKEN: "tok" });
    const r = await gg.getEvent("tournament/t/event/e");
    assert.strictEqual(r.ok, false);
    assert.match(r.error, /Network error contacting start.gg/);
  });

  // Both paths: an operator's read (a bracket switch, ↻) and the timed refresh,
  // which goes through the background budget.
  for (const background of [false, true]) {
    await test(`phase group paging (${background ? "timed refresh" : "operator"}): a 429 mid-read finishes the read from the web, without stalling`, async () => {
      const page = (n, total) => ({ data: { data: { phaseGroup: { sets: {
        pageInfo: { total: total * 2, totalPages: total }, nodes: [{ id: `${n}a` }, { id: `${n}b` }] } } } } });
      const calls = stub({
        [OFFICIAL]: async (body) => {
          if (body.variables.page === 1) return page(1, 3);
          throw httpError(429);
        },
        [WEB]: async (body) => page(body.variables.page, 3),
      });
      const gg = new StartggClient({ STARTGG_TOKEN: "tok" });
      const t0 = Date.now();
      const r = await gg.getPhaseGroupSets(42, { background });
      assert.ok(r.ok);
      assert.deepStrictEqual(r.sets.map((s) => s.id), ["1a", "1b", "2a", "2b", "3a", "3b"]);
      assert.ok(Date.now() - t0 < 2000, "no 30s cooldown wait between pages");
      // Timed: page 3 goes straight to the web, the cooldown is running. An
      // operator's pages 2 and 3 go out together, so both meet the 429.
      assert.deepStrictEqual(calls.map((c) => c.url), background
        ? [OFFICIAL, OFFICIAL, WEB, WEB]
        : [OFFICIAL, OFFICIAL, OFFICIAL, WEB, WEB]);
    });
  }

  // start.gg says how far over the ceiling a page was; the next size is scaled
  // from that, and the size that fit is where the group's next read starts —
  // a big bracket isn't refused once on every refresh.
  await test("phase group paging: a complexity refusal restarts at the size start.gg's count allows, and it's kept", async () => {
    const sizes = [];
    stub({
      [OFFICIAL]: async (body) => {
        sizes.push(body.variables.perPage);
        if (body.variables.perPage > 20) {
          return { data: { errors: [{ message: "Your query complexity is too high. A maximum of 1000 objects may be returned by each request. (actual: 1260)" }] } };
        }
        return { data: { data: { phaseGroup: { sets: { pageInfo: { totalPages: 1 }, nodes: [{ id: 1 }] } } } } };
      },
    });
    const gg = new StartggClient({ STARTGG_TOKEN: "tok" });
    const r = await gg.getPhaseGroupSets(42);
    assert.ok(r.ok && r.sets.length === 1);
    assert.deepStrictEqual(sizes, [28, 20]);
    await gg.getPhaseGroupSets(42);
    assert.deepStrictEqual(sizes, [28, 20, 20]);
  });

  await test("an operator's load: pages side by side, four at most over every group, in order, and off the token's count when it's nearly spent", async () => {
    let out = 0, most = 0;
    const answer = async (body) => {
      most = Math.max(most, ++out);
      const { id, page } = body.variables;
      await new Promise((r) => setTimeout(r, page === 2 ? 40 : 10));   // page 2 lands last
      out--;
      return { data: { data: { phaseGroup: { sets: { pageInfo: { totalPages: 5 }, nodes: [{ id: `${id}-${page}` }] } } } } };
    };
    let calls = stub({ [OFFICIAL]: answer, [WEB]: answer });
    const gg = new StartggClient({ STARTGG_TOKEN: "tok" });
    const load = () => Promise.all([1, 2, 3].map((id) => gg.getPhaseGroupSets(id)));
    for (const [i, r] of (await load()).entries()) {
      assert.deepStrictEqual(r.sets.map((s) => s.id), [1, 2, 3, 4, 5].map((p) => `${i + 1}-${p}`));
      assert.strictEqual(r.requests, 5);
    }
    assert.strictEqual(most, 4);
    assert.ok(calls.every((c) => c.url === OFFICIAL));

    gg._sent = Array.from({ length: 63 }, () => Date.now());
    calls = stub({ [OFFICIAL]: answer, [WEB]: answer });
    assert.ok((await load()).every((r) => r.ok && r.sets.length === 5));
    assert.strictEqual(calls.filter((c) => c.url === OFFICIAL).length, 2, "the token's minute keeps room for a report");
    assert.strictEqual(gg._loading, 0);

    // The web endpoint down as well: the token's is still asked.
    stub({ [OFFICIAL]: answer, [WEB]: async () => { throw httpError(403); } });
    assert.ok((await load()).every((r) => r.ok && r.sets.length === 5));
  });

  await test("background requests wait for rate budget", async () => {
    const gg = new StartggClient({ STARTGG_TOKEN: "t" });
    gg._gql = async () => { gg._sent.push(Date.now()); return { ok: true, data: {} }; };
    // 50 requests that leave the 60s window in ~150ms.
    const t0 = Date.now();
    gg._sent = Array.from({ length: 50 }, () => t0 - 59850);
    await gg.backgroundQuery("{}");
    const waited = Date.now() - t0;
    assert.ok(waited >= 100, `a full window let a background request through after ${waited}ms`);

    // A stats crawl has filled its share for the next minute, and has a
    // request queued: the bracket's own lane goes straight past both.
    gg._sent = Array.from({ length: 50 }, () => Date.now());
    gg.backgroundQuery("{}");
    const t1 = Date.now();
    await gg.backgroundQuery("{}", {}, { lane: "bracket" });
    assert.ok(Date.now() - t1 < 50, "the bracket's read waited behind the stats");
  });

  await test("a report: start.gg answers with a list of sets; a field failing beside them is still a report", async () => {
    const sets = [{ id: 5, state: 3 }, { id: 6, state: 1 }];
    const gg = new StartggClient({ STARTGG_TOKEN: "tok" });
    stub({ [OFFICIAL]: async () => ({ data: { data: { reportBracketSet: sets } } }) });
    const r = await gg.reportSet(5, 9);
    assert.ok(r.ok);
    assert.strictEqual(r.state, 3, "the reported set's own state, out of the list");
    assert.deepStrictEqual(r.sets.map((s) => s.id), [5, 6]);

    stub({ [OFFICIAL]: async () => ({ data: { data: { reportBracketSet: sets }, errors: [{ message: "Cannot return null for station" }] } }) });
    assert.ok((await gg.reportSet(5, 9)).ok, "it went through: a failure here gets it reported twice");

    stub({ [OFFICIAL]: async () => ({ data: { data: { reportBracketSet: null }, errors: [{ message: "Set is already completed" }] } }) });
    const refused = await gg.reportSet(5, 9);
    assert.ok(!refused.ok && /already completed/.test(refused.error));
  });

  console.log(failed === 0 ? "startgg-fallback: all passed" : `startgg-fallback: ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
