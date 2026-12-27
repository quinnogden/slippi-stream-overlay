# Hands-off sets

With **Hands-off** on, sets run with nobody at the desk. The app works out which bracket set is being played from the characters, costumes and name tags, puts it on the scoreboard, starts it on start.gg, keeps score, reports it, uploads its replays to LuckyStats, clears the scoreboard and waits for the next one.

**When it isn't sure, it asks, and it never reports on a guess.** Expect to name about one set in seven with a tap, up to half in the first rounds, when a dozen sets are open at once. Whatever nobody answers waits with its games kept.

What to press for each thing it says is in [TOURNAMENT-DAY.md](TOURNAMENT-DAY.md#hands-off). This guide is how it decides.

## Turning it on

1. Connect start.gg (**Settings → Accounts**) and load tonight's singles or doubles event.
2. Log in to LuckyStats in the same place. Without it, sets are still reported and nothing uploads.
3. Check the LuckyStats ratings key is in the same place. With it, the app looks up this event's players by itself as they enter, their main and second character. The more it knows, the more sets it can name. (**Fill in characters**, in the Player list, does everyone else on the list.)
4. Set the **Best-of rules** to the night's format. A set is reported the moment it's won by that rule.
5. Press **Hands-off** on the Scoreboard (under **More keys**), or its switch in Settings. It stays on over a restart. Each Wii has its own switch ([SEVERAL-WIIS.md](SEVERAL-WIIS.md)).
6. **When matches are called, press Start tournament**, at the top of the dock.

### Start tournament

**Until you press it, no game is scored or named**, so people can play friendlies on the stream setups. A set you load yourself is scored as always. **After it, every game is a match**, on every Wii with hands-off on.

- One press is for every Wii. It lasts over a restart, and from doubles to singles on the same night. Another tournament starts with it off.
- The dock says so louder once start.gg shows the bracket running.
- **Pressed late,** the game being played counts. If the same two finished one just before, that may have been their game 1, so their set waits for **Report**.
- Pressed by mistake: untick **Tournament started** in Settings, with Auto-report.

**A set you load or type yourself is yours.** It's never renamed, questioned or cleared until it's been reported.

## How a set is named

At each game's start, the app looks through the open sets: both players known, no result yet, and not on another Wii.

1. **It weighs every clue**, for each set and both ways round:
   - **The characters**, against how common each is here. A Pikachu says far more than a Fox. Every character a player has been seen on counts, by how many sets, so somebody who plays two is known on both.
   - **The costume**, against the ones they usually wear.
   - **The name tag**, once somebody has been seen under it.
   - **start.gg:** a set marked started just before the first game is likelier, and one whose players were still in another set then is ruled out.
2. **95% sure, it puts the names up.** The reason is on the Scoreboard, like "Fox in 26 of 35 sets, usual costume, tag ZODD".
3. **Something a person said settles a tie:** the TO put the set at this Wii's start.gg station, or somebody put it on your start.gg stream by hand.
4. **Otherwise it asks**, the likeliest set first, and keeps scoring without names. It looks again after every game, with all of them.

"None of these" is always weighed too, so the only set left isn't named just for being the only one. Two players on the same character are told apart by costume or tag, or it asks who is who. A set that could be the games on two Wiis is named on neither, and nobody is put in two sets at once.

Until a game has counted, the name is judged again at each game's start, so a warmup on other characters doesn't fix it. A name found during the warmup stays up until game 1. The warmup never counts.

### Doubles

The same, by **team**. Partners count whichever way round they sit, what a team played earlier tonight counts most, and costumes don't count, because they're the team colours. Three known players out of four can be enough; two aren't.

## What it asks

The questions are in the lines at the top of the dock, on every page. Another Wii's question has that Wii's name on it.

| Question | When |
|---|---|
| **Which set is this?** | More than one set fits, none does, or a character isn't known |
| **Who played … on port 1?** | It knows the set, but not who is on which port |
| **Is it still …?** | Both characters or the ports changed before the set was won, or somebody plays under another name tag |

Nobody has to answer. The games go on being scored, and a set that ends with no name goes to **Waiting for a name** (on Live and Wrap up). A tap there names it and reports it. **Is it still …?** answers itself once the two playing now have won the set the clues say they're in: theirs is reported and the unfinished one waits. When only the ports changed and the clues say it's the same two, it turns the ports round and carries on without an answer. **Yes, same set** pressed during that game turns them round too.

## The score during the set

After each game the score goes to start.gg, so the bracket there shows 1–0, 1–1 and so on while the set is played. **Auto-report** does the same for a set you load yourself. The game that wins the set isn't sent by itself: it goes with the report.

- A game taken back with − is taken back there too, and 0–0 clears it.
- **A score on the wrong set comes off by itself**, about 10 seconds after **Wrong set**, or after another set is loaded over it. That resets the set on start.gg, so the app only does it while start.gg still shows exactly the score it sent. A result or score somebody else put in is never touched.
- A set waiting for a name or for Report keeps the score it had.
- If start.gg refuses three times, the dock says which set to reset there.
- Loading a set that already has a score brings that score with it, as games scored by hand. That's how a set carries on at another Wii, and why it then waits for **Report**.

## When it reports

By the same rules as **Auto-report**: a Slippi game wins the set by its best-of, a 5 second countdown runs with **Cancel** on it, then the result goes to start.gg with every game. start.gg is read again first. **A result already there is never reported over.**

It holds the report, says why, and waits for **Report** when:

- a game may be missing: over 2½ minutes between two games of the set, a game with no end, or the Wii disconnected for a while;
- a game was scored by hand;
- it isn't 97% sure of the set with every game in. A set you named, or the TO's station or stream did, isn't held for this;
- it's a winners or losers final in doubles won as a Bo3, since about half of those are played as Bo5. Picking the best-of by hand settles it;
- a question about the set is still open;
- the same set came back after others had sat down, and its earlier games are waiting without a name;
- a game was missed while the app was off or asking (one that's still on when the app is back is counted like any other).

**The next pair doesn't have to wait for you.** When they start, a set that was won and held moves to **Waiting for a name** with the reason. A tap on it there reports it. None of its games or theirs get mixed.

**When start.gg renumbers the bracket** as a set is being won, the countdown starts again on the new number. A result a TO has reset isn't sent a second time.

If start.gg doesn't take a report, it's tried again every minute, then every 5 minutes after ten tries.

**After a report** the scoreboard stays until the stats popup has come down, or 60 seconds with no popup. A new game clears it at once.

### Getting one wrong

**Wrong set**, on the Scoreboard or in Stream sets, asks and then takes back the result, the upload and the characters it learned. Its games go to Waiting for a name. Do it before the next round is played on that result.

## Friendlies

Once the tournament has started, the app never takes a game for a friendly by itself. You say so:

- **A setup that's done with matches:** press **Friendlies** on that Wii ([SEVERAL-WIIS.md](SEVERAL-WIIS.md#friendlies)).
- **One pair, between matches:** press **Friendlies** where it asks which set it is. Their games are dropped until somebody else sits down, or for 3 minutes without one. **It's a set** brings them back.

The same two playing on after their set are judged like anybody. They're never named as the set one of them plays next: that needs the other player in it. They get another set if the two of them have one, or it asks. In a grand final reset, it's the reset.

## The time between games

Over 3 minutes between two games means a new group of players. Less says nothing, because the next set often starts within a minute or two.

Time is a fallback. It ends a set with no name, picks up games played while the app was off, and matches a waiting set to one that somebody else reported. **It never names a set that would then be reported.**

With start.gg down, the list of open sets gets old, and a name can be put up for a set that's already over. When start.gg is back and shows a result from before these games ended, the name comes off and the games wait without one.

## Before you trust it

Even with Hands-off off, the app logs what it would have named each game beside the set you loaded. After an event run by hand, read how it would have done:

```powershell
node app/scripts/hands-off-report.js
```

Do that once for singles and once for doubles before leaving it alone. It says nothing about games you didn't load a set for.

**What's been checked** ([TESTING.md](TESTING.md#hands-off-sets) has how):

| | Reported by itself | Wrong |
|---|---|---|
| 182 past singles sets, by the clues | 150 (82%) | 1, most likely a mistake in the answers |
| 72 past doubles sets, by the clues | 61 (85%) | 0 |
| A private test bracket on start.gg, with its questions answered | 15 of 15 | 0 |
| A real singles night played back with nobody there, on one Wii | 8 of 13 | 0 |
| …on four Wiis at once | 6 of 13 | 0 |
| …with the app killed three times | 9 of 13 | 0 |
| …four times with links, start.gg and the app failing | 11 of 49 | 0 |
| Four doubles nights played back with nobody there | 17 of 22 | 0 |
| 70 made-up nights, on one to four Wiis, with changed ports, resets, stale lists and restarts (2026-12-25) | what it was sure of | 0 |

The nights knew only what earlier nights had taught, and **were played with the best-of they really had**: on the wrong Best-of rule, a Bo5 is reported as a Bo3, so check it before a doubles night. The test bracket is from before the clues were weighed. The past sets are the ones that could be matched to start.gg for certain by time and score, which leaves out about one in three and leans toward later rounds. The rest were waiting for a name or for **Report**, with their games kept: mostly early rounds where two open sets fit the same characters, sets with a game missing, and doubles finals won as a Bo3. No set was ever reported twice.

**Not tried yet:** a live event, and a real LuckyStats upload started by hands-off. Watch the first one.

## For whoever changes it

The rules are in [CLAUDE.md](../CLAUDE.md) ("Hands-off sets") and the reasons in [the design](superpowers/specs/2026-12-23-hands-off-sets-design.md).

| File (`app/lib/hands-off/`) | What |
|---|---|
| `index.js` | The states: whose the scoreboard is, the questions, what holds a report, clearing |
| `evidence.js` | What each clue is worth, and the 95% and 97%. Pure |
| `match.js` | Which set it is, from those. Pure |
| `files.js` | The time between games, and games played while the app was off |
| `trial.js` | The log of what it would have named |

**Change no weight without measuring it on the past nights** ([TESTING.md](TESTING.md#past-nights)).

It keeps `app/data/hands-off.json` (another Wii's: `hands-off-<id>.json`) and `hands-off-trial.jsonl`. `tests/hands-off.test.js` covers it. **Every entry point catches its own errors: it can't stop a game being scored.**
