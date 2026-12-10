/**
 * The Setup tab's Wii network card (lib/console/wii-network.js): the setup
 * (direct cable or a switch), a scan of today's network, and another address
 * when the one suggested won't do. Every answer is the card's whole view.
 */

function register(app, { wiiNetwork }) {
  if (!wiiNetwork) {
    app.use("/api/wii-network", (req, res) => res.status(503).json({ ok: false, error: "The Wii network card isn't running" }));
    return;
  }
  const view = (res, r) => (r && !r.ok
    ? res.status(400).json(r)
    : res.json({ ok: true, ...wiiNetwork.snapshot() }));

  app.get("/api/wii-network", (req, res) => view(res));
  app.post("/api/wii-network/mode", (req, res) => view(res, wiiNetwork.setMode(String(req.body?.mode ?? ""))));
  app.post("/api/wii-network/adapter", (req, res) => view(res, wiiNetwork.setAdapter(String(req.body?.name ?? ""))));
  app.post("/api/wii-network/another", (req, res) => view(res, wiiNetwork.another()));
  app.post("/api/wii-network/scan", async (req, res) => {
    await wiiNetwork.rescan();
    view(res);
  });
}

module.exports = { register };
