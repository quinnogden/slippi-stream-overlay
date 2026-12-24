/**
 * profiles.cjs — lays out the two stream profiles' keys (docs/STREAM-DECK.md).
 *
 *   node streamdeck/scripts/profiles.cjs           (with the Stream Deck app closed)
 *   node streamdeck/scripts/profiles.cjs --wiis    (the same; for a deck that's in use)
 *
 * Finds the profiles "Hundred Acres" and "Bair Necessities" in Stream Deck's
 * own profile folder (ProfilesV3: make them first in the app, with their pages
 * in the order of pages.js) and writes every page's keys from LAYOUTS below,
 * replacing what's there. Every key not drawn by the plugin (OBS scene keys,
 * folders, Back) gets a picture drawn the plugin's way (src/key-art.js); the
 * Videos folder is copied from the "MeleeTournament" profile, whole.
 *
 * This is the profiles' starting layout. Once they're bundled with the plugin
 * and installed, the operator's edits in the Stream Deck app are the live copy:
 * don't run this over them. --wiis is for them: it changes no key that's there,
 * and adds Hundred Acres' Several page as its fifth and the Wiis' keys in the
 * empty places of its More folders.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");
const { keyArt } = require("../src/key-art.js");

const ROOT = path.join(process.env.APPDATA || "", "Elgato", "StreamDeck", "ProfilesV3");
const PLUGIN = { Name: "Slippi Dock", UUID: "com.hundredacres.slippidock", Version: "1.0.0.0" };
const TITLE_STYLE = { FontFamily: "", FontSize: 16, FontStyle: "", FontUnderline: false, OutlineThickness: 2, ShowTitle: true, TitleAlignment: "middle", TitleColor: "#ffffff" };

// ── The layouts: [row][col], top row first. "—" is an empty key. ─────────────
// d:<command> a Dock key (commands.js); scene:<OBS scene>|<title> an OBS scene key
// (to preview, on the scene picture); source:<OBS scene>|<source>|<title> an OBS key
// that shows and hides that source in that scene (MeleeTournament's Player Info);
// folder:<name> a folder from FOLDERS; copy:<name> MeleeTournament's folder of that
// name, whole; back the folder's way out.

const HA_TOP = ["scene:Game|Game", "scene:Player|Player", "scene:ReplayScene|Replay", "scene:Commentators|Comms", "folder:More"];
const BAIR_TOP = ["d:bairGameplay", "d:bairPlayerTv", "d:bairBracket", "d:bairCasters", "d:bairReplay"];

const LAYOUTS = {
  "Hundred Acres": [
    { name: "Game", keys: [HA_TOP,
      ["d:leftPlus", "d:swapSides", "d:statsToggle", "d:saveClip", "d:rightPlus"],
      // Reset score and Player info, as on MeleeTournament, where the −1 keys were (the operator's call, 2026-12-17).
      ["d:clearScore", "d:swapPorts", "d:start", "d:report", "source:Player|PlayerTSH|Player\nInfo"]] },
    { name: "Replay", keys: [HA_TOP,
      ["d:clipsBack", "d:clipsNext", "d:clipsSlower", "d:clipsNormal", "d:clipsFaster"],
      ["d:clipsClear", "d:saveClip", "—", "—", "—"]] },
    { name: "Bracket", keys: [HA_TOP,
      ["d:camAuto", "d:camPrev", "d:camLive", "d:camNext", "d:viewUpNext"],
      ["d:viewWinners", "d:viewLosers", "d:viewTop8", "d:viewTop16", "d:viewFull"]] },
    { name: "Talk", keys: [HA_TOP,
      ["d:statsToggle", "d:saveClip", "—", "—", "copy:Videos"],
      ["—", "—", "—", "—", "—"]] },
    // Two to four Wiis on stream (docs/SEVERAL-WIIS.md): a column each, the big one over the small ones.
    { name: "Several", keys: [HA_TOP,
      ["d:bigMain", "d:bigSide", "d:bigSide2", "d:bigSide3", "d:several"],
      ["d:smallMain", "d:smallSide", "d:smallSide2", "d:smallSide3", "d:autoOverlay"]] },
  ],
  "Bair Necessities": [
    { name: "Gameplay", keys: [BAIR_TOP,
      ["d:leftPlus", "d:swapSides", "d:statsToggle", "d:saveClip", "d:rightPlus"],
      ["d:leftMinus", "d:swapPorts", "d:start", "d:report", "d:rightMinus"]] },
    { name: "Player TV", keys: [BAIR_TOP,
      ["d:tvBoth", "d:tvLeft", "d:tvRight", "d:tvRoom", "d:statsToggle"],
      ["d:leftPlus", "d:swapSides", "d:saveClip", "d:report", "d:rightPlus"]] },
    { name: "Bracket", keys: [BAIR_TOP,
      ["d:camAuto", "d:camPrev", "d:camLive", "d:camNext", "d:viewUpNext"],
      ["d:viewWinners", "d:viewLosers", "d:viewTop8", "d:viewTop16", "d:bairSoon"]] },
    { name: "Casters", keys: [BAIR_TOP,
      ["d:castersCam", "d:castersRoom", "d:statsToggle", "d:saveClip", "—"],
      ["d:bairSoon", "d:bairDen", "—", "—", "—"]] },
    { name: "Replay", keys: [BAIR_TOP,
      ["d:clipsBack", "d:clipsNext", "d:clipsSlower", "d:clipsNormal", "d:clipsFaster"],
      ["d:clipsClear", "d:saveClip", "d:bairSoon", "d:bairDen", "—"]] },
    { name: "Starting Soon", keys: [BAIR_TOP,
      ["d:soonModeAuto", "d:soonModeSoon", "d:soonModeBrb", "d:soonModeThanks", "d:soonModeCredits"],
      ["d:soonCards", "d:soonVideo", "d:soonRoom", "d:bairDen", "—"]] },
    { name: "Den", keys: [BAIR_TOP,
      ["d:bairSoon", "—", "—", "—", "—"],
      ["—", "—", "—", "—", "—"]] },
  ],
};

/** Hundred Acres' More folder: the scenes off the top row, the memes, and which Wii is on stream. */
const FOLDERS = {
  More: [["back", "scene:Bracket|Bracket", "scene:Starting Soon Stages|Starting\nSoon", "scene:Sponsor|Sponsor", "scene:PlayerRoom|Room"],
    ["scene:DesktopView|Desktop", "copy:Videos", "—", "d:autoCam", "d:autoOverlay"],
    ["d:airMain", "d:airSide", "d:airSide2", "d:airSide3", "d:several"]],
};

// ── Writing ──────────────────────────────────────────────────────────────────

const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const writeJson = (f, j) => fs.writeFileSync(f, JSON.stringify(j));

function findProfile(name, root = ROOT) {
  for (const d of fs.readdirSync(root)) {
    const m = path.join(root, d, "manifest.json");
    if (fs.existsSync(m) && readJson(m).Name === name) return path.join(root, d);
  }
  return null;
}

function dockKey(command) {
  return { ActionID: randomUUID(), LinkedTitle: false, Name: "Dock key", Plugin: PLUGIN, Resources: null,
    Settings: { command }, State: 0, States: [{ ...TITLE_STYLE }, { ...TITLE_STYLE }], UUID: "com.hundredacres.slippidock.key" };
}
// ── The keys' pictures: drawn like the plugin draws its own (src/key-art.js), the
// text in the picture and the title hidden. Scene keys sit on the operator's scene
// picture: the light-blue one on air (the OBS plugin's state 0, as on MeleeTournament's
// keys), the navy one otherwise.
const IMGS = path.join(__dirname, "..", "com.hundredacres.slippidock.sdPlugin", "imgs");
const png = (f) => "data:image/png;base64," + fs.readFileSync(path.join(IMGS, f)).toString("base64");
const SCENE_PICS = { idle: png("scene-idle.png"), live: png("scene-live.png") };
const NO_TITLE = { ...TITLE_STYLE, ShowTitle: false, Title: "" };

/** Writes a key picture into the page's Images folder; returns its path there. */
function picture(pageDir, art) {
  const name = `Images/${randomUUID().replace(/-/g, "").toUpperCase()}.svg`;
  fs.mkdirSync(path.join(pageDir, "Images"), { recursive: true });
  fs.writeFileSync(path.join(pageDir, name), decodeURIComponent(art.slice(art.indexOf(",") + 1)));
  return name;
}

function obsScene(scene, title, pageDir, plugin) {
  const pic = (lit) => picture(pageDir, keyArt({ tone: "scene", title, lit, scene: SCENE_PICS }));
  return { ActionID: randomUUID(), LinkedTitle: false, Name: "Scene", Plugin: plugin || { Name: "OBS Studio", UUID: "com.elgato.obsstudio", Version: "3.0.3.31" }, Resources: null,
    Settings: { scene, target: "preview" }, State: 1, States: [{ ...NO_TITLE, Image: pic(true) }, { ...NO_TITLE, Image: pic(false) }], UUID: "com.elgato.obsstudio.scene" };
}
/** Shows and hides a source in a scene. Lit (filled) is the source showing: the OBS plugin's state 0. */
function obsSource(scene, item, title, pageDir, from) {
  const pic = (lit) => picture(pageDir, keyArt({ tone: "stats", title, lit }));
  const settings = from ? { ...from.Settings } : { icon: "browser", scene, sceneitemname: item, sceneitemscene: scene, toplevelscene: scene };
  return { ActionID: randomUUID(), LinkedTitle: false, Name: "Source Visibility", Plugin: (from && from.Plugin) || { Name: "OBS Studio", UUID: "com.elgato.obsstudio", Version: "3.0.3.31" }, Resources: null,
    Settings: settings, State: 0, States: [{ ...NO_TITLE, Image: pic(true) }, { ...NO_TITLE, Image: pic(false) }], UUID: "com.elgato.obsstudio.source" };
}
function folderKey(child, title, pageDir) {
  return { ActionID: randomUUID(), LinkedTitle: false, Name: "Create Folder", Plugin: { Name: "Create Folder", UUID: "com.elgato.streamdeck.profile.openchild", Version: "1.0" }, Resources: null,
    Settings: { ProfileUUID: child.toLowerCase() }, State: 0, States: [{ ...NO_TITLE, Image: picture(pageDir, keyArt({ tone: "nav", title })) }], UUID: "com.elgato.streamdeck.profile.openchild" };
}
const backKey = (pageDir) => ({ ActionID: randomUUID(), LinkedTitle: false, Name: "Parent Folder", Plugin: { Name: "Open Parent Folder", UUID: "com.elgato.streamdeck.profile.backtoparent", Version: "1.0" },
  Resources: null, Settings: {}, State: 0, States: [{ ...NO_TITLE, Image: picture(pageDir, keyArt({ tone: "nav", title: "◀\nBack" })) }], UUID: "com.elgato.streamdeck.profile.backtoparent" });

function open(profileName, root) {
  const dir = findProfile(profileName, root);
  if (!dir) throw new Error(`No profile named "${profileName}": make it in the Stream Deck app first`);
  return { dir, manifest: readJson(path.join(dir, "manifest.json")), layout: LAYOUTS[profileName] };
}

/** What writes a page's keys into the profile at `dir`, each folder key with a folder of its own. */
function writer(dir, root) {
  const melee = findProfile("MeleeTournament", root);
  const meleeHome = melee && path.join(melee, "Profiles", readJson(path.join(melee, "manifest.json")).Pages.Pages[0].toUpperCase());
  const meleeTop = meleeHome ? readJson(path.join(meleeHome, "manifest.json")).Controllers[0].Actions : {};

  // Every folder key gets a folder of its own: Stream Deck keeps a folder's key
  // only on the first page that links to it and drops the others on install.
  function folder(name) {
    const id = randomUUID().toUpperCase();
    writePage(path.join(dir, "Profiles", id), "", FOLDERS[name]);
    return id;
  }
  function copyFolder(name) {
    // MeleeTournament's folder of this name, whole: its keys, images and back key.
    const top = Object.values(meleeTop).find((a) => a.UUID === "com.elgato.streamdeck.profile.openchild" && (a.States[0].Title || "") === name);
    if (!top) return null;
    const id = randomUUID().toUpperCase();
    fs.cpSync(path.join(melee, "Profiles", top.Settings.ProfileUUID.toUpperCase()), path.join(dir, "Profiles", id), { recursive: true });
    return { id, top };
  }

  function action(spec, pageDir) {
    if (spec === "—") return null;
    const [kind, arg] = [spec.slice(0, spec.indexOf(":")), spec.slice(spec.indexOf(":") + 1)];
    if (spec === "back") return backKey(pageDir);
    if (kind === "d") return dockKey(arg);
    if (kind === "scene") {
      const [scene, title] = arg.split("|");
      // MeleeTournament's OBS plugin version, when it has a scene key (the picture is the shared one).
      const a = Object.values(meleeTop).find((x) => x.UUID === "com.elgato.obsstudio.scene");
      return obsScene(scene, title, pageDir, a && a.Plugin);
    }
    if (kind === "source") {
      const [scene, item, title] = arg.split("|");
      // MeleeTournament's own key for this source, when it has one: its settings carry OBS's item id.
      const from = Object.values(meleeTop).find((x) => x.UUID === "com.elgato.obsstudio.source" && x.Settings.scene === scene && x.Settings.sceneitemname === item);
      return obsSource(scene, item, title, pageDir, from);
    }
    if (kind === "folder") return folderKey(folder(arg), `${arg} ▸`, pageDir);
    if (kind === "copy") {
      const c = copyFolder(arg);
      if (!c) return null;
      return folderKey(c.id, `${c.top.States[0].Title || arg} ▸`, pageDir);
    }
    throw new Error(`Unknown key "${spec}"`);
  }

  function writePage(pageDir, name, rows) {
    // Every picture on a page is drawn here: the last run's go, or they pile up in the export.
    fs.rmSync(path.join(pageDir, "Images"), { recursive: true, force: true });
    fs.mkdirSync(pageDir, { recursive: true });
    const Actions = {};
    rows.forEach((row, r) => row.forEach((spec, c) => { const a = action(spec, pageDir); if (a) Actions[`${c},${r}`] = a; }));
    writeJson(path.join(pageDir, "manifest.json"), { Controllers: [{ Actions, Type: "Keypad" }], Icon: "", Name: name });
  }

  return { writePage };
}

function build(profileName, root = ROOT) {
  const { dir, manifest, layout } = open(profileName, root);
  const pages = manifest.Pages.Pages;
  if (pages.length !== layout.length) throw new Error(`"${profileName}" has ${pages.length} pages; it needs ${layout.length}`);

  // Folders are regenerated each run: remove any page folder that isn't a page or the pinned page.
  const keep = new Set([...pages, manifest.Pages.Default].map((p) => p.toUpperCase()));
  for (const d of fs.readdirSync(path.join(dir, "Profiles"))) if (!keep.has(d.toUpperCase())) fs.rmSync(path.join(dir, "Profiles", d), { recursive: true });

  const { writePage } = writer(dir, root);
  layout.forEach((page, i) => writePage(path.join(dir, "Profiles", pages[i].toUpperCase()), page.name, page.keys));
  manifest.Pages.Current = pages[0];
  writeJson(path.join(dir, "manifest.json"), manifest);
  console.log(`${profileName}: ${layout.length} pages written (${dir})`);
}

/**
 * The Wiis' keys on a deck that's laid out already: the Several page after its
 * four, and the More folders' Wii keys where they have nothing. No key that's
 * there is changed, and a second run adds nothing.
 */
function addWiis(profileName = "Hundred Acres", root = ROOT) {
  const { dir, manifest, layout } = open(profileName, root);
  const pages = manifest.Pages.Pages;
  const pageDir = (id) => path.join(dir, "Profiles", id.toUpperCase());
  const at = layout.findIndex((p) => p.name === "Several");
  const nameOf = (id) => { try { return readJson(path.join(pageDir(id), "manifest.json")).Name; } catch { return null; } };
  if (pages[at] && nameOf(pages[at]) === layout[at].name) return { already: true, pages: pages.length, keys: 0 };
  if (pages.length !== at) throw new Error(`"${profileName}" has ${pages.length} pages, not the ${at} it came with: add the Several page by hand, and its number to the page table (docs/STREAM-DECK.md)`);

  // The More folders first, before the new page brings one of its own.
  let keys = 0;
  for (const id of fs.readdirSync(path.join(dir, "Profiles"))) {
    const file = path.join(pageDir(id), "manifest.json");
    const page = readJson(file);
    const Actions = (page.Controllers[0] && page.Controllers[0].Actions) || {};
    const has = (what) => Object.values(Actions).some(what);
    if (!has((a) => a.UUID === "com.elgato.streamdeck.profile.backtoparent") || !has((a) => a.UUID === "com.elgato.obsstudio.scene" && a.Settings.scene === "PlayerRoom")) continue;
    FOLDERS.More.forEach((row, r) => row.forEach((spec, c) => {
      if (!spec.startsWith("d:") || Actions[`${c},${r}`]) return;
      Actions[`${c},${r}`] = dockKey(spec.slice(2));
      keys++;
    }));
    writeJson(file, page);
  }

  const id = randomUUID();
  writer(dir, root).writePage(pageDir(id), layout[at].name, layout[at].keys);
  pages.push(id);
  writeJson(path.join(dir, "manifest.json"), manifest);
  console.log(`${profileName}: the Several page added as page ${pages.length}, and ${keys} keys in the More folders (${dir})`);
  return { pages: pages.length, keys };
}

if (require.main === module) {
  if (process.argv.includes("--wiis")) addWiis();
  else for (const name of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(LAYOUTS)) build(name);
}

module.exports = { LAYOUTS, FOLDERS, build, addWiis };
