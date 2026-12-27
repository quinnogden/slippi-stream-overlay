/**
 * wii-keeper-build.js — what the app and the Wii link's own program
 * (wii-keeper.js) have to agree on: the pipe they talk over, and which code
 * each is running. An app that was updated finds the last one's program still
 * going, and has to replace it.
 */
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

/** Everything the program runs. */
const FILES = ["wii-keeper.js", "wii-keeper-build.js", "wii-engine.js", "wii-client.js", "wii-writer.js", "wii-relay.js", "late-frames.js", "../slippi.js", "../atomic-file.js", "../log-file.js"];

const hash = (parts) => {
  const h = crypto.createHash("sha256");
  for (const p of parts) h.update(p);
  return h.digest("hex").slice(0, 16);
};

const buildOf = () => hash([process.version, require("@slippi/slippi-js/package.json").version, ...FILES.map((f) => fs.readFileSync(path.join(__dirname, f)))]);

/** One per data folder, so a second copy of the app has its own. */
const pipeOf = (liveFile) => `\\\\.\\pipe\\slippi-dock-wii-${hash([path.resolve(liveFile).toLowerCase()])}`;

/** Calls `hear` with each line of JSON that comes down `sock`. */
function onLines(sock, hear) {
  let rest = "";
  sock.setEncoding("utf8");
  sock.on("data", (s) => {
    const lines = (rest + s).split("\n");
    rest = lines.pop();
    for (const l of lines) if (l) hear(JSON.parse(l));
  });
}
const sendLine = (sock, o) => { if (sock && !sock.destroyed) sock.write(JSON.stringify(o) + "\n"); };

module.exports = { FILES, buildOf, pipeOf, onLines, sendLine };
