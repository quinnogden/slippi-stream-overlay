/**
 * The combo clipper's settings, master switch and test button, and OBS's
 * (the connection and health settings live with the clipper's: one socket).
 */

/**
 * @param {import("express").Express} app
 * @param {object} deps — { clipperSettings, obs, obsClose, refreshControlStatus, clipperSnapshot, saveClip, clipTv,
 *   bairChannels, autoChannel, playerTvCams, castersCam, syncBair }
 */
function register(app, { clipperSettings, obs, obsClose, refreshControlStatus, clipperSnapshot, saveClip, clipTv, obsScene, bairChannels, autoChannel, playerTvCams, castersCam, syncBair = () => {} }) {
  app.get("/api/clipper", (req, res) => {
    res.json({ ok: true, ...clipperSnapshot() });
  });

  app.post("/api/clipper/settings", (req, res) => {
    const result = clipperSettings.save(req.body ?? {});
    // Apply either way: save() returns ok:false when only the disk write failed,
    // and the operator's change should still take effect for this session.
    obs.applySettings();
    clipTv?.sync();   // the break scene may have changed
    obsScene?.publish();   // …and with it the Stream Deck's replay page
    refreshControlStatus();
    res.json(result);
  });

  app.post("/api/clipper/toggle", (req, res) => {
    const enabled = req.body?.enabled;
    if (typeof enabled !== "boolean") {
      return res.status(400).json({ ok: false, error: "enabled (boolean) required" });
    }
    const result = clipperSettings.save({ enabled });
    obs.applySettings();
    refreshControlStatus();
    res.json(result);
  });

  // The Bair channel row and its hotkeys (lib/bair/channels.js): { channel: "gameplay" | "playerTv" | "bracket" | "casters" | "replay" | "den" }.
  app.post("/api/bair/channel", (req, res) => {
    res.json(bairChannels ? bairChannels.change(String(req.body?.channel ?? "")) : { ok: false, error: "No Bair channels" });
  });
  // The channel row's Auto switch (lib/bair/auto-channel.js): { on: bool }.
  app.post("/api/bair/auto", (req, res) => {
    res.json(autoChannel ? autoChannel.set(req.body?.on) : { ok: false, error: "No Bair channels" });
  });
  // The player TV's glass (lib/bair/player-tv-cams.js): { view: "both" | "left" | "right" | "room" }.
  app.post("/api/bair/tv", (req, res) => {
    res.json(playerTvCams ? playerTvCams.setView(String(req.body?.view ?? "")) : { ok: false, error: "No player TV" });
  });
  // TOSHIBAIR's glass (lib/bair/casters-cam.js): { room: bool }, the room camera or the casters'.
  app.post("/api/bair/casters-tv", (req, res) => {
    res.json(castersCam ? castersCam.setRoom(req.body?.room === true) : { ok: false, error: "No commentary TV" });
  });

  // An overlay in OBS that failed to load never retries: press its Refresh.
  app.post("/api/obs/refresh-source", async (req, res) => {
    const inputName = req.body?.inputName;
    if (typeof inputName !== "string" || !inputName) {
      return res.status(400).json({ ok: false, error: "inputName required" });
    }
    const result = await obs.refreshBrowserSource(inputName);
    refreshControlStatus();
    res.json(result);
  });

  // Everything that can be wrong with what OBS shows of the app, at once: every overlay
  // refreshed, and Bair's cameras and scenes asked for again.
  app.post("/api/obs/reload-overlays", async (_req, res) => {
    const result = await obs.reloadOverlays();
    syncBair();
    refreshControlStatus();
    res.json(result);
  });

  // Close OBS without the freeze (lib/obs-close.js). Answers once OBS has gone; a dock inside OBS goes with it.
  app.post("/api/obs/close", async (_req, res) => {
    const result = await obsClose.close();
    refreshControlStatus();
    res.json(result);
  });

  // The problems bar's other fixes (lib/obs-health.js): a camera or the game capture
  // black or frozen, and a scene's overlay switched off in OBS.
  app.post("/api/obs/restart-input", async (req, res) => {
    const inputName = req.body?.inputName;
    if (typeof inputName !== "string" || !inputName) return res.status(400).json({ ok: false, error: "inputName required" });
    res.json(await obs.restartInput(inputName));
  });
  app.post("/api/obs/show-source", async (req, res) => {
    const { scene, source } = req.body ?? {};
    if (typeof scene !== "string" || typeof source !== "string" || !scene || !source) return res.status(400).json({ ok: false, error: "scene and source required" });
    res.json(await obs.setSceneItemsEnabled(scene, { [source]: true }));
  });

  // The clips' queue (lib/clips/clip-tv.js): the dock's ◀ ▶, speed keys, the two Clears and their Undo, and whether the last 20 play off air.
  app.post("/api/clips/step", async (req, res) => {
    const by = Number(req.body?.by);
    if (by !== 1 && by !== -1) return res.status(400).json({ ok: false, error: "by: 1 or -1" });
    res.json(clipTv ? await clipTv.step(by) : { ok: false, error: "No clip player" });
  });
  app.post("/api/clips/speed", async (req, res) => {
    res.json(clipTv ? await clipTv.setSpeed(req.body?.speed) : { ok: false, error: "No clip player" });
  });
  const clearRoute = (run) => (req, res) => {
    const list = req.body?.list ?? "queue";
    if (list !== "queue" && list !== "recent") return res.status(400).json({ ok: false, error: "list: queue or recent" });
    res.json(clipTv ? run(list) : { ok: false, error: "No clip player" });
  };
  app.post("/api/clips/clear", clearRoute((list) => (list === "recent" ? clipTv.clearRecent() : clipTv.clear())));
  app.post("/api/clips/clear/undo", clearRoute((list) => clipTv.undoClear(list)));
  app.post("/api/clips/loop", (req, res) => {
    const on = req.body?.on;
    if (typeof on !== "boolean") return res.status(400).json({ ok: false, error: "on: true or false" });
    res.json(clipTv ? clipTv.setLoop(on) : { ok: false, error: "No clip player" });
  });

  // A clip of the feed's buffer, by hand: also what proves the whole OBS chain
  // (websocket → the feed's buffer → file) at a venue before the bracket starts.
  app.post("/api/clipper/save", async (req, res) => {
    const clip = await saveClip();
    res.json({ ok: clip.ok, error: clip.error ?? null, clip });
  });
}

module.exports = { register };
