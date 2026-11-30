import EmptyPlaylist from '../playlist/EmptyPlaylist';

export const DELETE_TRACK = 'DELETE_TRACK';
export const SET_GENRES = 'SET_GENRES';
export const DELETE_ARTIST = 'DELETE_ARTIST';
export const DELETE_ALBUM = 'DELETE_ALBUM';
export const CREATE_BACKUP = 'CREATE_BACKUP';
export const SAVE_NEW_TRACKS = 'SAVE_NEW_TRACKS';
export const UPLOAD_FILES = 'UPLOAD_FILES';
export const UPDATE_TIME = 'UPDATE_TIME';
export const RESET_LIBRARY = 'RESET_LIBRARY';
export const ADD_TO_PLAYLIST = 'ADD_TO_PLAYLIST';
export const UPDATE_LIBRARY = 'UPDATE_LIBRARY';
export const CHANGE_VOLUME = 'CHANGE_VOLUME';
export const NEXT_TRACK = 'NEXT_TRACK';
export const SET_PLAYLIST = 'SET_PLAYLIST';
export const NEXT_ALBUM = 'NEXT_ALBUM';
export const UPDATE_ALBUM = 'UPDATE_ALBUM';
export const UPDATE_TRACK = 'UPDATE_TRACK';
export const UPDATE_ARTIST = 'UPDATE_ARTIST';
export const PREV_TRACK = 'PREV_TRACK';
export const PREV_ALBUM = 'PREV_ALBUM';
export const PLAY_PAUSE = 'PLAY_PAUSE';
export const SET_TIME = 'SET_TIME';
export const DJ_QUEUE_UPDATED = 'DJ_QUEUE_UPDATED';
export const SWAP_PLAYLIST = 'SWAP_PLAYLIST';
export const RESTORE_PLAYBACK = 'RESTORE_PLAYBACK';

export interface Playlist {
  name: string;
  trackIds: string[];
}

export type PlaylistInfo = Partial<Playlist>;

// TODO: should be able to use from metadata import, not here
export interface Metadata {
    artist: string[];
    album: string;
    albumartist: string[];
    title: string;
    year: string;
    track: NoOf;
    disk: NoOf;
    genre: string[];
    picture: Picture[];
    duration: number;
}
export interface Picture {
    format: string;
    data: Buffer;
}

export interface NoOf {
  no: number;
  of: number;
}

export interface TrackWarning {
  name?: string;
  featuring?: string[];
}

/** One person's verdict on a track, by year, mirroring how `favorites` records the owner's. */
export interface TrackReaction {
  liked: number[];
  disliked: number[];
}

/** What the lyrics extension found. The text itself lives in DATA_DIR/lyrics, not here. */
export interface TrackLyrics {
  /** True when the stored file carries LRC timestamps. */
  synced: boolean;
  /** Epoch ms of the fetch, so a re-run can tell stale from never-tried. */
  fetchedAt: number;
  /** Set when the track is known to have no lyrics at all, so it is not retried forever. */
  instrumental?: boolean;
  errors: string[];
}

export interface Track {
  id: string;
  duration: number;
  playCount: number;
  playDate: Date;
  filePath: string;
  artistIds: string[];
  albumIds: string[];
  name: string;
  year: number;
  genreIds: string[];
  skipCount: number;
  dateAdded: Date;
  favorites: number[];
  /**
   * Per-person likes and dislikes, keyed by name. Separate from `favorites`, which belongs to
   * whoever owns the library; this is how someone listening along records their own taste.
   */
  reactions?: Record<string, TrackReaction>;
  genius?: {
    id: string;
    page: string;
    errors: string[];
    /**
     * Set when a search ran and matched nothing, to the `MATCHER_VERSION` that ran.
     *
     * Without it a miss stored nothing at all, so "Genius has no page for this" was
     * indistinguishable from "the run never got this far" — which is how ~1,600 tracks ended
     * up unlinked despite matching exactly. Recording the version rather than a bare flag
     * means improving the matcher retries every old miss instead of trusting it.
     */
    missedBy?: number;
  };
  lyrics?: TrackLyrics;
  warning?: TrackWarning;
  /**
   * The MusicBrainz **recording** id (musicbrainz.org/recording/<id>). Saved when the album run
   * matches the tracklist one-to-one; the track extension then looks the recording up directly
   * for its genres and first-release year. A recording is the song, not one release of it, so its
   * year is when the song first came out — not the year of whichever album this copy is on.
   */
  mbid?: string;
}

export interface Artist {
  id: string;
  name: string;
  albumIds: string[];
  artFile?: string;
  errors: string[];
  /** As an album's; artists only ever carry `genres`. */
  metaSources?: MetaSources;
  wikiPage?: string;
  mbid?: string;
  /**
   * MusicBrainz ids marked as a **wrong match** from the page. The search skips them, so the next
   * run does not re-link the same wrong entity and fetch its picture and genres all over again.
   */
  rejectedMbids?: string[];
  genreIds: string[];
  trackIds: string[];
}

/**
 * What the Cover Art Archive could supply for an album, and the size that was asked for.
 *
 * Named rather than written inline on both Album and its update twin: two copies of a shape
 * are two chances to change one of them.
 */
export interface CoverArt {
  maxPx: number;
  target: number;
}

/**
 * Which real sources (MusicBrainz, Wikipedia) last found genres and the year.
 *
 * Not the same shape of claim as `albumArtFile`. Having a picture is a fact about the album, so
 * "no album art" is derived from the file; genres and the year arrive from the iTunes import as
 * well, and an imported value is not one a source stands behind. Storing the provenance is what
 * lets "no genres found" mean "nothing that knows could find any" without each extension having
 * to know what the other managed.
 *
 * The two fields are deliberately different shapes. Genres are a set and the album's genres are
 * the *union* of what the sources say, so each source's answer is kept separately — the whole
 * point is that neither replaces the other. A year is a single number with nothing to merge:
 * two sources disagreeing needs a winner, so recording which ones found one is enough.
 */
export interface MetaSources {
  genres?: {musicbrainz?: string[]; wikipedia?: string[]};
  year?: string[];
}

// TODO(maybe): move all extension data into Record<string,JSON>
export interface Album {
  id: string;
  errors: string[];
  albumArtFile?: string;
  /**
   * The largest the Cover Art Archive could supply, and the target that was asked for.
   *
   * Without it a re-run re-downloads the whole library: CAA scales the *longer* side to the
   * requested size, so a cover whose only upload is 800px comes back at 800 forever and looks
   * like it still needs upgrading. Recording the target rather than a bare flag means raising
   * it later retries every album, the same reason `Track.genius.missedBy` stores a version.
   */
  coverArt?: CoverArt;
  metaSources?: MetaSources;
  artistIds: string[];
  name: string;
  trackIds: string[];
  year: number;
  wikiPage?: string;
  mbid?: string;
  /**
   * MusicBrainz ids marked as a **wrong match** from the page. The search skips them, so the next
   * run does not re-link the same wrong entity and fetch its picture and genres all over again.
   */
  rejectedMbids?: string[];
  genreIds: string[];
  playCount: number;
  skipCount: number;
  favorites: number[];
}

export interface Genre {
  name: string;
}

export type GenreInfo = Partial<Genre>;

export interface LibraryState {
  tracks: Record<string, Track>;
  albums: Record<string, Album>;
  artists: Record<string, Artist>;
  playlists: Record<string, Playlist>;
  genres: Record<string, Genre>;
  newTracks: string[];
}

export interface LibraryInfo {
  tracks?: Record<string, TrackInfo>;
  albums?: Record<string, AlbumInfo>;
  artists?: Record<string, ArtistInfo>;
  playlists?: Record<string, PlaylistInfo>;
  genres?: Record<string, GenreInfo>;
  newTracks?: string[];
}

export interface CurrentlyPlayingState {
  time: number;
  volume: number;
  playlist: EmptyPlaylist;
  currentlyPlayingId?: string;
  isPlaying: boolean;
  setTime?: number;
  /** Bumped whenever the DJ rewrites the queue in place, so queue views re-render. */
  queueVersion: number;
}

export interface SettingsState {
  genres: string[];
}

interface SetGenresAction {
  type: typeof SET_GENRES;
  payload: SettingsState;
}

interface UpdateTimeAction {
  type: typeof UPDATE_TIME;
  payload: CurrentlyPlayingState;
}

interface VolumeChangeAction {
  type: typeof CHANGE_VOLUME;
  payload: CurrentlyPlayingState;
}

interface UpdateLibraryAction {
  type: typeof UPDATE_LIBRARY;
  payload: {library: LibraryInfo};
}

interface ResetLibraryAction {
  type: typeof RESET_LIBRARY;
  payload: {library: LibraryState};
}

interface NextTrackAction {
  type: typeof NEXT_TRACK;
}

interface NextAlbumAction {
  type: typeof NEXT_ALBUM;
}

interface PrevTrackAction {
  type: typeof PREV_TRACK;
}

interface PrevAlbumAction {
  type: typeof PREV_ALBUM;
}

interface SetPlaylistAction {
  type: typeof SET_PLAYLIST;
  payload: {
    playlist: EmptyPlaylist;
    play: boolean;
  };
}

/** The queue saved at the last quit, loaded paused at the spot it was left. */
interface RestorePlaybackAction {
  type: typeof RESTORE_PLAYBACK;
  payload: {
    playlist: EmptyPlaylist;
    time: number;
  };
}

interface PlayPauseAction {
  type: typeof PLAY_PAUSE;
}

interface DJQueueUpdatedAction {
  type: typeof DJ_QUEUE_UPDATED;
}

interface SwapPlaylistAction {
  type: typeof SWAP_PLAYLIST;
  payload: {
    playlist: EmptyPlaylist;
  };
}

interface SetTimeAction {
  type: typeof SET_TIME;
  payload: {time: number};
}

/**
 * The partial twins used for updates.
 *
 * Derived rather than written out, so they cannot drift from the entities they update. They
 * were four hand-maintained copies, and a field present on the entity but missing from its
 * twin is silently unupdatable — the same shape of trap as `loadLibrary` rebuilding entities
 * field by field, which is what quietly erased 18,949 lyrics markers.
 *
 * `id` is omitted because it is the thing being updated, not part of the update.
 */
export type AlbumInfo = Partial<Omit<Album, 'id'>>;

export type ArtistInfo = Partial<Omit<Artist, 'id'>>;

/**
 * `genius` is partial inside as well: a miss records only `missedBy`, so its inner fields
 * cannot all be required the way they are on the track itself.
 */
export type TrackInfo = Partial<Omit<Track, 'id' | 'genius'>> & {
  genius?: Partial<NonNullable<Track['genius']>>;
};

interface UpdateAlbum {
  type: typeof UPDATE_ALBUM;
  payload: {
    info: AlbumInfo;
    id: string;
  };
}

interface UpdateArtist {
  type: typeof UPDATE_ARTIST;
  payload: {
    info: ArtistInfo;
    id: string;
  };
}

interface DeleteAlbum {
  type: typeof DELETE_ALBUM;
  payload: {id: string};
}

interface DeleteArtist {
  type: typeof DELETE_ARTIST;
  payload: {id: string};
}

interface UpdateTrack {
  type: typeof UPDATE_TRACK;
  payload: {
    info: TrackInfo;
    id: string;
  };
}

interface DeleteTrack {
  type: typeof DELETE_TRACK;
  payload: {
    track: Track;
  };
}

interface SaveNewTracks {
  type: typeof SAVE_NEW_TRACKS;
}

interface CreateBackup {
  type: typeof CREATE_BACKUP;
}

interface UploadFile {
  type: typeof UPLOAD_FILES;
  payload: {files: File[]; metadatas: Metadata[]};
}

interface AddToPlaylist {
  type: typeof ADD_TO_PLAYLIST;
  payload: {
    index: number;
    trackIds: string[];
  };
}

export type CurrentlyPlayingActionTypes = UpdateTimeAction | VolumeChangeAction | NextTrackAction | SetPlaylistAction
  | NextAlbumAction | PrevTrackAction | PrevAlbumAction | PlayPauseAction | SetTimeAction | DJQueueUpdatedAction
  | SwapPlaylistAction | RestorePlaybackAction;
export type LibraryActionTypes = UpdateLibraryAction | UpdateAlbum | UpdateArtist | UpdateTrack | AddToPlaylist
  | ResetLibraryAction | UploadFile | SaveNewTracks | DeleteArtist | DeleteAlbum | CreateBackup | DeleteTrack;
export type SettingsActionTypes = SetGenresAction;
