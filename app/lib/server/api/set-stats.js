/**
 * The stats popup (lib/set-stats/): its settings — layout, picture style, portrait pack,
 * automatic show and its timing, which reading — and Show / Hide.
 *
 * Like every route here, the answer that matters is the state patch that
 * follows (`statsConfig`, `statsShot`, `setStats`).
 */

const { LAYOUTS, STYLES, MODES, configError } = require("../../set-stats/catalog");

/**
 * @param {import("express").Express} app
 * @param {object} deps — { store: Main's, which has the settings for all, portraits? }
 */
function register(app, { store, portraits = null }) {
  // What the dock lists: the layouts and styles, and the popup's state now.
  app.get("/api/set-stats", (req, res) => {
    res.json({ ok: true, layouts: LAYOUTS, styles: STYLES, modes: MODES,
      config: store.statsConfig(), shot: req.setup.store.statsShot(), packs: portraits?.packs() ?? [], stagePacks: portraits?.stagePacks() ?? [] });
  });

  // { layout?, style?, pack?, auto?, delaySec?, holdSec?, mode?, combos?, pools? } — any subset
  // (combos, the saved combo per layout, is replaced whole; pools per phase given).
  app.post("/api/set-stats/config", (req, res) => {
    const err = configError(req.body);
    if (err) return res.status(400).json({ ok: false, error: err });
    const pick = {};
    for (const k of ["layout", "style", "pack", "auto", "delaySec", "holdSec", "mode", "combos"]) if (req.body[k] !== undefined) pick[k] = req.body[k];
    // A phase left out keeps its pool.
    if (req.body.pools !== undefined) pick.pools = Object.assign(store.statsConfig().pools, req.body.pools);
    res.json({ ok: true, config: store.setStatsConfig(pick) });
  });

  // { action: "show" | "hide" | "toggle" }
  app.post("/api/set-stats/show", (req, res) => {
    const { setStats } = req.setup;
    if (!setStats) return res.status(503).json({ ok: false, error: "Set stats aren't running" });
    const r = setStats.command(req.body ?? {});
    if (!r.ok) return res.status(r.status ?? 400).json({ ok: false, error: r.error });
    res.json({ ok: true, shot: req.setup.store.statsShot() });
  });

  // Read every game's replay again.
  app.post("/api/set-stats/refresh", (req, res) => {
    const { setStats } = req.setup;
    if (!setStats) return res.status(503).json({ ok: false, error: "Set stats aren't running" });
    res.json(setStats.refresh());
  });
}

module.exports = { register };
