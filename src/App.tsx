import {changeVolume, createBackup, nextAlbum, nextTrack, playPause, prevAlbum, prevTrack,
  resetLibrary, restorePlayback, setPlaylist, updateAlbum, updateLibrary, updateTime, updateTrack} from './redux/actions';
import {Album, AlbumInfo, Artist, Genre, LibraryInfo, LibraryState, Playlist, Track,
  TrackInfo} from './redux/actionTypes';
import djActivity from './dj/activity';
import './App.css';
import {publishCatalog} from './backup/catalog';
import {runCloudBackup} from './backup/cloudBackup';
import {djClue} from './dj/clue';
import {BACKUP_TIME, DATA_DIR} from './constants';
import {logPlays, readPlaysCached, toggleFavorite} from './eventLog';
import {setPlaybackState, setTransportHandlers, updateNowPlaying} from './mediaSession';
import {MUSIC_BACKUP_START_DELAY, runMusicBackup} from './backup/musicBackup';
import {noteNaturalFinish, noteUnplayable, recordAlbumSkip, recordTrackChange} from './skips';
import {notYetApplied, parseSyncedPlays, syncedTrackUpdates} from './syncedPlays';

/** How often at most to push the DJ transcript to the mobile app while a reply streams. */
const DJ_STATE_THROTTLE = 200;
import {startConcertRefresher} from './concerts/background';
import {startReleaseRefresher} from './releases/background';
import {backfillDurations, needsDuration} from './library/durations';
import {ipcRenderer} from 'electron';
import EmptyPlaylist from './playlist/EmptyPlaylist';
import {createLibrary} from './library/itunes';
import {loadLibrary, snapshotLibraryFile} from './library/main';
import runWikiExtension from './extensions/wiki/main';
import runGeniusExtension from './extensions/genius/main';
import runCoverArtExtension from './extensions/coverart/main';
import runLyricsExtension from './extensions/lyrics/main';
import runMusicBrainzExtension from './extensions/musicbrainz/main';
import MaxWindow from './MaxWindow';
import MiniWindow from './MiniWindow';
import {scanPlayability} from './library/playability';
import {loadSavedPlayback, persistQueue, restorePlaylist} from './playlist/queueStore';
import RandomAlbumPlaylist from './playlist/RandomAlbumPlaylist';
import * as React from 'react';
import {connect} from 'react-redux';
import {applyReaction, Reaction, toggleReaction} from './reactions';
import {
  getAlbumsByIds,
  getAllAlbumIds,
  getAllArtistIds,
  getAllTrackIds,
  getArtistsByIds,
  getCurrentTrack,
  getGenresByIds,
  getIsPlaying,
  getQueueVersion,
  getSetTime,
  getSyncedPlaylists,
  getTrackById,
  getVolume,
} from './redux/selectors';
import djSession, {MCP_TOOLS, OWNER} from './dj/session';
import reduxStore, {RootState} from './redux/store';
import {noteQueueActor} from './dj/tools';

/** Remote clients may name the person who pressed the button; the desktop and Android don't. */
interface RemoteActor {
  speaker?: string;
}

function actorOf(data?: RemoteActor): string {
  return (data && data.speaker) || OWNER;
}

interface StateProps {
  queueVersion: number;
  volume: number;
  track?: Track;
  playing: boolean;
  setTime?: number;
  getArtistsByIds(artistIds: string[]): Artist[];
  getAlbumsByIds(albumIds: string[]): Album[];
  getGenresByIds(genreIds: string[]): Genre[];
  runWikiExtension(albumIds: string[], artistIds: string[]): PromiseLike<LibraryInfo>;
  runGeniusExtension(trackIds: string[]): PromiseLike<LibraryInfo>;
  runCoverArtExtension(albumIds: string[]): PromiseLike<LibraryInfo>;
  runLyricsExtension(trackIds: string[]): PromiseLike<LibraryInfo>;
  runMusicBrainzExtension(albumIds: string[], artistIds: string[]): PromiseLike<LibraryInfo>;
  getAllTrackIds(): string[];
  getAllAlbumIds(): string[];
  getAllArtistIds(): string[];
  getSyncedPlaylists(): Playlist[];
  getTrackById(trackId: string): Track;
}

interface DispatchProps {
  changeVolume(volume: number): void;
  updateTime(time: number): void;
  updateLibrary(library: LibraryInfo): void;
  createBackup(): void;
  resetLibrary(library: LibraryInfo): void;
  nextTrack(): void;
  prevAlbum(): void;
  prevTrack(): void;
  setPlaylist(playlist: EmptyPlaylist, play: boolean): void;
  restorePlayback(playlist: EmptyPlaylist, time: number): void;
  playPause(): void;
  nextAlbum(): void;
  updateAlbum(id: string, info: AlbumInfo): void;
  updateTrack(id: string, info: TrackInfo): void;
}

type AppProps = DispatchProps & StateProps;

/** How long a failed-track notice stays up. Long enough to read, short enough not to nag. */
const ERROR_NOTICE_MS = 6000;
/** Unplayable tracks in a row before playback stops rather than skipping on. */
const MAX_FAILURES_IN_A_ROW = 5;
const PLAYABILITY_SCAN_DELAY = 20 * 1000;

interface AppState {
  mini: boolean;
  /** A track that would not play, shown briefly rather than failing in silence. */
  playbackError?: string;
}

class App extends React.Component<AppProps, AppState> {
  private audio: HTMLAudioElement;
  private djStateTimer?: number;
  private backupTimer?: number;
  private failuresInARow = 0;
  private playbackErrorTimer?: number;
  private stopQueuePersistence?: () => void;
  private stopConcertRefresher?: () => void;
  private stopReleaseRefresher?: () => void;

  /**
   * The file currently loaded into the audio element.
   *
   * Tracked explicitly rather than compared against the previous render's path: when the same
   * file plays twice in a row the path does not change, so a path comparison never reloads it
   * — and `ended` has already blanked `src`, so playback stops dead with nothing to restart it.
   */
  private loadedPath?: string;

  constructor(props: AppProps) {
    super(props);

    this.backupTimer = undefined;

    this.state = {
      mini: false,
    };
    // Answering proves this thread is running tasks, which is the one thing the main process
    // cannot work out on its own. See public/watchdog.js.
    ipcRenderer.on('watchdog-ping', () => {
      ipcRenderer.send('watchdog-pong');
    });
    ipcRenderer.on('minimize-reply', () => {
      this.onMinimize();
    });
    ipcRenderer.on('maximize-reply', () => {
      this.onMaximize();
    });
    ipcRenderer.on('toAlbum', () => {
      this.onMaximize();
    });
    ipcRenderer.on('toArtist', () => {
      this.onMaximize();
    });
    ipcRenderer.on('toTrack', () => {
      this.onMaximize();
    });
    // Remote transport can come from either phone; name the sender so a skip is attributed to
    // them rather than to whoever happens to be at the desktop.
    ipcRenderer.on('nextTrack', (evt, data?: RemoteActor) => {
      noteQueueActor(actorOf(data));
      this.props.nextTrack();
    });
    ipcRenderer.on('prevAlbum', (evt, data?: RemoteActor) => {
      noteQueueActor(actorOf(data));
      this.props.prevAlbum();
    });
    ipcRenderer.on('prevTrack', (evt, data?: RemoteActor) => {
      noteQueueActor(actorOf(data));
      this.props.prevTrack();
    });
    ipcRenderer.on('playTrack', () => {
      this.props.playPause();
    });
    ipcRenderer.on('nextAlbum', (evt, data?: RemoteActor) => {
      noteQueueActor(actorOf(data));
      this.props.nextAlbum();
    });
    ipcRenderer.on('favoriteTrack', () => {
      if (!this.props.track) {
        return;
      }
      const {favorites, type} = toggleFavorite(this.props.track.favorites, new Date().getFullYear());
      this.props.updateTrack(this.props.track.id, {favorites});
      // the phone's heart is the same opinion as the desktop's, so it goes in the log the same way
      logPlays([{at: Date.now(), id: this.props.track.id, source: 'phone', subject: 'track', type}]);
      this.sendControllerUpdate();
    });
    ipcRenderer.on('setTime', (evt, data) => {
      this.audio.currentTime = data;
    });
    ipcRenderer.on('setVolume', (evt, volume) => {
      this.props.changeVolume(volume);
    });
    ipcRenderer.on('get-synced-playlists', (evt, payload) => {
      // The phone now sends a timestamp per play; a pre-timestamp build still sends a bare
      // {trackId: count} map, which parseSyncedPlays reads too.
      const syncedAt = Date.now();
      // a sync whose reply was lost is resent whole; anything already logged was already applied
      const events = notYetApplied(parseSyncedPlays(payload), readPlaysCached());
      const tracks = syncedTrackUpdates(events, (id) => this.props.getTrackById(id), syncedAt);
      if (Object.keys(tracks).length) {
        this.props.updateLibrary({tracks});
      }
      logPlays(events.map((event) => ({
        at: event.at || syncedAt,
        count: event.count,
        estimated: event.at === undefined,
        id: event.id,
        source: 'phone' as 'phone',
        type: event.type,
      })));
      ipcRenderer.send('synced-playlists', {playlists: this.props.getSyncedPlaylists()});
    });
    ipcRenderer.on('dj-message', (evt, payload: string | {text: string; speaker?: string}) => {
      // The Android app sends a bare string and is always the owner; the web app names itself.
      if (typeof payload === 'string') {
        djSession.send(payload);
      } else if (payload && payload.text) {
        djSession.send(payload.text, payload.speaker || OWNER);
      }
    });
    ipcRenderer.on('dj-react', (evt, payload: {trackId?: string; reaction?: Reaction; speaker?: string}) => {
      const trackId = payload && payload.trackId;
      if (!trackId) {
        return;
      }
      const track = this.props.getTrackById(trackId);
      if (!track) {
        return;
      }
      const person = actorOf(payload);
      const year = new Date().getFullYear();
      // pressing the same verdict again clears it, so one button both sets and unsets
      const next = toggleReaction(track, person, payload.reaction || 'none', year);
      this.props.updateTrack(trackId, {reactions: applyReaction(track, person, next, year)});
      // reactions are keyed by person and year, so the moment and the person who changed their
      // mind are only recoverable from the log
      logPlays([{
        at: Date.now(),
        id: trackId,
        source: 'desktop',
        type: 'react',
        value: next,
        who: person,
      }]);
      djSession.noteReaction(trackId, person, next);
    });
    ipcRenderer.on('dj-remove', (evt, payload: {trackIds?: string[]; albumId?: string; speaker?: string}) => {
      if (payload) {
        djSession.removeFromQueue(payload.trackIds || [], payload.albumId, actorOf(payload));
      }
    });
    ipcRenderer.on('dj-new-session', () => {
      djSession.reset();
    });
    ipcRenderer.on('dj-sync', () => {
      ipcRenderer.send('dj-state', djSession.getChatState());
    });
    // Streaming emits on every delta; coalesce so the phone gets smooth updates, not a flood.
    djSession.subscribe(() => this.pushDJState());
    ipcRenderer.on('dj-get-tools', () => {
      ipcRenderer.send('dj-tools', MCP_TOOLS);
    });
    ipcRenderer.on('dj-run-tool', (evt, req: {id: number; name: string; input: Record<string, unknown>}) => {
      ipcRenderer.send(`dj-tool-result-${req.id}`, djSession.runExternalTool(req.name, req.input));
    });
    ipcRenderer.on('get-track', (evt, trackId) => {
      const data = this.props.getTrackById(trackId);
      ipcRenderer.send('get-track-' + trackId, data);
    });
    ipcRenderer.on('get-game-tracks', () => {
      const gameTracks = this.props.getAllTrackIds().map((trackId) => {
        const track = this.props.getTrackById(trackId);
        const artist = this.props.getArtistsByIds(track.artistIds)
          .map((artistData) => artistData.name).join(', ');
        const genres = this.props.getGenresByIds(track.genreIds)
          .filter(Boolean).map((genre) => genre.name);
        const album = this.props.getAlbumsByIds(track.albumIds)[0];
        return {
          album: album && album.name,
          artFile: album && album.albumArtFile,
          artist,
          duration: track.duration,
          filePath: track.filePath,
          genres,
          // The marker, not the words: a lyrics game filters the library on these and then
          // reads only the handful of files it actually needs. Shipping 21,000 songs' text
          // over IPC to pick ten rounds would be absurd.
          hasLyrics: Boolean(track.lyrics && !track.lyrics.instrumental),
          id: trackId,
          name: track.name,
          playCount: track.playCount,
          syncedLyrics: Boolean(track.lyrics && track.lyrics.synced),
          year: track.year,
        };
      });
      ipcRenderer.send('game-tracks', gameTracks);
    });
    // A game window has no API key, so it asks the renderer for a clue the way it asks for
    // the library. Keyed by request id because the game pre-fetches the next round's clue.
    ipcRenderer.on('get-dj-clue', (evt, request) => {
      djClue(request.track).then(
        (clue) => ipcRenderer.send(`game-dj-clue-${request.requestId}`, {clue}),
        (err) => ipcRenderer.send(`game-dj-clue-${request.requestId}`, {error: err.message}),
      );
    });
    ipcRenderer.on('get-artist', (evt, artistId) => {
      const artist = this.props.getArtistsByIds([artistId])[0];
      ipcRenderer.send('get-artist-' + artistId, artist);
    });
    ipcRenderer.on('get-album', (evt, albumId) => {
      const album = this.props.getAlbumsByIds([albumId])[0];
      ipcRenderer.send('get-album-' + albumId, album);
    });
    ipcRenderer.on('run-extension', (type: {}, arg: string) => {
      switch (arg) {
      case 'wikipedia':
        this.props.runWikiExtension(this.props.getAllAlbumIds(), this.props.getAllArtistIds())
          .then((library) => {
            this.props.updateLibrary(library);
          });
        break;
      case 'genius':
        this.props.runGeniusExtension(this.props.getAllTrackIds()).then((library: LibraryInfo) => {
          this.props.updateLibrary(library);
        });
        break;
      case 'lyrics':
        this.props.runLyricsExtension(this.props.getAllTrackIds()).then((library: LibraryInfo) => {
          this.props.updateLibrary(library);
        });
        break;
      case 'coverart':
        this.props.runCoverArtExtension(this.props.getAllAlbumIds())
          .then((library: LibraryInfo) => {
            this.props.updateLibrary(library);
          });
        break;
      case 'musicbrainz':
        this.props.runMusicBrainzExtension(this.props.getAllAlbumIds(), this.props.getAllArtistIds())
          .then((library) => {
            this.props.updateLibrary(library);
          });
        break;
      default:
        break;
      }
    });
    // Only the main process's confirmed menu item sends this; the LAN socket cannot (lanGuard.js).
    // It used to delete the whole data directory before importing — backups, the play log, DJ
    // memories, lyrics and the backup key with it — and an import that then failed left nothing.
    // Now the current library is copied aside first and only replaced by an import that worked.
    ipcRenderer.on('reset-library', () => {
      const snapshot = snapshotLibraryFile();
      createLibrary().then((library: LibraryState) => {
        if (!Object.keys(library.tracks).length) {
          alert('Nothing was imported, so the library was left as it was.');
          return;
        }
        this.props.resetLibrary(library);
        const playlist = new RandomAlbumPlaylist(Object.values(library.albums));
        this.props.setPlaylist(playlist, /* play= */ false);
        alert(snapshot ? `Library imported. The previous library was saved to ${snapshot}.` : 'Library imported.');
      }).catch((err: Error) => {
        alert(`The import failed, so the library was left as it was: ${err.message}`);
      });
    });
    ipcRenderer.send('extension-ready');

    loadLibrary(`${DATA_DIR}/library.json`).then((library: LibraryState) => {
      this.props.updateLibrary(library);
      // back to the queue and spot of the last session, paused; a fresh shuffle if there is none
      // or what was playing has since been deleted
      const saved = loadSavedPlayback();
      const restored = restorePlaylist(saved, library);
      if (restored && saved) {
        this.props.restorePlayback(restored, saved.time);
      } else {
        this.props.setPlaylist(new RandomAlbumPlaylist(Object.values(library.albums)), /* play= */ false);
      }
      // only from here: before the restore there is nothing worth saving over the file
      this.stopQueuePersistence = persistQueue(reduxStore);
      // which tracks cannot be played at all, for Stats' Library health; local only, cached by
      // file, and late enough not to compete with the first paint
      window.setTimeout(() => {
        scanPlayability(Object.values(library.tracks));
        // and lengths the import never read, filled from the decoder in one update
        backfillDurations(Object.values(reduxStore.getState().library.tracks)).then((tracks) => {
          if (Object.keys(tracks).length) {
            this.props.updateLibrary({tracks});
          }
        });
      }, PLAYABILITY_SCAN_DELAY);
      // concerts once a day whether or not the tab is opened; new shows reach the sidebar count
      this.stopConcertRefresher = startConcertRefresher(() => reduxStore.getState().library);
      // and new records by your artists, the same way, into the sidebar's New Releases count
      this.stopReleaseRefresher = startReleaseRefresher(() => reduxStore.getState().library);
    }).catch((err: NodeJS.ErrnoException) => {
      if (err && err.code !== 'ENOENT') {
        // The library exists but could not be read - a locked file, a permissions problem, a
        // half-written save. Importing a fresh one would overwrite it, so stop and say so.
        const reason = err.code || err.message;
        alert(`Could not read your library (${reason}).

Nothing has been changed. Restart the app to try again; backups are in ${DATA_DIR}/backups.`);
        return;
      }
      createLibrary().then((library) => {
        const playlist = new RandomAlbumPlaylist(Object.values(library.albums));
        this.props.resetLibrary(library);
        this.props.setPlaylist(playlist, /* play= */ false);
      });
    });

    this.audio = new Audio();
    this.audio.volume = this.props.volume;
    // lets the macOS media keys, the menu-bar card and an AirPlay receiver's remote drive us
    setTransportHandlers({
      next: () => this.props.nextTrack(),
      pause: () => this.props.playPause(),
      play: () => this.props.playPause(),
      previous: () => this.props.prevTrack(),
    });
    this.audio.addEventListener('timeupdate', () => {
      this.props.updateTime(this.audio.currentTime);
      this.sendControllerUpdate();
    });
    this.audio.addEventListener('ended', () => {
      const track = this.props.track;
      if (track) {
        // Marked first, before anything dispatches: the play-count update below replaces the
        // track object, and this has to be recorded against the track before any change is
        // observed or the real departure looks like a skip.
        noteNaturalFinish(track.id);
        const at = Date.now();
        this.props.updateTrack(track.id, {
          playCount: track.playCount + 1,
          playDate: new Date(at),
        });
        // the log is the history; playCount and playDate stay as the running totals
        logPlays([{at, id: track.id, source: 'desktop'}]);
      }
      this.audio.src = '';
      this.loadedPath = undefined;
      this.props.nextTrack();
    });
    /**
     * A track that will not load used to fail in total silence.
     *
     * There was no `error` listener at all and `play()`'s rejection was swallowed, so a file
     * that had moved — 55 of them have — simply stopped playback dead with nothing on screen
     * and nothing in the log. Moving on is almost always right: the queue is the point, and one
     * unreadable file should not end the evening.
     */
    this.audio.addEventListener('error', () => {
      const track = this.props.track;
      const name = track ? track.name : 'this track';
      this.loadedPath = undefined;
      // not a skip: nobody heard it (see noteUnplayable)
      noteUnplayable(track && track.id);
      this.failuresInARow += 1;
      // A whole run of failures is something gone, not one bad file — a drive unplugged, a moved
      // folder. Skipping on would race through the queue; stop and say so instead.
      if (this.failuresInARow >= MAX_FAILURES_IN_A_ROW) {
        this.showPlaybackError(`Stopped: the last ${this.failuresInARow} tracks could not be played. ` +
          'Is the music folder or drive available?');
        if (this.props.playing) {
          this.props.playPause();
        }
        return;
      }
      this.showPlaybackError(`Could not play ${name} — skipping it.`);
      this.props.nextTrack();
    });
    this.audio.addEventListener('playing', () => {
      this.failuresInARow = 0;
    });
    // a track whose length was never read takes the player's, the first time it is loaded
    this.audio.addEventListener('loadedmetadata', () => {
      const track = this.props.track;
      if (track && needsDuration(track) && isFinite(this.audio.duration) && this.audio.duration > 0) {
        this.props.updateTrack(track.id, {duration: Math.round(this.audio.duration * 1000)});
      }
    });
  }

  sendControllerUpdate(): void {
    const artists = this.props.track ? this.props.getArtistsByIds(this.props.track.artistIds) : [];
    const albums = this.props.track ? this.props.getAlbumsByIds(this.props.track.albumIds) : [];
    ipcRenderer.send('controller-state', {
      track: this.props.track,
      artists: artists,
      albums: albums,
      currentTime: this.audio.currentTime,
      mediaState: {
        paused: this.audio.paused,
        volume: this.audio.volume,
      },
    });
  }

  componentDidMount(): void {
    this.backupTimer = window.setInterval(() => {
      this.props.createBackup();
      this.cloudBackup();
      this.musicBackup();
    }, BACKUP_TIME);
    // the local backups only protect against this app; an offsite copy is what survives the
    // laptop, so try once at launch rather than waiting a full day for the first tick
    this.cloudBackup();
    // the music sweep is cheap when it is not due and expensive when it is, so hold it back
    // until the window has settled rather than competing with first paint
    window.setTimeout(() => this.musicBackup(), MUSIC_BACKUP_START_DELAY);
  }

  componentWillUnmount(): void {
    clearInterval(this.backupTimer);
    if (this.stopQueuePersistence) {
      this.stopQueuePersistence();
    }
    if (this.stopConcertRefresher) {
      this.stopConcertRefresher();
    }
    if (this.stopReleaseRefresher) {
      this.stopReleaseRefresher();
    }
  }

  public componentDidUpdate(prevProps: AppProps): void {
    if (prevProps.queueVersion !== this.props.queueVersion || prevProps.track !== this.props.track ||
        prevProps.playing !== this.props.playing) {
      // Keeps the phone's now-playing and queue in step; pushDJState is throttled.
      this.pushDJState();
    }
    if (this.audio.volume !== this.props.volume) {
      this.audio.volume = this.props.volume;
    }
    if (prevProps.track !== this.props.track) {
      this.updateNowPlayingCard();
    }
    // By **id**, not object identity: a play-count or favourite update replaces the track
    // object without the track changing, and treating that as a departure recorded a skip for
    // a track that was still playing — then another for the update that recorded, and so on.
    const wasId = prevProps.track && prevProps.track.id;
    const nowId = this.props.track && this.props.track.id;
    if (wasId !== nowId) {
      this.noteTrackChange(prevProps.track);
    }
    if (prevProps.playing !== this.props.playing) {
      setPlaybackState(this.props.playing);
    }
    const path = this.props.track && this.props.track.filePath;
    if (path && path !== this.loadedPath) {
      this.audio.src = new URL(path).toString();
      this.loadedPath = path;
    }
    if (this.props.setTime !== undefined) {
      this.audio.currentTime = this.props.setTime;
    }
    if (this.props.playing && this.audio.paused && !this.audio.ended) {
      this.audio.play().catch(() => {});
    } else if (!this.props.playing) {
      this.audio.pause();
    }
  }

  public render(): JSX.Element {
    const mini = this.state.mini;
    // both kept on so that the subscriptions in max window stay, otherwise
    // message comes in before max window gets reattached
    // fix this better?
    return (
      <div>
        {this.state.playbackError && (
          <div className="playbackError" onClick={() => this.setState({playbackError: undefined})}>
            {this.state.playbackError}
          </div>
        )}
        <div style={{display: mini ? 'initial' : 'none'}}>
          <MiniWindow />
        </div>
        <div style={{display: mini ? 'none' : 'initial'}}>
          <MaxWindow />
        </div>
      </div>
    );
  }

  private showPlaybackError(message: string): void {
    this.setState({playbackError: message});
    window.clearTimeout(this.playbackErrorTimer);
    // cleared by its own timer only: an older notice's timer used to clear a newer one early
    this.playbackErrorTimer = window.setTimeout(() => this.setState({playbackError: undefined}), ERROR_NOTICE_MS);
  }

  /**
   * Records a skip when the outgoing track did not finish on its own.
   *
   * Going *back* is excluded through `takeRewind`, because abandoning a song to replay the
   * previous one says nothing about the song — the two backwards action creators mark it, being
   * the single funnel for every route that goes back.
   */
  private noteTrackChange(previous?: Track): void {
    const {track, albumId} = recordTrackChange(previous);
    if (previous && track) {
      this.props.updateTrack(previous.id, track);
    }
    if (albumId) {
      // The whole record was stepped past, so nothing is recorded against the track that
      // happened to be playing — one verdict, on the album.
      const album = this.props.getAlbumsByIds([albumId])[0];
      const update = recordAlbumSkip(album);
      if (update) {
        this.props.updateAlbum(albumId, update);
      }
    }
  }

  /**
   * Pushes the current track to the OS now-playing card.
   *
   * Shares the artist/album lookups the phone controller already does. The art path is the
   * album's own file, so a track with no art simply shows none rather than a stale cover.
   */
  private updateNowPlayingCard(): void {
    const track = this.props.track;
    if (!track) {
      updateNowPlaying(undefined);
      return;
    }
    const artists = this.props.getArtistsByIds(track.artistIds);
    const albums = this.props.getAlbumsByIds(track.albumIds);
    updateNowPlaying({
      album: albums.length ? albums[0].name : '',
      artFile: albums.length ? albums[0].albumArtFile : undefined,
      artist: artists.map((artist) => artist.name).join(', '),
      title: track.name,
    });
  }

  /** Offsite copy of the irreplaceable files. Silent unless something actually went wrong. */
  private cloudBackup(): void {
    runCloudBackup().then((outcome) => {
      if (outcome.error) {
        // tslint:disable-next-line no-console
        console.error(`Cloud backup failed: ${outcome.error}`);
      } else if (outcome.uploaded && outcome.uploaded.length) {
        // tslint:disable-next-line no-console
        console.log(`Cloud backup uploaded ${outcome.uploaded.join(', ')}`);
      }
    });
  }

  /**
   * Offsite copy of the audio itself, fortnightly.
   *
   * Bounded per run, so this is a top-up for albums added since last time rather than a bulk
   * sync - the first ~163GB belongs to `scripts/backup-music.js`. A run that leaves files
   * behind is worth saying out loud: it is the only signal that the library is outgrowing what
   * the background job can keep up with.
   */
  private musicBackup(): void {
    runMusicBackup().then((outcome) => {
      if (outcome.error) {
        // tslint:disable-next-line no-console
        console.error(`Music backup failed: ${outcome.error}`);
        return;
      }
      if (outcome.uploaded) {
        // tslint:disable-next-line no-console
        console.log(`Music backup uploaded ${outcome.uploaded} file(s), ` +
          `${(outcome.bytes / 1048576).toFixed(0)}MB`);
      }
      if (outcome.pending) {
        // tslint:disable-next-line no-console
        console.log(`Music backup: ${outcome.pending} file(s) still to upload; ` +
          'it will continue tomorrow, or run scripts/backup-music.js to catch up in one go.');
      }
      // the manifest has just changed, which is exactly what the catalog is derived from
      this.publishStreamCatalog();
    });
  }

  /**
   * Publishes the index the streaming service reads.
   *
   * Runs after the music backup because it lists only what the manifest confirms is uploaded,
   * so publishing before would understate what the phone can play by a day.
   */
  private publishStreamCatalog(): void {
    publishCatalog().then((outcome) => {
      if (outcome.error) {
        // tslint:disable-next-line no-console
        console.error(`Catalog publish failed: ${outcome.error}`);
      } else if (outcome.object) {
        // tslint:disable-next-line no-console
        console.log(`Published stream catalog: ${outcome.count} track(s)`);
      }
    });
  }

  private setTime(time: number): void {
    this.audio.currentTime = time / 1000;
  }

  private onMaximize(): void {
    djActivity.noteListenerInput();
    this.setState({mini: false});
  }

  private pushDJState(): void {
    if (this.djStateTimer !== undefined) {
      return;
    }
    this.djStateTimer = window.setTimeout(() => {
      this.djStateTimer = undefined;
      ipcRenderer.send('dj-state', djSession.getChatState());
    }, DJ_STATE_THROTTLE);
  }

  private onMinimize(): void {
    djActivity.noteListenerInput();
    this.setState({mini: true});
  }

}

/**
 * App's lookups and extension runners, made once. They were closures built inside
 * `mapStateToProps`, so every action — `timeupdate` included, four a second — produced thirteen new
 * functions, `connect` could never bail out, and App re-rendered and re-ran `componentDidUpdate`
 * through all of playback. They are called from IPC handlers rather than while rendering, so
 * they read the live store when called, which is also never stale.
 */
const live = () => reduxStore.getState();
const lookups = {
  getAlbumsByIds: (albumIds: string[]) => getAlbumsByIds(live(), albumIds),
  getAllAlbumIds: () => getAllAlbumIds(live()),
  getAllArtistIds: () => getAllArtistIds(live()),
  getAllTrackIds: () => getAllTrackIds(live()),
  getArtistsByIds: (artistIds: string[]) => getArtistsByIds(live(), artistIds),
  getGenresByIds: (genreIds: string[]) => getGenresByIds(live(), genreIds),
  getSyncedPlaylists: () => getSyncedPlaylists(live()),
  getTrackById: (trackId: string) => getTrackById(live(), trackId),
  runCoverArtExtension: (albumIds: string[]) => runCoverArtExtension(live(), albumIds),
  runGeniusExtension: (trackIds: string[]) => runGeniusExtension(live(), trackIds),
  runLyricsExtension: (trackIds: string[]) => runLyricsExtension(live(), trackIds),
  runMusicBrainzExtension: (albumIds: string[], artistIds: string[]) =>
    runMusicBrainzExtension(albumIds, artistIds, live()),
  runWikiExtension: (albumIds: string[], artistIds: string[]) => runWikiExtension(albumIds, artistIds, live()),
};

function mapStateToProps(store: RootState): StateProps {
  return {
    ...lookups,
    playing: getIsPlaying(store),
    queueVersion: getQueueVersion(store),
    setTime: getSetTime(store),
    track: getCurrentTrack(store),
    volume: getVolume(store),
  };
}

export default connect(mapStateToProps, {changeVolume, updateTime, playPause, updateLibrary, resetLibrary, nextTrack,
  prevAlbum, prevTrack, restorePlayback, setPlaylist, updateAlbum, updateTrack, nextAlbum, createBackup})(App);
