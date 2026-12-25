# Hands-off sets, and filling in missing characters: design

Status: **built**, for singles, doubles and every Wii. How it works now is [HANDS-OFF.md](../../HANDS-OFF.md); how it names a set was replaced by [better matching](2026-12-24-better-matching-design.md). A LuckyStats upload from it hasn't been tried for real.

## Why

The operator isn't always at the desk. The stream setup should keep running sets by itself: see two players start, work out which bracket set it is, score it, report it, upload it to LuckyStats, clear, and do it again.

**It worked if**, over a stretch of an event with nobody touching the dock, every set the app reported is right on start.gg and staged on LuckyStats, and every set it wasn't sure of is waiting with its games, one tap from being reported.

## Goals

- From an empty scoreboard, name the set being played, with each player on the right port.
- Report it when it's won, upload it, clear, repeat.
- Never report a set it isn't sure of. Never lose its games either.
- A button that fills in missing characters from LuckyStats, so the matching has more to go on.

## Non-goals

- Crew battles. Hands-off mode stands down for them. Doubles came later: [below](#doubles-checked-on-2026-12-24).
- Choosing which setup or scene is on air. The scene switcher already moves between Game and Player.
- Calling players, or deciding what is played next.
- Notifications on the phone. The open dock is where it asks.

**Failure even if it works:** a friendly reported as a bracket set; a set the operator loaded by hand replaced or cleared under them; a TO's result overwritten.

## Approaches

| | What | Why / why not |
|---|---|---|
| **Characters against the open sets, exactly one or ask (picked)** | A set is named only when its two players' characters fit and no other open set could | Easy to explain and to check. Leaves about half the sets in pools for a tap |
| A likelihood score | Weigh characters, costumes, name tags, seeds and call order, and take the best | Names more sets, but the operator chose not to report best guesses, and nobody can say why it picked one |
| Follow the TO's stream queue | Load whatever set start.gg has on our stream | Certain, but only when a TO keeps the queue. Used as extra evidence below |

## What the operator decided

- Unsure: keep scoring without names, show the likely sets on the phone, and report once one is tapped.
- Sure: report after today's **5 second** countdown. (A 60 second wait was offered and turned down.)
- Clear after the stats popup has come down, or at once when a new game starts. Never when the next set is already loaded by hand.
- Build order: the button, then hands-off mode on Main, then the second Wii.

## What was measured

Five past Hundred Acres singles brackets, 331 sets, with characters drawn at random from the player list. 96% of players had a known character, and 10–20% weren't on it that day.

| | All sets | Top 8 |
|---|---|---|
| Sets open at once | 11.6 | 2.6 |
| Characters fit exactly one | 46–53% | 59–73% |
| …and it's the wrong one | 4–9% of those | 1–2% of those |

- About 18% of random pairs playing a friendly look like exactly one open set.
- About 12% of pairs are on the same character.
- 24 of the 25 entrants in the last two singles events have a character on the player list.
- LuckyStats' player endpoint returns the main character and takes ten players a request, by start.gg **user** id. Of 200 names with no character, 7 have a start.gg id saved. Exact tags matched against the entrants of the last 20 events found 43 (11 more matched two people). 33 of the 43 have an account, and 23 of those have a main on LuckyStats.

It's a simulation: it can't know how often friendlies happen on the stream setup, or who really plays off their main. The rehearsal below is the real test.

## Naming the set

**Open sets** are the loaded singles event's sets with both players known and no result, less any set loaded on another setup.

A player **fits** a character when it's the one their sets open on (the player list's `preferredMain`). A player with no character on the list could be anyone, so they fit everything.

1. **At each game start** with no set loaded, look for open sets where one player fits one port's character and the other fits the other's.
2. **Exactly one, and both players have a known character that matches:** load it, with the ports set by character. The dock marks it **Named by the app**.
3. **More than one, but only one of those is marked on our start.gg stream:** load that one.
4. **Otherwise it's unsure.** That includes a pair on the same character, unless their usual costumes tell them apart.

- **Until a game has counted, it's judged again at every game start**, so a handwarmer on other characters doesn't fix the name.
- **Once named, it stays.** One player changing character on the same ports is a counterpick. If both characters change, or the ports in use do, the app stops and asks whether it's still this set. Nothing is reported until that's answered.
- **A set loaded by hand always wins**, at any time, and is never named over.

### Friendlies

- After a set is reported, more games from the same two characters on the same ports are taken as friendlies: not named, not scored. The dock says so, with an **It's a set** key.
- *Added after the rehearsal:* the next pair on the same characters and ports looks just the same. So skipped games that would have won an open set they fit go to Waiting for a name when the next pair starts, never reported without a tap.
- **Except when those two really do meet again next.** If the bracket now has an open set between them (a grand final reset), it's loaded at once.
- Handwarmers count for nothing, as now.

### Unsure

- The scoreboard shows the characters and the score, with no names.
- The games are kept with their ports, characters and replay files, and saved, so a restart loses nothing.
- **It keeps narrowing while the set is being played.** A set that gets a result elsewhere drops off the list. If exactly one is left and rule 2 holds for it, it's named and takes the games already played.
- **Once the games are over, only a tap names it.** The last set left on a list may just be the last one to finish.
- An unsure set is over when both characters change, or when its score would win every set it could be. It then moves to **Waiting for a name**, and the next pair starts afresh.

## Reporting

The Auto-report path that exists, with its 5 second countdown, Cancel and Report now. Hands-off mode turns the same rules on for its sets and adds:

- **Read the set again first.** If start.gg already has a result, the app keeps that one, reports nothing, and says so. The upload follows only if the scores agree, as it does today for a set a TO reports.
- **Every game has to be a Slippi game.** A score changed by hand still waits for Report, as now.
- **Then the upload**, by the existing chain: games bundled, archived, queued and retried. A set whose upload hasn't landed stays listed in Stream sets. LuckyStats itself holds sets until the tournament is finished there, which is still the operator's press.

### A wrong one

**Wrong set**, on the reported set for as long as it's on the scoreboard and in Stream sets after that, does it all: resets the set on start.gg, cancels its upload, and puts its games back in Waiting for a name. It asks first. If a later set has already been played on that result, it says so and leaves the reset to the TO.

## Clearing

- After a report, the scoreboard stays up until the stats popup has been up and come down. With the popup's automatic show off, or no stats to show, that's 60 seconds.
- A game starting clears it at once, before that game is named.
- If a set was loaded meanwhile, nothing is cleared.
- It applies to sets loaded by hand too, while hands-off mode is on.

## The dock

```
[ Hands-off: on ]   Working out the set…  Fox vs Marth
+--------------------------------------------------+
|  Which set is this?            1 - 1, still on   |
|   [ Player A vs Player B    Winners R2 ]         |
|   [ Player C vs Player D    Losers R1  ]         |
|   [ Another set… ]     [ Friendlies ]            |
+--------------------------------------------------+
|  Waiting for a name (1)                          |
|   Falco 3 - 1 Sheik   7:42 PM   [ Name it… ]     |
+--------------------------------------------------+
```

- The question sits in the lines under the header, so it's on every page. The list of finished ones is a block of its own, **Waiting for a name**, on Live and Wrap up.
- **Naming a finished one** also asks who was who when both played the same character. It then reports with every game and uploads, without going on the scoreboard. If the set already has a result, it only attaches the games.
- **Friendlies** drops the games. Their replay files stay where Slippi wrote them.
- The switch is on the Scoreboard and under Auto-report in Settings. It stays on across a restart, and every device shows it.
- **It won't turn on** without a loaded singles or doubles event and a start.gg token, and says which is missing. With no LuckyStats login it turns on with a warning that nothing will upload.

## Filling in missing characters

**Fill in characters**, on the Player list:

1. Takes every name with no character. Nobody who has one is touched, whether it was learned or set by hand.
2. Finds their start.gg account: from the id saved with them, or by **exact tag** among the entrants of the loaded event and the series' last 20. A tag that belongs to two people is skipped and listed.
3. Asks LuckyStats for their main, ten at a time, placing each answer by the id it came back with.
4. Saves the character with the default costume, and the start.gg id with it. A set played on stream later replaces it, as learning does now.
5. Says what happened: how many were filled, how many have no main there, how many couldn't be found, and which tags were skipped.

- Entrants of the loaded event who aren't on the list yet are added and looked up too, since they're the ones about to play.
- Names with no answer stay without a character until they play a set on stream.
- It runs in the background inside the stats' request budget, can be pressed again safely, and needs the LuckyStats key.

## Stages

1. **Fill in characters.**
2. **Naming, in the dark.** The app works out each set and logs what it would have done, next to what the operator loads by hand. It changes nothing. One event's log shows the real hit rate and how often friendlies fool it. **The operator looks at that before stage 3 is used live.**
3. **Hands-off mode:** naming, unsure sets, reporting, clearing, Wrong set.
4. **Rehearsal** on a test tournament on start.gg, with replays fed in as live games: a clear set, one that fits two, a pair on the same character, friendlies after a set, a grand final reset, a TO reporting first, and a restart in the middle.

Then the second Wii. Each setup gets its own switch, countdown and unsure games. A set that fits what's being played on both is unsure on both.

## Tests

One new `tests/hands-off.test.js`, plus the files that already cover reporting and the player list:

- Each naming rule, including an unknown player making a set unsure.
- Friendlies after a set aren't named, and a grand final reset is.
- A set loaded by hand is never replaced or cleared.
- A set with a result on start.gg is never reported over.
- Games kept while unsure land on the right set, with the right winner for each.
- Filling in never changes a player who has a character, and never uses a tag two people share.

## Doubles, checked on 2026-12-24

The idea: match each **team's pair of characters** to the two players of each team in the open sets. The game file says which ports are a team, and a report only needs the team that won.

**How it was checked.** This PC's 529 doubles games, matched to those nights' start.gg brackets by time and score, never by character: 85 sets over 30 nights could be matched for certain. 76% of the players on the player list were on their listed character.

| Rule (needs 3 of the 4 players known) | Named | Wrong |
|---|---|---|
| Every known player on their listed character | 27% | 1 set, and 1 with the teams swapped |
| One player may be off, no other open set within one | 54% | 1 with the teams swapped |
| The same, with what a team played earlier that night ahead of the list | 56% | 1 with the teams swapped |
| **The same, and the teams the right way round must fit by 2 characters more than swapped** | **51%** (43 of 85) | **0** |

- A swapped pair of teams is the worst mistake: the right set, reported for the wrong winner. It's what the last rule stops.
- **It passes the bar (half named, none wrong), only just.** The last condition was added after seeing the mistake it stops, so it was never tested on nights it hadn't seen, and none wrong in 43 doesn't rule out a few in a hundred. The player list was today's, not that night's.
- So it logs for an event with reporting off first, and the operator reads that log before it reports.

**Built on 2026-12-24** with the last rule (`app/lib/hands-off/match.js`). The same 85 sets through the app's own code: 43 named, none wrong, none with the teams swapped. It runs whichever is loaded, a singles or a doubles event; the rest of this document holds for both, with a team where it says a player.

- **Friendlies and "is it still them?"** go by the ports and both teams' characters: nobody changed is the same four, one of the four on something else could still be them, two changed asks.
- **A winners or losers final won as a Bo3 isn't reported by itself.** 14 of 24 of those were played as a Bo5, and a report at 2–0 would lose the rest of its games. It goes at three wins, or when Report is pressed, or at once if the best-of was picked by hand. Setting the doubles rule to the night's own format settles it.
- **Which partner is on which port** follows their characters when those say, else the order start.gg has them. A report needs only the team. Nothing is learned about anybody's characters from doubles.
- **Four people on a singles night, or two on a doubles one,** aren't scored on anything hands-off is running.

## Left to the builder

- Where unsure games are kept, and how they move onto a set.
- How LuckyStats' character names map to the app's. One it doesn't know is skipped and logged.
- How past events are listed for a series.

## Calls made here, not by the operator

- Doubles goes by the pair of characters each team played earlier tonight, then by the player list.
- The friendlies rule, and asking again when both characters change.
- Only a tap names a set once its games are over.
- Never reporting over a result start.gg already has.
- Wrong set, and what it takes back.
- 60 seconds before clearing when there's no stats popup.
- A stage that only logs, for one event, before it runs by itself.
- In-game name tags aren't used. About half of 285 recent singles games had one, but only 8 different tags, so they'd need learning first.
