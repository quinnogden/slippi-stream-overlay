# Hands-off sets

With **Hands-off** on, sets run with nobody at the desk. The app works out which bracket set is being played from the characters, puts it on the scoreboard, starts it on start.gg, keeps score, reports it, uploads its replays to LuckyStats, clears the scoreboard and waits for the next one.

**When it isn't sure, it asks, and it never reports on a guess.** Expect to name around half the sets with a tap, more in pools and fewer in top 8. Whatever nobody answers waits with its games kept.

What to press for each thing it says is in [TOURNAMENT-DAY.md](TOURNAMENT-DAY.md#hands-off). This guide is how it decides.

## Turning it on

1. Connect start.gg (**Settings → Accounts**) and load tonight's singles or doubles event.
2. Log in to LuckyStats in the same place. Without it, sets are still reported and nothing uploads.
3. In the **Player list**, press **Fill in characters**. It looks up everyone who has no character on LuckyStats. The more characters the app knows, the more sets it can name.
4. Set the **Best-of rules** to the night's format. A set is reported the moment it's won by that rule.
5. Press **Hands-off** on the Scoreboard (under **More keys**), or its switch in Settings. It stays on over a restart.

Each Wii has its own switch ([SEVERAL-WIIS.md](SEVERAL-WIIS.md)).

**A set you load or type yourself is yours.** It's never renamed, questioned or cleared until it's been reported.

## How a set is named

At each game's start, the app looks through the open sets: both players known, no result yet, and not on another Wii.

1. **Characters.** A player fits the character their sets open on. A set is named only when it's the one open set that fits, and both of its players have a character the app knows. Someone with no character could be anyone, so they never make a set certain.
2. **Something a person said settles a tie:** the TO put the set at this Wii's start.gg station, or somebody put it on your start.gg stream by hand.
3. **Otherwise it asks**, and keeps scoring without names. If the other sets it could be get results while this one is played, the list gets shorter, and it names the last one left if both its players' characters are known.

Both players on the same character, a set that fits the games on two Wiis, and a player already in a set on another Wii are never settled by guessing.

Until a game has counted, the name is judged again at each game's start, so a warm-up on other characters doesn't fix it.

### Doubles

Doubles goes by each **team's pair** of characters: what they last played tonight, else the player list. All of these must hold:

- three of the four players have a known character;
- at most one of the four is on something else;
- no other open set comes within one character of fitting;
- the teams fit the right way round by two characters more than swapped.

On 85 past sets that named half, and none wrong. **Don't loosen one without measuring again** ([the numbers](superpowers/specs/2026-12-23-hands-off-sets-design.md#doubles-checked-on-2026-12-24)).

## What it asks

The questions are in the lines at the top of the dock, on every page. Another Wii's question has that Wii's name on it.

| Question | When |
|---|---|
| **Which set is this?** | More than one set fits, none does, or a character isn't known |
| **Who played … on port 1?** | It knows the set, but not who is on which port |
| **Is it still …?** | Both characters or the ports changed before the set was won |

Nobody has to answer. The games go on being scored, and a set that ends with no name goes to **Waiting for a name** (on Live and Wrap up). A tap there names it and reports it.

## When it reports

By the same rules as **Auto-report**: a Slippi game wins the set by its best-of, a 5 second countdown runs with **Cancel** on it, then the result goes to start.gg with every game. start.gg is read again first. **A result already there is never reported over.**

It holds the report, says why, and waits for **Report** when:

- a game may be missing: over 2½ minutes between two games of the set, a game with no end, or the Wii disconnected for a while;
- a game was scored by hand;
- it's a winners or losers final in doubles won as a Bo3, since about half of those are played as Bo5. Picking the best-of by hand settles it;
- a question about the set is still open.

If start.gg doesn't take a report, it's tried again every minute, then every 5 minutes after ten tries.

**After a report** the scoreboard stays until the stats popup has come down, or 60 seconds with no popup. A new game clears it at once.

### Getting one wrong

**Wrong set**, on the Scoreboard or in Stream sets, asks and then takes back the result, the upload and the characters it learned. Its games go to Waiting for a name. Do it before the next round is played on that result.

## Friendlies

- **The same two characters on the same ports after a report are taken for friendlies**, and not scored. The exception is a grand final reset, where the bracket has those two meeting again. **It's a set** corrects it.
- **The next pair can look just the same.** So skipped games that would have won an open set wait for a name.
- **For a whole setup of friendlies**, press **Friendlies** on that Wii instead ([SEVERAL-WIIS.md](SEVERAL-WIIS.md#friendlies)).

## The time between games

Over 3 minutes between two games means a new group of players. Less says nothing, because the next set often starts within a minute or two.

Time is a fallback. It ends a set with no name, picks up games played while the app was off, and matches a waiting set to one that somebody else reported. **It never names a set that would then be reported.**

## Before you trust it

Even with Hands-off off, the app logs what it would have named each game beside the set you loaded. After an event run by hand, read how it would have done:

```powershell
node app/scripts/hands-off-report.js
```

Do that once for singles and once for doubles before leaving it alone. It says nothing about games you didn't load a set for.

**What's been checked** ([TESTING.md](TESTING.md#hands-off-sets) has how):

| | Reported by itself | Wrong |
|---|---|---|
| A private test bracket on start.gg, with its questions answered | 15 of 15 | 0 |
| A real singles night played back with nobody there | 7 of 13 | 0 |
| Four doubles nights played back with nobody there | 11 of 22 | 0 |

The played-back nights were measured before the app held sets that may be missing a game, so a few more may wait now. The rest were waiting for a name or for **Report**, with their games kept.

**Not tried yet:** a live event, and a real LuckyStats upload started by hands-off. Watch the first one.

## For whoever changes it

The rules are in [CLAUDE.md](../CLAUDE.md) ("Hands-off sets") and the reasons in [the design](superpowers/specs/2026-12-23-hands-off-sets-design.md).

| File (`app/lib/hands-off/`) | What |
|---|---|
| `index.js` | The states: whose the scoreboard is, the questions, what holds a report, clearing |
| `match.js` | Which set it is. Pure |
| `files.js` | The time between games, and games played while the app was off |
| `trial.js` | The log of what it would have named |

It keeps `app/data/hands-off.json` (another Wii's: `hands-off-<id>.json`) and `hands-off-trial.jsonl`. `tests/hands-off.test.js` covers it. **Every entry point catches its own errors: it can't stop a game being scored.**
