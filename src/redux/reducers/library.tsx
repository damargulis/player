import {
  ADD_TO_PLAYLIST,
  Album,
  Artist,
  CREATE_BACKUP,
  DELETE_ALBUM,
  DELETE_ARTIST,
  DELETE_TRACK,
  Genre,
  LibraryActionTypes,
  LibraryState,
  Metadata,
  Playlist,
  RESET_LIBRARY,
  SAVE_NEW_TRACKS,
  Track,
  UPDATE_ALBUM,
  UPDATE_ARTIST,
  UPDATE_LIBRARY,
  UPDATE_TRACK,
  UPLOAD_FILES
} from '../actionTypes';
import {atomicSave} from '../../library/atomicSave';
import {DATA_DIR, IS_TEST} from '../../constants';
import fs from 'fs';
import shortid from 'shortid';
import {formatGenre, genreKey, sameNameKey} from '../../utils';

const initialState: LibraryState = {
  albums: {},
  artists: {},
  genres: {},
  playlists: {},
  tracks: {},
  newTracks: [],
};

interface Item {
  id: number;
}

function getUpdatedMemberIds(memberIds: string[], updatedId: string, updatedMemberIds: string[], id: string): string[] {
  if (memberIds.includes(updatedId)) {
    if (updatedMemberIds.includes(id)) {
      // Both included, do nothing
      return memberIds;
    }
    // This was removed from the updated item, remove updated from this
    const index = memberIds.indexOf(updatedId);
    return [...memberIds.slice(0, index), ...memberIds.slice(index + 1)];
  } else if (updatedMemberIds.includes(id)) {
    // This was added to updated item, add updated to this
    return [...memberIds, updatedId];
  }
  // Neithr have, do nothing
  return memberIds;
}

const BACKUP_KEEP_ALL_MS = 1000 * 60 * 60 * 24 * 30;

/**
 * Returns the backup files to delete: everything from the last 30 days is
 * kept, older backups are thinned to the newest one per calendar month.
 */
export function selectBackupsToDelete(files: string[], now: number): string[] {
  const timestamps = files
    .filter((file) => /^\d+\.json$/.test(file))
    .map((file) => parseInt(file, 10));
  const old = timestamps.filter((time) => now - time > BACKUP_KEEP_ALL_MS);
  const newestPerMonth = new Map() as Map<string, number>;
  old.forEach((time) => {
    const date = new Date(time);
    const month = `${date.getFullYear()}-${date.getMonth()}`;
    const existing = newestPerMonth.get(month);
    if (existing === undefined || time > existing) {
      newestPerMonth.set(month, time);
    }
  });
  const keep = new Set() as Set<number>;
  newestPerMonth.forEach((time) => keep.add(time));
  return old.filter((time) => !keep.has(time)).map((time) => `${time}.json`);
}

function pruneBackups(backups: string): void {
  try {
    const files = fs.readdirSync(backups);
    selectBackupsToDelete(files, Date.now()).forEach((file) => {
      fs.unlinkSync(`${backups}/${file}`);
    });
  } catch (err) {
    // pruning is best-effort; never let it break the backup itself
  }
}

function createBackup(library: LibraryState): Promise<void> {
  const backups = `${DATA_DIR}/backups`;
  if (!fs.existsSync(backups)) {
    fs.mkdirSync(backups);
  }
  const fileName = `${backups}/${Date.now()}.json`;
  // Atomic for a different reason than the main save: the name is unique so nothing can race
  // it, but a crash mid-write leaves a truncated backup that looks fine until the day it is
  // needed. Renaming means a backup either exists whole or not at all.
  return atomicSave(fileName, JSON.stringify(library)).then(() => pruneBackups(backups));
}

/** Below this, a library file on disk is a placeholder rather than real data. */
const EMPTY_LIBRARY_BYTES = 1024;

/**
 * True when writing `library` would replace real data on disk with nothing. Every path that can
 * produce an empty library — a transient read error at startup, a half-finished reset, a bug —
 * ends up here, so this is the one place worth guarding.
 */
export function wouldDestroyLibrary(library: LibraryState, fileName: string): boolean {
  if (Object.keys(library.tracks).length > 0) {
    return false;
  }
  try {
    return fs.statSync(fileName).size > EMPTY_LIBRARY_BYTES;
  } catch (err) {
    // nothing on disk to destroy
    return false;
  }
}

function save(library: LibraryState): Promise<void> {
  const fileName = `${DATA_DIR}/library.json`;
  if (wouldDestroyLibrary(library, fileName)) {
    // Deliberately not written: an empty library here means something upstream already failed,
    // and overwriting is how a glitch becomes permanent loss. A real reset deletes the file
    // first, so it never reaches this branch.
    const message = `Refused to overwrite ${fileName} with an empty library — ` +
      'the existing one is intact. Restart the app; if it still looks empty, restore from ' +
      `${DATA_DIR}/backups.`;
    // tslint:disable-next-line no-console
    console.error(message);
    // Not under test. `alert` blocks the renderer, and the tests run *inside* one — so a suite
    // that dispatched an empty library stopped the whole run dead behind a modal nobody was
    // watching, and the run only finished if someone happened to dismiss it. The refusal above
    // is the part that matters and still happens; `wouldDestroyLibrary` is what the tests
    // assert on.
    if (!IS_TEST) {
      alert(message);
    }
    return Promise.resolve();
  }
  return atomicSave(fileName, JSON.stringify(library));
}

function tracks(state: Record<string, Track>, action: LibraryActionTypes): Record<string, Track> {
  switch (action.type) {
    case DELETE_TRACK: {
      delete state[action.payload.track.id];
      return {...state};
    }
    case UPDATE_LIBRARY: {
      const update = action.payload.library.tracks;
      if (!update) {
        return state;
      }
      return Object.assign({}, state, Object.fromEntries(Object.entries(update).map(([id, track]) => {
        return [id, {
          ...state[id],
          ...track,
        }];
      })));
    }
    case UPDATE_TRACK: {
      const track = state[action.payload.id];
      // Tracks are only ever created by an import. An update for an id the library does not have
      // — the track playing when it was deleted, which then recorded a skip — used to create a
      // stray entity with no id, name or genres that broke every list it appeared in.
      if (!track) {
        return state;
      }
      return Object.assign({}, state, {
        [action.payload.id]: {
          ...track,
          ...action.payload.info,
        }});
    }
    case DELETE_ALBUM: {
      return Object.fromEntries(Object.entries(state).map(([id, track]) => {
        const index = track.albumIds.indexOf(action.payload.id);
        if (index >= 0) {
          track.albumIds.splice(index, 1);
          return [id, {
            ...track,
            albumIds: [...track.albumIds],
          }];
        }
        return [id, track];
      }));
    }
    case DELETE_ARTIST: {
      return Object.fromEntries(Object.entries(state).map(([id, track]) => {
        const index = track.artistIds.indexOf(action.payload.id);
        if (index >= 0) {
          track.artistIds.splice(index, 1);
          return [id, {
            ...track,
            artistIds: [...track.artistIds],
          }];
        }
        return [id, track];
      }));
    }
    case UPDATE_ARTIST: {
      const trackIds = action.payload.info.trackIds;
      if (!trackIds) {
        return state;
      }
      return Object.fromEntries(Object.entries(state).map(([id, track]) => {
        return [id, {
          ...track,
          artistIds: getUpdatedMemberIds(track.artistIds, action.payload.id.toString(), trackIds, track.id),
        }];
      }));
    }
    case UPDATE_ALBUM: {
      const trackIds = action.payload.info.trackIds;
      if (!trackIds) {
        return state;
      }
      return Object.fromEntries(Object.entries(state).map(([id, track]) => {
        return [id, {
          ...track,
          albumIds: getUpdatedMemberIds(track.albumIds, action.payload.id.toString(), trackIds, track.id),
        }];
      }));
    }
    default: {
      return state;
    }
  }
}

function playlists(state: Record<string, Playlist>, action: LibraryActionTypes): Record<string, Playlist> {
  switch (action.type) {
    case UPDATE_LIBRARY: {
      const update = action.payload.library.playlists;
      if (!update) {
        return state;
      }
      return Object.assign({}, state, Object.fromEntries(Object.entries(update).map(([id, playlist]) => {
        return [id, {
          ...state[id],
          ...playlist,
        }];
      })));
    }
    case ADD_TO_PLAYLIST: {
      // TODO: change index to id
      const playlist = state[action.payload.index];
      const newIds = action.payload.trackIds.filter((trackId) => {
        return playlist.trackIds.indexOf(trackId.toString()) < 0;
      });
      const trackIds = [...playlist.trackIds, ...newIds];
      return Object.assign({}, state, {
        [action.payload.index]: {
          ...playlist,
          trackIds,
        },
      });
    }
    case DELETE_TRACK: {
      return Object.fromEntries(Object.entries(state).map(([id, playlist]) => {
        const newIds = playlist.trackIds.filter((trackId) => trackId !== action.payload.track.id);
        return [id, {
          ...playlist,
          trackIds: newIds,
        }];
      }));
    }
    default: {
      return state;
    }
  }
}

function genres(state: Record<string, Genre>, action: LibraryActionTypes): Record<string, Genre> {
  switch (action.type) {
    case UPDATE_LIBRARY: {
      const update = action.payload.library.genres;
      if (!update) {
        return state;
      }
      return Object.assign({}, state, Object.fromEntries(Object.entries(update).map(([id, genre]) => {
        return [id, {
          ...state[id],
          ...genre,
        }];
      })));
    }
    default: {
      return state;
    }
  }
}

function artists(state: Record<string, Artist>, action: LibraryActionTypes): Record<string, Artist> {
  switch (action.type) {
    case UPDATE_LIBRARY: {
      const udpate = action.payload.library.artists;
      if (!udpate) {
        return state;
      }
      return Object.assign({}, state, Object.fromEntries(Object.entries(udpate).map(([id, artist]) => {
        return [id, {
          ...state[id],
          ...artist,
        }];
      })));
    }
    case DELETE_TRACK: {
      const effectedArtists = action.payload.track.artistIds.map((id) => {
        return state[id];
      });
      const newState = {...state};
      effectedArtists.forEach((artist) => {
        newState[artist.id] = {
          ...artist,
          trackIds: artist.trackIds.filter((trackId) => trackId !== action.payload.track.id),
        };
      });
      return newState;
    }
    case DELETE_ALBUM: {
      return Object.fromEntries(Object.entries(state).map(([id, artist]) => {
        const index = artist.albumIds.indexOf(action.payload.id);
        if (index >= 0) {
          artist.albumIds.splice(index, 1);
          return [id, {
            ...artist,
            albumIds: [...artist.albumIds],
          }];
        }
        return [id, artist];
      }));
    }
    case DELETE_ARTIST: {
      delete state[action.payload.id];
      return {...state};
    }
    case UPDATE_ARTIST: {
      const artist = state[action.payload.id];
      // An update for a new id is how an artist is created (a featured artist accepted from a
      // track hint), and the entity has to carry its own id: without it every membership sync
      // dropped the artist's tracks, its page broke, and the next load re-keyed it to "undefined".
      return Object.assign({}, state, {
        [action.payload.id]: {
          ...artist,
          ...action.payload.info,
          id: action.payload.id,
        },
      });
    }
    case UPDATE_ALBUM: {
      const artistIds = action.payload.info.artistIds;
      if (!artistIds) {
        return state;
      }
      return Object.fromEntries(Object.entries(state).map(([id, artist]) => {
        // TODO: figure out why you need these toStrings()
        return [id, {
          ...artist,
          albumIds: getUpdatedMemberIds(artist.albumIds, action.payload.id.toString(), artistIds, artist.id),
        }];
      }));
    }
    case UPDATE_TRACK: {
      const artistIds = action.payload.info.artistIds;
      if (!artistIds) {
        return state;
      }
      return Object.fromEntries(Object.entries(state).map(([id, artist]) => {
        return [id, {
          ...artist,
          trackIds: getUpdatedMemberIds(artist.trackIds, action.payload.id.toString(), artistIds, artist.id),
        }];
      }));
    }
    default: {
      return state;
    }
  }
}

function newTracks(state: string[], action: LibraryActionTypes): string[] {
  switch (action.type) {
    case UPDATE_LIBRARY:
      const update = action.payload.library.newTracks;
      if (!update) {
        return state;
      }
      return [...update];
    case DELETE_TRACK:
      // a deleted track stayed listed here, so New Tracks kept an id for nothing
      return state.filter((id) => id !== action.payload.track.id);
    default:
      return state;
  }
}

function albums(state: Record<string, Album>, action: LibraryActionTypes): Record<string, Album> {
  switch (action.type) {
    case UPDATE_LIBRARY: {
      const update = action.payload.library.albums;
      if (!update) {
        return state;
      }
      return Object.assign({}, state, Object.fromEntries(Object.entries(update).map(([id, album]) => {
        return [id, {
          ...state[id],
          ...album,
        }];
      })));
    }
    case DELETE_TRACK: {
      const effectedAlbums = action.payload.track.albumIds.map((id) => {
        return state[id];
      });
      const newState = {...state};
      effectedAlbums.forEach((album) => {
        newState[album.id] = {
          ...album,
          trackIds: album.trackIds.filter((trackId) => trackId !== action.payload.track.id),
        };
      });
      return newState;
    }
    case DELETE_ALBUM: {
      delete state[action.payload.id];
      return {...state};
    }
    case DELETE_ARTIST: {
      // TODO:...just get the albumIds effected from the artist info obviously....
      // this is so dumb...why did you do this...
      // change this for all these...this is why its so slow
      // just send the whole deleted object in with the action
      return Object.fromEntries(Object.entries(state).map(([id, album]) => {
        const index = album.artistIds.indexOf(action.payload.id);
        if (index >= 0) {
          album.artistIds.splice(index, 1);
          return [id, {
            ...album,
            artistIds: [...album.artistIds],
          }];
        }
        return [id, album];
      }));
    }
    case UPDATE_ARTIST: {
      const albumIds = action.payload.info.albumIds;
      if (!albumIds) {
        return state;
      }
      return Object.fromEntries(Object.entries(state).map(([id, album]) => {
        return [id, {
          ...album,
          artistIds: getUpdatedMemberIds(album.artistIds, action.payload.id.toString(), albumIds, album.id),
        }];
      }));
    }
    case UPDATE_TRACK: {
      const albumIds = action.payload.info.albumIds;
      if (!albumIds) {
        return state;
      }
      return Object.fromEntries(Object.entries(state).map(([id, album]) => {
        return [id, {
          ...album,
          trackIds: getUpdatedMemberIds(album.trackIds, action.payload.id.toString(), albumIds, album.id),
        }];
      }));
    }
    case UPDATE_ALBUM: {
      const album = state[action.payload.id];
      // as for artists: an update for a new id creates the album, which must carry its id
      return Object.assign({}, state, {
        [action.payload.id]: {
          ...album,
          ...action.payload.info,
          id: action.payload.id,
        },
      });
    }
    default: {
      return state;
    }
  }
}

function getOrCreateGenres(metadata: Metadata, state: LibraryState): string[] {
  // TODO: only gets...also create or no?
  // by sameNameKey, like every other genre lookup, so a file's "r&b" finds the library's "R&B"
  const byKey: Record<string, string> = {};
  Object.keys(state.genres).forEach((id) => {
    byKey[genreKey(state.genres[id].name)] = byKey[genreKey(state.genres[id].name)] || id;
  });
  return metadata.genre.map((genre) => byKey[genreKey(formatGenre(genre))]).filter(Boolean);
}

function getOrCreateAlbums(
    metadata: Metadata, existingAlbums: Record<string, Album>, artist?: Artist): Album | undefined {
  if (!metadata.album) {
    return;
  }
  const album = Object.values(existingAlbums).find((a) => {
    // use has artistIds instead of name incase artists have the same name (super edge casey)
    return a.name === metadata.album && artist && artist.name === metadata.artist[0];
  });
  if (album) {
    return album;
  }
  return {
    id: shortid.generate(),
    errors: [],
    artistIds: [],
    name: metadata.album,
    trackIds: [],
    year: parseInt(metadata.year, 10),
    genreIds: [],
    playCount: 0,
    skipCount: 0,
    favorites: [],
  };
}

function getOrCreateArtist(metadata: Metadata, existingArtists: Record<string, Artist>): Artist | undefined {
  if (!metadata.artist) {
    return;
  }
  // by sameNameKey, like every other artist lookup, so "Schoolboy Q" in a file's tags reuses
  // the library's "ScHoolboy Q" rather than starting a second artist
  const wanted = metadata.artist.map((name) => sameNameKey(name));
  const existing = Object.values(existingArtists).find((artist) => wanted.includes(sameNameKey(artist.name)));
  if (existing) {
    return existing;
  }
  return {
    id: shortid.generate(),
    name: metadata.artist[0],
    albumIds: [],
    errors: [],
    genreIds: [],
    trackIds: [],
  };
}

function createTrack(file: File, metadata: Metadata): Track {
  return {
    id: shortid.generate(),
    // TODO: can this be more accurate?
    duration: metadata.duration * 1000,
    playCount: 0,
    filePath: 'file://' + file.path,
    name: metadata.title,
    year: parseInt(metadata.year, 10),
    skipCount: 0,
    dateAdded: new Date(),
    favorites: [],
    genreIds: [],
    artistIds: [],
    albumIds: [],
    // TODO: this should be null? -- what does it come in from itunes as if never played?
    playDate: new Date(''),
  };
}

function addIdsIfNotThere(currentIds: string[], newIds: string[]): string[] {
  newIds.forEach((newId) => {
    if (currentIds.indexOf(newId) < 0) {
      currentIds = [...currentIds, newId];
    }
  });
  return currentIds;
}

function runReducer(state: LibraryState, action: LibraryActionTypes): LibraryState {
  switch (action.type) {
    case UPDATE_TRACK:
    case UPDATE_LIBRARY:
    case UPDATE_ALBUM:
    case UPDATE_ARTIST:
    case ADD_TO_PLAYLIST:
    case DELETE_ARTIST:
    case DELETE_ALBUM:
    case DELETE_TRACK:
      return Object.assign({}, state, {
        albums: albums(state.albums, action),
        artists: artists(state.artists, action),
        genres: genres(state.genres, action),
        playlists: playlists(state.playlists, action),
        tracks: tracks(state.tracks, action),
        newTracks: newTracks(state.newTracks, action),
      });
    case RESET_LIBRARY:
      return action.payload.library;
    case SAVE_NEW_TRACKS:
      return {
        ...state,
        newTracks: [],
      };
    case UPLOAD_FILES:
      const idToTrackNo = {} as Record<string, number>;
      const updatedAlbums = {...state.albums};
      const updatedArtists = {...state.artists};
      const updatedTracks = {...state.tracks};
      const uploadedTracks = [] as string[];
      const updatedAlbumIds = new Set() as Set<string>;
      action.payload.metadatas.forEach((metadata, index) => {
        const file = action.payload.files[index];
        const artist = getOrCreateArtist(metadata, updatedArtists);
        const album = getOrCreateAlbums(metadata, updatedAlbums, artist);
        const genreIds = getOrCreateGenres(metadata, state);
        const track = createTrack(file, metadata);
        idToTrackNo[track.id] = metadata.track.no;
        if (album) {
          updatedAlbums[album.id] = {
            ...album,
            artistIds: artist ? addIdsIfNotThere(album.artistIds, [artist.id]) : album.artistIds,
            trackIds: addIdsIfNotThere(album.trackIds, [track.id]),
            genreIds: addIdsIfNotThere(album.genreIds, genreIds),
          };
        }
        if (artist) {
          updatedArtists[artist.id] = {
            ...artist,
            trackIds: addIdsIfNotThere(artist.trackIds, [track.id]),
            albumIds: album ? addIdsIfNotThere(artist.albumIds, [album.id]) : artist.albumIds,
            genreIds: addIdsIfNotThere(artist.genreIds, genreIds),
          };
        }
        updatedTracks[track.id] = {
          ...track,
          albumIds: album ? addIdsIfNotThere(track.albumIds, [album.id]) : track.albumIds,
          artistIds: artist ? addIdsIfNotThere(track.artistIds, [artist.id]) : track.artistIds,
          genreIds: addIdsIfNotThere(track.genreIds, genreIds),
        };
        uploadedTracks.push(track.id);
        if (album) {
          updatedAlbumIds.add(album.id);
        }
      });

      updatedAlbumIds.forEach((albumId) => {
        const album = updatedAlbums[albumId];
        album.trackIds.sort((trackId1, trackId2) => {
          return idToTrackNo[trackId1] - idToTrackNo[trackId2];
        });
      });

      return Object.assign({}, state, {
        albums: updatedAlbums,
        artists: updatedArtists,
        tracks: updatedTracks,
        newTracks: [...state.newTracks, ...uploadedTracks],
      });
    default:
        return state;
  }
}

export default function reducer(state: LibraryState = initialState, action: LibraryActionTypes): LibraryState {
  const library = runReducer(state, action);
  switch (action.type) {
    case CREATE_BACKUP:
      createBackup(library);
      break;
    case UPDATE_ALBUM:
    case UPDATE_ARTIST:
    case DELETE_ARTIST:
    case DELETE_ALBUM:
    case UPDATE_LIBRARY:
    case UPDATE_TRACK:
    case UPLOAD_FILES:
    case ADD_TO_PLAYLIST:
    case DELETE_TRACK:
    case RESET_LIBRARY:
    case SAVE_NEW_TRACKS:
      save(library);
      break;
    default:
      break;
  }
  return library;
}
