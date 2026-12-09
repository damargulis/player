import {Genre, LibraryState} from '../redux/actionTypes';
import {genreKey} from '../utils';

/** The better of two spellings: more capitals, since the mangled copy is `formatGenre`'s "R&b". */
function capitals(name: string): number {
  return (name.match(/[A-Z]/g) || []).length;
}

/**
 * Folds genres that differ only by case, accents, spacing or hyphens (`genreKey`) into one.
 *
 * MusicBrainz names genres in lowercase ("r&b", "idm"), `formatGenre` capitalises each word, and
 * the old exact lookup then saw "R&b" as new beside the library's "R&B" — five such pairs, split
 * across ~700 tracks, albums and artists. New genres are already matched by `sameNameKey`
 * (`redux/genreIds.tsx`); this merges the ones made before that. The spelling with the most
 * capitals wins (R&B, IDM, UK Garage), then the one used most; every reference moves to it.
 * Returns the library unchanged, as the same object, when there is nothing to merge.
 */
export function mergeDuplicateGenres(library: LibraryState): {library: LibraryState; merged: number} {
  const uses: Record<string, number> = {};
  (['tracks', 'albums', 'artists'] as Array<'tracks' | 'albums' | 'artists'>).forEach((table) => {
    Object.values(library[table] as Record<string, {genreIds: string[]}>).forEach((entity) => {
      (entity.genreIds || []).forEach((id: string) => {
        uses[id] = (uses[id] || 0) + 1;
      });
    });
  });
  const groups: Record<string, string[]> = {};
  Object.keys(library.genres).forEach((id) => {
    const key = genreKey(library.genres[id].name);
    groups[key] = (groups[key] || []).concat([id]);
  });
  const replace: Record<string, string> = {};
  Object.values(groups).filter((ids) => ids.length > 1).forEach((ids) => {
    const keep = ids.slice().sort((a, b) => capitals(library.genres[b].name) - capitals(library.genres[a].name) ||
      (uses[b] || 0) - (uses[a] || 0))[0];
    ids.filter((id) => id !== keep).forEach((id) => {
      replace[id] = keep;
    });
  });
  const merged = Object.keys(replace).length;
  if (!merged) {
    return {library, merged};
  }
  const remap = <T extends {genreIds: string[]}>(table: Record<string, T>): Record<string, T> => {
    const out: Record<string, T> = {};
    Object.keys(table).forEach((id) => {
      const entity = table[id];
      const genreIds = entity.genreIds || [];
      if (!genreIds.some((genreId) => replace[genreId])) {
        out[id] = entity;
        return;
      }
      const next = genreIds.map((genreId) => replace[genreId] || genreId);
      out[id] = {...entity, genreIds: next.filter((genreId, index) => next.indexOf(genreId) === index)};
    });
    return out;
  };
  const genres: Record<string, Genre> = {};
  Object.keys(library.genres).forEach((id) => {
    if (!replace[id]) {
      genres[id] = library.genres[id];
    }
  });
  return {
    library: {
      ...library,
      albums: remap(library.albums),
      artists: remap(library.artists),
      genres,
      tracks: remap(library.tracks),
    },
    merged,
  };
}
