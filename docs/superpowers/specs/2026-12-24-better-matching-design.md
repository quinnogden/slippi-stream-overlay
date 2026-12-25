# Better matching for hands-off sets: design

Status: **built**, approved 2026-12-24. How it works now is [HANDS-OFF.md](../../HANDS-OFF.md). Still to do: one event run by hand with the log read afterwards (step 6). Builds on [hands-off sets](2026-12-23-hands-off-sets-design.md) and [several Wiis](2026-12-23-side-setup-design.md); their rules stand unless this says otherwise.

## Why

Hands-off sets should run a whole night on up to four Wiis with nobody at the desk. Today about four sets in ten still wait for a name, mostly because the app matches each player on one character: the last one it saw. Players who switch, like BS (Marth, Pikachu) and Big Matt (Marth, Fox, Falco), break that.

**It worked if** the past nights, played back, name at least 80% of singles and doubles sets and would report none wrongly; and one live event with reporting off then names none wrongly.

## What it does

1. **Several characters per player**, with how often they play each.
2. **Names a set by weighing every clue**, and says why.
3. **Learns from the past games on this PC**, once.
4. **Looks up new players on LuckyStats** whenever an event loads.
5. **Puts names up during the warmup.**
6. **Trusts every game once you say the tournament has started.** Friendlies are your call, per Wii.
7. **Sends the score to start.gg during the set.**

## Non-goals

- Characters or stages in the start.gg report: still winners only.
- A change to the handwarmer rule: it threw away none of 624 real singles games.
- LuckyStats ratings or win chances as a clue: who is likely to win says nothing about who is playing.
- Crew battles, and choosing what's on stream.

**Failure even if it works:** a wrong result on the live bracket; a set loaded by hand being changed; a character you set by hand being overwritten.

## What was measured

Past games on this PC were matched to start.gg by finish time and score, never by character. They were then replayed in order, so each set used only what was known before it.

**Singles: 170 sets, 30 nights**

| | Named | Wrong set | Wrong sides | Named a set when the real one was taken away |
|---|---|---|---|---|
| Today's rule, with LuckyStats characters | 112 (66%) | 4 | 0 | 14 |
| Every character counted equally | 91 (54%) | 1 | 0 | 16 |
| **Every clue weighed, 95% sure** | **150 (88%)** | 1* | 1 | 1 |
| …and still 97% sure at the end, so reported | 141 (83%) | 1* | 0 | not measured |

\* Almost certainly an error in the answer key: the game has Nav's usual character, costume and name tag.

**Doubles: 85 sets.** Weighing every clue names 72 (85%), none wrong or swapped. Today's rule names 43 (51%).

**As built** (`match-check.js --measure`, through the app's own code, 32 tournaments): singles 156 of 182 named (86%) and 150 reported (82%), doubles 64 of 72 (89%) and 61 (85%). One wrong report, the one marked * above. The old rule on the same sets: 113 (62%) with 8 wrong, and 51 (71%).

**Friendlies:** none of the 170 singles sets had a friendly between the same two players in the 10 minutes before or after it.

**BS and Big Matt:** 23 of their 26 sets named right, against 11.

| Clue | What the past sets say |
|---|---|
| Same character as last time | 91% |
| Same costume, on the same character | 95% (singles only; doubles uses team colours) |
| In-game name tag | On 37% of singles players and 31% of doubles players. Nav's was on 45 of his 46 sets |
| Same port as last time | 50%, so it isn't used |
| Marked started on start.gg | 134 of 170 sets, most within a few minutes of game 1 |

**Limits of these numbers**
- The matched sets lean toward later rounds. In 90 harder, mostly early runs with about 12 sets open, it named 47 (today's rule: 36), measured before friendlies were trusted, as doubles and BS and Big Matt's sets were. In 44 of those, the set named was one that finished right then with that score.
- The weights were chosen on these same sets, so a live night may do a little worse. That's why one event runs with reporting off.
- The handwarmer check wasn't measured on doubles.

## Approaches

| | What | Trade-off |
|---|---|---|
| **A. Weigh every clue (picked)** | Each clue adds to a set's chances; named at 95%, reported at 97% | Names the most, and best for players who switch. The biggest change |
| B. Today's rule, clues must agree | Exactly one set fits, and the clues don't argue | 76% named, none wrong, but it named a missing set 6 times |
| C. Today's rule, better filters | Only drops sets that can't be playing yet | Least work; 4 wrong |

A likelihood score was turned down on 2026-12-23 because it couldn't say why it picked a set. This one does, and it asks when it isn't sure.

## What the operator decided

- Way A, for singles **and doubles**.
- Learn from the past games. Back up the player list and show what would be added first.
- A set opens on the character the player uses most, unless one is pinned.
- LuckyStats lookup on every event load, second mains included.
- Names go up during the warmup.
- Friendlies almost never happen on a stream setup during the tournament. Once it has started, every game on a tracked Wii is a real match. (This replaces leaving out a friendly played before a set.)
- The operator says when the tournament has started, and marks a Wii as friendlies by hand.
- start.gg gets the score during the set.
- No fixed date.

## How it works

### Characters per player

- Each player's record gains counts: sets per character, sets per costume of it, and sets per name tag. They sit beside TSH's own fields, which stay as they are.
- A set counts once per player, when it's reported or matched, as learning works now. In doubles it counts only when it's clear which partner was on which port.
- **Player list and Event roster:** every character is shown, most played first. Add one, remove one, or pin one as first. A pin stays until you take it off (today, the next set learned replaces it).
- A character added by hand or by LuckyStats counts as a few sets, so real games soon outweigh it.
- A set reported by mistake takes its counts back, as it does with characters now.

### Weighing the clues

- For every open set, and both ways round: how likely is each player to be on that character, costume and name tag, compared with anybody else? In doubles, the same for each pair, and what they played earlier tonight counts most.
- A set marked started on start.gg around game 1 gets a push. A set whose players were still in another set when game 1 began is ruled out.
- "None of these" is always one of the answers, for a player the app doesn't know yet or a set start.gg hasn't caught up on. It counts for less than in the first draft, now that friendlies are trusted.
- It looks again after every game. **95%** names the set. **97%** at the end lets it be reported; below that it waits for a tap.
- **Kept from today:** a station or a set somebody put on stream still settles a close call; no set or player is on two Wiis; hand-loaded sets are never touched; every reason to hold a report still holds it.
- If the games on two Wiis could both be a set (over 5% on the second), neither is named.
- **The dock says why**, for example: "Fox in 26 of 35 sets, usual costume, tag ZODD". When it asks, the likeliest sets come first.
- The weights live in one file, with the script that measured them. None is changed without running it again.

### Learning from past games

- One script, run once: it matches past games to start.gg and shows the list of what it would add. It writes only after your yes, with the player list backed up first.
- It takes only sets matched for certain (170 singles and 85 doubles so far).
- The same script repeats the measurements above.

### New players

- Loading an event starts today's **Fill in characters** by itself, in the background, at the pace it uses now. It adds second mains too.
- It never touches a character set by hand or learned from a game. The button stays.

### Warmups

- A warmup is weighed like a game. If it names a set, the names go up, and game 1 is judged afresh.
- It still never counts, and the set isn't marked started until game 1 has been recorded.

### When the tournament has started

- **A "Start tournament" key** in the dock, one press for every Wii. It only matters for Wiis with Hands-off on.
- **Before it:** games aren't scored, named or reported by the app. A set you load by hand works as it does now.
- **After it:** every game on a tracked Wii is a real match. Two players who just finished a set and play again are judged like anybody else, where today the app takes that for friendlies and doesn't score it. If no set fits, it asks and keeps the games.
- **Friendlies, per Wii:** the switch that's there now. It stays on until you press **Back to sets**, through a restart too.
- Warmups still never count.
- **It never starts by itself.** If start.gg shows the bracket running and you haven't pressed it, the dock reminds you.
- **Pressed late,** a game in progress counts. If the same two finished a game just before the press, that first set's report waits for your tap, because its score may be one short.
- It's kept over a restart, and goes off when you load another tournament. Going from doubles to singles on the same night leaves it on.

### The score during the set

- After each counted game, start.gg gets the games so far. A game taken back is taken back there too.
- It goes with the **Auto-report** switch, and only for a set that's named or loaded by hand. A failure is logged, never retried in a loop, and never delays the report.
- **Proven on the private test bracket, 2026-12-24:** a report with no winner (`reportBracketSet`) sets the score and leaves the set in progress. Each one replaces the last, a reset takes a wrong one off, and one that lands after the report is refused. An empty game list is ignored, and `updateBracketSet` with one does nothing.

## Order

1. Counts per player, and the player list's keys.
2. The past-games script: measure again, show you the list, then learn.
3. Weighing the clues, singles and doubles, with the reasons in the dock.
4. LuckyStats on event load; names during the warmup; the Start tournament key.
5. The score during the set, tried on the private bracket.
6. One event with reporting off. The log keeps today's rule beside the new one, so we can compare them.

## My calls, for you to check

- 95% to name and 97% to report, from the replayed nights.
- The dock reminds you to press Start tournament, but never presses it for you.
- Loading another tournament turns it off.
- A pinned character stays pinned.
- The handwarmer rule stays. One comment in it has "pause on" and "pause off" the wrong way round, and gets fixed.
