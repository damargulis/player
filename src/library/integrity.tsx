import {Album, Artist, LibraryState, Playlist, Track} from '../redux/actionTypes';

/**
 * The library's references, checked and repaired.
 *
 * Entities point at each other by id from both sides — a track lists its artists and each artist
 * lists its tracks — and nothing but care keeps the two in step. When they drift the app breaks
 * in ways that look unrelated to the cause: an artist created without its id dropped its own
 * tracks, was re-keyed to "undefined" on the next load, and left two tracks crediting an artist
 * that no longer existed, which crashed the album page and the artist page on every visit.
 *
 * `findProblems` is structural only — references to things that do not exist, memberships
 * recorded on one side, duplicate ids in a list, a key that disagrees with its entity's id.
 * Clutter (an artist with no tracks, a genre nothing uses) is not a problem here.
 *
 * It runs on every load (`repairLibrary`, from `loadLibrary`), in a test that replays every kind
 * of library action through the real reducer, and in development after each action that changes
 * the library (`middleware/integrity.tsx`), so a regression names the action that caused it.
 */

export interface Problem {
  kind: string;
  /** Where the bad reference is: "track 27645", "playlist 3", "newTracks". */
  where: string;
  /** The id it points at, where there is one. */
  id?: string;
}

type Tables = Pick<LibraryState, 'albums' | 'artists' | 'genres' | 'playlists' | 'tracks'>;

/** Every id list on an entity that points into another table. */
const REFERENCES: Array<{from: 'tracks' | 'albums' | 'artists'; field: string; to: keyof Tables}> = [
  {field: 'artistIds', from: 'tracks', to: 'artists'},
  {field: 'albumIds', from: 'tracks', to: 'albums'},
  {field: 'genreIds', from: 'tracks', to: 'genres'},
  {field: 'artistIds', from: 'albums', to: 'artists'},
  {field: 'trackIds', from: 'albums', to: 'tracks'},
  {field: 'genreIds', from: 'albums', to: 'genres'},
  {field: 'albumIds', from: 'artists', to: 'albums'},
  {field: 'trackIds', from: 'artists', to: 'tracks'},
  {field: 'genreIds', from: 'artists', to: 'genres'},
];

/** Memberships recorded on both sides: `a.aField` lists b exactly when `b.bField` lists a. */
const PAIRS: Array<{a: 'tracks' | 'albums'; aField: string; b: 'albums' | 'artists'; bField: string}> = [
  {a: 'tracks', aField: 'albumIds', b: 'albums', bField: 'trackIds'},
  {a: 'tracks', aField: 'artistIds', b: 'artists', bField: 'trackIds'},
  {a: 'albums', aField: 'artistIds', b: 'artists', bField: 'albumIds'},
];

const SINGULAR: Record<string, string> = {albums: 'album', artists: 'artist', genres: 'genre', playlists: 'playlist',
  tracks: 'track'};

function idsOf(entity: object, field: string): string[] {
  const value = (entity as Record<string, unknown>)[field];
  return Array.isArray(value) ? value as string[] : [];
}

export function findProblems(library: LibraryState): Problem[] {
  const problems: Problem[] = [];
  (['albums', 'artists', 'tracks'] as Array<'albums' | 'artists' | 'tracks'>).forEach((table) => {
    Object.keys(library[table]).forEach((key) => {
      const entity = library[table][key] as {id?: string};
      if (entity.id !== key) {
        problems.push({id: entity.id, kind: `${SINGULAR[table]} id differs from its key`, where: `${SINGULAR[table]} ${key}`});
      }
    });
  });
  REFERENCES.forEach(({from, field, to}) => {
    Object.keys(library[from]).forEach((key) => {
      const ids = idsOf(library[from][key], field);
      const seen = new Set<string>();
      ids.forEach((id) => {
        if (seen.has(id)) {
          problems.push({id, kind: `${SINGULAR[from]}.${field} lists an id twice`, where: `${SINGULAR[from]} ${key}`});
        }
        seen.add(id);
        if (!library[to][id]) {
          problems.push({id, kind: `${SINGULAR[from]}.${field} points at a missing ${SINGULAR[to]}`,
            where: `${SINGULAR[from]} ${key}`});
        }
      });
    });
  });
  Object.keys(library.playlists).forEach((key) => {
    library.playlists[key].trackIds.forEach((id) => {
      if (!library.tracks[id]) {
        problems.push({id, kind: 'playlist.trackIds points at a missing track', where: `playlist ${key}`});
      }
    });
  });
  (library.newTracks || []).forEach((id) => {
    if (!library.tracks[id]) {
      problems.push({id, kind: 'newTracks points at a missing track', where: 'newTracks'});
    }
  });
  PAIRS.forEach(({a, aField, b, bField}) => {
    Object.keys(library[a]).forEach((aId) => {
      idsOf(library[a][aId], aField).forEach((bId) => {
        const other = library[b][bId];
        if (other && !idsOf(other, bField).includes(aId)) {
          problems.push({id: bId, kind: `${SINGULAR[a]} lists ${SINGULAR[b]}, which does not list it back`,
            where: `${SINGULAR[a]} ${aId}`});
        }
      });
    });
    Object.keys(library[b]).forEach((bId) => {
      idsOf(library[b][bId], bField).forEach((aId) => {
        const other = library[a][aId];
        if (other && !idsOf(other, aField).includes(bId)) {
          problems.push({id: aId, kind: `${SINGULAR[b]} lists ${SINGULAR[a]}, which does not list it back`,
            where: `${SINGULAR[b]} ${bId}`});
        }
      });
    });
  });
  return problems;
}

export interface Repair {
  library: LibraryState;
  /** What was fixed, by kind, for the console and the Stats page. */
  fixed: Record<string, number>;
}

function unique(ids: string[]): string[] {
  return ids.filter((id, index) => ids.indexOf(id) === index);
}

/**
 * Fixes everything `findProblems` reports, losing nothing that was really there: an id is set from
 * its key (the key is what everything refers to), references to missing entities are dropped, a
 * repeated id is kept once, and a membership recorded on one side is completed on the other rather
 * than removed — the side that has it is evidence, the side that lacks it is the drift. Entities
 * are replaced only where something changed, so an unchanged library comes back as the same
 * objects.
 */
export function repairLibrary(library: LibraryState): Repair {
  const fixed: Record<string, number> = {};
  const count = (kind: string, n: number = 1) => {
    if (n) {
      fixed[kind] = (fixed[kind] || 0) + n;
    }
  };
  const tables: Tables = {
    albums: {...library.albums},
    artists: {...library.artists},
    genres: library.genres,
    playlists: {...library.playlists},
    tracks: {...library.tracks},
  };
  const write = (table: 'albums' | 'artists' | 'tracks', key: string, patch: object) => {
    (tables[table] as Record<string, object>)[key] = {...(tables[table] as Record<string, object>)[key], ...patch};
  };

  (['albums', 'artists', 'tracks'] as Array<'albums' | 'artists' | 'tracks'>).forEach((table) => {
    Object.keys(tables[table]).forEach((key) => {
      if ((tables[table][key] as {id?: string}).id !== key) {
        write(table, key, {id: key});
        count(`${SINGULAR[table]} ids set from their key`);
      }
    });
  });
  REFERENCES.forEach(({from, field, to}) => {
    Object.keys(tables[from]).forEach((key) => {
      const ids = idsOf(tables[from][key], field);
      const kept = unique(ids).filter((id) => !!tables[to][id]);
      if (kept.length !== ids.length) {
        count(`references dropped or de-duplicated in ${SINGULAR[from]}.${field}`, ids.length - kept.length);
        write(from, key, {[field]: kept});
      }
    });
  });
  Object.keys(tables.playlists).forEach((key) => {
    const playlist = tables.playlists[key] as Playlist;
    const kept = playlist.trackIds.filter((id) => !!tables.tracks[id]);
    if (kept.length !== playlist.trackIds.length) {
      count('missing tracks dropped from playlists', playlist.trackIds.length - kept.length);
      tables.playlists[key] = {...playlist, trackIds: kept};
    }
  });
  const newTracks = (library.newTracks || []).filter((id) => !!tables.tracks[id]);
  count('missing tracks dropped from newTracks', (library.newTracks || []).length - newTracks.length);
  PAIRS.forEach(({a, aField, b, bField}) => {
    Object.keys(tables[a]).forEach((aId) => {
      idsOf(tables[a][aId], aField).forEach((bId) => {
        if (!idsOf(tables[b][bId], bField).includes(aId)) {
          write(b, bId, {[bField]: idsOf(tables[b][bId], bField).concat([aId])});
          count(`one-sided ${SINGULAR[a]}/${SINGULAR[b]} memberships completed`);
        }
      });
    });
    Object.keys(tables[b]).forEach((bId) => {
      idsOf(tables[b][bId], bField).forEach((aId) => {
        if (!idsOf(tables[a][aId], aField).includes(bId)) {
          write(a, aId, {[aField]: idsOf(tables[a][aId], aField).concat([bId])});
          count(`one-sided ${SINGULAR[a]}/${SINGULAR[b]} memberships completed`);
        }
      });
    });
  });
  if (!Object.keys(fixed).length) {
    return {fixed, library};
  }
  return {
    fixed,
    library: {
      ...library,
      albums: tables.albums as Record<string, Album>,
      artists: tables.artists as Record<string, Artist>,
      newTracks,
      playlists: tables.playlists as Record<string, Playlist>,
      tracks: tables.tracks as Record<string, Track>,
    },
  };
}

/** What the last load repaired, for the Stats page; empty when the library loaded clean. */
let lastLoadRepair: Record<string, number> = {};

export function noteLoadRepair(fixed: Record<string, number>): void {
  lastLoadRepair = fixed;
}

export function loadRepair(): Record<string, number> {
  return lastLoadRepair;
}
