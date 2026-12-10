/**
 * The mirror (lib/console/mirror.js): the port on or off (the Wiis card), and
 * the cut (the strip's Mirror key, Ctrl+Shift+M). Every answer is its whole view.
 */

function register(app, { mirror }) {
  if (!mirror) {
    app.use("/api/mirror", (req, res) => res.status(503).json({ ok: false, error: "The mirror isn't running" }));
    return;
  }
  const view = (res, r) => (r && !r.ok ? res.status(400).json(r) : res.json({ ok: true, ...mirror.snapshot() }));
  app.get("/api/mirror", (req, res) => view(res));
  app.post("/api/mirror/on", (req, res) => view(res, mirror.setOn(req.body?.on === true)));
  app.post("/api/mirror/cut", (req, res) => view(res, mirror.setCut(req.body?.on === true)));
}

module.exports = { register };
