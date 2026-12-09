import {Genre, UPDATE_LIBRARY} from './actionTypes';
import shortid from 'shortid';
import reduxStore, {RootState} from './store';
import {genreKey} from '../utils';

/**
 * Ids for genre names, creating the ones the library lacks.
 *
 * Matched by `sameNameKey`, so "R&b" reuses "R&B" rather than becoming a second genre — the exact
 * match this replaced is how five such pairs got into the library. A new genre is created through
 * an action on the live store, so it exists and is saved whoever calls this. It used to be written
 * straight into whatever state object the caller held, outside any action, and was kept only if
 * the caller later happened to send it back: anything that did not left tracks pointing at a genre
 * that vanished on restart. It is also written into the caller's own copy, so later lookups in
 * the same extension run find it rather than creating it again.
 */
export function getGenreIds(store: RootState, names: string[]): string[] {
  const live = reduxStore.getState().library.genres;
  const byKey = new Map<string, string>();
  [store.library.genres, live].forEach((genres) => {
    Object.keys(genres).forEach((id) => {
      const key = genreKey(genres[id].name);
      if (!byKey.has(key)) {
        byKey.set(key, id);
      }
    });
  });
  const created: Record<string, Genre> = {};
  const ids = names.map((name) => {
    const key = genreKey(name);
    const existing = byKey.get(key);
    if (existing) {
      if (!store.library.genres[existing] && live[existing]) {
        store.library.genres[existing] = live[existing];
      }
      return existing;
    }
    const id = shortid.generate();
    created[id] = {name};
    store.library.genres[id] = created[id];
    byKey.set(key, id);
    return id;
  });
  if (Object.keys(created).length) {
    reduxStore.dispatch({payload: {library: {genres: created}}, type: UPDATE_LIBRARY});
  }
  // two spellings of one genre are one id, listed once
  return ids.filter((id, index) => ids.indexOf(id) === index);
}
