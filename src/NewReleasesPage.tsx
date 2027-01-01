import {LibraryState} from './redux/actionTypes';
import {setUnseenCount, subscribeRefreshed} from './releases/alerts';
import {COVER_ART_BASE, musicBrainzUrl} from './extensions/musicbrainz/api';
import {backgroundRefreshDue} from './releases/background';
import './ConcertsPage.css';
import {buyLink, BuyLink} from './releases/links';
import {libraryMemo} from './redux/memo';
import './NewReleasesPage.css';
import React from 'react';
import {connect} from 'react-redux';
import {
  isSingle,
  isUpcoming,
  loadCache,
  markSeen,
  Owned,
  ownedIndex,
  refreshReleases,
  visibleReleases,
  WINDOW_DAYS,
} from './releases/store';
import {RootState} from './redux/store';
import {emptyCache, Release, ReleaseCache} from './releases/types';
import {localDate, sameNameKey} from './utils';

type Filter = 'all' | 'favorites' | 'new';
type Sort = 'date' | 'plays';

interface StateProps {
  library: LibraryState;
  owned: Owned;
  /** Total plays per artist id, to rank by what the listener actually plays. */
  playsByArtist: Record<string, number>;
  /** Artists with a favourited track, as the concerts page counts them. */
  favoriteArtistIds: Record<string, boolean>;
}

interface OwnProps {
  goToArtist(artistId: string): void;
}

type NewReleasesPageProps = StateProps & OwnProps;

interface NewReleasesPageState {
  cache: ReleaseCache;
  loading: boolean;
  progress?: string;
  filter: Filter;
  sort: Sort;
  /** Releases that were new when the page was opened; outlives `markSeen`, as on concerts. */
  highlighted: string[];
  /** Whether singles are shown. Off by default: they outnumber everything else. */
  singles: boolean;
}

const BUY_LABELS: Record<BuyLink['kind'], string> = {
  apple: 'Apple',
  artist: 'Artist on Bandcamp',
  bandcamp: 'Bandcamp',
  qobuz: 'Qobuz',
  search: 'Search Bandcamp',
};

const BUY_TITLES: Record<BuyLink['kind'], string> = {
  apple: 'Buy this record on the iTunes Store (no Bandcamp page linked)',
  artist: 'No shop is linked for this record yet; this is the artist’s Bandcamp',
  bandcamp: 'This record on Bandcamp',
  qobuz: 'Buy this record on Qobuz (no Bandcamp or Apple page linked)',
  search: 'MusicBrainz knows no shop for this record or artist; this searches Bandcamp for it',
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

class NewReleasesPage extends React.Component<NewReleasesPageProps, NewReleasesPageState> {
  private mounted = false;
  private stopWatchingRefreshes?: () => void;

  constructor(props: NewReleasesPageProps) {
    super(props);
    this.state = {cache: emptyCache(), filter: 'all', highlighted: [], loading: false, singles: false, sort: 'date'};
  }

  public componentDidMount(): void {
    this.mounted = true;
    const cache = loadCache();
    // opening the page counts as having looked: drop the count but keep the markers on screen
    // open on what is new when there is any; otherwise the usual default. Only here, on opening:
    // a refresh that lands while the page is open adds markers but never switches the filter.
    this.setState({cache, filter: cache.unseen.length ? 'new' : this.state.filter, highlighted: cache.unseen});
    markSeen();
    setUnseenCount(0);
    // only when the background itself would, so a failure is not retried on every visit
    if (backgroundRefreshDue(cache)) {
      this.refresh(false);
    }
    this.stopWatchingRefreshes = subscribeRefreshed((next) => {
      this.setState({cache: next, highlighted: this.merged(next.unseen)});
    });
  }

  public componentWillUnmount(): void {
    this.mounted = false;
    if (this.stopWatchingRefreshes) {
      this.stopWatchingRefreshes();
    }
  }

  public render(): JSX.Element {
    return (
      <div className="main concerts-page">
        {this.renderHeader()}
        <div className="concerts-list">{this.renderBody()}</div>
        <div className="concerts-footer">
          Release data from <span className="link" onClick={() => this.openUrl('https://musicbrainz.org/')}>
            MusicBrainz</span>
          {this.state.cache.lastAttemptAt ? ` · checked ${this.ago(this.state.cache.lastAttemptAt)}` : ''}
        </div>
      </div>
    );
  }

  private renderHeader(): JSX.Element {
    const {highlighted, loading} = this.state;
    return (
      <div className="concerts-header">
        <span className="concerts-title">New Releases</span>
        <span className="concerts-where">
          {`${this.state.singles ? 'albums, EPs and singles' : 'albums and EPs'} by your artists · ` +
            `last ${WINDOW_DAYS} days and announced`}
        </span>
        {this.renderGroup('Show', (
          <>
            {this.renderChip('filter', 'all', 'All')}
            {this.renderChip('filter', 'favorites', 'Favorites')}
            {highlighted.length > 0 && this.renderChip('filter', 'new', `New · ${highlighted.length}`, 'fresh')}
          </>
        ))}
        {this.renderGroup('Include', (
          <button
            className={`concerts-chip ${this.state.singles ? 'on' : ''}`}
            onClick={() => this.setState({singles: !this.state.singles})}
            title="Singles are left out unless this is on (New shows new ones either way)"
          >
            {`Singles · ${this.singleCount()}`}
          </button>
        ))}
        {this.renderGroup('Sort', (
          <>
            {this.renderChip('sort', 'date', 'By date')}
            {this.renderChip('sort', 'plays', 'By plays')}
          </>
        ))}
        <span className="concerts-actions">
          <button onClick={() => this.refresh(true)} disabled={loading}>
            {loading ? (this.state.progress || 'Checking…') : 'Refresh'}
          </button>
        </span>
      </div>
    );
  }

  private renderGroup(label: string, options: JSX.Element): JSX.Element {
    return (
      <span className="concerts-group">
        <span className="concerts-group-label">{label}</span>
        <span className="concerts-segmented" role="group" aria-label={label}>{options}</span>
      </span>
    );
  }

  private renderChip(key: 'filter' | 'sort', value: string, label: string, extraClass: string = ''): JSX.Element {
    const on = key === 'filter' ? this.state.filter === value : this.state.sort === value;
    return (
      <button
        className={`concerts-chip ${extraClass} ${on ? 'on' : ''}`}
        onClick={() => this.choose(key, value)}
        title={value === 'new' ? 'Only the records that appeared since you last looked' : undefined}
      >
        {label}
      </button>
    );
  }

  private choose(key: 'filter' | 'sort', value: string): void {
    if (key === 'filter') {
      this.setState({filter: value as Filter});
    } else {
      this.setState({sort: value as Sort});
    }
  }

  private renderBody(): JSX.Element | JSX.Element[] {
    const releases = this.visible();
    if (!releases.length) {
      const {cache, filter, loading} = this.state;
      return (
        <div className="concerts-empty">
          {loading
            ? 'Checking MusicBrainz for new records…'
            : !cache.lastAttemptAt
              ? 'Nothing checked yet — hit Refresh.'
              : filter === 'new'
                ? 'Nothing new since you last looked.'
                : filter === 'favorites'
                  ? `No new albums or EPs by your favorite artists in the last ${WINDOW_DAYS} days.`
                : `No new albums or EPs by artists in your library in the last ${WINDOW_DAYS} days.`}
          {cache.error && <div className="concerts-error">{cache.error}</div>}
        </div>
      );
    }
    const out: JSX.Element[] = [];
    if (this.state.cache.error) {
      out.push(<div className="concerts-error" key="error">{this.state.cache.error}</div>);
    }
    if (this.state.sort === 'plays') {
      return out.concat(releases.slice()
        .sort((a, b) => this.plays(b) - this.plays(a) || b.date.localeCompare(a.date))
        .map((release) => this.renderRelease(release)));
    }
    // announcements first, soonest first; then what is out, newest first
    const upcoming = releases.filter((release) => isUpcoming(release.date)).reverse();
    const released = releases.filter((release) => !isUpcoming(release.date));
    if (upcoming.length) {
      out.push(<div className="concerts-month" key="h-upcoming">Coming soon</div>);
      upcoming.forEach((release) => out.push(this.renderRelease(release)));
    }
    if (released.length) {
      out.push(<div className="concerts-month" key="h-out">Out now</div>);
      released.forEach((release) => out.push(this.renderRelease(release)));
    }
    return out;
  }

  private renderRelease(release: Release): JSX.Element {
    const plays = this.plays(release);
    const artists = release.artistIds.filter((id) => this.props.library.artists[id]);
    return (
      <div className={`concert-row ${this.isLoved(release) ? 'loved' : ''}`} key={release.id}>
        <img
          className="release-cover"
          src={`${COVER_ART_BASE}/release-group/${release.id}/front-250`}
          alt=""
          onError={(evt) => (evt.target as HTMLImageElement).style.visibility = 'hidden'}
        />
        <span className="concert-date">{this.renderDate(release.date)}</span>
        <span className="concert-main">
          <div className="concert-artists">
            {this.state.highlighted.indexOf(release.id) >= 0 && <span className="concert-new">New</span>}
            {release.title}
            {release.type !== 'Album' && <span className="release-type">{release.type}</span>}
          </div>
          <div className="concert-venue release-credit" title={release.credit}>
            {artists.map((id, i) => (
              <React.Fragment key={id}>
                {i > 0 && ', '}
                <span className="link" onClick={() => this.props.goToArtist(id)}>
                  {this.props.library.artists[id].name}
                </span>
              </React.Fragment>
            ))}
            {/* the full credit when it says more than the one name: "… & SZA", "TVAM x …" */}
            {release.credit && artists.length === 1 &&
              sameNameKey(release.credit) !== sameNameKey(this.props.library.artists[artists[0]].name) &&
              ` · ${release.credit}`}
          </div>
        </span>
        <span className="concert-plays">{plays ? `${plays.toLocaleString()} plays` : 'unplayed'}</span>
        {this.renderBuy(release)}
        <button onClick={() => this.openUrl(musicBrainzUrl('release-group', release.id))}>MusicBrainz</button>
      </div>
    );
  }

  private renderBuy(release: Release): JSX.Element {
    const link = buyLink(release, this.state.cache.artistBandcamp, this.props.library);
    return (
      <button
        className={`release-buy ${link.kind}`}
        title={BUY_TITLES[link.kind]}
        onClick={() => this.openUrl(link.url)}
      >
        {BUY_LABELS[link.kind]}
      </button>
    );
  }

  /** "Nov 19", or the month or year alone when that is all MusicBrainz knows. */
  private renderDate(date: string): JSX.Element {
    if (date.length === 4) {
      return <div className="day">{date}</div>;
    }
    const parsed = localDate(date);
    return (
      <>
        <div className="dow">{date.length === 7 ? parsed.getFullYear() : MONTHS[parsed.getMonth()]}</div>
        <div className="day">{date.length === 7 ? MONTHS[parsed.getMonth()] : parsed.getDate()}</div>
      </>
    );
  }

  private plays(release: Release): number {
    return release.artistIds.reduce((total, id) => total + (this.props.playsByArtist[id] || 0), 0);
  }

  private singleCount(): number {
    return visibleReleases(this.state.cache, this.props.owned).filter(isSingle).length;
  }

  private visible(): Release[] {
    // New shows new singles even with singles hidden, so it agrees with the sidebar's count
    const releases = visibleReleases(this.state.cache, this.props.owned)
      .filter((release) => this.state.singles || this.state.filter === 'new' || !isSingle(release));
    if (this.state.filter === 'favorites') {
      return releases.filter((release) => this.isLoved(release));
    }
    return this.state.filter === 'new'
      ? releases.filter((release) => this.state.highlighted.indexOf(release.id) >= 0)
      : releases;
  }

  private isLoved(release: Release): boolean {
    return release.artistIds.some((id) => this.props.favoriteArtistIds[id]);
  }

  private merged(ids: string[]): string[] {
    return this.state.highlighted.concat(ids.filter((id) => this.state.highlighted.indexOf(id) < 0));
  }

  private async refresh(force: boolean): Promise<void> {
    this.setState({loading: true, progress: undefined});
    const cache = await refreshReleases(this.props.library, {
      force,
      onProgress: (done, total, phase) => {
        if (this.mounted) {
          const label = {artists: 'Artist links', links: 'Links', search: 'Checking'}[phase];
          this.setState({progress: `${label} ${done}/${total}…`});
        }
      },
    });
    if (this.mounted) {
      this.setState({cache, highlighted: this.merged(cache.unseen), loading: false, progress: undefined});
      markSeen();
      setUnseenCount(0);
    } else {
      setUnseenCount(cache.unseen.length);
    }
  }

  private ago(when: number): string {
    const hours = Math.round((Date.now() - when) / (60 * 60 * 1000));
    if (hours < 1) {
      return 'just now';
    }
    return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
  }

  private openUrl(url: string): void {
    const {shell} = require('electron');
    shell.openExternal(url);
  }
}

/** Plays and favourites per artist, in one walk over every track. */
function rollupOf(state: RootState): Pick<StateProps, 'favoriteArtistIds' | 'playsByArtist'> {
  const playsByArtist: Record<string, number> = {};
  const favoriteArtistIds: Record<string, boolean> = {};
  Object.values(state.library.tracks).forEach((track) => {
    track.artistIds.forEach((id) => {
      playsByArtist[id] = (playsByArtist[id] || 0) + track.playCount;
      if (track.favorites && track.favorites.length) {
        favoriteArtistIds[id] = true;
      }
    });
  });
  return {favoriteArtistIds, playsByArtist};
}

export default connect(() => {
  // per instance, and keyed on the library only: this walks every track (see redux/memo.tsx)
  const owned = libraryMemo((state: RootState) => ownedIndex(state.library));
  const rollup = libraryMemo(rollupOf);
  return (state: RootState): StateProps => ({
    ...rollup(state),
    library: state.library,
    owned: owned(state),
  });
})(NewReleasesPage);
