import {Album, AlbumInfo, Artist, ArtistInfo, MetaSources, TrackInfo} from '../../redux/actionTypes';
import {removeAlbumArt, removeArtistArt} from '../../artRemoval';
import {MetaSource, unionGenres, withSourceErrors} from '../errors';
import {getGenreIds} from '../../redux/genreIds';
import {getTracksByIds} from '../../redux/selectors';
import {RootState} from '../../redux/store';

/** Search results minus the ids marked as wrong for this entity. */
export function withoutRejected<T extends {id: string}>(results: T[], rejected?: string[]): T[] {
  return rejected && rejected.length ? results.filter((result) => !rejected.includes(result.id)) : results;
}

/**
 * Everything that came from the wrong entity, taken back: the MusicBrainz genres (the rest of the
 * union is recomputed from the sources that remain — none means no genres, since keeping the wrong
 * entity's is worse) and MusicBrainz's year provenance. Errors are re-derived from what is left.
 */
function withoutMusicBrainz(sources: MetaSources | undefined): MetaSources | undefined {
  if (!sources) {
    return sources;
  }
  const genres = sources.genres ? {...sources.genres} : undefined;
  if (genres) {
    delete genres[MetaSource.MUSICBRAINZ as 'musicbrainz'];
  }
  const year = sources.year ? sources.year.filter((source) => source !== MetaSource.MUSICBRAINZ) : undefined;
  return {...sources, genres, year};
}

function genreIdsFrom(store: RootState, sources: MetaSources | undefined): string[] {
  const names = unionGenres(sources && sources.genres);
  return names.length ? getGenreIds(store, names) : [];
}

/**
 * "Wrong match" for an artist: unlinks the MusicBrainz id and remembers it as rejected, so the
 * next run's search skips it instead of re-linking the same wrong artist and downloading its
 * picture again — which is what made a removed picture come straight back. The picture goes too:
 * with a wrong match, it is the wrong person's.
 */
export function unlinkArtist(store: RootState, artist: Artist): ArtistInfo {
  const art = removeArtistArt(store, artist);
  const metaSources = withoutMusicBrainz(artist.metaSources);
  const rejected = artist.mbid ? [artist.mbid] : [];
  return {
    ...art,
    errors: withSourceErrors(art.errors || artist.errors, metaSources),
    genreIds: genreIdsFrom(store, metaSources),
    mbid: undefined,
    metaSources,
    rejectedMbids: (artist.rejectedMbids || []).filter((id) => !rejected.includes(id)).concat(rejected),
  };
}

/**
 * "Wrong match" for an album, as for an artist, plus what the wrong release put on its tracks:
 * the recording ids saved when its tracklist matched. The tracks' genres and years from those
 * recordings cannot be told apart from anything else and are left; re-running the album, or
 * the track extension once a right match exists, replaces them.
 */
export function unlinkAlbum(store: RootState, album: Album): {album: AlbumInfo; tracks: Record<string, TrackInfo>} {
  const art = removeAlbumArt(store, album);
  const metaSources = withoutMusicBrainz(album.metaSources);
  const rejected = album.mbid ? [album.mbid] : [];
  const tracks: Record<string, TrackInfo> = {};
  getTracksByIds(store, album.trackIds).forEach((track) => {
    if (track && track.mbid) {
      tracks[track.id] = {mbid: undefined};
    }
  });
  return {
    album: {
      ...art,
      coverArt: undefined,
      errors: withSourceErrors(art.errors || album.errors, metaSources),
      genreIds: genreIdsFrom(store, metaSources),
      mbid: undefined,
      metaSources,
      rejectedMbids: (album.rejectedMbids || []).filter((id) => !rejected.includes(id)).concat(rejected),
    },
    tracks,
  };
}
