/**
 * fake-obs.js — a stand-in for OBS under the real ObsClient: scenes, their items,
 * inputs, the windows a capture can take and one program scene, kept in memory and
 * changed by the same requests obs-websocket takes. A request it doesn't know, a
 * scene or item that isn't there, and a bounds size of 0 are refused as OBS refuses them.
 *
 *   const w = hundredAcres();                 the Hundred Acres collection as it's built
 *   const obs = await connected(w);           a real ObsClient on it
 *   w.on("GameScene")                         the names of the items that are on
 *   w.before = (request, data) => {}          throw to refuse it, return a promise to be slow
 *   w.dark.add("Slippi side")                 that source has no picture
 *   w.moves = true                            a cut is a transition: the scene is only told once w.land() ends it
 *   w.plugins = OWN                           our own player's plugin is in this OBS
 *   w.drop()                                  OBS goes away: everything still waiting is lost
 *   w.did                                     every request that changes something, in order
 */
const { EventEmitter } = require("events");
const { ObsClient } = require("../../app/lib/obs-client");

const refuse = (comment, code = 600) => Object.assign(new Error(comment), { code });
const READS = /^Get/;
const AT = { positionX: 0, positionY: 0, rotation: 0, scaleX: 1, scaleY: 1, alignment: 5, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, cropToBounds: false,
  boundsType: "OBS_BOUNDS_NONE", boundsAlignment: 0, boundsWidth: 0, boundsHeight: 0, sourceWidth: 1920, sourceHeight: 1080, width: 1920, height: 1080 };

/** The title and window a mirror has, as OBS lists them. */
const mirrorWindow = (nick, version = "3.7.0") => `Faster Melee - Slippi (${version}) - Playback | JIT64 SC | Direct3D 11 | HLE | ${nick}:wxWindowNR:Slippi Dolphin.exe`;

/** A 2×2 picture, black or bright, as a screenshot comes. */
function shot(level) {
  const b = Buffer.alloc(54 + 16, level);
  b.write("BM", 0, "latin1");
  b.writeUInt32LE(54, 10); b.writeInt32LE(2, 18); b.writeInt32LE(2, 22); b.writeUInt16LE(24, 28);
  return `data:image/bmp;base64,${b.toString("base64")}`;
}

function world({ collection, program, scenes, inputs, filters = {}, windows = [] }) {
  let nextId = 100;
  const make = (source, o = {}) => ({ id: nextId++, source, enabled: o.enabled !== false, at: { ...AT, ...o.at } });
  const w = {
    collection, program, windows, inputs: structuredClone(inputs), filters: structuredClone(filters), did: [], before: null, dark: new Set(), hotkeys: [],
    scenes: Object.fromEntries(Object.entries(scenes).map(([name, items]) => [name, items.map((i) => (typeof i === "string" ? make(i) : make(i.source, i)))])),
    /** The items that are on in a scene, bottom first. */
    on: (scene) => w.scenes[scene].filter((i) => i.enabled).map((i) => i.source),
    item: (scene, source) => w.scenes[scene].find((i) => i.source === source),
    socket: null, moves: false, landing: null, plugins: [],
    land() {
      if (!w.landing) return;
      w.program = w.landing; w.landing = null;
      w.socket.emit("CurrentProgramSceneChanged", { sceneName: w.program });
      w.socket.emit("SceneTransitionEnded", { transitionName: "WebcamMove" });
    },
    drop() { w.socket.gone = true; w.socket.emit("ConnectionClosed", { code: 1006 }); },
  };
  const scene = (name) => w.scenes[name] ?? (() => { throw refuse(`No source was found by the name of \`${name}\`.`); })();
  const byId = (d) => scene(d.sceneName).find((i) => i.id === d.sceneItemId) ?? (() => { throw refuse("No scene items were found in the specified scene by that ID"); })();
  const input = (name) => w.inputs[name] ?? (() => { throw refuse(`No source was found by the name of \`${name}\`.`); })();
  const filterOf = (d) => (w.filters[d.sourceName] ??= {})[d.filterName] ?? (() => { throw refuse("No filter was found"); })();

  const answers = {
    GetVersion: () => ({}),
    GetHotkeyList: () => ({ hotkeys: ["OBSBasic.StartStreaming", ...w.hotkeys] }),
    GetSceneCollectionList: () => ({ currentSceneCollectionName: w.collection, sceneCollections: [w.collection] }),
    GetSceneList: () => ({ scenes: Object.keys(w.scenes).map((sceneName) => ({ sceneName })), currentProgramSceneName: w.program }),
    GetInputList: () => ({ inputs: Object.entries(w.inputs).map(([inputName, i]) => ({ inputName, inputKind: i.kind })) }),
    GetInputKindList: () => ({ inputKinds: ["game_capture", "wasapi_process_output_capture", "browser_source", ...w.plugins] }),
    GetVideoSettings: () => ({ baseWidth: 1920, baseHeight: 1080 }),
    GetSceneItemList: (d) => ({ sceneItems: scene(d.sceneName).map((i) => ({ sourceName: i.source, sceneItemId: i.id, sceneItemEnabled: i.enabled })) }),
    GetSceneItemId: (d) => ({ sceneItemId: (scene(d.sceneName).find((i) => i.source === d.sourceName) ?? (() => { throw refuse(`No scene items were found in the specified scene by that name or offset.`); })()).id }),
    GetSceneItemTransform: (d) => ({ sceneItemTransform: { ...byId(d).at } }),
    GetSceneItemIndex: (d) => ({ sceneItemIndex: scene(d.sceneName).indexOf(byId(d)) }),
    GetInputSettings: (d) => ({ inputSettings: { ...input(d.inputName).settings }, inputKind: input(d.inputName).kind }),
    GetInputVolume: (d) => ({ inputVolumeMul: input(d.inputName).volume ?? 1 }),
    GetInputPropertiesListPropertyItems: (d) => { input(d.inputName); return { propertyItems: w.windows.map((value) => ({ itemName: value, itemValue: value, itemEnabled: true })) }; },
    GetSourceActive: (d) => { input(d.sourceName); return { videoActive: true, videoShowing: true }; },
    GetSourceScreenshot: (d) => ({ imageData: shot(w.dark.has(d.sourceName) ? 0 : 90) }),
    GetSourceFilterList: (d) => ({ filters: Object.entries(w.filters[d.sourceName] ?? {}).map(([filterName, f]) => ({ filterName, filterKind: f.kind, filterEnabled: f.enabled !== false, filterSettings: f.settings })) }),
    GetSourceFilter: (d) => ({ filterEnabled: true, filterSettings: { ...filterOf(d).settings } }),
    SetSceneItemEnabled: (d) => { byId(d).enabled = d.sceneItemEnabled; },
    SetSceneItemTransform: (d) => {
      const t = d.sceneItemTransform;
      for (const k of ["boundsWidth", "boundsHeight"]) if (t[k] !== undefined && t[k] < 1) throw refuse(`The field value of \`${k}\` is below the minimum of \`1.000000\``, 402);
      Object.assign(byId(d).at, t);
    },
    SetSceneItemIndex: (d) => { const s = scene(d.sceneName), i = byId(d); s.splice(s.indexOf(i), 1); s.splice(d.sceneItemIndex, 0, i); },
    SetInputSettings: (d) => { Object.assign(input(d.inputName).settings, d.inputSettings); },
    SetInputVolume: (d) => { input(d.inputName).volume = d.inputVolumeMul; },
    SetSourceFilterSettings: (d) => { Object.assign(filterOf(d).settings, d.filterSettings); },
    SetSourceFilterEnabled: (d) => { filterOf(d); },
    CreateSourceFilter: (d) => { (w.filters[d.sourceName] ??= {})[d.filterName] = { kind: d.filterKind, settings: { ...d.filterSettings } }; },
    SetSceneName: (d) => {
      const { sceneName: from, newSceneName: to } = d;
      if (w.scenes[to]) throw refuse("A source already exists by that new scene name.", 601);
      w.scenes[to] = scene(from); delete w.scenes[from];
      for (const items of Object.values(w.scenes)) for (const i of items) if (i.source === from) i.source = to;
      if (w.program === from) w.program = to;
    },
    CreateScene: (d) => { w.scenes[d.sceneName] = []; },
    CreateInput: (d) => {
      if (w.inputs[d.inputName]) throw refuse("A source already exists by that input name.", 601);
      w.inputs[d.inputName] = { kind: d.inputKind, settings: { ...d.inputSettings }, volume: 1 };
      const i = make(d.inputName, { enabled: d.sceneItemEnabled }); scene(d.sceneName).push(i);
      return { sceneItemId: i.id };
    },
    CreateSceneItem: (d) => { const i = make(d.sourceName, { enabled: d.sceneItemEnabled }); scene(d.sceneName).push(i); return { sceneItemId: i.id }; },
    RemoveSceneItem: (d) => { const s = scene(d.sceneName); s.splice(s.indexOf(byId(d)), 1); },
    SetCurrentProgramScene: (d) => {
      scene(d.sceneName);
      if (!w.moves) { w.program = d.sceneName; return; }
      w.landing = d.sceneName;
      w.socket.emit("SceneTransitionStarted", { transitionName: "WebcamMove" });
    },
  };

  w.newSocket = () => Object.assign(new EventEmitter(), {
    gone: false,
    async connect() { this.gone = false; },
    async disconnect() {},
    async call(request, data = {}) {
      if (this.gone) return new Promise(() => {}); // as obs-websocket-js: never settled
      if (w.before) await w.before(request, data);
      if (this.gone) return new Promise(() => {});
      if (!answers[request]) throw refuse(`The fake OBS doesn't know ${request}`, 204);
      const r = answers[request](data) ?? {};
      if (!READS.test(request)) w.did.push([request, ...Object.values(data).filter((v) => typeof v !== "number")]);
      return structuredClone(r);
    },
  });
  return w;
}

/** The Hundred Acres collection: names, items and settings as the stream PC has them. */
const hundredAcres = (o = {}) => world({
  collection: "MeleeTournament(HundredAcres)", program: "Player", windows: [mirrorWindow("main"), mirrorWindow("side")],
  scenes: {
    GameScene: [{ source: "GameHDMI", enabled: false }, { source: "Slippi", at: { positionX: 247, cropLeft: 251, cropRight: 243 } }, { source: "SlippiWindow", enabled: false }, "MeleeAudio"],
    PlayerCamScene: ["PlayerCam"],
    Game: [{ source: "GameScene", at: { positionX: -301 } }, "PlayerCamScene", "SidePanelTSH", "ScoreboardTSH", "CommentaryMic"],
    Player: [{ source: "GameScene", at: { positionX: -301 } }, "SidePanelTSH", "ScoreboardTSH", "PlayerCamScene", "PlayerTSH", "CommentaryMic"],
    "Clip Feed": [{ source: "Slippi", at: { boundsType: "OBS_BOUNDS_STRETCH", boundsWidth: 1314, boundsHeight: 1080, cropLeft: 307, cropRight: 299 } }, "Clip Feed · Cam left", "Clip Feed · Cam right"],
  },
  inputs: {
    GameHDMI: { kind: "dshow_input", settings: {} }, SlippiWindow: { kind: "window_capture", settings: {} },
    Slippi: { kind: "game_capture", volume: 0.778, settings: { capture_audio: true, capture_mode: "window", priority: 0, anti_cheat_hook: false, window: mirrorWindow("FPS#3A 60", "3.5.1") } },
    MeleeAudio: { kind: "wasapi_input_capture", volume: 0.06, settings: {} },
    SidePanelTSH: { kind: "browser_source", settings: { url: "http://localhost:5001/o/side-panel" } },
    ScoreboardTSH: { kind: "browser_source", settings: { url: "http://localhost:5001/o/scoreboard" } },
    PlayerTSH: { kind: "browser_source", settings: { url: "http://localhost:5001/o/scoreboard/players" } },
    PlayerCam: { kind: "dshow_input", settings: {} }, CommentaryMic: { kind: "wasapi_input_capture", settings: {} },
  },
  filters: {
    Slippi: { "Audio Monitor": { kind: "audio_monitor", settings: { device: "tv" } } },
    "Clip Feed": { "Clip Feed · Buffer": { kind: "source_record_filter", settings: { replay_buffer: true, replay_duration: 15, audio_source: "MeleeAudio" } } },
  },
  ...o,
});

/** The Bair collection's game: the scenes lib/bair/game-switch.js switches, as bair-obs.js and clip-feed-obs.js leave them with the Slippi mirror. */
const bairNecessities = (o = {}) => {
  const hole = (w, h, cropLeft, cropRight) => ({ boundsType: "OBS_BOUNDS_STRETCH", boundsWidth: w, boundsHeight: h, cropLeft, cropRight });
  return world({
    collection: "BairSceneCollection", program: "Bair Gameplay", windows: [],
    scenes: {
      "Part · Gameplay singles cams": [], "Part · Gameplay doubles cams": [],
      "Part · Sound": ["MeleeAudio", "CommentaryMic", { source: "Slippi", at: { positionX: 1920 } }],
      "Bair Gameplay": ["Part · Sound", { source: "Slippi", at: { positionX: 8, positionY: 12, ...hole(1285, 1056, 306, 299) } }, { source: "GameHDMI", at: { positionX: 8, positionY: 12, ...hole(1285, 1056, 302, 303) } },
        "Part · Gameplay singles cams", { source: "Part · Gameplay doubles cams", enabled: false }, "Bair · Gameplay page"],
      "Clip Feed": [{ source: "Slippi", at: hole(1314, 1080, 306, 299) }, { source: "GameHDMI", at: hole(1314, 1080, 303, 303) }, "Player1Cam", "Player2Cam"],
    },
    inputs: {
      Slippi: { kind: "game_capture", volume: 0.444, settings: { capture_audio: true } }, GameHDMI: { kind: "dshow_input", settings: {} },
      MeleeAudio: { kind: "wasapi_input_capture", volume: 0.086, settings: {} }, CommentaryMic: { kind: "wasapi_input_capture", settings: {} },
      Player1Cam: { kind: "dshow_input", settings: {} }, Player2Cam: { kind: "dshow_input", settings: {} },
      "Bair · Gameplay page": { kind: "browser_source", settings: { url: "http://localhost:5001/o/bair/gameplay" } },
    },
    filters: { "Clip Feed": { "Clip Feed · Buffer": { kind: "source_record_filter", settings: { replay_buffer: true, replay_duration: 15, audio_source: "Slippi" } } } },
    ...o,
  });
};

/** A real ObsClient on that OBS. `script`: connected as the setup scripts do. */
async function connected(w, { timeoutMs = 60, script = false } = {}) {
  const obs = new ObsClient(() => ({ enabled: false, obsMonitor: true, obsUrl: "ws://fake" }), { requestTimeoutMs: timeoutMs });
  attach(obs, w);
  const r = script ? await obs.connectOnce() : await obs._connect();
  if (!r.ok) throw new Error(r.error);
  return obs;
}

/** Put the client on a socket of this world's: the listeners the client made are carried over. */
function attach(obs, w) {
  const socket = w.socket = w.newSocket();
  for (const event of obs._obs.eventNames()) for (const fn of obs._obs.listeners(event)) socket.on(event, fn);
  obs._obs = socket;
}

/** The input kinds our own player's plugin brings. */
const OWN = ["wii_player", "wii_player_sound"];

module.exports = { OWN, world, hundredAcres, bairNecessities, connected, mirrorWindow };
