/**
 * The dock's Wiis (lib/console/wii-link.js): the app's own link to
 * the Wiis on or off, connecting and letting go of each, which one is on air,
 * the relay. Every answer is the block's whole view.
 */

function register(app, { wiiLink, manage = null }) {
  if (!wiiLink) {
    app.use("/api/wii-link", (req, res) => res.status(503).json({ ok: false, error: "The Wii link isn't running" }));
    return;
  }
  const view = (res, r) => (r && !r.ok
    ? res.status(400).json(r)
    : res.json({ ok: true, ...wiiLink.snapshot() }));
  const key = (req) => String(req.body?.key ?? "");

  app.get("/api/wii-link", (req, res) => view(res));
  app.post("/api/wii-link/enabled", (req, res) => {
    const on = req.body?.on === true;
    const error = on ? manage?.linkBlocked() : null;
    view(res, error ? { ok: false, error } : wiiLink.setEnabled(on));
  });
  app.post("/api/wii-link/connect", (req, res) => {
    const b = req.body ?? {};
    view(res, wiiLink.connect({ key: b.key || null, mac: b.mac || null, ip: b.ip || null, port: b.port }));
  });
  app.post("/api/wii-link/disconnect", (req, res) => view(res, wiiLink.disconnect(key(req))));
  app.post("/api/wii-link/on-air", (req, res) => view(res, wiiLink.setOnAir(key(req))));
  app.post("/api/wii-link/forget", (req, res) => view(res, wiiLink.forget(key(req))));
  app.post("/api/wii-link/relay", (req, res) => {
    const b = req.body ?? {};
    view(res, wiiLink.setRelay({ on: typeof b.on === "boolean" ? b.on : null, lan: typeof b.lan === "boolean" ? b.lan : null }));
  });
}

module.exports = { register };
