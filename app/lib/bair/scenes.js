/**
 * scenes.js — the Bair OBS scenes' and sources' names, in one place.
 *
 * The OBS script (app/scripts/bair-obs.js) makes them; the app finds them by
 * these names (gameplay-cams.js, player-tv-cams.js, casters-cam.js, soon.js, channels.js).
 *
 * How a scene's name starts says what it's for, and OBS lists them in this order:
 *   "Bair …"    goes on air: one per channel, and the Den. The only ones to click.
 *   "Part · …"  sits inside those: cameras, the replay's crops, the room, the sound.
 *   "Zoom · …"  a channel seen from the wall, on air only while the picture travels.
 * (Sources that aren't scenes start with "Bair" too.)
 *
 * A channel rests on its real scene. Its camera is a scene of the wall's
 * pieces (black, the den page, every channel's scene) scaled up until that
 * set fills the frame (overlays/bair/geometry.js den.cameras), used only while the camera
 * travels: OBS's Move transition between two cameras is the pull back to
 * the wall and the push into the next set. The Den's camera is the Den: the
 * wall at 1:1, which is also on air before the event and in breaks.
 */
"use strict";

/** The channels in the dock's order: the real scene, its camera, the wall's tape number and the hotkey's action. */
const CHANNELS = [
  { id: "gameplay", label: "Gameplay",  ch: 3, scene: "Bair Gameplay",      camera: "Zoom · Gameplay",      action: "bairGameplay" },
  { id: "playerTv", label: "Player TV", ch: 4, scene: "Bair Player TV",     camera: "Zoom · Player TV",     action: "bairPlayerTv" },
  { id: "bracket",  label: "Bracket",   ch: 5, scene: "Bair Bracket",       camera: "Zoom · Bracket",       action: "bairBracket" },
  { id: "casters",  label: "Casters",   ch: 6, scene: "Bair Casters",    camera: "Zoom · Casters",    action: "bairCasters" },
  { id: "replay",   label: "Replay",    ch: 1, scene: "Bair Replay",        camera: "Zoom · Replay",        action: "bairReplay" },
  { id: "soon",     label: "Soon",      ch: 2, scene: "Bair Starting Soon", camera: "Zoom · Starting Soon", action: "bairSoon" },
  { id: "den",      label: "Den",       ch: 0, scene: "Bair Den",           camera: "Bair Den",                        action: "bairDen" },
];

const GAMEPLAY_CAMS = { singles: "Part · Gameplay singles cams", doubles: "Part · Gameplay doubles cams" };
/** The player TV's camera views (lib/bair/player-tv-cams.js): both cameras split, or one on the whole glass. */
const PLAYER_TV_CAMS = { both: "Part · Player TV both cams", left: "Part · Player TV left cam", right: "Part · Player TV right cam" };

/** Is this scene one of Bair's? */
const isBairScene = (name) => /^(Bair|Part ·|Zoom ·)/.test(name ?? "");

/** The wall as a scene of its own, before 2026-12-17: the OBS script takes it out of the cameras and removes it. */
const WALL = "Bair Den · Wall";
/** The wall's own sources. */
const DEN_PAGE = "Bair · Den page";
/** Black the frame's size: under the wall's plate, and under SHINEY's break video. */
const DEN_BLACK = "Bair Den · Screen black";
/**
 * The room: one camera, a scene of its own at the frame's size, nested in
 * SHINEY's, TOSHIBAIR's and the player TV's glass over what they show, off
 * until a TV is switched to it (player-tv-cams.js, casters-cam.js, soon.js).
 */
const ROOM_CAM = "Part · Room cam";
/** SHINEY's break video, a media source in its glass that the dock turns on and off (lib/bair/soon.js). */
const SOON_VIDEO = "Bair Starting Soon · Video";
/**
 * ZAINITH's three crops of the clip feed's playback ("Clip Feed · Playback":
 * lib/clips/feed.js, the clips the app plays in it: lib/clips/clip-tv.js),
 * each a scene of its own ("Bair Replay" nests them whole): one source can't
 * be told apart in a scene three times.
 */
const REPLAY_CROPS = { game: "Part · Replay game", left: "Part · Replay left cam", right: "Part · Replay right cam" };
/**
 * The stream's sound: the game's and the mics (bair-obs.js --audio), one scene
 * nested at the bottom of every channel's scene. The wall nests those, so the
 * Den and the cameras carry it too, and a move never drops the sound. OBS
 * mixes a source once however many scenes on air hold it.
 */
const AUDIO = "Part · Sound";
/** Our own player's picture and sound of Main (docs/WII.md), used in the mirror's place when it draws Main (lib/bair/game-switch.js). */
const OWN_PLAYER = { picture: "Bair · Wii player", sound: "Bair · Wii player sound" };
/** The transition the operator adds in OBS (obs-websocket can't make one): Exeldro's Move. */
const MOVE = "Bair Move";

/** OBS's scene list, top to bottom: what goes on air, then what's inside it, then the travelling ones. */
const SCENE_ORDER = [
  ...CHANNELS.map((c) => c.scene),
  ...Object.values(GAMEPLAY_CAMS), ...Object.values(PLAYER_TV_CAMS), ...Object.values(REPLAY_CROPS), ROOM_CAM, AUDIO,
  ...CHANNELS.map((c) => c.camera).filter((s) => !CHANNELS.some((c) => c.scene === s)),
];
/** What the scenes were called before 2026-12-27: the OBS script renames them. */
const OLD_NAMES = {
  "Bair Commentary": "Bair Casters",
  "Bair Gameplay · Singles cams": GAMEPLAY_CAMS.singles, "Bair Gameplay · Doubles cams": GAMEPLAY_CAMS.doubles,
  "Bair Player TV · Both cams": PLAYER_TV_CAMS.both, "Bair Player TV · Left cam": PLAYER_TV_CAMS.left, "Bair Player TV · Right cam": PLAYER_TV_CAMS.right,
  "Bair Replay · Game": REPLAY_CROPS.game, "Bair Replay · Left cam": REPLAY_CROPS.left, "Bair Replay · Right cam": REPLAY_CROPS.right,
  "Bair Room camera": ROOM_CAM, "Bair Audio": AUDIO,
  "Bair Den · Gameplay camera": "Zoom · Gameplay", "Bair Den · Player TV camera": "Zoom · Player TV", "Bair Den · Bracket camera": "Zoom · Bracket",
  "Bair Den · Commentary camera": "Zoom · Casters", "Bair Den · Replay camera": "Zoom · Replay", "Bair Den · Starting Soon camera": "Zoom · Starting Soon",
};

/** Why a Bair key does nothing while Hundred Acres is on (lib/series.js). */
const OFF = "Bair is off: pick Bair Necessities in the dock's Series and theme";

module.exports = { SCENE_ORDER, OLD_NAMES, isBairScene, OFF, AUDIO, OWN_PLAYER, CHANNELS, GAMEPLAY_CAMS, PLAYER_TV_CAMS, WALL, DEN_PAGE, DEN_BLACK, REPLAY_CROPS, SOON_VIDEO, ROOM_CAM, MOVE };
