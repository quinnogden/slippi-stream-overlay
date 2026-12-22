/**
 * log-file.js — everything the app prints, also kept in app/data/logs/, one
 * file a day (app-YYYY-MM-DD.log), the last KEEP of them.
 *
 * The window start.bat opens is the only other record, and it's gone once it's
 * closed: after a bad night this is what says which game wasn't recorded, or
 * why the app went down. Written synchronously, so the last line before a
 * crash is in it. A disk that can't be written is ignored: the log is never
 * worth stopping the app for.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { format } = require("util");

const KEEP = 14;
const NAME = /^app-\d{4}-\d\d-\d\d\.log$/;

const two = (n) => String(n).padStart(2, "0");
const dayOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const timeOf = (d) => `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;

/** Copy console.log/info/warn/error into `dir`. */
function keepLog(dir, { target = console, now = () => new Date() } = {}) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const old = fs.readdirSync(dir).filter((f) => NAME.test(f)).sort().slice(0, -KEEP);
    for (const f of old) fs.unlinkSync(path.join(dir, f));
  } catch { /* see above */ }
  for (const level of ["log", "info", "warn", "error"]) {
    const print = target[level].bind(target);
    target[level] = (...args) => {
      print(...args);
      try {
        const t = now();
        const mark = level === "warn" ? " !" : level === "error" ? " !!" : "";
        fs.appendFileSync(path.join(dir, `app-${dayOf(t)}.log`), `${timeOf(t)}${mark} ${format(...args)}\n`);
      } catch { /* see above */ }
    };
  }
}

module.exports = { keepLog, KEEP };
