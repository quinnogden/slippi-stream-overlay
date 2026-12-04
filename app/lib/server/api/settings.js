/**
 * The Setup tab's Accounts & folders card (lib/settings.js): the keys and
 * folders saved from the dock, and where Slippi Launcher keeps replays.
 *
 * A secret goes one way: the dock sends it, and only ever gets back whether
 * it's set, where from, and its last four characters.
 */

const { launcherFolders } = require("../../slippi-launcher");

/**
 * @param {import("express").Express} app
 * @param {object} deps — { settings, settingsView: () => object, replays }
 */
function register(app, { settings, settingsView, replays }) {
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
      return res.status(409).json({ ok: false, error: "A set is still uploading with the current key — wait for it (or cancel it on the Replays tab), then change the key" });
    }
    const r = settings.save(values);
    if (!r.ok) return res.status(400).json(r);
    if (r.changed.length) console.log(`[settings] Saved from the dock: ${r.changed.join(", ")}`);
    res.json({ ok: true, changed: r.changed, ...settingsView() });
  });

  // Slippi Launcher's replay folders on this PC, the likeliest first.
  app.get("/api/settings/launcher", (req, res) => {
    res.json(launcherFolders());
  });

  // The Replays tab's switch: sets keep queuing, nothing is sent.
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
