import {Artist} from './redux/actionTypes';
import ArtistEditor from './ArtistEditor';
import ArtistInfo from './ArtistInfo';
import {memoize} from './redux/memo';
import React from 'react';
import Modal from 'react-modal';
import {connect} from 'react-redux';
import {runAllForArtists} from './extensions/runAll';
import RunExtensionsButton from './RunExtensionsButton';
import SearchBar from './SearchBar';
import {getSelectedGenres} from './redux/selectors';
import shortid from 'shortid';
import {RootState} from './redux/store';
import {matchesSearch} from './utils';
import WrappedGrid from './WrappedGrid';

// see: http://reactcommunity.org/react-modal/accessibility/#app-element
Modal.setAppElement('#root');

interface ArtistPickerState {
  search: string;
  sortedArtists: Artist[];
  withErrors: boolean;
  addingArtist: boolean;
}

interface StateProps {
  artistsToShow: Artist[];
}

interface OwnProps {
  artists: Artist[];
  scrollPosition?: number;
  /** Shown at the start of the toolbar when this is a narrowed list, e.g. one Stats issue. */
  heading?: React.ReactNode;
  goToArtist(artistId: string): void;
}

type ArtistPickerProps = OwnProps & StateProps;

class ArtistPicker extends React.Component<ArtistPickerProps, ArtistPickerState> {
  private numCols: number;

  constructor(props: ArtistPickerProps) {
    super(props);
    this.state = {
      search: '',
      sortedArtists: [],
      withErrors: false,
      addingArtist: false,
    };

    this.numCols = 0;
  }

  public componentDidMount(): void {
    this.setState({sortedArtists: this.sortArtists(this.props.artistsToShow)});
  }

  public componentDidUpdate(): void {
    const sortedArtists = this.sortArtists(this.props.artistsToShow);
    if (sortedArtists.length !== this.state.sortedArtists.length ||
      sortedArtists.some((artist, index) => {
        return this.state.sortedArtists[index] !== artist;
    })) {
      this.setState({sortedArtists});
    }
  }

  public render(): JSX.Element {
    const items = this.state.sortedArtists;
    return (
      <div className="main">
        <Modal isOpen={this.state.addingArtist} onRequestClose={() => this.closeAddArtist()}>
          <ArtistEditor
            exit={() => this.closeAddArtist()}
            artist={{
              id: shortid.generate(),
              name: '',
              albumIds: [],
              errors: [],
              genreIds: [],
              trackIds: [],
            }}
          />
        </Modal>
        {this.props.heading}
        <button onClick={() => this.withErrors()}>Show Wiki Status</button>
        <SearchBar onSearch={(search) => this.onSearch(search)} />
        <RunExtensionsButton
          ids={items.map((artist) => artist.id)}
          noun="artist"
          run={runAllForArtists}
        />
        <button onClick={() => this.addArtist()}>+</button>
        <WrappedGrid
          cellRenderer={(index, key, style) => this.cellRenderer(index, key, style)}
          numItems={items.length}
          scrollTop={this.props.scrollPosition}
        />
      </div>
    );
  }

  private addArtist(): void {
    this.setState({addingArtist: true});
  }

  private closeAddArtist(): void {
    this.setState({addingArtist: false});
  }

  private sortArtists(artists: Artist[]): Artist[] {
    return artists.filter((artist) => matchesSearch(artist.name, this.state.search))
      .sort((artist1, artist2) => {
      return artist1.name.localeCompare(artist2.name);
    });
  }

  private goToArtist(artistId: string): void {
    this.props.goToArtist(artistId);
  }

  private cellRenderer(index: number, key: string, style: React.CSSProperties): JSX.Element {
    const artists = this.state.sortedArtists;
    return (
      <ArtistInfo
        artist={artists[index]}
        goToArtist={(artist) => this.goToArtist(artist)}
        key={key}
        style={style}
        showStatus={this.state.withErrors}
      />
    );
  }

  private withErrors(): void {
    this.setState({withErrors: !this.state.withErrors});
  }

  private onSearch(search: string): void {
    this.setState({search});
  }
}

/** As in AlbumPicker: the filter both cost work and defeated the compare that would skip it. */
function filterByGenres(artists: Artist[], genres: string[]): Artist[] {
  if (!genres.length) {
    return artists;
  }
  return artists.filter((artist) => artist.genreIds.some((id) => genres.includes(id)));
}

/** Each mounted grid gets its own filter cache; a shared slot thrashed between them (see TrackPicker). */
function makeMapStateToProps(): (store: RootState, ownProps: OwnProps) => StateProps {
  const artistsForGenres = memoize(filterByGenres);
  return (store: RootState, ownProps: OwnProps): StateProps => ({
    artistsToShow: artistsForGenres(ownProps.artists, getSelectedGenres(store)),
  });
}

export default connect(makeMapStateToProps)(ArtistPicker);
