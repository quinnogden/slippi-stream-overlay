/**
 * dock-key.js — the Dock key: one action, its command picked in its settings
 * (commands.js), drawn from the app's state on every change.
 *
 * Settings per key: { command, liveTitle } — liveTitle (default on) lets the
 * plugin write the title (the tag and score, a channel's banked clips); off,
 * the operator's own title in the Stream Deck app stays.
 *
 * Looks: state 1 when lit, 0 otherwise (the operator can give each state an
 * image of their own); a dim image while it can't be pressed (offline, Bair
 * off, not startable…), cleared back to the state's image once it can.
 * A press it can't send shows the alert; a confirm key's first press reads
 * "Sure?" for 3s and only a second press in that time sends it.
 */
import { SingletonAction } from "@elgato/streamdeck";
import { COMMANDS, GROUPS, byId, look } from "./commands.js";
import { PAGE_NAMES, DEFAULT_PAGES, PROFILES } from "./pages.js";

export const ACTION_UUID = "com.hundredacres.slippidock.key";
const CONFIRM_MS = 3000;

const svg = (fill, ink) => "data:image/svg+xml;charset=utf8," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144"><rect width="144" height="144" rx="0" fill="${fill}"/>` +
  `<rect x="6" y="6" width="132" height="132" rx="14" fill="none" stroke="${ink}" stroke-width="4" stroke-dasharray="10 8"/></svg>`);
const DIM = { disabled: svg("#15161a", "#34363d"), series: svg("#15161a", "#34363d"), unset: svg("#15161a", "#5a5d66"), offline: svg("#2a0d10", "#7a2a31") };

export class DockKey extends SingletonAction {
  manifestId = ACTION_UUID;

  /** @param {{ link: ReturnType<import("./app-link.js").createAppLink>, log: any }} deps */
  constructor({ link, log }) {
    super();
    this.link = link;
    this.log = log;
    this.settings = new Map();   // action id → settings
    this.drawn = new Map();      // action id → the last look, so an unchanged key isn't redrawn
    this.armed = new Map();      // action id → the timer of a confirm key's first press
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
    clearTimeout(this.armed.get(ev.action.id));
    this.armed.delete(ev.action.id);
  }
  onDidReceiveSettings(ev) {
    this.settings.set(ev.action.id, ev.payload.settings || {});
    this.drawn.delete(ev.action.id);
    if (ev.action.isKey()) this.draw(ev.action);
  }

  /** The settings panel asks for the command list (the panel can't import commands.js). */
  onSendToPlugin(ev) {
    if (ev.payload && ev.payload.event === "getCommands") {
      ev.action.sendToPropertyInspector({
        event: "commands",
        pages: Object.keys(PAGE_NAMES).map((p) => ({ key: p, profile: PROFILES[p], pages: PAGE_NAMES[p].map(([name, label]) => ({ name, label, page: DEFAULT_PAGES[p][name] })) })),
        groups: GROUPS.map((g) => ({ label: g, items: COMMANDS.filter((c) => c.group === g).map((c) => ({ value: c.id, label: c.label + (c.confirm ? " (press twice)" : "") })) })),
      });
    }
  }

  drawAll() {
    for (const a of this.actions) if (a.isKey()) this.draw(a);
  }

  draw(action) {
    const s = this.settings.get(action.id) || {};
    const l = look(byId(s.command), this.link.state, this.link.connected);
    const armed = this.armed.has(action.id);
    const title = armed ? "Sure?" : l.title;
    const live = s.liveTitle !== false || armed || l.off === "offline" || l.off === "unset" || l.off === "series";
    const key = JSON.stringify([title, live, l.lit, l.off]);
    if (this.drawn.get(action.id) === key) return;
    this.drawn.set(action.id, key);
    action.setState(l.lit ? 1 : 0).catch(() => {});
    action.setImage(l.off ? DIM[l.off] : undefined).catch(() => {});
    if (live) action.setTitle(title).catch(() => {});
    else action.setTitle(undefined).catch(() => {});
  }

  async onKeyDown(ev) {
    const id = ev.action.id;
    const s = this.settings.get(id) || ev.payload.settings || {};
    const cmd = byId(s.command);
    const l = look(cmd, this.link.state, this.link.connected);
    if (l.off) { ev.action.showAlert(); return; }
    if (cmd.confirm && !this.armed.has(id)) {
      this.armed.set(id, setTimeout(() => { this.armed.delete(id); this.drawn.delete(id); this.draw(ev.action); }, CONFIRM_MS));
      this.draw(ev.action);
      return;
    }
    if (this.armed.has(id)) { clearTimeout(this.armed.get(id)); this.armed.delete(id); this.drawn.delete(id); this.draw(ev.action); }
    // One request per key at a time: a second press while the first is out
    // (a slow report) would send it twice.
    if (this.busy.has(id)) return;
    this.busy.add(id);
    const { path, body } = cmd.send(this.link.state);
    const r = await this.link.post(path, body).finally(() => this.busy.delete(id));
    if (!r.ok) {
      this.log.warn(`[key] ${cmd.id}: ${r.error}`);
      ev.action.showAlert();
    } else if (!cmd.lit) {
      ev.action.showOk();
    }
  }
}
