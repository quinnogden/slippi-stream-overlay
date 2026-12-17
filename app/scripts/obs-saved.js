/**
 * obs-saved.js — the input names an OBS build script was given, kept per
 * OBS scene collection.
 *
 * Each event has a collection of its own (docs/OBS.md, the two events), with
 * its own cameras and its own clip feed, so names saved while one was loaded
 * are wrong in the other. The file is { collections: { "<collection>": {…} } }.
 * A file from before this (the names at the top level) is kept as `legacy`
 * and read for any collection that hasn't saved its own yet.
 */
"use strict";

const fs = require("fs");
const path = require("path");

function load(file) {
  if (!fs.existsSync(file)) return {};
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  if (raw && typeof raw === "object" && raw.collections) return raw;
  return Object.keys(raw || {}).length ? { legacy: raw, collections: {} } : {};
}

/** The names saved for `collection`, else the legacy ones, else none. */
function readSaved(file, collection) {
  const f = load(file);
  return { ...((f.collections && f.collections[collection]) || f.legacy || {}) };
}

/** Save `names` for `collection`, keeping every other collection's (and the legacy ones). */
function writeSaved(file, collection, names) {
  const f = load(file);
  const out = { ...(f.legacy ? { legacy: f.legacy } : {}), collections: { ...(f.collections || {}), [collection]: names } };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
}

module.exports = { readSaved, writeSaved };
