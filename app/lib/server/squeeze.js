/**
 * squeeze.js — gzips what's sent to another device: the dock is 830 KB on a
 * phone's first load and after each update, 230 KB squeezed. Nothing on this PC
 * is (OBS's sources and docks): there it would only cost processor time.
 */
"use strict";

const zlib = require("zlib");

const TEXT = /^(text\/|application\/(json|javascript)|image\/svg)/;
const isHere = (req) => /^(::1|(::ffff:)?127\.)/.test(req.socket.remoteAddress ?? "");

/** @param {{ here?: (req: object) => boolean }} [o] — here: the tests' */
const squeeze = ({ here = isHere } = {}) => (req, res, next) => {
  if (req.method !== "GET" || req.headers.range || here(req) || !/\bgzip\b/.test(req.headers["accept-encoding"] ?? "")) return next();
  const write = res.write.bind(res);
  const end = res.end.bind(res);
  let gz; // null: sent as it is
  function begin() {
    if (gz !== undefined) return;
    gz = null;
    if (res.headersSent || res.statusCode !== 200 || !TEXT.test(res.getHeader("Content-Type") ?? "") || res.getHeader("Content-Encoding")) return;
    gz = zlib.createGzip();
    res.vary("Accept-Encoding");
    res.setHeader("Content-Encoding", "gzip");
    res.removeHeader("Content-Length");
    gz.on("data", (b) => {
      if (write(b)) return;
      gz.pause();
      res.once("drain", () => gz.resume());
    });
    gz.on("end", () => end());
    res.on("close", () => gz.destroy());
  }
  res.write = (chunk, ...more) => {
    begin();
    if (!gz) return write(chunk, ...more);
    const room = gz.write(chunk, ...more);
    if (!room) gz.once("drain", () => res.emit("drain")); // what's piping a file in waits on `res`
    return room;
  };
  res.end = (chunk, ...more) => {
    begin();
    if (!gz) return end(chunk, ...more);
    gz.end(chunk, ...more);
    return res;
  };
  next();
};

module.exports = { squeeze };
