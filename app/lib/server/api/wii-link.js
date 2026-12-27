/**
 * The dock's Wiis (lib/console/wii-link.js): the app's own link to
 * the Wiis on or off, connecting and letting go of each, which one is Main,
 * the relay. Every answer is the block's whole view.
 */

function register(app, { wiiLink, manage = null, settings = null }) {
  if (!wiiLink) {
    app.use("/api/wii-link", (req, res) => res.status(503).json({ ok: false, error: "The Wii link isn't running" }));
    return;
  }
  const view = (res, r) => (r && !r.ok
    ? res.status(400).json(r)
    : res.json({ ok: true, ...wiiLink.snapshot() }));
  const key = (req) => String(req.body?.key ?? "");

  app.get("/api/wii-link", (req, res) => view(res));
  app.post("/api/wii-link/enabled", (req, res) => view(res, wiiLink.setEnabled(req.body?.on === true)));
  app.post("/api/wii-link/connect", (req, res) => {
    const b = req.body ?? {};
    view(res, wiiLink.connect({ key: b.key || null, mac: b.mac || null, ip: b.ip || null, port: b.port }));
  });
  app.post("/api/wii-link/disconnect", (req, res) => view(res, wiiLink.disconnect(key(req))));
  // Main is whichever Wii's games go to SLP_FOLDER, so this one's folder becomes it.
  app.post("/api/wii-link/main", (req, res) => {
    const folder = wiiLink.folder(key(req));
    const error = !folder ? "No such Wii" : manage?.mainFolderError(folder);
    if (error) return view(res, { ok: false, error });
    const r = settings.save({ SLP_FOLDER: folder });
    view(res, r.ok ? null : r);
  });
  app.post("/api/wii-link/forget", (req, res) => view(res, wiiLink.forget(key(req))));
  app.post("/api/wii-link/relay", (req, res) => {
    const b = req.body ?? {};
    view(res, wiiLink.setRelay({ on: typeof b.on === "boolean" ? b.on : null, lan: typeof b.lan === "boolean" ? b.lan : null }));
  });
}

module.exports = { register };
