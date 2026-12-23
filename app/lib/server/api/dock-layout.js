/**
 * The dock's pages and blocks (lib/dock-layout.js). A save reaches every open
 * dock as `dock-layout`; no overlay is told.
 */

/**
 * @param {import("express").Express} app
 * @param {object} deps — { dockLayout, emit }
 */
function register(app, { dockLayout, emit }) {
  app.get("/api/dock-layout", (req, res) => {
    const layouts = dockLayout.snapshot();
    if (!req.query.history) return res.json({ ok: true, layouts });
    const history = Object.fromEntries(Object.keys(layouts).map((s) => [s, dockLayout.history(s)]));
    res.json({ ok: true, layouts, history });
  });

  app.post("/api/dock-layout", (req, res) => {
    const { series, rev, keys, pages } = req.body ?? {};
    const saved = dockLayout.save({ series, rev, keys, pages });
    if (!saved.ok) {
      const code = saved.stale ? 409 : saved.invalid ? 400 : 500;
      return res.status(code).json({ ok: false, error: saved.error, ...(saved.stale && { layouts: dockLayout.snapshot() }) });
    }
    const layouts = dockLayout.snapshot();
    emit("dock_layout", { layouts });
    res.json({ ok: true, layouts });
  });
}

module.exports = { register };
