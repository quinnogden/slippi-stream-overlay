/**
 * dock-key.js — the Dock key: one action, its command picked in its settings
 * (commands.js), drawn from the app's state on every change.
 *
 * Settings per key: { command, liveTitle } — liveTitle (default on) lets the
 * plugin write the title (the tag and score, a channel's banked clips); off,
 * the operator's own title in the Stream Deck app stays.
 *
 * Looks: every key's image is drawn here (key-art.js), its text in it: the
 * colour of what kind of key it is, filled when lit, dim while it can't be
 * pressed (offline, Bair off, not startable…); a Bair channel on the
 * operator's scene picture (imgs/scene-idle.png, scene-live.png — their
 * MeleeTournament scene keys'). State 1 when lit, 0 otherwise, as before.
 * A press it can't send shows the alert; a confirm key's first press asks
 * ("Sure?") for 3s and only a second press in that time sends it.
 */
import streamDeck, { SingletonAction } from "@elgato/streamdeck";
import { COMMANDS, GROUPS, byId, look, question } from "./commands.js";
import { PAGE_NAMES, DEFAULT_PAGES, PROFILES } from "./pages.js";
import { keyArt } from "./key-art.js";
import { readFileSync } from "node:fs";

export const ACTION_UUID = "com.hundredacres.slippidock.key";
const CONFIRM_MS = 3000;

// The scene pictures, beside bin/ in the plugin's folder. Missing: scene keys draw like the rest.
const pic = (f) => {
  try { return "data:image/png;base64," + readFileSync(new URL(`../imgs/${f}`, import.meta.url)).toString("base64"); } catch { return null; }
};
const SCENE = (() => { const idle = pic("scene-idle.png"), live = pic("scene-live.png"); return idle && live ? { idle, live } : null; })();

export class DockKey extends SingletonAction {
  manifestId = ACTION_UUID;

  /** @param {{ link: ReturnType<import("./app-link.js").createAppLink>, log: any }} deps */
  constructor({ link, log }) {
    super();
    this.link = link;
    this.log = log;
    this.settings = new Map();   // action id → settings
    this.drawn = new Map();      // action id → the last look, so an unchanged key isn't redrawn
    this.armed = new Map();      // action id → a confirm key's first press: { timer, asks }
    this.busy = new Set();       // action ids with a request still out
    link.onChange(() => this.drawAll());
  }

  onWillAppear(ev) {
    this.settings.set(ev.action.id, ev.payload.settings || {});
    this.drawn.delete(ev.action.id);
    if (ev.action.isKey()) this.draw(ev.action);
  }
  onWillDisappear(ev) {
    this.drawn.delete(ev.action.id);
    this.disarm(ev.action.id);
  }
  disarm(id) {
    clearTimeout(this.armed.get(id)?.timer);
    this.armed.delete(id);
    this.drawn.delete(id);
  }
  onDidReceiveSettings(ev) {
    this.settings.set(ev.action.id, ev.payload.settings || {});
    this.drawn.delete(ev.action.id);
    if (ev.action.isKey()) this.draw(ev.action);
  }

  /** The settings panel asks for the command list (the panel can't import commands.js). */
  onSendToPlugin(ev) {
    if (ev.payload && ev.payload.event === "getCommands") {
      // The panel that sent this is the one showing: streamDeck.ui answers it (actions have no such method).
      streamDeck.ui.sendToPropertyInspector({
        event: "commands",
        pages: Object.keys(PAGE_NAMES).map((p) => ({ key: p, profile: PROFILES[p], pages: PAGE_NAMES[p].map(([name, label]) => ({ name, label, page: DEFAULT_PAGES[p][name] })) })),
        groups: GROUPS.map((g) => ({ label: g, items: COMMANDS.filter((c) => c.group === g).map((c) => ({ value: c.id, label: c.label + (c.confirm === true ? " (press twice)" : "") })) })),
      }).catch(() => {});
    }
  }

  drawAll() {
    for (const a of this.actions) if (a.isKey()) this.draw(a);
  }

  draw(action) {
    const s = this.settings.get(action.id) || {};
    const l = look(byId(s.command), this.link.state, this.link.connected);
    const armed = this.armed.has(action.id);
    const title = armed ? this.armed.get(action.id).asks : l.title;
    const live = s.liveTitle !== false || armed || l.off === "offline" || l.off === "unset" || l.off === "series";
    const key = JSON.stringify([title, live, l.lit, l.off, armed]);
    if (this.drawn.get(action.id) === key) return;
    this.drawn.set(action.id, key);
    const cmd = byId(s.command);
    action.setState(l.lit ? 1 : 0).catch(() => {});
    // The text is in the image; the key's own title is blank, or the operator's with Live title off.
    action.setImage(keyArt({ tone: cmd ? cmd.tone : "nav", title: live ? title : null, lit: l.lit, off: l.off, armed, scene: SCENE })).catch(() => {});
    action.setTitle(live ? "" : undefined).catch(() => {});
  }

  async onKeyDown(ev) {
    const id = ev.action.id;
    const s = this.settings.get(id) || ev.payload.settings || {};
    const cmd = byId(s.command);
    const l = look(cmd, this.link.state, this.link.connected);
    if (l.off) { ev.action.showAlert().catch(() => {}); return; }
    const asks = question(cmd, this.link.state);
    if (asks && !this.armed.has(id)) {
      this.armed.set(id, { asks, timer: setTimeout(() => { this.disarm(id); this.draw(ev.action); }, CONFIRM_MS) });
      this.draw(ev.action);
      return;
    }
    if (this.armed.has(id)) { this.disarm(id); this.draw(ev.action); }
    // One request per key at a time: a second press while the first is out
    // (a slow report) would send it twice.
    if (this.busy.has(id)) return;
    this.busy.add(id);
    const { path, body } = cmd.send(this.link.state);
    const r = await this.link.post(path, body).finally(() => this.busy.delete(id));
    if (!r.ok) {
      this.log.warn(`[key] ${cmd.id}: ${r.error}`);
      ev.action.showAlert().catch(() => {});
    } else if (!cmd.lit) {
      ev.action.showOk().catch(() => {});
    }
  }
}
