/**
 * headless.js - shut a headless Edge/Chrome down for real and delete its throwaway profile.
 *
 * proc.kill() isn't enough: the spawned process isn't always the browser. When it isn't, the
 * browser outlives the script, its profile can't be deleted, and it stays in %TEMP% at up to
 * 1 GB a run. Browser.close over DevTools reaches whichever process owns the port.
 */
"use strict";

const fs = require("fs");
const path = require("path");

// Without these, Edge downloads hundreds of MB of components into every new profile.
const QUIET = ["--no-first-run", "--disable-component-update", "--disable-background-networking"];

/** port: the --remote-debugging-port; leave it out when that was 0 (read from the profile). */
async function closeBrowser(proc, profile, port) {
  let timer;
  try {
    port ||= +fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split(/\s+/)[0];
    const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2000) });
    const ws = new WebSocket((await res.json()).webSocketDebuggerUrl);
    await new Promise((ok) => {
      timer = setTimeout(ok, 5000);
      ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: "Browser.close" }));
      ws.onclose = ws.onerror = ok;
    });
  } catch {}
  clearTimeout(timer);
  proc.kill();
}

/** Never throws, but says so when a folder is left behind: that means a browser is still running. */
async function removeDir(dir) {
  try {
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch (e) {
    console.warn(`left behind (${e.code}): ${dir}`);
  }
}

module.exports = { QUIET, closeBrowser, removeDir };
