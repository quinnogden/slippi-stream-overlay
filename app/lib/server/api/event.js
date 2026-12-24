/**
 * The loaded start.gg event: the set picker, loading a set, this week's
 * singles/doubles switch, and what the bracket overlay shows.
 */

const { BRACKET_VIEWS: VIEWS } = require("../../event/bracket-feed");
const { upcomingAndRecent } = require("../../event/event-target");
const { onStream } = require("./scoreboard");

/**
 * @param {import("express").Express} app
 * @param {object} deps — { setups?, store, event, startgg, bracketDirector, bracketOps, refreshControlStatus, emit }
 */
function register(app, { setups = null, store, event, startgg, bracketDirector, bracketOps, refreshControlStatus, emit }) {
  // The set picker: playable sets first. Answered from the event service's
  // last read (its timer, and the re-reads after a press); ?refresh=1 is the
  // dock's ↻ and re-reads start.gg first.
  //
  // The dock is told when the list changes (`sets:changed`) and fetches it
  // again, so Up next shows a report's next set the moment the app has it —
  // not on the dock's own fallback poll, which used to add up to 90s.
  let listed = null;
  event.on("change", () => {
    const now = JSON.stringify(event.openSets({ includeDone: true }));
    if (now === listed) return;
    listed = now;
    emit?.("event_sets", { at: Date.now() });
  });
  app.get("/api/sets", async (req, res) => {
    if (req.query.refresh === "1") {
      const r = await event.refresh();
      if (!r.ok) return res.json(r);
    }
    const status = event.status();
    if (!event.snapshot().event) {
      return res.json({ ok: false, error: status.error ?? "No event loaded: press Singles or Doubles in Tonight's event" });
    }
    res.json({ ok: true, data: event.openSets({ includeDone: req.query.finished === "1" }), status });
  });

  // The loaded event, its phase groups and the last read's status.
  app.get("/api/event", (req, res) => {
    res.json({ ok: true, ...event.snapshot() });
  });

  app.post("/api/load-set", async (req, res) => {
    const setId = req.body?.setId;
    if (setId == null) return res.status(400).json({ ok: false, error: "setId required" });
    const { setup } = req;
    const on = setups?.withSet(setId);
    if (on && on !== setup) return res.status(409).json({ ok: false, error: `That set is on ${on.name}'s scoreboard` });
    const result = await setup.ctx.event.loadSet(setId);
    // Push the report/start state out now rather than on the next tick.
    if (result.ok) refreshControlStatus();
    // On our start.gg stream too, when it's the Wii on stream — after the answer:
    // the scoreboard is already up, and the Scoreboard's chip says how the mark went.
    if (result.ok && bracketOps && onStream(setups, setup)) bracketOps.markLoaded(result.setId).catch(() => {});
    res.json(result);
  });

  // The dock's Run the bracket (lib/event/bracket-ops.js). The
  // card draws from the `bracket-ops` dock event; this is the same snapshot.
  app.get("/api/bracket-ops", (req, res) => {
    if (!bracketOps) return res.status(503).json({ ok: false, error: "Bracket operations aren't running" });
    res.json({ ok: true, ...bracketOps.snapshot() });
  });

  // { action: "call" | "start" | "stream" | "report" | "reset", setId, scores?, dq? }
  app.post("/api/bracket-ops/action", async (req, res) => {
    if (!bracketOps) return res.status(503).json({ ok: false, error: "Bracket operations aren't running" });
    res.json(await bracketOps.act(req.body ?? {}));
  });

  // { markOnStream?: boolean, streamName?: string }
  app.post("/api/bracket-ops/settings", (req, res) => {
    if (!bracketOps) return res.status(503).json({ ok: false, error: "Bracket operations aren't running" });
    res.json(bracketOps.setSettings(req.body ?? {}));
  });

  // This week's singles or doubles event, via the series' short link.
  app.post("/api/bracket", async (req, res) => {
    const kind = req.body?.kind;
    if (typeof kind !== "string" || !kind) {
      return res.status(400).json({ ok: false, error: 'kind ("singles" | "doubles") required' });
    }
    const result = await event.switchEvent(kind);
    refreshControlStatus();
    res.json(result);
  });

  // Any event by a pasted start.gg URL (Tonight's event's box). Same reply as
  // /api/bracket.
  app.post("/api/bracket-url", async (req, res) => {
    const url = req.body?.url;
    if (typeof url !== "string" || !url.trim()) {
      return res.status(400).json({ ok: false, error: "url required" });
    }
    const result = await event.loadEventUrl(url);
    refreshControlStatus();
    res.json(result);
  });

  // Your tournaments: the operator's upcoming and last 30 days' tournaments
  // (the start.gg token's account, else the LuckyStats login's), and which one
  // the buttons look in.
  app.get("/api/tournaments", async (req, res) => {
    const r = await startgg.myTournaments();
    const picked = store.tournament().picked;
    if (!r.ok) return res.json({ ...r, picked });
    res.json({ ok: true, via: r.via, picked, shortLink: event.shortLink,
      tournaments: upcomingAndRecent(r.tournaments, Date.now()).map((t) => ({
        slug: t.slug, name: t.name, startAt: t.startAt, endAt: t.endAt ?? null,
        online: !!t.isOnline, city: t.city ?? "", upcoming: t.upcoming,
      })) });
  });

  // One tournament's events, each with the button (singles / doubles) it matches.
  app.get("/api/tournaments/:slug/events", async (req, res) => {
    const slug = String(req.params.slug);
    if (!/^[a-z0-9-]+$/i.test(slug)) return res.status(400).json({ ok: false, error: "Not a tournament slug" });
    res.json(await event.tournamentEvents(slug));
  });

  // { slug, eventSlug? }: Singles / Doubles look in this tournament from now
  // on, and its event (or the one named) loads. { slug: null } goes back to
  // the series' short link. Same reply as /api/bracket, plus `choose` and
  // `events` when no event could be picked for the operator.
  app.post("/api/tournament", async (req, res) => {
    const { slug = null, eventSlug } = req.body ?? {};
    if (slug !== null && (typeof slug !== "string" || !/^[a-z0-9-]+$/i.test(slug))) {
      return res.status(400).json({ ok: false, error: "slug must be a tournament slug, or null for the short link" });
    }
    if (eventSlug !== undefined && typeof eventSlug !== "string") {
      return res.status(400).json({ ok: false, error: "eventSlug must be a string" });
    }
    const result = await event.pickTournament(slug, eventSlug);
    refreshControlStatus();
    res.json(result);
  });

  // What the bracket overlay shows: { view?, phaseGroupId? }. Every bracket
  // source not pinned with ?view= follows `view`; phaseGroupId null goes back
  // to following the set on the scoreboard.
  app.post("/api/bracket-view", (req, res) => {
    const { view, phaseGroupId } = req.body ?? {};
    if (view !== undefined && !VIEWS.includes(view)) {
      return res.status(400).json({ ok: false, error: `view must be one of ${VIEWS.join(", ")}` });
    }
    if (phaseGroupId !== undefined && phaseGroupId !== null
        && !event.groups().some((g) => g.id === String(phaseGroupId))) {
      return res.status(400).json({ ok: false, error: `phase group ${phaseGroupId} isn't in the loaded event` });
    }
    if (view !== undefined) store.setBracketView(view);
    if (phaseGroupId !== undefined) store.setBracketPhaseGroup(phaseGroupId);
    const v = store.view();
    res.json({ ok: true, view: v.bracketView, phaseGroupId: v.bracketPhaseGroupId,
      showing: store.bracket()?.phaseGroupId ?? null });
  });

  // What the bracket overlay is pointed at (bracket-director.js):
  //   { action: "auto" | "next" | "prev" | "live" }   the page tour, or a held page
  //   { action: "page", page }                        hold one page (a key from bracket.pages[view])
  //   { action: "pan", dir: "up"|"down"|"left"|"right" } | { action: "zoom", dir: "in"|"out" }
  //   { action: "overview" } | { action: "goto", cx, cy }   the Board camera (board pixels)
  app.post("/api/bracket-camera", (req, res) => {
    if (!bracketDirector) return res.status(503).json({ ok: false, error: "The bracket director isn't running" });
    const b = req.body ?? {};
    const r = bracketDirector.command({ ...b, cx: b.cx == null ? b.cx : Number(b.cx), cy: b.cy == null ? b.cy : Number(b.cy) });
    if (!r.ok) return res.status(r.status).json({ ok: false, error: r.error });
    res.json(r);
  });
}

module.exports = { register };
