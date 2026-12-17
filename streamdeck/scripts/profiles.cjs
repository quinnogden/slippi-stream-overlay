/**
 * profiles.cjs — lays out the two stream profiles' keys (docs/STREAM-DECK.md).
 *
 *   node streamdeck/scripts/profiles.cjs           (with the Stream Deck app closed)
 *
 * Finds the profiles "Hundred Acres" and "Bair Necessities" in Stream Deck's
 * own profile folder (ProfilesV3: make them first in the app, with their pages
 * in the order of pages.js) and writes every page's keys from LAYOUTS below,
 * replacing what's there. Hundred Acres' scene row and its Videos folder are
 * copied from the "MeleeTournament" profile, images included, when it's there.
 *
 * This is the profiles' starting layout. Once they're bundled with the plugin
 * and installed, the operator's edits in the Stream Deck app are the live copy:
 * don't run this over them.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");

const ROOT = path.join(process.env.APPDATA || "", "Elgato", "StreamDeck", "ProfilesV3");
const PLUGIN = { Name: "Slippi Dock", UUID: "com.hundredacres.slippidock", Version: "1.0.0.0" };
const TITLE_STYLE = { FontFamily: "", FontSize: 12, FontStyle: "", FontUnderline: false, OutlineThickness: 2, ShowTitle: true, TitleAlignment: "middle", TitleColor: "#ffffff" };

// ── The layouts: [row][col], top row first. "—" is an empty key. ─────────────
// d:<command> a Dock key (commands.js); scene:<OBS scene>|<title> an OBS scene key
// (to preview, like MeleeTournament's: its key for that scene, picture and all,
// when it has one); folder:<name> a folder from FOLDERS; copy:<name>
// MeleeTournament's folder of that name, whole; back the folder's way out.

const HA_TOP = ["scene:Game|Game", "scene:Player|Player", "scene:ReplayScene|Replay", "scene:Commentators|Comms", "folder:More"];
const BAIR_TOP = ["d:bairGameplay", "d:bairPlayerTv", "d:bairBracket", "d:bairCasters", "d:bairReplay"];

const LAYOUTS = {
  "Hundred Acres": [
    { name: "Game", keys: [HA_TOP,
      ["d:leftPlus", "d:swapSides", "d:statsToggle", "d:saveClip", "d:rightPlus"],
      ["d:leftMinus", "d:swapPorts", "d:start", "d:report", "d:rightMinus"]] },
    { name: "Replay", keys: [HA_TOP,
      ["d:clipsBack", "d:clipsNext", "d:clipsSlower", "d:clipsNormal", "d:clipsFaster"],
      ["d:clipsClear", "d:saveClip", "—", "—", "—"]] },
    { name: "Bracket", keys: [HA_TOP,
      ["d:camAuto", "d:camPrev", "d:camLive", "d:camNext", "d:viewUpNext"],
      ["d:viewWinners", "d:viewLosers", "d:viewTop8", "d:viewTop16", "d:viewFull"]] },
    { name: "Talk", keys: [HA_TOP,
      ["d:statsToggle", "d:saveClip", "—", "—", "copy:Videos"],
      ["—", "—", "—", "—", "—"]] },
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

/** Hundred Acres' More folder: the scenes off the top row, and the memes. */
const FOLDERS = {
  More: [["back", "scene:Bracket|Bracket", "scene:Starting Soon Stages|Starting\nSoon", "scene:Sponsor|Sponsor", "scene:PlayerRoom|Room"],
    ["scene:DesktopView|Desktop", "copy:Videos", "—", "—", "—"],
    ["—", "—", "—", "—", "—"]],
};

// ── Writing ──────────────────────────────────────────────────────────────────

const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const writeJson = (f, j) => fs.writeFileSync(f, JSON.stringify(j));

function findProfile(name) {
  for (const d of fs.readdirSync(ROOT)) {
    const m = path.join(ROOT, d, "manifest.json");
    if (fs.existsSync(m) && readJson(m).Name === name) return path.join(ROOT, d);
  }
  return null;
}

function dockKey(command) {
  return { ActionID: randomUUID(), LinkedTitle: false, Name: "Dock key", Plugin: PLUGIN, Resources: null,
    Settings: { command }, State: 0, States: [{ ...TITLE_STYLE }, { ...TITLE_STYLE }], UUID: "com.hundredacres.slippidock.key" };
}
function obsScene(scene, title) {
  return { ActionID: randomUUID(), LinkedTitle: true, Name: "Scene", Plugin: { Name: "OBS Studio", UUID: "com.elgato.obsstudio", Version: "3.0.3.31" }, Resources: null,
    Settings: { scene, target: "preview" }, State: 0, States: [{ ...TITLE_STYLE, FontSize: 13, Title: title }, {}], UUID: "com.elgato.obsstudio.scene" };
}
function folderKey(child, title, image) {
  return { ActionID: randomUUID(), LinkedTitle: true, Name: "Create Folder", Plugin: { Name: "Create Folder", UUID: "com.elgato.streamdeck.profile.openchild", Version: "1.0" }, Resources: null,
    Settings: { ProfileUUID: child.toLowerCase() }, State: 0, States: [{ ...TITLE_STYLE, FontSize: 14, Title: title, ...(image ? { Image: image } : {}) }], UUID: "com.elgato.streamdeck.profile.openchild" };
}
const backKey = () => ({ ActionID: randomUUID(), LinkedTitle: true, Name: "Parent Folder", Plugin: { Name: "Open Parent Folder", UUID: "com.elgato.streamdeck.profile.backtoparent", Version: "1.0" },
  Resources: null, Settings: {}, State: 0, States: [{}], UUID: "com.elgato.streamdeck.profile.backtoparent" });

/** A copied action's images go into the page's own Images folder. */
function copyImages(action, fromDir, toDir) {
  for (const st of action.States || []) {
    if (!st.Image) continue;
    fs.mkdirSync(path.join(toDir, "Images"), { recursive: true });
    fs.copyFileSync(path.join(fromDir, st.Image), path.join(toDir, st.Image));
  }
}

function build(profileName) {
  const dir = findProfile(profileName);
  if (!dir) throw new Error(`No profile named "${profileName}": make it in the Stream Deck app first`);
  const manifest = readJson(path.join(dir, "manifest.json"));
  const layout = LAYOUTS[profileName];
  const pages = manifest.Pages.Pages;
  if (pages.length !== layout.length) throw new Error(`"${profileName}" has ${pages.length} pages; it needs ${layout.length}`);

  const melee = findProfile("MeleeTournament");
  const meleeHome = melee && path.join(melee, "Profiles", readJson(path.join(melee, "manifest.json")).Pages.Pages[0].toUpperCase());
  const meleeTop = meleeHome ? readJson(path.join(meleeHome, "manifest.json")).Controllers[0].Actions : {};

  // Folders are regenerated each run: remove any page folder that isn't a page or the pinned page.
  const keep = new Set([...pages, manifest.Pages.Default].map((p) => p.toUpperCase()));
  for (const d of fs.readdirSync(path.join(dir, "Profiles"))) if (!keep.has(d.toUpperCase())) fs.rmSync(path.join(dir, "Profiles", d), { recursive: true });

  const folders = {};
  function folder(name) {
    if (folders[name]) return folders[name];
    const id = randomUUID().toUpperCase();
    folders[name] = id;
    writePage(path.join(dir, "Profiles", id), "", FOLDERS[name]);
    return id;
  }
  const copies = {};
  function copyFolder(name) {
    // MeleeTournament's folder of this name, whole: its keys, images and back key. Once per profile.
    if (name in copies) return copies[name];
    const top = Object.values(meleeTop).find((a) => a.UUID === "com.elgato.streamdeck.profile.openchild" && (a.States[0].Title || "") === name);
    if (!top) return null;
    const id = randomUUID().toUpperCase();
    fs.cpSync(path.join(melee, "Profiles", top.Settings.ProfileUUID.toUpperCase()), path.join(dir, "Profiles", id), { recursive: true });
    return (copies[name] = { id, image: top.States[0].Image, from: meleeHome, top });
  }

  function action(spec, pageDir) {
    if (spec === "—") return null;
    const [kind, arg] = [spec.slice(0, spec.indexOf(":")), spec.slice(spec.indexOf(":") + 1)];
    if (spec === "back") return backKey();
    if (kind === "d") return dockKey(arg);
    if (kind === "scene") {
      const [scene, title] = arg.split("|");
      const a = Object.values(meleeTop).find((x) => x.UUID === "com.elgato.obsstudio.scene" && x.Settings.scene === scene);
      if (!a) return obsScene(scene, title);
      const copy = { ...JSON.parse(JSON.stringify(a)), ActionID: randomUUID(), State: 0 };
      if (copy.States[0].Title) copy.States[0].Title = title;   // a picture with its label in it keeps no title
      copyImages(copy, meleeHome, pageDir);
      return copy;
    }
    if (kind === "folder") return folderKey(folder(arg), `${arg} ▸`);
    if (kind === "copy") {
      const c = copyFolder(arg);
      if (!c) return null;
      const key = folderKey(c.id, c.top.States[0].Title);
      if (c.image) { key.States[0].Image = c.image; copyImages(key, c.from, pageDir); }
      return key;
    }
    throw new Error(`Unknown key "${spec}"`);
  }

  function writePage(pageDir, name, rows) {
    fs.mkdirSync(pageDir, { recursive: true });
    const Actions = {};
    rows.forEach((row, r) => row.forEach((spec, c) => { const a = action(spec, pageDir); if (a) Actions[`${c},${r}`] = a; }));
    writeJson(path.join(pageDir, "manifest.json"), { Controllers: [{ Actions, Type: "Keypad" }], Icon: "", Name: name });
  }

  layout.forEach((page, i) => writePage(path.join(dir, "Profiles", pages[i].toUpperCase()), page.name, page.keys));
  manifest.Pages.Current = pages[0];
  writeJson(path.join(dir, "manifest.json"), manifest);
  console.log(`${profileName}: ${layout.length} pages written (${dir})`);
}

if (require.main === module) {
  for (const name of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(LAYOUTS)) build(name);
}

module.exports = { LAYOUTS, FOLDERS };
