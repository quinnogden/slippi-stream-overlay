/**
 * The dock's Wiis (lib/console/wii-link.js, lib/setups/manage.js): each one
 * used on stream or not, and who connects to them. Every answer that's done is
 * the block's whole view.
 */

function register(app, { wiiLink, manage = null }) {
  if (!wiiLink || !manage) {
    app.use("/api/wii-link", (req, res) => res.status(503).json({ ok: false, error: "The Wii link isn't running" }));
    return;
  }
  const view = (res, r = { ok: true }) => (r.ok ? res.json({ ...r, ...wiiLink.snapshot() }) : res.status(409).json(r));

  app.get("/api/wii-link", (req, res) => view(res));

  // { key | mac | id | folder, on, sure? }: a Wii used on stream, or not: connected, given a tab (the first is Main), drawn by our own player. { confirm: true } with what would be lost, until `sure`.
  app.post("/api/wii-link/use", (req, res) => {
    const { key, mac, id, folder, on, sure } = req.body ?? {};
    view(res, manage.use({ key, mac, id, folder, on: on === true, sure: sure === true }));
  });

  // { on, sure? }: off, the Slippi Launcher connects to the Wiis and its mirror draws them.
  app.post("/api/wii-link/enabled", (req, res) => view(res, manage.setLink(req.body?.on === true, req.body?.sure === true)));

  // { ip, port? }: a Wii whose announcements don't reach this PC.
  app.post("/api/wii-link/connect", (req, res) => view(res, wiiLink.connect({ ip: String(req.body?.ip ?? ""), port: req.body?.port })));

  // { on?, lan? }: each Wii's game passed on to other programs (console/wii-relay.js). It has no key in the dock.
  app.post("/api/wii-link/relay", (req, res) => {
    const b = req.body ?? {};
    view(res, wiiLink.setRelay({ on: typeof b.on === "boolean" ? b.on : null, lan: typeof b.lan === "boolean" ? b.lan : null }));
  });
}

module.exports = { register };
