import {uploadFiles} from './redux/actions';
import {Album, Artist, Playlist, Track} from './redux/actionTypes';
import AlbumPage from './AlbumPage';
import AlbumPicker from './AlbumPicker';
import ArtistPage from './ArtistPage';
import ArtistPicker from './ArtistPicker';
import {findUnplayable} from './library/codecs';
import ConcertsPage from './ConcertsPage';
import DiscoverPage from './DiscoverPage';
import DJPage from './DJPage';
import {ipcRenderer, remote} from 'electron';
import GenrePicker from './GenrePicker';
import Header from './Header';
import {describeDownloads, inDownloads} from './importGuard';
import IssueListPage from './IssueListPage';
import {IssueEntity} from './libraryIssues';
import {boundTo} from './redux/memo';
import NewReleasesPage from './NewReleasesPage';
import NewTracksPage from './NewTracksPage';
import PlaylistPage from './PlaylistPage';
import PlaylistPicker from './PlaylistPicker';
import PlaylistTypePicker from './PlaylistTypePicker';
import React from 'react';
import Dropzone from 'react-dropzone';
import {connect} from 'react-redux';
import SceneBoundary from './SceneBoundary';
import {
  getAlbumById, getAllAlbums, getAllArtists, getAllTracks, getArtistById,
} from './redux/selectors';
import StatsPage from './StatsPage';
import {RootState} from './redux/store';
import TrackPicker from './TrackPicker';

interface StateProps {
  getAlbumById(id: string): Album;
  getArtistById(id: string): Artist;
  getAllTracks(): Track[];
  getAllAlbums(): Album[];
  getAllArtists(): Artist[];
}

interface DispatchProps {
  uploadFiles(files: File[]): void;
}

type MaxWindowProps = StateProps & DispatchProps;

interface MaxWindowState {
  curScene: number;
  scenes: JSX.Element[];
  scrollPosition: number;
}

class MaxWindow extends React.Component<MaxWindowProps, MaxWindowState> {
  constructor(props: MaxWindowProps) {
    super(props);

    // TODO: set first scene on update library
    this.state = {
      curScene: -1,
      scenes: [],
      scrollPosition: -1,
    };
    this.onArtistMessage = this.onArtistMessage.bind(this);
    this.onAlbumMessage = this.onAlbumMessage.bind(this);
    ipcRenderer.on('toArtist', this.onArtistMessage);
    ipcRenderer.on('toAlbum', this.onAlbumMessage);
    ipcRenderer.on('toTrack', this.onTrackMessage.bind(this));
  }

  public componentWillUnmount(): void {
    ipcRenderer.removeListener('toArtist', this.onArtistMessage);
  }

  public render(): JSX.Element {
    return (
      <div id="max-window" >
        <SceneBoundary label="The header">
          <Header
            goToAlbum={(albumId) => this.goToAlbum(albumId)}
            goToArtist={(artistId) => this.goToArtist(artistId)}
            goToTrack={(trackId) => this.goToTrack(trackId)}
          />
        </SceneBoundary>
        <div className="section">
          <div id="sidebar">
            <PlaylistTypePicker setType={(type) => this.setType(type)} />
            <GenrePicker />
          </div>
          <Dropzone onDrop={(files) => this.onDrop(files)}>
            {({getRootProps, getInputProps}) => (
              <div {...getRootProps({onClick: (evt) => evt.stopPropagation()})} style={{width: '100%'}}>
                <input {...getInputProps()} />
                {this.getPicker()}
              </div>
            )}
          </Dropzone>
        </div>
      </div>
    );
  }

  private async onDrop(files: File[]): Promise<void> {
    // Tracks are linked where they are, not copied, so anything imported from Downloads is lost
    // when Downloads is cleaned out. Ask first; Cancel imports nothing at all.
    const downloads = remote.app.getPath('downloads');
    const risky = inDownloads(files as Array<File & {path: string}>, downloads);
    if (risky.length) {
      const all = files.filter((file) => file.type.split('/')[0] === 'audio').length;
      const response = remote.dialog.showMessageBoxSync(remote.getCurrentWindow(), {
        buttons: ['Cancel', 'Import Anyway'],
        cancelId: 0,
        defaultId: 0,
        detail: [
          describeDownloads(risky, downloads),
          'The library links to files where they are; it does not copy them. If Downloads is cleaned ' +
            'out, these tracks are gone. Move them into your Music folder first, then import them from there.',
        ].join('\n\n'),
        message: risky.length === all
          ? `${all === 1 ? 'This file is' : `All ${all} files are`} in your Downloads folder.`
          : `${risky.length} of the ${all} files are in your Downloads folder.`,
        type: 'warning',
      });
      if (response !== 1) {
        return;
      }
    }
    // Chromium cannot decode Apple Lossless and a few other formats; such a track imports
    // fine and then never plays. 68 were in the library before anyone noticed.
    const audio = (files as Array<File & {path: string}>).filter((file) => file.type.split('/')[0] === 'audio');
    const unplayable = await findUnplayable(audio);
    if (unplayable.length) {
      const reasons = Array.from(new Set(unplayable.map((found) => found.reason)));
      const response = remote.dialog.showMessageBoxSync(remote.getCurrentWindow(), {
        buttons: ['Cancel', 'Import Anyway'],
        cancelId: 0,
        defaultId: 0,
        detail: [
          unplayable.slice(0, 5).map((found) => found.file.name).join('\n') +
            (unplayable.length > 5 ? `\n…and ${unplayable.length - 5} more` : ''),
          `${reasons.join(', ')} cannot be played by MyMusic. Convert them first — in Music, ` +
            'File → Convert → Create AAC Version — and import the AAC copies.',
        ].join('\n\n'),
        message: `${unplayable.length} of the ${audio.length} files cannot be played by MyMusic.`,
        type: 'warning',
      });
      if (response !== 1) {
        return;
      }
    }
    this.props.uploadFiles(files);
    this.setType('new');
  }

  private onTrackMessage(evt: Event, data: {trackId: string}): void {
    this.goToTrack(data.trackId);
  }

  private onAlbumMessage(evt: Event, data: {albumId: string}): void {
    this.goToAlbum(data.albumId);
  }

  private onArtistMessage(evt: Event, data: {artistId: string}): void {
    this.goToArtist(data.artistId);
  }

  private getPageType(type: string): JSX.Element {
    switch (type) {
    case 'album':
      return (
        <AlbumPicker
          albums={this.props.getAllAlbums()}
          goToAlbum={(albumId) => this.goToAlbum(albumId)}
          scrollPosition={this.state.scrollPosition}
        />
      );
    case 'artist':
      return (
        <ArtistPicker
          artists={this.props.getAllArtists()}
          goToArtist={(artistId) => this.goToArtist(artistId)}
          scrollPosition={this.state.scrollPosition}
        />
      );
    case 'track':
      return <TrackPicker tracks={this.props.getAllTracks()} />;
    case 'playlist':
    return <PlaylistPicker goToPlaylist={(playlist) => this.goToPlaylist(playlist)} />;
    case 'new':
      return <NewTracksPage />;
    case 'dj':
      return <DJPage />;
    case 'concerts':
      return <ConcertsPage goToArtist={(artistId) => this.goToArtist(artistId)} />;
    case 'discover':
      return <DiscoverPage goToArtist={(artistId) => this.goToArtist(artistId)} />;
    case 'releases':
      return <NewReleasesPage goToArtist={(artistId) => this.goToArtist(artistId)} />;
    case 'stats':
      return (
        <StatsPage
          goToAlbum={(albumId) => this.goToAlbum(albumId)}
          goToArtist={(artistId) => this.goToArtist(artistId)}
          goToTrack={(trackId) => this.goToTrack(trackId)}
          showIssue={(entity, issue) => this.showIssue(entity, issue)}
        />
      );
    default:
    return <></>;
    }
  }

  private setType(type: string): void {
    const page = this.getPageType(type);
    this.setState({scenes: []}, () => {
      this.setState({
        curScene: 0,
        scenes: [page],
        scrollPosition: -1,
      });
    });
  }

  private goBack(): void {
    this.setState({curScene: this.state.curScene - 1});
  }

  private goForward(): void {
    this.setState({curScene: this.state.curScene + 1});
  }

  private canGoForward(): boolean {
    return this.state.curScene < this.state.scenes.length - 1;
  }

  private goToTrack(trackId: string): void {
    const scenes = this.state.scenes.slice(0, this.state.curScene + 1);
    scenes.push(
      <TrackPicker
        scrollToTrackId={trackId}
        tracks={this.props.getAllTracks()}
      />
    );
    const curScene = this.state.curScene + 1;
    this.setState({scenes, curScene});
  }

  private goToAlbum(albumId: string): void {
    const scenes = this.state.scenes.slice(0, this.state.curScene + 1);
    scenes.push(
      <AlbumPage
        albumId={albumId}
        canGoForward={this.canGoForward()}
        goBack={() => this.goBack()}
        goForward={() => this.goForward()}
        goToArtist={(artistId) => this.goToArtist(artistId)}
        goToAlbumPicker={() => this.setType('album')}
      />
    );
    const curScene = this.state.curScene + 1;
    this.setState({scenes, curScene});
  }

  private goToArtist(artistId: string): void {
    const scenes = this.state.scenes.slice(0, this.state.curScene + 1);
    scenes.push(
      <ArtistPage
        artistId={artistId}
        canGoForward={this.canGoForward()}
        goBack={() => this.goBack()}
        goForward={() => this.goForward()}
        goToAlbum={(albumId) => this.goToAlbum(albumId)}
        goToArtistPicker={() => this.setType('artist')}
      />
    );
    const curScene = this.state.curScene + 1;
    this.setState({scenes, curScene});
  }

  /** The albums or artists behind one Stats issue row, as a scene so Back returns to Stats. */
  private showIssue(entity: IssueEntity, issue: string): void {
    const scenes = this.state.scenes.slice(0, this.state.curScene + 1);
    scenes.push(
      <IssueListPage
        entity={entity}
        issue={issue}
        goBack={() => this.goBack()}
        goToAlbum={(albumId) => this.goToAlbum(albumId)}
        goToArtist={(artistId) => this.goToArtist(artistId)}
      />
    );
    const curScene = this.state.curScene + 1;
    this.setState({scenes, curScene});
  }

  private goToPlaylist(playlist: Playlist): void {
    const scenes = this.state.scenes.slice(0, this.state.curScene + 1);
    scenes.push(
      <PlaylistPage
        canGoForward={this.canGoForward()}
        goBack={() => this.goBack()}
        goForward={() => this.goForward()}
        playlist={playlist}
      />
    );
    const curScene = this.state.curScene + 1;
    this.setState({scenes, curScene});
  }

  private setScroll(position: number): void {
    this.setState({scrollPosition: position});
  }

  private getPicker(): JSX.Element[] {
    return this.state.scenes.map((el, i) => {
      return (
        <div key={i} style={{display: (i === this.state.curScene) ? 'initial' : 'none'}}>
          <SceneBoundary label="This page" onBack={i > 0 ? () => this.goBack() : undefined}>
            {el}
          </SceneBoundary>
        </div>
      );
    });
  }
}

/**
 * Every one of these reads only `store.library`, so binding them to that slice keeps the props
 * identical while the library is unchanged — which is every `timeupdate` during playback.
 * Without it this component, and therefore the whole browser tree, re-rendered four times a
 * second for nothing.
 */
function mapStateToProps(store: RootState): StateProps {
  const library = store.library;
  return {
    getAlbumById: boundTo(library, store, getAlbumById),
    getAllAlbums: boundTo(library, store, getAllAlbums),
    getArtistById: boundTo(library, store, getArtistById),
    getAllArtists: boundTo(library, store, getAllArtists),
    getAllTracks: boundTo(library, store, getAllTracks),
  };
}

export default connect(mapStateToProps, {uploadFiles})(MaxWindow);
