/**
 * side-setup-check.js — preflight's look at the Wiis beside Main (docs/WII.md,
 * "More than one Wii"): each one's folder and nickname, and everything
 * side-setup-obs.js made for them still being in OBS. Reads only.
 *
 * Both answer with rows: { status: "PASS" | "WARN" | "FAIL" | "INFO", label, detail, fix? }.
 * Node built-ins only: preflight runs before `npm install` does.
 */
"use strict";

const path = require("path");

const SCRIPT = "node app/scripts/side-setup-obs.js --dry-run (then without it)";
const nickOf = (folder) => path.basename(path.resolve(folder));
const list = (names) => names.map((n) => `"${n}"`).join(", ");

/**
 * @param {object} o
 * @param {object} o.was — data/setups.json as Setups.read() gives it
 * @param {string|null} o.mainFolder — SLP_FOLDER
 * @param {(dir: string) => boolean} o.exists
 * @param {boolean} [o.bair] — the series is Bair Necessities
 * @param {boolean} [o.link] — the app's own Wii link is on
 */
function checkWiis({ was, mainFolder, exists, bair = false, link = false }) {
  const friendlies = (name) => ({ status: "WARN", label: name, detail: "a friendlies setup: its games aren't scored, named or reported", fix: "In the dock, on its tab: Back to sets" });
  const mainOff = was.main?.tracking === false && !bair ? [friendlies("Main")] : [];
  if (!was.sides.length) return [...mainOff, { status: "INFO", label: "Wiis", detail: "Main only (the dock's Settings, Wii, Side setups adds another)" }];
  const rows = [...mainOff];
  const all = [...(mainFolder ? [{ name: "Main", folder: mainFolder }] : []), ...was.sides];
  for (const s of was.sides) {
    const nick = nickOf(s.folder);
    // Its window in OBS and its folder both go by the nickname: with two the same, one Wii's game is shown as the other's.
    const twin = all.find((x) => x !== s && nickOf(x.folder).toLowerCase() === nick.toLowerCase());
    if (twin) rows.push({ status: "FAIL", label: s.name, detail: `it and ${twin.name} are both called ${nick}, so the app can't tell them apart`, fix: "Give each Wii its own nickname in its Slippi settings and in the Launcher, then pick its new folder in Settings, Wii, Side setups" });
    else if (!exists(s.folder)) rows.push({ status: "WARN", label: s.name, detail: `its folder isn't there: ${s.folder}. None of its games are followed`, fix: "Connect it in the Slippi Launcher, which makes the folder, or pick another in Settings, Wii, Side setups" });
    else if (!s.tracking) rows.push(friendlies(s.name));
    else rows.push({ status: "PASS", label: s.name, detail: `${nick}${s.station ? `, station ${s.station}` : ""}, reads ${s.folder}` });
  }
  if (link) rows.push({ status: "WARN", label: "Wiis", detail: "the app's own Wii link is on, so only Main runs", fix: "Turn it off in Settings, Wii, Wiis" });
  else if (bair) rows.push({ status: "INFO", label: "Wiis", detail: "Bair Necessities runs Main alone; the others are back with Hundred Acres" });
  return rows;
}

/**
 * @param {object} o
 * @param {object} o.was — as above
 * @param {object} o.names — side-setup-obs.json's, for the scene collection OBS has open ({} when the script never ran on it)
 * @param {string} o.collection
 * @param {string} o.feed — the clip feed's scene
 * @param {(request: string, data?: object) => Promise<object>} o.call — obs-websocket's
 */
async function checkWiisInObs({ was, names, collection, feed, call }) {
  if (!was.sides.length) return [];
  if (!names.wiis) return [{ status: "WARN", label: "Wiis in OBS", detail: `"${collection}" isn't set up for them, so only Main can go on stream`, fix: SCRIPT }];
  const rows = [];
  const warn = (label, detail, fix = SCRIPT) => rows.push({ status: "WARN", label, detail, fix });
  const scenes = new Map(); // scene → its sources, or null when OBS has no such scene
  const sourcesOf = async (sceneName) => {
    if (!scenes.has(sceneName)) scenes.set(sceneName, await call("GetSceneItemList", { sceneName }).then((r) => r.sceneItems.map((i) => i.sourceName), () => null));
    return scenes.get(sceneName);
  };

  const added = was.sides.filter((s) => !names.wiis[s.id]);
  if (added.length) warn("Wiis in OBS", `${added.map((s) => s.name).join(" and ")} added since the script last ran, so OBS has no picture of ${added.length > 1 ? "them" : "it"}`);

  const wiis = ["main", ...was.sides.map((s) => s.id)].map((id) => names.wiis[id]).filter(Boolean);
  const all = wiis.flatMap((w) => [w.picture, w.sound, ...(w.also ?? [])]).filter(Boolean);
  const want = new Map([[names.gameScene, all], [names.game, []], ...(names.multi ? [[names.multi.scene, all]] : [])]);
  for (const { scene, source } of [...(names.noCam?.hide ?? []), ...(names.noCam?.show ?? [])]) want.set(scene, [...(want.get(scene) ?? []), source]);
  const before = rows.length;
  for (const [scene, sources] of want) {
    const has = await sourcesOf(scene);
    const gone = has && sources.filter((s) => !has.includes(s));
    if (!has) warn("Wiis in OBS", `there's no scene "${scene}" any more`, `Rename it back in OBS, or ${SCRIPT}`);
    else if (gone.length) warn("Wiis in OBS", `"${scene}" has lost ${list(gone)}`, `Rename it back in OBS, or ${SCRIPT}`);
  }
  if (rows.length === before && !added.length) rows.push({ status: "PASS", label: "Wiis in OBS", detail: `every picture and sound is there${names.multi ? ", and the scene for several" : ""}` });
  if (!names.multi) warn("Several Wiis", "OBS has no scene for them yet");
  if (!names.noCam) warn("No camera", "OBS isn't set up to show a Wii without the player camera yet");

  const inFeed = await sourcesOf(feed);
  const unclipped = inFeed ? wiis.map((w) => w.picture).filter((p) => !inFeed.includes(p)) : [];
  if (unclipped.length) warn("Clips", `"${feed}" has no ${list(unclipped)}, so clips can't show that Wii's game`);

  // Main's own sound is an item of its own: with its picture bringing it too, it's heard twice.
  const main = await call("GetInputSettings", { inputName: names.wiis.main.picture }).then((r) => r.inputSettings, () => null);
  if (main?.capture_audio) warn("Main's sound", `"${names.wiis.main.picture}" has Capture Audio ticked again, so its game is heard twice, and under another Wii's`, "Untick it in the capture's properties in OBS");
  return rows;
}

module.exports = { checkWiis, checkWiisInObs };
