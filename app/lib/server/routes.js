/**
 * The operator's HTTP surface: the dock page and every /api/* route.
 *
 * The routes are grouped by what they act on, one file each under api/. The
 * dock is the only browser client of /api/*; everything start.gg is called
 * server-side.
 */

const path    = require("path");
const express = require("express");

const API = ["status", "scoreboard", "crew", "event", "players", "casters", "clipper", "replays", "hands-off", "set-stats", "setup", "bair-soon", "settings", "wii-network", "wii-link", "dock-layout"].map((name) => require(`./api/${name}`));

/**
 * @param {import("express").Express} app
 * @param {object} deps — {
 *   publicDir, iconsDir, store, event, playerDb, savedCrews, clipperSettings, obs,
 *   refreshControlStatus, clipperSnapshot, reportCurrentSet, startCurrentSet, replays, setStats,
 *   swapPorts, switchSides, reresolvePorts, settleEarlier, gameLive, saveClip, clipTv, obsScene, playerStatsSnapshot,
 *   setupInfo, overlaysDir, emit, settings, settingsView, wiiNetwork, wiiLink,
 *   dockLayout
 * }
 */
function registerRoutes(app, deps) {
  const dockDir = path.join(deps.publicDir, "dock");

  // The dock. `/` and the old control panel's `/control` lead here, so an OBS
  // dock or a phone bookmark from before the dock still lands somewhere.
  app.get(["/", "/control"], (req, res) => res.redirect("/dock"));
  app.get(["/dock", "/dock/"], (req, res) => res.sendFile(path.join(dockDir, "index.html")));
  app.use("/dock", express.static(dockDir, { index: false, redirect: false }));

  const routed = catchRejections(app);
  for (const api of API) api.register(routed, deps);

  // A route that threw answers the dock with what went wrong, as JSON like
  // every refusal, rather than Express's HTML page or a request left hanging.
  app.use("/api", (err, req, res, next) => {
    console.error(`[api] ${req.method} ${req.originalUrl} failed: ${err?.stack ?? err}`);
    if (res.headersSent) return next(err);
    res.status(500).json({ ok: false, error: `The app hit an error: ${err?.message ?? err}` });
  });
}

/**
 * Express 4 hears a handler that throws, but not an async one that rejects:
 * its request hangs and the rejection goes unheard. Each handler registered
 * through this passes a rejection on to the error handler.
 */
function catchRejections(app) {
  const wrap = (h) => (typeof h !== "function" || h.length > 3 ? h : (req, res, next) => {
    const r = h(req, res, next);
    if (typeof r?.catch === "function") r.catch(next);
  });
  return new Proxy(app, {
    get(target, prop) {
      const v = Reflect.get(target, prop);
      if (typeof v !== "function") return v;
      // app.get(name) with nothing else reads a setting.
      if (["get", "post", "put", "delete", "patch"].includes(prop)) {
        return (route, ...handlers) => (handlers.length ? v.call(target, route, ...handlers.map(wrap)) : v.call(target, route));
      }
      return v.bind(target);
    },
  });
}

module.exports = { registerRoutes };
