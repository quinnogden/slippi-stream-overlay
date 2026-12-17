/**
 * plugin.js — Slippi Dock (docs/STREAM-DECK.md).
 *
 * Connects to the app (app-link.js), runs the Dock key (dock-key.js), and
 * keeps every 15-key Stream Deck on the page the scene on air wants
 * (pages.js): always, from any profile or folder (the operator's rule),
 * at every change of what's on air — never on every update, so a deck moved
 * off by hand stays until the next scene change. Nothing pulls
 * while the app or OBS can't say what's on air.
 *
 * Global settings: { port, pages } — the app's port (default 5001) and the
 * page table, set from any Dock key's settings panel.
 */
import streamDeck, { DeviceType } from "@elgato/streamdeck";
import { createAppLink } from "./app-link.js";
import { DockKey } from "./dock-key.js";
import { follower, DEFAULT_PAGES } from "./pages.js";

const log = streamDeck.logger;
streamDeck.logger.setLevel("info");

let globals = { port: 5001, pages: DEFAULT_PAGES };
const link = createAppLink({ port: globals.port, log });
streamDeck.actions.registerAction(new DockKey({ link, log }));

const pull = follower();
let online = false;
function follow() {
  // Back in touch with the app (or OBS): go to the scene's page again, wherever the deck is.
  if (online !== link.connected) { online = link.connected; pull.reset(); }
  if (!link.connected) return;
  const want = pull.next({ series: link.state.series, scene: link.state.scene, bair: link.state.bair }, globals.pages);
  if (!want) return;
  for (const device of streamDeck.devices) {
    if (device.type !== DeviceType.StreamDeck || !device.isConnected) continue;
    log.info(`[follow] ${device.name}: ${want.profile}, page ${want.page + 1}`);
    streamDeck.profiles.switchToProfile(device.id, want.profile, want.page).catch((err) => log.error(`[follow] switch failed: ${err}`));
  }
}
link.onChange(follow);
// A deck plugged in, or the app back after a restart: go to the scene's page again.
streamDeck.devices.onDeviceDidConnect(() => { pull.reset(); follow(); });

function useGlobals(g) {
  const port = Number(g && g.port);
  globals = {
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 5001,
    pages: (g && g.pages) || DEFAULT_PAGES,
  };
  link.setPort(globals.port);
  pull.reset();
  follow();
}
streamDeck.settings.onDidReceiveGlobalSettings((ev) => useGlobals(ev.settings));

streamDeck.connect().then(async () => {
  try { useGlobals(await streamDeck.settings.getGlobalSettings()); } catch (err) { log.error(`[plugin] global settings: ${err}`); }
});
