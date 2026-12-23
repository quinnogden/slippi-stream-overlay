/**
 * SHINEY, the Starting Soon TV (lib/bair/soon.js), from the dock's Soon blocks:
 * its glass and title, the main screen's, lower third's and credits' rows,
 * the uploaded pictures and the break video.
 */
"use strict";

const express = require("express");
const { MAX_BYTES } = require("../../bair/soon");

/**
 * @param {import("express").Express} app
 * @param {object} deps — { bairSoon }
 */
function register(app, { bairSoon }) {
  // { mode?: "auto" | "soon" | "brb" | "thanks" | "credits", glass?: "cards" | "video" | "room" }
  app.post("/api/bair/soon", (req, res) => res.json(bairSoon.set(req.body ?? {})));

  // `list` is "screen", "lines" or "credits". Without an id the row is added at the end.
  app.post("/api/bair/soon/item", (req, res) => res.json(bairSoon.saveItem(req.body ?? {})));
  app.post("/api/bair/soon/item/skip", (req, res) => res.json(bairSoon.skipItem(req.body ?? {})));
  app.post("/api/bair/soon/item/show", (req, res) => res.json(bairSoon.showItem(req.body ?? {})));
  app.post("/api/bair/soon/item/remove", (req, res) => res.json(bairSoon.removeItem(req.body ?? {})));
  app.post("/api/bair/soon/order", (req, res) => res.json(bairSoon.order(req.body ?? {})));
  app.post("/api/bair/soon/list", (req, res) => res.json(bairSoon.setList(req.body ?? {})));

  // The picture's bytes as the body; its file name in X-File-Name (URI-encoded). An item's save attaches it.
  app.post("/api/bair/soon/picture", express.raw({ type: () => true, limit: MAX_BYTES + 1 }), (req, res) => {
    let name = "";
    try { name = decodeURIComponent(req.get("X-File-Name") ?? ""); } catch { /* a bad name is just no name */ }
    res.json(bairSoon.addPicture(Buffer.isBuffer(req.body) ? req.body : null, name));
  });

  app.get("/api/bair/soon/videos", (req, res) => res.json(bairSoon.videos()));
  // { file?, loop?, show? }
  app.post("/api/bair/soon/video", (req, res) => res.json(bairSoon.setVideo(req.body ?? {})));
}

module.exports = { register };
