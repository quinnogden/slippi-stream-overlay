# Combo detection — research notes

How other tools decide that a Melee sequence is worth clipping, what our live clipper does today, and a proposal for a detector that needs less tuning. Researched 2026-12-16. Sources are numbered at the end; `[n]` cites one. Code was read at the commits listed there, not from READMEs. **Unverified** marks anything not confirmed from a primary source. **Own idea** marks anything in the proposal that no source does.

**Empirical check.** Section 7 compares the rules over 300 singles games from the local replay folder (`Documents/Slippi`, Oct 2025 to Jul 2026, two humans, a legal stage, a minute or longer), with a read-only script and the slippi-js 9.1.3 in `app/node_modules`. The pool is mostly Sheik, Fox, Falco, Falcon and Marth, so its numbers say little about Puff, Peach or Ice Climbers.

---

## 1. Summary

- **Ours** gates each finished slippi-js *conversion* on four hard limits at once: moves ≥ 4, damage ≥ 30, a kill, and optionally a window or a duration cap. Every landed move counts the same, and nothing knows where the victim was or what percent they died at.
- **rwing** (Alex Harrison's closed replay viewer) finds combos with the open crate **slp_combo_finder**, at the exact commit rwing a2.3 embeds [1][2]. It is **not a score**. It walks back from each death through the raw frames and accepts the sequence if it clears five limits, all moved together by one `strictness` number from 0 to 1. rwing's five "Coolness" grades (Solid, Decent, Cool, Sick, Hype) set that number. It only ever finds kills, it counts the attacker's *attack actions* (whiffs included), and it rejects grab spam. It does not look at position or move identity.
- **slp-realtime / Project Clippi** run live on slippi-js combos or conversions and filter them with a list of pass/fail criteria [3][4]. The defaults are: kill, more than 60% (85% when the attacker is Puff), no chaingrab (up-throws and pummels ≥ 80% of the moves, for Marth, Peach, Pikachu and Doc only), no wobble (more than 8 pummels in a row, Ice Climbers only), and no single move with ≥ 80% of the damage. It is the closest thing to what we do, with two extra filters for known dull patterns.
- **Others:** a 2019 gist that slp-realtime's defaults come from [5]; Melee Ghost Streamer, a live replay picker that votes 2 of 3 on ≥ 30%, ≥ 4 moves and a kill [6]; slippc, whose "edgeguarding" rule (victim airborne, past the ledge or below the stage, and in hitstun) is the cleanest offstage test found [7].
- **Nobody scores combos.** Every tool found is a set of thresholds. A single score with one bar is our own idea, built from their parts.
- **Tried on 300 of the user's games** (Section 8.4), a first version of that score at its default bar clips 1.65 a game (today 1.83). It keeps 76% of today's clips, cuts the throw-and-pummel kills from 49 to 18, and adds 63 kills of fewer than four moves, mostly edgeguards. It evens out characters only a little.

The ideas worth taking, in order:

1. **Discount repeats by move identity** instead of counting moves: each use of the same move in one conversion is worth less than the last (own idea, generalising slp-realtime's up-throw/pummel and wobble rules [3]). One rule covers chaingrabs, regrabs, laser and jab strings and pillars, for every character, with no character lists.
2. **Score instead of gating**: add damage, hits, kill and edgeguard credit, and clip at one bar. A short edgeguard kill can then pass on kill and edgeguard credit, and a long dull string can fail (own idea; Melee Ghost Streamer's 2-of-3 vote is the crude version [6]).
3. **Edgeguard credit from positions** we already have: a hit on an airborne victim past the ledge or below the stage (slippc's test [7]; the app already holds the ledge table in `fun-stats.js`).
4. **Judge damage and kill percent against the victim's character**: a kill on Fox at 70% is early, on Peach at 70% very early. Use a per-victim median kill percent measured from the user's own replays, not a per-attacker tuning knob (own idea; slp-realtime's per-character threshold is the knob version [3]).
5. **One "coolness" control, not five numbers**: rwing proves operators accept a single graded control [1][2]. Ours would set the score bar.

---

## 2. Our detector today

### What it checks, in order

The game source builds one `SlippiGame` per file with `processOnTheFly` and calls `detector.scan(game)` on every 500 ms tick (`app/lib/game-source.js` 200, 240, 271). `scan()` (`app/lib/combo-detector.js` 60–80):

1. Reads `game.getStats().conversions` (64).
2. Skips any conversion still open (`endFrame == null`, 70) and any already judged (key `victim:startFrame`, 72–74).
3. `_evaluate()` (122–159):
   - `moveCount = moves.length`, `damage = currentPercent − startPercent`, `durationSec` (123–127).
   - If `comboWindowSec > 0`, judges only the moves in the last N seconds before `endFrame`, and sums their `damage` (99–119, 132–133).
   - Rejects if `moveCount < minMoves` (135), `damage < minDamage` (136), `requireKill && !didKill` (139), or the conversion is longer than `maxComboDurationSec` (140).
   - Names the attacker from `lastHitBy` (145).

Then `clip-recorder.js` drops it if the game's cap is reached (57–60) or the last clip was under `cooldownSec` ago (64–68), and saves after `saveDelayMs` (75–79). The defaults and limits are `clipper-settings.js` 25–44 and 51–69. The operator runs minMoves 4, minDamage 30, requireKill on, no window, no cap, cooldown 8 s.

### Why each of the three problems happens

**1. Dull clips pass.** A move is any new animation of the attacker's that deals damage to the victim while the conversion is open (slippi-js `conversions.ts` 194–211 [8]). Its `moveId` is recorded, but our rule only counts them (`combo-detector.js` 123, 135). An up-throw, a pummel, a laser and a knee each count 1. So:

- A Marth or Sheik chaingrab is throw, regrab, throw. Each throw lands damage and counts as a move, the regrab counts nothing, and a pummel counts as a move (moveId 52) [8][9]. Four throws and a finisher clear "4 moves, 30%" easily.
- Laser and jab strings are the same: each shot or jab is a new move.
- A conversion stays open until the victim is back in a **grounded** actionable state for 45 frames, or dies. Air, ledge, tumble and recovery states never start that clock (`conversions.ts` 226–245; `isInControl` is ground, squat, ground attack and grab only, `common.ts` 317–324 [8]). A long edgeguard or a scramble that never lands therefore becomes one big conversion, and its whole damage is judged (`combo-detector.js` 126). In the sample, 49 of the 549 conversions our rule passed were at least half throws and pummels, and 68 used at most one distinct move per two hits (Section 7).

**2. Great short sequences fail.** `minMoves` and `minDamage` are hard AND gates (135–136). A shine spike is one move. A two-hit kill is two moves. A ledgehog may land no hit at all after the one that sent them out. None of these can reach four moves. In the sample, 1,102 of 1,690 kill conversions (65%) had fewer than four moves, and 413 of those landed at least one hit on a victim who was offstage (Section 7). Nothing in the rule reads position, kill percent or the finishing move.

**3. Settings that suit one matchup are wrong for another.** The bar is two absolute numbers. Characters differ in both:

- **Damage to kill differs by victim.** The median percent at a kill in the sample was 111 on Marth, 114 on Falco, 117 on Sheik, 121 on Fox, 130 on Falcon and 146 on Peach (Section 7). "30%" is a different share of a stock for each.
- **Moves per percent differ by attacker.** A Peach down-smash or a Fox drill is one move with many hits (slippi-js merges hits of one animation, `conversions.ts` 194–211 [8]). Puff's Rest is one move. Spacie lasers are many cheap moves.
- So the same "4 moves, 30%" passes 38% of Falcon's kill conversions but 20% of Marth's in the sample (Section 7).

---

## 3. rwing and slp_combo_finder

### Provenance

rwing is closed source. The Windows build in the user's Melee folder (`rwing-windows-dx12-a2.3.exe`) contains the source path `…\slp_combo_finder-32443da123978afb\921f20f\src\lib.rs` (the `slp_combo_finder-…` part at file offset `0xc66393`), so it is built against **slp_combo_finder at commit `921f20f`**, which is the repository's current head [1][2]. Its UI strings are `Find Combos`, `Player:`, `Opponent:`, `Character:`, `Connect code:`, `Name:`, `Coolness:` and `Hype Sick Cool Decent Solid` (`Coolness:` at `0xc41c21`, the grades at `0xc41c2d`), plus the empty-result hint "Try double checking the filters or lowering the coolness." (`0xc44837`) [2]. The crate's `Config` has exactly those filters plus `strictness: f32` "between 0 and 1" (`lib.rs` 16–45) [1]. So **Coolness is the strictness**, and the filters are the `Config` fields.

**Unverified:** which number each grade sends. A float table such as 0, 0.25, 0.5, 0.75, 1 is not in the binary as a block. The grade is probably computed or matched in code, which would need a disassembler to read. Five evenly spaced steps is the obvious reading, nothing more. A separate rwing feature, "Find Similar Situations", has its own "Strictness:" field (`0xc41c7d`, `0xc41c94`), and that is not the combo finder.

### How it segments a combo

slp_combo_finder only looks for combos that end in a death. `combos()` → `inner()` scans the defender's frames, and on the **first frame of each run of `Dead` broad states** calls `combo_start()` with both players' frames up to that frame (`lib.rs` 172–206) [1]. `Dead` is action states 0–12 (the dying animations, Sleep, Rebirth) in slp_parser's lookup table [10]. Every death is a candidate, self-destructs included. The combo runs from `combo_start()`'s answer minus `lead_in` (30 frames) to the death frame plus `lead_out` (0) (191–196).

`combo_start(atk, def, strictness)` (50–154):

1. **Five limits from one number** (57–61):

   ```rust
   let max_defender_consecutive_actionable = (35.0 - 10.0 * strictness).round() as usize;
   let max_attacker_total_hitstun          = (65.0 - 10.0 * strictness).round() as usize;
   let max_attacker_consecutive_grab_count = ( 6.0 -  4.0 * strictness).round() as usize;
   let min_attacker_attack_actions         = ( 3.0 +  6.0 * strictness).round() as usize;
   let min_defender_total_damage           = (20.0 + 40.0 * strictness).round();
   ```

   | strictness | 0 | 0.25 | 0.5 | 0.75 | 1 |
   |---|---|---|---|---|---|
   | defender free frames in a row that end the combo | 35 | 33 | 30 | 28 | 25 |
   | attacker hitstun frames in total that end it | 65 | 63 | 60 | 58 | 55 |
   | grabs in a row with no attack that reject it | 6 | 5 | 4 | 3 | 2 |
   | attacker attack actions needed | 3 | 5 | 6 | 8 | 9 |
   | damage needed (%) | 20 | 30 | 40 | 50 | 60 |

   (Rust's `round()` rounds halves away from zero, so 4.5 → 5 and 7.5 → 8.)

2. **The end** (68–79): walking back from the death, the last frame on which the defender was in `Hitstun`, `Ground` or `Attack` is `last_hit_end`. With none, there is no combo.

3. **The start** (81–113): walking back from `last_hit_end`, frame by frame:
   - every defender `Hitstun` frame moves `first_hit` back to it (90). `Hitstun` includes being held in a grab (the `Capture*` states) [10];
   - the defender is **free** on a frame in `Attack`, `GenericInactionable`, a character special, or an actionable state (`Air`, `Ground`, `Walk`, `DashRun`, `Shield`, `Ledge`, `AirJump`, `Crouch`, slp_parser `is_actionable` [10]). Free frames count down; any other frame (hitstun, airdodge, roll, spotdodge, jumpsquat, ledge action, special landing, grab) resets the count (94–104). So committing to an escape option keeps the combo alive, and tumble (`DamageFall` is `Air`), landing lag, and missed techs count as free [10];
   - every attacker `Hitstun` frame spends the attacker's budget (106–109);
   - it stops when the defender has been free for the limit in a row, or the attacker's hitstun budget is spent (111–112).

4. **Pruning** (118–151):
   - **Damage:** the defender's percent on the last frame before death minus their percent on the frame before `first_hit` (120–121). Below the limit: reject.
   - **Grab spam:** over the attacker's frames from `first_hit` to `last_hit_end`, each grab start (`Catch` or `CatchDash` on animation frame 0) counts down. Any `Attack` or special state resets it. Reaching zero rejects the **whole** combo (124–147). Throws and pummels are `Grab` broad states [10], so a grab–throw–regrab chain counts down and never resets.
   - **Activity:** the attacker's attack actions are the frames that are `Attack` or a character special **on animation frame 1** (136–145). That counts every attack and special *started*, hit or whiff: lasers, shines and recoveries included. Below the limit: reject.

There is no score. A death either has a combo at the chosen strictness or it does not. Because every limit tightens as strictness rises, and a stricter gap limit only shortens the window, a combo found at a high strictness is also found at every lower one. That makes the grades nest.

### What it needs, and whether it could run live

Per frame, for both players: the action state, the animation frame (post-frame offset `0x22`, slippi-js `actionStateCounter`) and the percent (slp_parser `file_parser.rs` 578 [10]). No positions, hitlag, move ids, stage or characters, apart from the optional filters.

It could run live as it is: it triggers on the defender's first dead frame and only looks back. On a growing replay all the frames it reads are final by then, and the walk is short. Run over the sample it found little, though: segments are cut at the last 30-frame free gap, so the median segment before a death was 74 frames and 16% (Section 7). It is built to search a library of thousands of games for the best kills, not to pick one or two clips from each game.

### Filters

`passes()` (209–226): the player's and opponent's character, a name substring and a connect-code substring, checked against the game's start info. The character is checked again per frame at the death, so a Sheik/Zelda transformation doesn't slip through (182–184).

---

## 4. slp-realtime and Project Clippi

slp-realtime (vinceau, v5.0.0) is the live library under Project Clippi. It feeds every new frame of a live game to slippi-js's `ComboComputer` and `ConversionComputer`, re-emits their events as RxJS streams (`combo-start`, `combo-extend`, `combo-end`, `conversion`), and offers a `ComboFilter` to judge each finished one (`src/events/combos.ts` 15–67) [3]. It accepts slippi-js 6 to 9, so it filters exactly the objects our detector reads. Clippi applies the filter to the `combo-occurred` and `conversion-occurred` events in live automation (`automator_manager/combo.ts` 39–66, 97–117) and to `stats.combos` or `stats.conversions` in its offline "find combos" (`common/fileProcessor.ts` 259–270) [4].

### Fields and defaults (`src/utils/combo/filter.ts` 6–59) [3]

| Field | Default | What it does (criteria.ts) |
|---|---|---|
| `portFilter` | `[1, 2, 3, 4]` | some move's player is on one of these ports (17–20) |
| `nameTags` | `[]` | some moving player's name matches; `fuzzyNameTagMatching` `true` (22–39) |
| `characterFilter` | `[]` | some moving player is one of these characters (41–59) |
| `excludeChainGrabs` | `true` | see `chainGrabbers` / `chainGrabThreshold` (61–77) |
| `chainGrabbers` | Marth, Peach, Pikachu, Dr. Mario | only these attackers are checked for chaingrabs |
| `chainGrabThreshold` | `0.8` | rejects if (up-throws + pummels) / moves ≥ this |
| `excludeWobbles` | `true` | Ice Climbers only: rejects if any run of pummels is longer than `wobbleThreshold` (79–103) |
| `wobbleThreshold` | `8` | pummels in a row |
| `minComboLength` | `1` | `moves.length ≥` this (105–108) |
| `minComboPercent` | `60` | `endPercent − startPercent >` this (strictly more); skipped, so passed, unless exactly two players (110–131) |
| `perCharacterMinComboPercent` | `{ Jigglypuff: 85 }` | replaces `minComboPercent` when **the attacker** is that character (115–124) |
| `largeHitThreshold` | `0.8` | rejects if any one move did ≥ this share of the summed move damage (133–137) |
| `excludeCPUs` | `true` | rejects if any player isn't human (139–145) |
| (always) | — | `isOneVsOne`: exactly two players (147–149) |
| `comboMustKill` | `true` | `didKill` (151–153) |
| `includesComboSequence` | `{ sequence: [], mode: "include" }` | the move ids appear in order: anywhere, at the start, at the end, or exactly (155–192) |

`checkCombo()` passes only if every criterion does (`filter.ts` 91–109).

Details that matter:

- **The per-character threshold is keyed on the attacker.** It takes the first move whose player isn't the victim, looks up that player's character, and uses its entry, or the default when the entry is missing **or 0** (`||`, 124). The only shipped entry raises Puff to 85%: Puff's Rest kills would otherwise flood the results.
- **The chaingrab rule counts moves, not damage.** Up-throw (55) and pummel (52) only, so Marth's or Sheik's down-throw and forward-throw chains are not caught, and Sheik isn't in the list at all. Clippi's settings page describes the threshold as a share of "combo damage" (`ComboForm.tsx` 213), but the code divides move counts (`criteria.ts` 70–74).
- **The large-hit rule** throws out one-big-hit kills (a raw Rest, a hard read smash) and any combo whose finisher dwarfs the rest.
- **A missing `endPercent` falls back to `startPercent`** (125–128). That only bites on a combo judged before it ends.
- There is no `fuzzyCharacterCheck` field. The fuzzy matching is for name tags only.

---

## 5. slippi-js combos and conversions

Both are computed per frame in singles only. `getSinglesPlayerPermutationsFromSettings` returns nothing unless there are exactly two players (`common.ts` 291–305) [8]. Both share the same start and move logic; they differ in how they end.

### Start and moves (`conversions.ts` 166–217, `combos.ts` 138–190) [8]

- One opens on the first frame the victim is **damaged** (action states 0x4B–0x5B, `DamageFall` 0x26 and the jab-reset states), **grabbed** (0xDF–0xE8) or **command-grabbed**.
- `startPercent` is the victim's percent on the frame before. `playerIndex` is **the victim**, `lastHitBy` **the attacker** (set once, when it opens).
- A **move** is added when the victim takes damage and the attacker's animation has changed since the last hit (or restarted, by `actionStateCounter`). Each move is `{ playerIndex (attacker), frame, moveId: lastAttackLanded, hitCount, damage }`. Hits of one animation merge into one move (a drill, a down-smash). A grab does no damage, so it is never a move; each throw and pummel is one [9].
- `moveId` is Melee's attack id: 2–4 jabs, 5 rapid jab, 6 dash attack, 7–9 tilts, 10–12 smashes, 13–17 aerials, 18–21 specials (neutral, side, up, down), 50–51 get-up attacks, 52 pummel, 53–56 throws, 61–62 ledge attacks (`moves.json`) [9]. A laser is 18 and a shine is 21.

### End

- **Conversion** (punish): the reset clock starts only when the victim is **in control**, meaning a grounded actionable state, squat, a ground attack or a grab (`isInControl`, `common.ts` 317–324). Once started it keeps counting even if the victim leaves the ground, unless they are hit or grabbed again. It ends when the clock passes `PUNISH_RESET_FRAMES` = 45, or when the victim loses a stock (`didKill`) (`conversions.ts` 226–268; `common.ts` 286).
- **Combo** (string): the clock runs on every frame the victim is not damaged, grabbed, teching, downed or dying, and ends past `COMBO_STRING_RESET_FRAMES` = 45, or at a stock loss (`combos.ts` 197–234).
- `endPercent` is the victim's percent on the frame before the end. `currentPercent` tracks it live and is frozen on the stock-loss frame.
- `openingType` (conversions only) is filled when `getStats()` runs: `trade` if both players' conversions start on the same frame, `counter-attack` if the attacker's own last conversion as victim ended after this one started, else `neutral-win` (`conversions.ts` 98–130).

### Limits for our purpose

- **Moves are counted, not weighed.** A laser, a pummel, a throw and a knee are each one move. Variety, repetition and hit quality must be computed from `moveId` and `damage` by the caller.
- **A conversion is the whole punish, not the good part.** A victim offstage or on the ledge is never "in control", so an edgeguard stays one conversion until they land or die. A scramble that never lands can run for 20–30 s.
- **A conversion can "kill" without the attacker doing anything at the end.** A victim hit offstage who never regains grounded control and then self-destructs makes a `didKill` conversion, as does one who is ledgehogged. That is good for gimps and ledgehogs, bad for plain SDs.
- **Death direction and kill percent** are not on the conversion. The percent is `currentPercent` at the end, and `stats.stocks[].deathAnimation` gives the direction.
- **Live:** `processOnTheFly` recomputes stats from the bytes added since the last call. A conversion is pushed when it opens and mutated in place, so only `endFrame != null` means it is final (`combo-detector.js` 12–15).

---

## 6. Others found

- **IvantheTricourne's `getSlippiCombos.js` gist (2019)** [5]: the ancestor of slp-realtime's defaults. Kill, more than 60% (85% for Puff: 60 + 25), chaingrabs by Marth, Peach, Pikachu and Doc at ≥ 80% up-throws and pummels, wobbles past 8 pummels, no single hit ≥ 80% (21, 26, 92–118). It keys these on `combo.playerIndex`, which in today's slippi-js is the victim. Whether the old slp-parser-js used the same meaning is **unverified**.
- **Melee Ghost Streamer** (Sheepolution) [6]: watches live `.slp` files and picks replays to show. On each finished combo (`stats.combos`, not conversions) it adds a point for ≥ 30%, one for ≥ 4 moves and one for a kill, and **keeps it at 2 points out of 3** (`app/src/autoloader.js` 68–96). It is the only tool found that doesn't AND its limits: a 2-hit kill at 30% passes, and so does a 4-move 30% string that doesn't kill.
- **slippc** (pcrain) [7]: a C++ analyser that labels every frame with a "dynamic" (`enums.h` 1430–1471). **Edgeguarding** starts when the opponent is offstage and in hitstun, and ends when they reach the ledge, or are on the ground with no hitstun in the last 30 frames (`analyzer.cpp` 352, 373–374, 416–419; `analyzer.h` 13). Offstage means airborne and past the ledge's x or below y = −10 (`analyzer.h` 66–71). The ledge x per legal stage is in `enums.h` 576–609, the same values as our `fun-stats.js` `LEDGE_X`. It also counts "reverse edgeguards" (a kill scored while recovering) and calls a punish "sharking" after 15 frames out of hitstun while still airborne (`analyzer.h` 12–14). It doesn't pick highlights, but its offstage test is what our edgeguard credit needs.
- **Slippi combo detector** (GitLab, slippi-development): an early official library with `didKill()` and total-damage methods. The repository refused anonymous access (403), so it is **unverified**.
- **No published scoring.** No repository, paper or blog post found gives a combo "hype" or "coolness" formula for Melee. rwing's grades are strictness levels, not scores.

---

## 7. Comparison

### What each technique does

| Technique | Ours | rwing / slp_combo_finder | slp-realtime / Clippi | Others | Works live? |
|---|---|---|---|---|---|
| Segmentation | slippi-js conversion | backward from each death, cut at a free gap of 25–35 f | slippi-js combo or conversion | MGS: slippi-js combo | yes, all: rwing at the death frame, slippi-js at the end |
| Single score vs thresholds | thresholds, all must pass | thresholds tied to one knob | thresholds, all must pass | MGS: 2 of 3 | yes |
| Per-character thresholds | no | no (character is a filter only) | `perCharacterMinComboPercent`, attacker; Puff 85 | gist: Puff +15 | yes |
| Chaingrab / repeat detection | no | grab starts in a row with no attack | up-throw + pummel share, 4 characters; wobbles for ICs | gist: same | yes, from `moves[].moveId` or action states |
| Kill weighting | kill required (toggle) | kill always required | `comboMustKill` | MGS: kill = 1 point | yes |
| Move variety | no | no (counts attack *actions*, whiffs too) | move-sequence filter only | no | yes, from `moveId` |
| One big hit | no | no | `largeHitThreshold` 0.8 | gist: same | yes |
| Damage | ≥ minDamage, absolute | 20–60%, absolute | > 60%, absolute | MGS: ≥ 30% | yes |
| Airborne / offstage / edgeguard | no | no | no | slippc: edgeguarding dynamic | yes, victim's post frame at each hit |
| Finisher quality | no | no | sequence filter (`mode: "end"`) | no | yes, last move's id |
| Kill percent | no | no | no | no | yes, `currentPercent` at the kill |
| Duration / window | optional window and cap | implicit (the gap rule) | no | no | yes |
| Trade / getting hit back | no | attacker hitstun budget | no | no | yes, action states |
| Filters (player, code, port) | no | character, name, code | port, name, character, CPUs | — | yes |

### On the user's own replays (300 games)

Read-only, with each rule ported to slippi-js 9.1.3 objects. The slp_combo_finder port reads the same action states and was checked by hand on single deaths, but **not against rwing's own output**.

| Rule | Clips per game |
|---|---|
| Ours (4 moves, 30%, kill) | 1.83 |
| slp-realtime defaults, on conversions | 0.54 |
| slp_combo_finder, strictness 0 | 0.65 |
| slp_combo_finder, strictness 0.5 | 0.02 |
| slp_combo_finder, strictness 1 | 0 |

- There were 5.6 kill conversions a game, of which 21% had one move, 27% two and 17% three. Our rule rejected 1,102 of 1,690 for too few moves and 37 more for too little damage.
- 413 kills (1.4 a game) had fewer than four moves and at least one hit on an offstage victim. 68 of those died below 70%.
- Everything slp-realtime's defaults passed, ours passed too: theirs is a strict subset here (60% is the binding limit).
- Of the 549 conversions ours passed: 49 were at least half throws and pummels, 43 at least half back-to-back repeats of one move, 68 used one distinct move per two hits or fewer. Ten ran over 20 s. None ran over 30 s.
- Median kill percent by victim: Marth 111, Falco 114, Sheik 117, Fox 121, Falcon 130, Peach 146 (n ≥ 15 each).
- Share of each attacker's kill conversions our rule passed: Falcon 38%, Sheik 34%, Fox 32%, Falco 31%, Peach 26%, Marth 20%.

slp_combo_finder was also run in a smaller sample: every 40th file, 204 deaths. At strictness 0, the stretch it keeps before a death had a median of 74 frames, 16% and 1 attack action. The 90th percentile was 177 frames, 30% and 4 attack actions. At 0.5 it needs 40% and 6 attack actions, so only one death in the sample passed. My reading (not checked against rwing itself) is that its 30-frame "defender free" limit ends most real punishes early, because tumble, landing lag and a missed tech all count as free (Section 3). It is tuned for searching a large library for the few best kills, not for picking clips from one set.

---

## 8. Proposal

One number per finished conversion, and one bar. It is built from parts other tools already use; the shape and the weights are my own. Each term is tested in Section 8.4 below against the 300 games, and the weights are starting values for the offline script to check (8.6), not a fit to anyone's taste.

### 8.1 The score

It is judged where we judge now: on a finished conversion (`endFrame != null`). By default only kill conversions are judged ("Kills only", as today). The terms are hits H, damage D, kill K, early kill E and offstage O:

```
score = H + D + K + E + O

Moves counted: those landing in the last 20 s before endFrame (frame >= endFrame − 1200).
For each counted move i, with n = how many times its moveId was already used in this conversion:
  base_i    = 0     pummel (52)
              0.5   throw (53–56)
              0.25  Fox or Falco neutral-B (laser, 18)
              1     anything else
  novelty_i = 1, 0.5, 0.25, then 0.1     for n = 0, 1, 2, 3+
              1, 0.75, 0.5, then 0.35    for aerials (13–17)
H = Σ base_i × novelty_i
D = 6 × Σ (damage_i × novelty_i, over moves with base_i > 0) / ref(victim)
K = 3   kill, last counted move within 300 frames (5 s) of endFrame
    1   kill, last move earlier than that
E = 2 × clamp((ref(victim) − killPercent) / (ref(victim) / 2), 0, 1)
O = 1.5 × min(offstage hits, 2)
    offstage hit: a counted move with base_i > 0 whose victim, on that move's frame, is airborne
    and past the stage's ledge x, or below y = −10

ref(victim) = the victim character's median percent at death, from the user's own replays
              (Marth 111, Falco 114, Sheik 117, Fox 121, Falcon 130, Peach 146; 120 for anyone else)

Clip when score >= bar. Starting bar: 10.
```

What each term is for:

- **H, with novelty, fixes dull clips (problem 1).**
  - A pummel is worth nothing, a throw half, a laser a quarter.
  - The second use of a move is worth half, the third a quarter.
  - Aerials are discounted more gently, because a uair juggle or a fair chain is the combo.
  - So a dthrow–regrab chain, a laser string, a jab string or a repeated shine pillar can't buy its way in by length. This one rule replaces slp-realtime's chaingrab and wobble rules [3] and rwing's grab counter [1]. It needs no character list.
- **D, normalised by the victim, reduces matchup tuning (problem 3).** Damage counts as a share of what the victim usually dies at. 6 points is a whole "usual stock", so 30% on Marth is worth more than 30% on Peach. Repeats discount the damage too.
- **K and E let short kills in (problem 2).**
  - A kill is worth 3, as much as three fresh moves.
  - A kill well below the victim's usual percent is worth up to 2 more. A two-hit gimp of a Fox at 20% scores H 2 + D 1 + K 3 + E 2 = 8 before any edgeguard credit.
  - The 5 s rule keeps "hit once, SD much later" at 1. A conversion stays open while the victim is in the air, so slippi-js calls that a kill (Section 5).
- **O credits edgeguards (problem 2).** Each hit on an offstage victim is worth 1.5, up to two hits. It uses slippc's offstage test [7] and the ledge table the app already has (`fun-stats.js` `LEDGE_X`, the same values as slippc's).
- **The 20 s window keeps what is judged inside the clip.** With a 30 s buffer and a 2.5 s save delay, every counted move is in the footage. This is `comboWindowSec`'s point, made a fixed rule.
  - *2026-12-17:* the clip feed's buffer is 15 s (`feed.js`), so the window is now 15 s (`combo-score.js` `WINDOW_SEC`), the operator's call over lengthening the buffer. The save delay still costs the last 2.5 s of reach.

The bar is the one control. Five grades, named like rwing's [2], with their rate in the sample:

| Grade | Bar | Clips per game (300 games) |
|---|---|---|
| Solid | 8 | 2.7 |
| Decent | 9 | 2.1 |
| **Cool** (default) | **10** | **1.65** |
| Sick | 11 | 1.2 |
| Hype | 12 | 0.9 |

### 8.2 What each term needs from slippi-js, live

| Term | Input | Live? |
|---|---|---|
| H | `conversion.moves[].moveId`, `.frame`; the attacker's character from `getSettings()` | yes: on the conversion now |
| D | `moves[].damage`; victim character; `ref` table | yes |
| K | `didKill`, `endFrame`, last move's `frame` | yes: a kill ends the conversion on the stock-loss frame [8] |
| E | the kill percent: `currentPercent`, frozen on the stock-loss frame [8] | yes |
| O | `getFrames()[move.frame].players[victim].post`: `isAirborne`, `positionX`, `positionY`; `getSettings().stageId` | yes: frames already parsed by `processOnTheFly`, one lookup per move |
| window | `endFrame`, `moves[].frame` | yes |

Nothing needs a frame after `endFrame`, so the decision lands on the same tick as now. The cost is a few lookups per finished conversion. The `ref` table ships as a default and is refreshed by the offline script. A Sheik/Zelda transformation should take the victim's character on the kill frame (the post frame's `internalCharacterId`, `types.ts` 196 [8], which uses Melee's internal numbering, not the external ids in the settings), not the game's start; that is not tested.

### 8.3 Dock settings it would replace

| Today (`CLIP_FIELDS`, `dock.js` 3560–3574) | After |
|---|---|
| `minMoves`, `minDamage` | **Clip bar**: the five grades, or a number for fine tuning |
| `comboWindowSec`, `maxComboDurationSec` | gone: a fixed 20 s window |
| `requireKill` | **Kills only** (default on). Off judges non-kill conversions with K = E = 0, which needs a bar of its own; untested |
| `cooldownSec`, `maxClipsPerGame`, `saveDelayMs`, the OBS fields, `notifySidePanel`, `autoStartBuffer`, `breakScene` | unchanged |

The `[clipper] Combo by …` log line should print the score and its five terms. That line is still how the operator tunes (`clip-recorder.js` 54).

### 8.4 On the same 300 games

At the default bar (10), against our rule as the operator runs it:

| | Ours | Score, bar 10 |
|---|---|---|
| Clips per game | 1.83 | 1.65 |
| Of our 549 clips, kept | 549 | 419 (76%) |
| Clips our rule rejected | — | 76 |
| Clips with fewer than 4 moves | 0 | 63 |
| Clips that are at least half throws and pummels | 49 | 18 |
| Clips using one distinct move per two hits or fewer | 68 | 54 |
| Share of each attacker's kills clipped: Falcon / Fox / Marth / Peach / Sheik / Falco | 38 / 32 / 20 / 26 / 34 / 31% | 29 / 26 / 22 / 21 / 34 / 25% |
| Share of kills on each victim clipped: Falcon / Fox / Marth / Sheik / Falco | 43 / 37 / 20 / 30 / 36% | 39 / 40 / 21 / 24 / 36% |

What changed, from reading the lists the script prints (my judgement, not the user's):

- **Dropped:**
  - the throw-and-pummel kills: pummel, pummel, dthrow, usmash; pummel, dthrow, dash attack, fair; dthrow and pummel three times, then fair;
  - Fox's shine pillar into usmash;
  - four bairs in a row.
- **Added:**
  - two- and three-hit offstage kills, such as Sheik's bthrow, nair on a Fox at 16%, and dair, bair on a Fox at 92%;
  - Fox's nair, dash attack, shine, shine, with the last hits offstage.
- **Matchups:** the spread between attackers narrows only a little, from 18 points to 13, and between victims from 23 to 19. The victim-relative damage helps, but the evidence that matchups need no retuning is thin. Most of what this sample can show is that the clips are better, not that they're more even. 8.5 gives the stronger option.

### 8.5 Options not in the default

- **A bar per attacking character, from the user's own library** (own idea): the offline script stores each character's score at, say, its 75th percentile of kill conversions. The live bar for a combo is that character's bar, falling back to the global one. This makes every character's clip rate equal by construction, which is the real fix for problem 3. It is also a choice of taste: a character with dull kills still gets its share. Worth offering once the default has been watched live.
- **Ledgehog credit.** "The attacker was on the ledge within 1.5 s before the death" was true for 605 of 1,690 kills, so it is too loose to score. A real ledgehog test would need the victim's up-B (character-specific action states) meeting an occupied ledge. Left out.
- **Non-kill highlights.** An earlier version of these weights let through about 0.3 non-kill conversions a game at bar 10, mostly long scrambles. They need their own bar if wanted; untested at the final weights.

### 8.6 The offline tuning script

`app/scripts/clip-score.js <folder> [--top 30] [--bar 10] [--since 2026-10-01]`, read-only:

1. Reads every 2-player, human-only `.slp` in the folder (with `@slippi/slippi-js/node`; the package root is the browser build and refuses file paths).
2. Scores every finished conversion with **the same pure function the detector uses**. It goes in `combo-detector.js`, so the two can't drift.
3. Prints:
   - the top N, each as `file  mm:ss  Attacker > Victim  score [H D K E O]  moves…  kill %`, where mm:ss is `startFrame / 60` from GO;
   - clips per game at each grade;
   - the 20 conversions just above and just below the bar (where the weights matter);
   - each character's median kill percent, to refresh `ref`.
4. Writes `--json` for a later label pass.

300 games took about 140 s on the dev PC. The step that would make the weights trustworthy is the user marking 50–100 of those lines good or bad. The script then reports how many of each pass at each bar. A thumbs up/down on the Clips tab would collect the same labels from real clips (own idea).

**Built 2026-12-16**, as specified above with these differences:

- The score is its own pure module, `app/lib/combo-score.js` (`scoreConversion`, `scoreInGame`), not part of `combo-detector.js`, which calls `scoreInGame()` (live since 2026-12-16, below).
- The script reads the newest games first (`--limit N`), on any stage. Off a legal stage, only "below the stage" counts as offstage. Games of under a minute and games with a CPU are skipped.
- The labels go in a CSV: `--csv out.csv` writes every scored punish with an empty `label` column to fill with g or b in Excel, and `--labels out.csv` reads them back and rescores, so a weight change is judged against the same labels. It also lists the labelled punishes the bar gets wrong.
- **A minimum of three real hits** (`MIN_HITS`), added on the operator's first 20 ratings: every 1-2 hit edgeguard was rated bad, back throw then two offstage aerials included, while K + E + O alone carried them to 10.5. Throws, pummels and lasers aren't hits. Under three, the score is 0 (the parts are still reported) and the rater doesn't ask about it. This reverses §8's aim of passing a two-hit kill: the operator doesn't want those.
- Rating is `app/scripts/clip-rate.js <folder> [--limit 100] [--out app/data/clip-labels.csv]`: a page on 127.0.0.1 that shows one punish at a time (matchup, kill %, punish %, moves), plays it in Slippi's playback Dolphin (the Launcher's own, with the ISO from its settings; one window, a new `commandId` replays in it), and takes Good / Bad / Skip with keys. The score and grade show only after the rating, so they can't sway it. Punishes scoring 7–13 come three for every one from either end. Every rating is written at once to the same CSV `--labels` reads, and a re-run skips what is rated.
- "clipped" in its output is the live clipper as saved on the Clips tab (its grade, or the old limits when that toggle is on); `--labels` also reports the old limits at their saved values.
- Tests: `tests/combo-detector.test.js` (its row in `tests/README.md`).

**slp_combo_finder at Solid decides the stretch; live 2026-12-16.** The operator asked for the finder's Solid rule as the definition of a combo, the score to grade it with Decent as the default bar, and no basic edgeguards or punishes with big gaps between hits. Built:

- `app/lib/combo-finder.js` ports `combo_start()` (§3) to slippi-js post frames, with slp_parser's broad-state table. A kill conversion's `endFrame` is the victim's first Dead frame (173 of 213 kills checked; star KOs about 131 frames later, so `deathFrame()` looks back 200). The score counts only moves from the finder's first hit (less 3 frames: slippi-js stamps a move just before the hitstun starts), and a death the finder rejects scores 0 with its reason.
- Two rules from the stretches the finder passed on the tournament replays (76 Decent-or-better): the largest gap between hits had a median of 68 frames and p90 of 90, so **a pause over 90 frames (1.5 s) ends the combo**; and 11 began on a victim already offstage, 6 of them all-offstage with 3–4 hits, so **an edgeguard needs 4 real hits and gets no O**.
- The grade → strictness mapping is assumed (Solid 0, Decent .25, Cool .5, Sick .75, Hype 1; not checked in rwing's binary). Only Solid's limits are used, and those are the source's own numbers at strictness 0.
- `ComboDetector` now scores each finished kill and clips at the Clips tab's grade (`clipGrade`, default Decent); the five limits are gone. (Since 2026-12-17 the default is Solid and the limits are back behind a toggle: 8.8.)
- On the stream PC's tournament replays (`Documents\Slippi\slp files`, the 300 newest games, 1,788 kills): the old dock rule clipped 2.39 a game; the score clips Solid 0.31, Decent 0.26, Cool 0.21, Sick 0.15, Hype 0.07. What zeroed a kill: the finder's 20% (1,118), its 3 attacks (389), no hit in the run (101), a punish under 3 hits (57), an edgeguard under 4 (18), a grab chain (1). Through the live detector on the 80 newest: Decent 0.20 a game, 2.5 ms to scan a finished game.

### 8.7 Where each part comes from

| Part | Source |
|---|---|
| One graded control instead of separate limits | rwing's Coolness / slp_combo_finder's strictness [1][2] |
| Soft scoring instead of AND | Melee Ghost Streamer's 2-of-3 vote [6] |
| Throws and pummels are dull | slp-realtime's chaingrab and wobble rules [3], the gist before it [5], rwing's grab counter [1] |
| Per-character judgement | slp-realtime's `perCharacterMinComboPercent` [3]; keyed on the victim's kill percent here: own idea |
| Offstage test, ledge table | slippc [7]; already in `fun-stats.js` [11] |
| The window anchored at `endFrame` | ours (`combo-detector.js` 82–119) [11] |
| Novelty discount, its tables, laser weight | own idea |
| Kill bonus with the 5 s last-hit rule, early-kill term | own idea |
| The weights and the bar | own idea, checked only on this sample |
| Large-single-hit rule | **not taken**: slp-realtime rejects one-hit kills [3]; here they're wanted, and the score already rates them low unless early or offstage |

### 8.8 Fitted to the operator's ratings (2026-12-17)

The operator rated every rateable kill in the 300 newest tournament games: 104 kills, 59 good and 45 bad. They asked for the score to be fitted to them, leaning to Solid; for the old limits back behind a toggle; and for clauses such as "a chain grab doesn't count" in both rule sets.

How well each part told good from bad (AUC; 0.5 is a coin toss):

| Term | AUC |
|---|---|
| The score as it was (H + D + K + E + O) | 0.742 |
| D, damage against the victim's kill % | 0.870 |
| H, discounted hits | 0.780 |
| E, early kill | 0.608 |
| Last hit to death, seconds (lower is better) | 0.630 |
| O, offstage hits | 0.481 |

A logistic fit gave D about 3.5 times H's weight a unit, O slightly negative and the last-hit gap negative. What changed:

- **D's weight is 18, three times what it was.** O is gone: offstage hits told good from bad no better than chance.
- **K fades** from 3 (last hit 2 s or less before the death) to 1 (5 s or more), instead of jumping from 3 to 1 at 5 s.
- **The clauses** (`judgeMoves`), shared by both rule sets:
  - a chain grab's regrabs (a throw after a throw with no real hit between) count nothing, damage included;
  - a jab string and back-to-back shines are one hit (their damage counts);
  - pummels, throws and lasers aren't hits;
  - a 1.5 s pause ends the combo;
  - 3 real hits at least, 4 for an edgeguard.
  
  On the ratings they zeroed 1 good kill (jab, jab, jab, knee) and 4 bad.
- **The grades**, leaning to Solid (the default). Good and bad kills passing at each bar:

  | Grade | Bar | Good (of 59) | Bad (of 45) |
  |---|---|---|---|
  | Solid (default) | 10.5 | 55 | 19 |
  | Decent | 12 | 45 | 9 |
  | Cool | 13 | 34 | 2 |
  | Sick | 14 | 26 | 0 |
  | Hype | 16 | 11 | 0 |
  | Old limits, defaults (4 hits, 30%, a kill) | | 40 | 7 |

  The new score's AUC is 0.882.
- **The old limits are back as `clipRule: "limits"`** (`judgeLimits`): min hits (real hits, after the clauses, and never under the clauses' 3 or 4), min damage (counted damage), a kill, the window and the max length (the judged stretch).
- **Rates.** Across the 300 games: Solid 0.25 a game, Decent 0.18, Cool 0.12, Sick 0.09, Hype 0.04. Through the live detector on the 80 newest: Solid 0.21, the old limits 0.20, and the old limits without a kill 0.85.

The fit and the bars are judged on the same 104 ratings, so they flatter it. New ratings from other games are the check.

### 8.9 Risks and open questions

- **104 ratings from one operator, fitted and judged on the same set** (8.8). The rater keeps adding to `app/data/clip-labels.csv`, and `clip-score.js --labels` re-judges every grade against it.
- **The sample is narrow.** Mostly Sheik, Fox, Falco, Falcon and Marth.
  - Puff: Rest is one move, so it scores K 3, H 1 and some damage, and fails unless early or offstage. That is the same direction as slp-realtime's 85% for Puff, but unchecked.
  - Ice Climbers: pummels are worth 0, so wobbles fail. Desynced throws aren't handled.
  - Peach and Pikachu: barely in the sample.
- **Move ids for items and projectiles** (turnips, Link's bombs, Samus missiles) weren't checked. If they land as one id, their repeats are discounted like any move; if as misc (1), the same. **Unverified.**
- **Live vs finished files.** Everything was computed on finished replays. slippi-js computes conversions the same way per frame, and the offstage lookup only reads frames before `endFrame`. Still, it should be replayed live per `docs/TESTING.md` before an event.
- **SDs and the 5 s rule.** A hit and then an SD within 5 s still counts as a full kill. A ledgehog that lands no hit near the death gets K 1 unless the last hit was within 5 s.
- **Trades.** A conversion whose `openingType` is `trade` is scored like any other. It could be marked down; not tested.
- **rwing's exact grade numbers are unknown** (Section 3). Naming our grades after rwing's suggests a match that isn't proven. Plain labels may be better.
- **Doubles** are still not covered: slippi-js makes no conversions with four players [8].

---

## 9. Sources

1. AlexanderHarrison/slp_combo_finder, commit `921f20ff8022410c1fad34df433cb6cd55902fca` (2025-08-27): `src/lib.rs`, `src/main.rs`, `Cargo.toml`. https://github.com/AlexanderHarrison/slp_combo_finder/blob/921f20ff8022410c1fad34df433cb6cd55902fca/src/lib.rs
2. rwing a2.3, `rwing-windows-dx12-a2.3.exe` (19,171,328 bytes, in the user's `Desktop/Melee`): printable strings at file offsets `0xc412c0` ("Finding Combos..."), `0xc41c21` and `0xc41c2d` (Coolness and its grades, after the filter labels), `0xc41c7d` and `0xc41c94` (Find Similar Situations, Strictness), `0xc44826` and `0xc44837` ("No combos found." and the empty-result hint), `0xc66393` (the slp_combo_finder source path at `921f20f`). Read with a byte scan; the program was not run.
3. vinceau/slp-realtime v5.0.0, commit `340243559c2084ba656a162079a9cb7cf947d5ae` (2026-10-31): `src/utils/combo/filter.ts`, `src/utils/combo/criteria.ts`, `src/events/combos.ts`, `package.json`. https://github.com/vinceau/slp-realtime/tree/340243559c2084ba656a162079a9cb7cf947d5ae/src
4. vinceau/project-clippi, commit `e67c1b421cd316533da23dd960fb08a0296f4c32` (2026-07-15): `src/renderer/lib/automator_manager/combo.ts`, `…/types.ts`, `src/common/fileProcessor.ts`, `src/renderer/components/combos/ComboForm.tsx`, `src/renderer/lib/profile.ts`. https://github.com/vinceau/project-clippi
5. IvantheTricourne, `getSlippiCombos.js` gist, revision `877b36ee760bc66969766bab6ef28a45611d17ee` (2019-12-08). https://gist.github.com/IvantheTricourne/333c5b2fe8d09a00cdaa307773d04b62
6. Sheepolution/Melee-Ghost-Streamer, commit `96ca4e5876fc36052468d4363af95a195c68cb35` (2026-11-01): `app/src/autoloader.js`. https://github.com/Sheepolution/Melee-Ghost-Streamer
7. pcrain/slippc, commit `8d79a665392e491edd62150687a956e45a7a0fe7` (2026-02-07): `src/analyzer.h`, `src/analyzer.cpp`, `src/enums.h`, `src/analysis.h`. https://github.com/pcrain/slippc
8. project-slippi/slippi-js, commit `a11acabbed5c991b6c8d461926b90ee01688b4ef` (2026-11-19): `src/common/stats/conversions.ts`, `combos.ts`, `common.ts`, `src/common/types.ts`. Cross-checked against the compiled 9.1.3 in `app/node_modules/@slippi/slippi-js/dist/common/stats/`. https://github.com/project-slippi/slippi-js/tree/a11acabbed5c991b6c8d461926b90ee01688b4ef/src/common/stats
9. project-slippi/slippi-js, same commit: `src/common/melee/moves.json`, `src/common/melee/types.ts` (character ids).
10. AlexanderHarrison/slp_parser, commit `f18c533d55b828f7f6eaaae451df8b3bf3421494` (2026-08-13): `src/states/mod.rs` (`StandardBroadState`, `is_actionable`, the 341-entry broad-state lookup), `src/file_parser.rs` 578 (`anim_frame`). https://github.com/AlexanderHarrison/slp_parser
11. This repo: `app/lib/combo-detector.js`, `app/lib/clip-recorder.js`, `app/lib/clipper-settings.js`, `app/lib/game-source.js`, `app/lib/set-stats/fun-stats.js` (`LEDGE_X`), `app/public/dock/dock.js` (`CLIP_FIELDS`, 3560–3574), at `342d090` plus the working tree of 2026-12-16.
