/**
 * pages.js — which profile and page the deck should be on (pure).
 *
 * The profile is the series (lib/series.js): Bair Necessities with Bair on,
 * else Hundred Acres. The page is the scene on air:
 *
 *   Hundred Acres, by OBS's program scene (the app's `obs-scene`):
 *     game     ← Game, Player, PlayerRoom
 *     replay   ← the dock's break scene (`breakScene`; "ReplayScene" unset)
 *     bracket  ← Bracket
 *     talk     ← Commentators, Starting Soon Stages, Sponsor
 *     multi    ← Multi (several Wiis at once); the last page, added after the others
 *   Bair, by channel (the app's `bair-channel`): where the camera is going
 *   while it moves, so the keys are there when it arrives; else the one on air.
 *
 * Anything else (DesktopView, a nested scene, OBS gone) is null: no flip.
 * Page numbers are the profile's page order, 0 first; the operator can change
 * them (the Dock key's settings) when the profile's pages are reordered.
 */

export const PROFILES = { hundredAcres: "Hundred Acres", bair: "Bair Necessities" };

export const DEFAULT_PAGES = {
  hundredAcres: { game: 0, replay: 1, bracket: 2, talk: 3, multi: 4 },
  bair: { gameplay: 0, playerTv: 1, bracket: 2, casters: 3, replay: 4, soon: 5, den: 6 },
};

/** The page names in order, with the dock's words for them (the settings panel). */
export const PAGE_NAMES = {
  hundredAcres: [["game", "Game · Player · PlayerRoom"], ["replay", "Replay (the break scene)"], ["bracket", "Bracket"], ["talk", "Commentators · Starting Soon · Sponsor"], ["multi", "Multi (several Wiis)"]],
  bair: [["gameplay", "Gameplay"], ["playerTv", "Player TV"], ["bracket", "Bracket"], ["casters", "Casters"], ["replay", "Replay"], ["soon", "Starting Soon"], ["den", "Den"]],
};

const HA_SCENES = {
  Game: "game", Player: "game", PlayerRoom: "game", Multi: "multi",
  Bracket: "bracket",
  Commentators: "talk", "Starting Soon Stages": "talk", Sponsor: "talk",
};

/** The Hundred Acres page a program scene belongs to, or null. */
export function haPage(scene) {
  const program = scene && scene.program;
  if (!program) return null;
  if (program === ((scene.breakScene || "").trim() || "ReplayScene")) return "replay";
  return HA_SCENES[program] ?? null;
}

/** The Bair channel the deck should show, or null. */
export function bairChannel(bair) {
  if (!bair) return null;
  return (bair.moving && bair.target) || bair.onAir || null;
}

/** A page number from the table, the default where the table has none. */
function pageNo(pages, profile, name) {
  const n = Number(pages && pages[profile] && pages[profile][name]);
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_PAGES[profile][name];
}

/**
 * { profile, page } the deck should be on, or null to leave it where it is.
 * @param {{ series?: string, scene?: { program: string|null, breakScene?: string }, bair?: object }} s
 */
export function wanted({ series, scene, bair } = {}, pages = DEFAULT_PAGES) {
  if (series === "bair") {
    const ch = bairChannel(bair);
    if (!ch || !(ch in DEFAULT_PAGES.bair)) return null;
    return { profile: PROFILES.bair, page: pageNo(pages, "bair", ch) };
  }
  const name = haPage(scene);
  if (!name) return null;
  return { profile: PROFILES.hundredAcres, page: pageNo(pages, "hundredAcres", name) };
}

/**
 * When to pull the deck: on every change of what's on air (Hundred Acres'
 * program scene, Bair's channel), not only of the page, so Room pressed from
 * the More folder brings the deck back to the Game page it was already
 * "on". A scene with no page leaves the deck and forgets, so the next scene
 * pulls; Bair's move and its arrival on the same channel are one pull.
 * next(s, pages) → { profile, page } to switch to, or null. reset(): pull
 * again at the next update (a reconnect, a deck plugged in, new settings).
 */
export function follower() {
  let last = null;
  return {
    reset() { last = null; },
    next(s = {}, pages = DEFAULT_PAGES) {
      const want = wanted(s, pages);
      if (!want) { last = null; return null; }
      const onAir = s.series === "bair" ? bairChannel(s.bair) : s.scene && s.scene.program;
      const key = JSON.stringify([want.profile, want.page, onAir]);
      if (key === last) return null;
      last = key;
      return want;
    },
  };
}
