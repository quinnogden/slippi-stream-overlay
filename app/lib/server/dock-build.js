/**
 * dock-build.js — which version of the dock this app serves: a hash of the page
 * and the scripts it loads, read once at boot. Sent to every dock as it
 * connects (overlay/channel.js `build`), so a dock left open across an update
 * reloads itself: its old keys may call routes the app no longer has.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

/** @param {{ dockDir: string, overlaysDir: string }} dirs @returns {string|null} null when the page can't be read */
function dockBuild({ dockDir, overlaysDir }) {
  try {
    const page = fs.readFileSync(path.join(dockDir, "index.html"));
    const hash = crypto.createHash("sha1").update(page);
    for (const [, url] of String(page).matchAll(/(?:src|href)="(\/(?:dock|o)\/[^"]+\.(?:js|css))"/g)) {
      const file = url.startsWith("/dock/") ? path.join(dockDir, url.slice(6)) : path.join(overlaysDir, url.slice(3));
      if (url !== "/o/theme.css") hash.update(fs.readFileSync(file)); // the theme's switch reloads what it has to
    }
    return hash.digest("hex").slice(0, 12);
  } catch (err) {
    console.warn(`[dock] couldn't read its version (${err.message}): an open dock won't reload itself after an update`);
    return null;
  }
}

module.exports = { dockBuild };
