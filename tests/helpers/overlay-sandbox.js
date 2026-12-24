/**
 * overlay-sandbox.js — run a real overlay page headlessly, fed by the real
 * overlay channel.
 *
 * Loads `overlays/<page>/index.html` into a small fake DOM (parsed from the
 * page's own markup, so a selector the script uses has to exist in the page),
 * runs the scripts the page lists — overlay-client.js included — in a `vm`,
 * and connects the page's socket to a channel built on fakeIo(). A test then
 * drives the store and the channel exactly as the app does and asserts on
 * what the page drew.
 *
 * What it does NOT do: lay anything out. There is no cascade and no geometry
 * (every element is 200px wide with 100px of content, so fitText never
 * shrinks). innerHTML parses markup with the same parser. Animations finish on a timer, `timeScale` × their real length, so
 * their ordering is a browser's: a cancelled one never finishes. Events are
 * delivered to the element's own listeners only — nothing bubbles but the
 * focusout of a blur() — and
 * fire(el, type) is how a test clicks or types. It answers "did the script do
 * the right thing", never "does it look right".
 *
 * The dock (app/public/dock/) runs here too: pass `htmlFile`, a
 * `resolve` for its /dock/ scripts, and a `fetch` that reaches the app.
 *
 *   const { io, nsps } = fakeIo();
 *   createOverlayChannel({ io, store });
 *   const page = await loadOverlay({ page: "side-panel", nsps });
 *   page.window.SidePanel.rotator;    // whatever the page exposes
 *   page.$(".tournament-name").textContent;
 */

const fs   = require("fs");
const path = require("path");
const vm   = require("vm");

const { resolveOverlayPath } = require("../../app/lib/server/overlays");

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const OVERLAYS = path.join(REPO_ROOT, "overlays");
const SOCKET_IO = "/socket.io/socket.io.js";
const VOID = new Set(["meta", "link", "img", "br", "hr", "input", "source"]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Socket.io, server side, as far as lib/overlay/channel.js uses it ──────────

function fakeIo() {
  const nsps = {};
  const io = {
    emitted: [],
    emit(event, payload) { io.emitted.push([event, payload]); },
    of(name) {
      if (!nsps[name]) {
        nsps[name] = {
          sockets: new Set(),
          handlers: {},
          on(event, fn) { this.handlers[event] = fn; },
          emit(event, payload) { for (const s of this.sockets) s.deliver(event, payload); },
        };
      }
      return nsps[name];
    },
  };
  return { io, nsps };
}

// ── A fake DOM ────────────────────────────────────────────────────────────────

function camel(attr) {
  return attr.replace(/^data-/, "").replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

function makeStyle() {
  return {
    setProperty(k, v) { this[k] = String(v); },
    removeProperty(k) { delete this[k]; },
    getPropertyValue(k) { return this[k] ?? ""; },
  };
}

/** An event as a page's listener sees one. */
function makeEvent(type, props = {}) {
  return {
    type, defaultPrevented: false, target: null, currentTarget: null,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() {},
    ...props,
  };
}

/** Deliver an event to an element's listeners (click, input, change, contextmenu…). */
function fire(el, type, props = {}) {
  if (type === "click" && el.disabled) return false;
  return el.dispatchEvent(makeEvent(type, props));
}

function textNode(text) {
  return { nodeType: 3, parentNode: null, _text: String(text), get textContent() { return this._text; }, set textContent(v) { this._text = String(v); } };
}

function makeEl(doc, tag, ns = null) {
  let classes = [];
  const el = {
    nodeType: 1,
    ownerDocument: doc,
    namespaceURI: ns,
    tagName: tag.toUpperCase(),
    localName: tag.toLowerCase(),
    attrs: {},
    children: [],      // every child node, text included
    parentNode: null,
    style: makeStyle(),
    dataset: {},
    _anims: [],
    _listeners: {},
    clientWidth: 200,
    scrollWidth: 100,
    clientHeight: 100,
    scrollTop: 0,

    get className() { return classes.join(" "); },
    set className(v) { classes = String(v ?? "").split(/\s+/).filter(Boolean); },
    classList: {
      add: (...c) => { for (const x of c) if (!classes.includes(x)) classes.push(x); },
      remove: (...c) => { classes = classes.filter((x) => !c.includes(x)); },
      toggle: (c, on) => {
        const want = on === undefined ? !classes.includes(c) : Boolean(on);
        if (want) el.classList.add(c); else el.classList.remove(c);
        return want;
      },
      contains: (c) => classes.includes(c),
    },
    get id() { return el.attrs.id ?? ""; },
    set id(v) { el.attrs.id = String(v); },
    get title() { return el.attrs.title ?? ""; },
    set title(v) { el.attrs.title = String(v); },
    get placeholder() { return el.attrs.placeholder ?? ""; },
    set placeholder(v) { el.attrs.placeholder = String(v); },
    get parentElement() { return el.parentNode && el.parentNode.nodeType === 1 ? el.parentNode : null; },
    get elementChildren() { return el.children.filter((c) => c.nodeType === 1); },
    get firstElementChild() { return el.elementChildren[0] ?? null; },
    get lastElementChild() { return el.elementChildren.at(-1) ?? null; },
    contains(n) { while (n && n !== el) n = n.parentNode; return Boolean(n); },
    get firstChild() { return el.children[0] ?? null; },
    get nextSibling() { const all = el.parentNode?.children ?? []; return all[all.indexOf(el) + 1] ?? null; },
    get lastChild() { return el.children[el.children.length - 1] ?? null; },
    get previousElementSibling() {
      const sibs = el.parentNode ? el.parentNode.elementChildren : [];
      return sibs[sibs.indexOf(el) - 1] ?? null;
    },
    get textContent() { return el.children.map((c) => c.textContent).join(""); },
    set textContent(v) { el.replaceChildren(); if (v !== "" && v != null) el.appendChild(textNode(v)); },
    // Markup is parsed by the same small parser as the page (the stats popup
    // draws escaped markup this way); the dock is kept off innerHTML by dock-static.
    set innerHTML(v) { el.replaceChildren(); if (v !== "" && v != null) parseInto(doc, String(v), el); },
    // No layout: everything is 0 tall, rather than NaN in a page's sums.
    offsetHeight: 0,
    offsetTop: 0,
    set src(v) { el.attrs.src = String(v); },
    get src() { return el.attrs.src ?? ""; },

    setAttribute(k, v) {
      if (k === "class") el.className = v;
      else if (k === "hidden") el.hidden = true;
      else if (k.startsWith("data-")) el.dataset[camel(k)] = String(v);
      else el.attrs[k] = String(v);
    },
    getAttribute(k) {
      if (k === "class") return el.className || null;
      if (k.startsWith("data-")) return el.dataset[camel(k)] ?? null;
      return el.attrs[k] ?? null;
    },
    hasAttribute(k) { return el.getAttribute(k) !== null; },

    appendChild(c) {
      if (c.parentNode) c.parentNode.children.splice(c.parentNode.children.indexOf(c), 1);
      c.parentNode = el;
      el.children.push(c);
      return c;
    },
    append(...cs) { for (const c of cs) el.appendChild(typeof c === "string" ? textNode(c) : c); },
    insertBefore(c, ref) {
      if (!ref) return el.appendChild(c);
      if (c.parentNode) c.parentNode.children.splice(c.parentNode.children.indexOf(c), 1);
      c.parentNode = el;
      el.children.splice(el.children.indexOf(ref), 0, c);
      return c;
    },
    before(...cs) { for (const c of cs) el.parentNode.insertBefore(typeof c === "string" ? textNode(c) : c, el); },
    after(...cs) {
      const p = el.parentNode, next = p.children[p.children.indexOf(el) + 1] || null;
      for (const c of cs) p.insertBefore(typeof c === "string" ? textNode(c) : c, next);
    },
    get nextElementSibling() { const p = el.parentNode; return p ? p.children[p.children.indexOf(el) + 1] || null : null; },
    replaceChildren(...cs) {
      for (const c of el.children) c.parentNode = null;
      el.children = [];
      el.append(...cs);
    },
    cloneNode(deep) {
      const c = makeEl(doc, tag, ns);
      c.className = el.className;
      Object.assign(c.attrs, el.attrs);
      Object.assign(c.dataset, el.dataset);
      if (deep) for (const k of el.children) c.appendChild(k.nodeType === 1 ? k.cloneNode(true) : textNode(k.textContent));
      return c;
    },
    remove() { if (el.parentNode) { el.parentNode.children.splice(el.parentNode.children.indexOf(el), 1); el.parentNode = null; } },

    querySelector(sel) { return find(el, compile(sel), true)[0] ?? null; },
    querySelectorAll(sel) { return find(el, compile(sel), false); },
    closest(sel) {
      const c = compile(sel);
      for (let n = el; n && n.nodeType === 1; n = n.parentNode) if (matches(n, c)) return n;
      return null;
    },

    animate(keyframes, opts) {
      const total = typeof opts === "number" ? opts : (opts?.duration ?? 0) + (opts?.delay ?? 0);
      let resolve;
      let reject;
      const finished = new Promise((res, rej) => { resolve = res; reject = rej; });
      finished.catch(() => {});
      const anim = {
        keyframes, opts, playState: "running", finished, onfinish: null,
        pause() { anim.playState = "paused"; clearTimeout(timer); },
        cancel() {
          if (anim.playState !== "running" && anim.playState !== "paused") return;
          anim.playState = "idle";
          clearTimeout(timer);
          el._anims.splice(el._anims.indexOf(anim), 1);
          reject(Object.assign(new Error("The animation was cancelled"), { name: "AbortError" }));
        },
      };
      // An endless one (a roll looping) never finishes, as in a browser.
      const timer = opts?.iterations === Infinity ? null : setTimeout(() => {
        if (anim.playState !== "running") return;
        anim.playState = "finished";
        el._anims.splice(el._anims.indexOf(anim), 1);
        resolve(anim);
        if (anim.onfinish) anim.onfinish();
      }, Math.max(1, total * doc._timeScale));
      el._anims.push(anim);
      doc._animations.push({ el, anim });
      return anim;
    },
    getAnimations() { return [...el._anims]; },

    addEventListener(type, fn) { (el._listeners[type] = el._listeners[type] || []).push(fn); },
    removeEventListener(type, fn) {
      const list = el._listeners[type] || [];
      if (list.includes(fn)) list.splice(list.indexOf(fn), 1);
    },
    dispatchEvent(ev) {
      if (!ev.target) ev.target = el;
      ev.currentTarget = el;
      for (const fn of [...(el._listeners[ev.type] || [])]) fn.call(el, ev);
      return !ev.defaultPrevented;
    },
    click() { fire(el, "click"); },
    focus() { doc.activeElement = el; },
    blur() {
      if (doc.activeElement !== el) return;
      doc.activeElement = null;
      fire(el, "blur");
      for (let n = el; n && n.nodeType === 1; n = n.parentNode) fire(n, "focusout");
    },
    getBoundingClientRect() { return { left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100 }; },
  };
  // A form control starts empty, as in a browser (not undefined).
  if (["input", "select", "textarea"].includes(el.localName)) {
    el.value = "";
    el.checked = false;
    el.disabled = false;
  }
  // No 2D context — a browser may answer null too, and a page must cope.
  if (el.localName === "canvas") el.getContext = () => null;
  return el;
}

// Selectors are compiled once and cached: the dock looks the same few dozen up
// on every render, and re-parsing them was most of the suite's run time.
const SIMPLE = /[#.][\w-]+|\[[\w-]+(?:="[^"]*")?\]/g;
const COMPOUND = /^([a-z0-9-]*|\*)((?:[#.][\w-]+|\[[\w-]+(?:="[^"]*")?\])*)$/i;
const compiled = new Map();

/** One compound selector (`div.a.b#c`, `[data-x]`, `[data-x="1"]`) → a test. */
function compileCompound(compound) {
  const m = COMPOUND.exec(compound);
  if (!m) throw new Error(`overlay-sandbox: unsupported selector "${compound}"`);
  const c = { tag: m[1] && m[1] !== "*" ? m[1].toLowerCase() : null, id: null, classes: [], attrs: [] };
  for (const part of m[2].match(SIMPLE) ?? []) {
    if (part[0] === "#") c.id = part.slice(1);
    else if (part[0] === ".") c.classes.push(part.slice(1));
    else {
      const [, name, value] = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(part);
      c.attrs.push([name, value]);
    }
  }
  return c;
}

/** Descendant combinators only — all the overlays use. → [[compound, …], …] per comma. */
function compile(selector) {
  let c = compiled.get(selector);
  if (!c) {
    c = selector.split(",").map((sel) => sel.trim().split(/\s+/).map(compileCompound));
    compiled.set(selector, c);
  }
  return c;
}

function matchesCompound(el, c) {
  if (c.tag && el.localName !== c.tag) return false;
  if (c.id !== null && el.attrs.id !== c.id) return false;
  for (const k of c.classes) if (!el.classList.contains(k)) return false;
  for (const [name, value] of c.attrs) {
    const v = el.getAttribute(name);
    if (v === null || (value !== undefined && v !== value)) return false;
  }
  return true;
}

function matches(el, alternatives) {
  return alternatives.some((parts) => {
    if (!matchesCompound(el, parts[parts.length - 1])) return false;
    let n = el.parentNode;
    for (let i = parts.length - 2; i >= 0; i--) {
      while (n && n.nodeType === 1 && !matchesCompound(n, parts[i])) n = n.parentNode;
      if (!n || n.nodeType !== 1) return false;
      n = n.parentNode;
    }
    return true;
  });
}

/** Descendants of `root` matching, in document order; `first` stops at one. */
function find(root, alternatives, first) {
  const out = [];
  const walk = (n) => {
    for (const c of n.children) {
      if (c.nodeType !== 1) continue;
      if (matches(c, alternatives)) { out.push(c); if (first) return true; }
      if (walk(c)) return true;
    }
    return false;
  };
  walk(root);
  return out;
}

/** The page's markup into the fake DOM. Well-formed pages only — ours are. */
function parseInto(doc, html, root = doc.documentElement) {
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/gi;
  let m;
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1];
    if (m[1]) {
      const tag = m[1].toLowerCase();
      while (stack.length > 1 && stack.pop().localName !== tag) { /* unwind */ }
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      if (tag === "html") { stack.push(root); continue; }
      const el = makeEl(doc, tag);
      for (const a of (m[3] ?? "").matchAll(/([^\s=]+)(?:="([^"]*)")?/g)) el.setAttribute(a[1], a[2] ?? "");
      top.appendChild(el);
      if (!VOID.has(tag) && !m[4]) stack.push(el);
    } else if (m[5] && m[5].trim()) {
      top.appendChild(textNode(m[5]));
    }
  }
}

// ── A page ────────────────────────────────────────────────────────────────────

/**
 * @param {object}  opts
 * @param {string}  opts.page        folder under overlays/, e.g. "side-panel"
 * @param {object}  [opts.nsps]      fakeIo()'s namespaces, with a channel built on them;
 *                                   without, the page has no socket.io (as with highlights)
 * @param {string}  [opts.search]    the source url's query, e.g. "?view=top8"
 * @param {number}  [opts.timeScale] animation time multiplier (default 0.01)
 * @param {number}  [opts.tempo]     --motion-tempo on the root, which Overlay.motion.ms()
 *                                   reads (without, it uses TEMPO_FALLBACK, 1.5)
 */
async function loadOverlay({
  page, nsps = null, search = "", timeScale = 0.01, tempo = null,
  htmlFile = path.join(OVERLAYS, page, "index.html"),
  resolve = (src) => resolveOverlayPath(src, { overlaysDir: OVERLAYS }),
  fetch = null,
}) {
  const html = fs.readFileSync(htmlFile, "utf8");

  const doc = { _timeScale: timeScale, _animations: [], activeElement: null };
  doc.documentElement = makeEl(doc, "html");
  if (tempo != null) doc.documentElement.style.setProperty("--motion-tempo", String(tempo));
  parseInto(doc, html);
  const find = (sel) => doc.documentElement.querySelector(sel);
  Object.assign(doc, {
    get head() { return find("head"); },
    get body() { return find("body"); },
    createElement: (t) => makeEl(doc, t),
    createElementNS: (ns, t) => makeEl(doc, t, ns),
    createTextNode: (t) => textNode(t),
    getElementById: (id) => {
      const walk = (n) => {
        for (const c of n.children) {
          if (c.nodeType !== 1) continue;
          if (c.attrs.id === id) return c;
          const hit = walk(c);
          if (hit) return hit;
        }
        return null;
      };
      return walk(doc.documentElement);
    },
    querySelector: (s) => doc.documentElement.querySelector(s),
    querySelectorAll: (s) => doc.documentElement.querySelectorAll(s),
    _listeners: {},
    addEventListener: doc.documentElement.addEventListener,
    dispatchEvent: doc.documentElement.dispatchEvent,
    fonts: { status: "loaded", ready: Promise.resolve(), addEventListener() {}, forEach() {} },
    visibilityState: "visible",
  });

  // The page's side of Socket.io.
  const client = { socket: null, sent: [] };
  function io(ns, opts) {
    const handlers = {};
    const any = [];
    const serverHandlers = {};
    const socket = {
      connected: false,
      on(ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); },
      onAny(fn) { any.push(fn); },
      emit(ev, payload) {
        client.sent.push([ev, payload]);
        (serverHandlers[ev] || []).forEach((fn) => fn(payload));
      },
      receive(ev, payload) {
        const msg = payload === undefined ? undefined : JSON.parse(JSON.stringify(payload)); // over the wire
        (handlers[ev] || []).forEach((fn) => fn(msg));
        any.forEach((fn) => fn(ev, msg));
      },
    };
    // What the channel sees on its side.
    const server = {
      handshake: { auth: (opts && opts.auth) || {}, headers: {} },
      on(ev, fn) { (serverHandlers[ev] = serverHandlers[ev] || []).push(fn); },
      emit(ev, payload) { socket.receive(ev, payload); },
      deliver(ev, payload) { socket.receive(ev, payload); },
    };
    socket.connect = () => {
      const nsp = nsps?.[ns];
      if (!nsp) throw new Error(`overlay-sandbox: no channel namespace ${ns} — build the channel on fakeIo() first`);
      nsp.sockets.add(server);
      socket.connected = true;
      socket.receive("connect");
      nsp.handlers.connection(server);
    };
    client.socket = socket;
    return socket;
  }

  const storage = new Map();
  const sandbox = {
    document: doc,
    fetch: fetch ?? (() => Promise.reject(new Error("overlay-sandbox: this page was given no fetch"))),
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    // The client's "[tag] connected" chatter off; warnings and errors kept.
    console: { ...console, log() {}, info() {} },
    // reload() counts: a theme switch reloads a source rather than restyling it.
    location: { pathname: page ? `/o/${page}` : "/dock", search, reloads: 0, reload() { this.reloads++; } },
    URLSearchParams,
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
    requestAnimationFrame: (fn) => setTimeout(() => fn(Date.now()), 0),
    getComputedStyle: (el) => ({
      opacity: el.style.opacity || "1",
      transform: el.style.transform || "none",
      fontSize: el.style.fontSize || "20px",
      fontFamily: "",
      paddingLeft: "0px",
      paddingRight: "0px",
      getPropertyValue: (k) => el.style[k] ?? "",
    }),
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  const scripts = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);
  for (const src of scripts) {
    if (src === SOCKET_IO) {
      if (nsps) sandbox.io = io;
      continue;
    }
    const file = resolve(src);
    if (!file) throw new Error(`overlay-sandbox: ${page ?? htmlFile} loads ${src}, which doesn't resolve`);
    vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: path.relative(REPO_ROOT, file) });
  }

  // The fake socket connects at once and the channel answers with state:full
  // in the same call; one turn of the event loop lets what the page chained
  // on it settle.
  if (client.socket) client.socket.connect();
  await new Promise((r) => setImmediate(r));

  return {
    window: sandbox,
    document: doc,
    socket: client.socket,
    sent: client.sent,
    $: (sel) => doc.querySelector(sel),
    $$: (sel) => doc.querySelectorAll(sel),
    /** Every animation started so far: [{ el, anim }]. */
    animations: doc._animations,
  };
}

/** Every piece of text under a node, in order. */
function texts(node, out = []) {
  if (!node) return out;
  if (node.nodeType === 3) { if (node.textContent.trim()) out.push(node.textContent); return out; }
  for (const c of node.children) texts(c, out);
  return out;
}

module.exports = { loadOverlay, fakeIo, texts, sleep, fire };
