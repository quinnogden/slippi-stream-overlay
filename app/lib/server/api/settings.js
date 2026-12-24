/**
 * The dock's Accounts and folders (lib/settings.js): the keys and
 * folders saved from the dock, where Slippi Launcher keeps replays, and the
 * LuckyStats login (lib/luckystats-account.js).
 *
 * A secret goes one way: the dock sends it, and only ever gets back whether
 * it's set, where from, and its last four characters.
 */

const { launcherFolders } = require("../../slippi-launcher");

/**
 * @param {import("express").Express} app
 * @param {object} deps — { settings, settingsView: () => object, replays, luckyAccount, manage? }
 */
function register(app, { settings, settingsView, replays, luckyAccount, manage = null }) {
  if (!settings) return;

  app.get("/api/settings", (req, res) => {
    res.json({ ok: true, ...settingsView() });
  });

  // { values: { KEY: "value" | null } } — null goes back to config.local.js's.
  app.post("/api/settings", (req, res) => {
    const values = req.body?.values;
    if (!values || typeof values !== "object" || Array.isArray(values)) {
      return res.status(400).json({ ok: false, error: "values required" });
    }
    // The upload key in use can't change under a set that's on its way:
    // LuckyStats would see the rest of it from another account.
    if ("LUCKYSTATS_UPLOAD_KEY" in values && !settings.account()?.key && replays?.uploadBusy?.()) {
      return res.status(409).json({ ok: false, error: "A set is still uploading with the current key — wait for it (or cancel it in LuckyStats uploads), then change the key" });
    }
    const taken = manage?.mainFolderError(values.SLP_FOLDER);
    if (taken) return res.status(409).json({ ok: false, error: taken });
    const r = settings.save(values);
    if (!r.ok) return res.status(400).json(r);
    if (r.changed.length) console.log(`[settings] Saved from the dock: ${r.changed.join(", ")}`);
    res.json({ ok: true, changed: r.changed, ...settingsView() });
  });

  // The LuckyStats login opens in this PC's browser (its callback is on
  // 127.0.0.1); the answer carries the url for a dock on this PC to open too.
  // Its progress goes out as the `settings` event's `account`.
  app.post("/api/luckystats/login", async (req, res) => {
    const r = await luckyAccount.login();
    res.status(r.ok ? 200 : 409).json(r);
  });

  app.post("/api/luckystats/login/cancel", (req, res) => {
    luckyAccount.cancel();
    res.json({ ok: true });
  });

  app.post("/api/luckystats/logout", (req, res) => {
    const r = luckyAccount.logout();
    if (r.ok) console.log("[luckystats] Logged out");
    res.status(r.ok ? 200 : 409).json(r);
  });

  // Whether start.gg is linked on the LuckyStats account — after linking it there.
  app.post("/api/luckystats/startgg", async (req, res) => {
    if (!luckyAccount.key) return res.status(409).json({ ok: false, error: "Not logged in to LuckyStats" });
    res.json({ ok: true, startgg: await luckyAccount.checkStartgg() });
  });

  // Slippi Launcher's replay folders on this PC, the likeliest first.
  app.get("/api/settings/launcher", (req, res) => {
    res.json(launcherFolders());
  });

  // Sets keep queuing, nothing is sent. The dock has no key for it yet.
  app.post("/api/replays/pause", (req, res) => {
    const paused = req.body?.paused;
    if (typeof paused !== "boolean") return res.status(400).json({ ok: false, error: "paused must be true or false" });
    const r = settings.setUploadsPaused(paused);
    if (!r.ok) return res.status(500).json(r);
    console.log(`[replays] Uploads ${paused ? "paused" : "resumed"}`);
    res.json({ ok: true, paused });
  });
}

module.exports = { register };
