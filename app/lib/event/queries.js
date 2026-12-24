/**
 * queries.js — the start.gg queries behind the event service and the bracket.
 *
 * Shared with scripts/capture-startgg.js on purpose: the test fixtures are
 * captured with exactly the fields the app reads, so a field added here shows
 * up in the next capture instead of being silently absent from every test.
 *
 * Sized against start.gg's 1000-objects-per-response ceiling, which counts
 * what comes back. Measured on Hundred Acres #57 (2026-11-18): a finished
 * singles set costs 29 objects with these fields, a doubles set 33 (two
 * participants and players a side); an unstarted one about half. So 28 sets a
 * page fits either with room to spare — 40 did not (1081 on a full bracket:
 * every refresh used to be refused once). A refusal still shrinks the page
 * (startgg-client.js getPhaseGroupSets), and the size that worked is kept per
 * group. Every query here also works unchanged against start.gg's keyless web
 * endpoint, which is what the read fallback relies on.
 */

// startedAt: how long a set has been running (the dock's Run the bracket).
// updatedAt: start.gg's time of the set's last change — a result, a start, a
// player moved into it — which the event service reads only the changes after
// (changedSetsQuery). A scalar, so it costs no object.
// stream / station: which stream and station start.gg has it on — one object
// each, so 2 of the 29.
const SET_FIELDS = `
  id identifier round fullRoundText state winnerId displayScore
  lPlacement completedAt startedAt updatedAt
  stream { id }
  station { id number }
  phaseGroup { id }
  slots {
    slotIndex prereqType prereqId prereqPlacement
    seed { id seedNum }
    standing { placement stats { score { value } } }
    entrant {
      id name initialSeedNum
      participants { id gamerTag prefix player { id gamerTag prefix } }
    }
  }`;

// The first size to try, then what a refusal falls back to when start.gg
// doesn't say how far over it was. Offsets change with page size, so a caller
// that has to shrink restarts the phase group from page 1.
const PAGE_SIZES = [28, 14, 7];

// The tournament's streams ride along: "on stream" on start.gg is one of them
// (lib/event/bracket-ops.js). A handful of objects.
const EVENT_QUERY = `
query event($slug: String!) {
  event(slug: $slug) {
    id name slug state type numEntrants startAt
    videogame { id }
    tournament { id name slug venueName city addrState isOnline startAt timezone streams { id streamName streamSource enabled } }
    phases {
      id name phaseOrder bracketType numSeeds groupCount state
      phaseGroups(query: { page: 1, perPage: 64 }) {
        nodes { id displayIdentifier bracketType state }
      }
    }
  }
}`.trim();

const PHASE_GROUP_SETS_QUERY = `
query phaseGroupSets($id: ID!, $page: Int!, $perPage: Int!) {
  phaseGroup(id: $id) {
    id
    sets(page: $page, perPage: $perPage, sortType: STANDARD) {
      pageInfo { total totalPages }
      nodes { ${SET_FIELDS} }
    }
  }
}`.trim();

// What changed in each phase group since a time — one request for all of
// them, aliased g0, g1, …: the sets start.gg updated after that group's
// `after` (unix seconds; start.gg's filter is strictly after). Verified
// 2026-11-19 against live brackets on both endpoints: it counts every set a
// full read does, and a set a result moved a player into counts as updated.
// Under each phaseGroup, not event.sets: start.gg marks `event` cacheable for
// 60s, and phaseGroup not at all. A page per group, sized so a handful of
// groups' changes fit the 1000-object ceiling; a group with more changes than
// a page is read whole instead. Ids and times are checked integers before
// they're interpolated.
const CHANGED_PAGE = 20;
function changedSetsQuery(groups) {
  const parts = groups.map((g, i) => {
    const id = String(g.id);
    const after = Number(g.after);
    if (!/^\d+$/.test(id) || !Number.isSafeInteger(after) || after < 0) {
      throw new Error(`changedSetsQuery: bad group ${JSON.stringify(g)}`);
    }
    return `  g${i}: phaseGroup(id: "${id}") {
    id
    sets(page: 1, perPage: ${CHANGED_PAGE}, sortType: STANDARD, filters: { updatedAfter: ${after} }) {
      pageInfo { total }
      nodes { ${SET_FIELDS} }
    }
  }`;
  });
  return `query changedSets {\n${parts.join("\n")}\n}`;
}

// One set, fresh — read when the operator loads it, so the scoreboard never
// starts from a picker list up to 90s old.
const SET_QUERY = `
query set($id: ID!) {
  set(id: $id) { ${SET_FIELDS} }
}`.trim();

// Everything a set's replay bundle says about where it was played
// (lib/replays/context.js, Replay Reporter for Slippi's context.json): the
// tournament, event, phase and phase group around one set, and the set's own
// round, stream and entrant order. Read once per set, when it's bundled — by
// id, so it doesn't depend on which event the dock has loaded by then. Small:
// a tournament's events and an event's phases are a handful of objects each.
const SET_CONTEXT_QUERY = `
query setContext($id: ID!) {
  set(id: $id) {
    id round fullRoundText identifier
    stream { id streamSource streamName }
    slots { slotIndex entrant { id } }
    phaseGroup {
      id displayIdentifier bracketType
      wave { id }
      phase {
        id name groupCount
        event {
          id name slug
          phases { id }
          tournament {
            id name slug city addrState countryCode
            events { id videogame { id } }
          }
        }
      }
    }
  }
}`.trim();

// Whether a stream set has been reported on start.gg (by anyone), and with
// what score — so a set a TO reported from start.gg can upload its replays
// (lib/replays/). Tiny: one set, its two slots.
const SET_RESULT_QUERY = `
query setResult($id: ID!) {
  set(id: $id) {
    id state winnerId
    slots { entrant { id } standing { stats { score { value } } } }
  }
}`.trim();

// Who runs a tournament, and what else they've run: the series, for the test
// captures and the Player list's Fill in characters.
const TOURNAMENT_OWNER_QUERY = `
query tournamentOwner($slug: String!) {
  tournament(slug: $slug) { id owner { id } }
}`.trim();

const PAST_TOURNAMENTS_QUERY = `
query pastTournaments($ownerId: ID!, $perPage: Int!) {
  tournaments(query: { perPage: $perPage, page: 1, sortBy: "startAt desc",
                       filter: { ownerId: $ownerId, past: true } }) {
    nodes { slug name startAt }
  }
}`.trim();

// A page of every Melee event's entrants, with the start.gg user each player
// is (LuckyStats is asked by it): 4 objects a singles entrant, 7 a doubles one.
const ENTRANTS_QUERY = `
query meleeEntrants($slug: String!, $page: Int!, $perPage: Int!) {
  tournament(slug: $slug) {
    id
    events(filter: { videogameId: [1] }) {
      id
      entrants(query: { page: $page, perPage: $perPage }) {
        pageInfo { totalPages }
        nodes { id participants { gamerTag player { id gamerTag user { id } } } }
      }
    }
  }
}`.trim();

/** The start.gg user behind each player id, aliased p0, p1, …; ids are checked before they're interpolated. */
function playerUsersQuery(playerIds) {
  const parts = playerIds.map((id, i) => {
    if (!/^[1-9]\d*$/.test(String(id))) throw new Error(`playerUsersQuery: bad id ${JSON.stringify(id)}`);
    return `p${i}: player(id: ${id}) { id user { id } }`;
  });
  return `query playerUsers { ${parts.join(" ")} }`;
}

module.exports = { SET_FIELDS, PAGE_SIZES, CHANGED_PAGE, changedSetsQuery, EVENT_QUERY, PHASE_GROUP_SETS_QUERY, SET_QUERY, SET_CONTEXT_QUERY, SET_RESULT_QUERY,
  TOURNAMENT_OWNER_QUERY, PAST_TOURNAMENTS_QUERY, ENTRANTS_QUERY, playerUsersQuery };
