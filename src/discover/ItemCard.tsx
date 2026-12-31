import {LibraryState} from '../redux/actionTypes';
import {COVER_ART_BASE} from '../extensions/musicbrainz/api';
import {BuyInfo, knownBuyInfo, libraryMatch, resolveBuyInfo} from './buy';
import {shell} from 'electron';
import React from 'react';
import {DiscoverItem} from './types';

interface Props {
  item: DiscoverItem;
  library: Pick<LibraryState, 'albums' | 'artists'>;
  /** Fewer lines of blurb, for small widgets. */
  compact?: boolean;
  goToArtist(artistId: string): void;
}

interface State {
  buy?: BuyInfo;
}

const BUY_LABELS: Record<BuyInfo['kind'], string> = {
  apple: 'Apple',
  bandcamp: 'Bandcamp',
  qobuz: 'Qobuz',
  search: 'Search Bandcamp',
};

/** Which shop a direct buy link is, for its label. */
function shopKind(url: string): BuyInfo['kind'] {
  return /apple\.com/.test(url) ? 'apple' : /qobuz\.com/.test(url) ? 'qobuz' : 'bandcamp';
}

/** "3d ago", "Dec 4": how recent, at a glance. */
export function ago(date: string | undefined, now: number = Date.now()): string {
  if (!date) {
    return '';
  }
  const at = new Date(date).getTime();
  if (isNaN(at)) {
    return '';
  }
  const days = Math.floor((now - at) / (24 * 60 * 60 * 1000));
  if (days < 1) {
    return 'today';
  }
  if (days < 14) {
    return `${days}d ago`;
  }
  return new Date(at).toLocaleDateString(undefined, {day: 'numeric', month: 'short'});
}

/**
 * One recommendation: cover, title and artist, the source's score or badge, a blurb, and links
 * to read it and to buy it. Shared by every list widget. The buy link starts as a Bandcamp
 * search and is upgraded once MusicBrainz has been asked (`buy.tsx`), which is paced at one
 * request a second across the app, so a full gallery fills in over a minute or two the first time.
 */
export default class ItemCard extends React.Component<Props, State> {
  private mounted = false;

  constructor(props: Props) {
    super(props);
    const album = props.item.album;
    this.state = {buy: props.item.buyUrl ? {checkedAt: 0, kind: shopKind(props.item.buyUrl), url: props.item.buyUrl}
      : album ? knownBuyInfo(album.artist, album.title) : undefined};
  }

  public componentDidMount(): void {
    this.mounted = true;
    const album = this.props.item.album;
    // a source that names the shop page has already answered what MusicBrainz would be asked
    if (album && !this.props.item.buyUrl) {
      resolveBuyInfo(album.artist, album.title).then((buy) => {
        if (this.mounted) {
          this.setState({buy});
        }
      });
    }
  }

  public componentWillUnmount(): void {
    this.mounted = false;
  }

  public render(): JSX.Element {
    const {item, compact} = this.props;
    const {buy} = this.state;
    const image = item.image || (buy && buy.mbid ? `${COVER_ART_BASE}/release-group/${buy.mbid}/front-250` : '');
    const match = item.album
      ? libraryMatch(this.props.library, item.album.artist, item.album.title, buy && buy.mbid)
      : undefined;
    return (
      <div className="discover-item">
        <div className="discover-cover">
          {image && <img src={image} alt="" onError={(evt) => (evt.target as HTMLImageElement).style.visibility = 'hidden'} />}
        </div>
        <div className="discover-text">
          <div className="discover-title" title={item.title}>
            <span className="link" onClick={() => item.url && shell.openExternal(item.url)}>{item.title}</span>
          </div>
          <div className="discover-meta">
            {item.artist && (match && match.artistId ? (
              // an artist already in the library: the name itself goes to their page
              <span className="discover-artist known" onClick={() => this.props.goToArtist(match.artistId as string)}>
                {item.artist}
              </span>
            ) : <span className="discover-artist">{item.artist}</span>)}
            {item.score && <span className="discover-chip score">{item.score}</span>}
            {item.badge && <span className="discover-chip">{item.badge}</span>}
            {match && match.owned && <span className="discover-chip owned">In library</span>}
            {item.date && <span className="discover-date">{ago(item.date)}</span>}
          </div>
          {item.blurb && <div className={`discover-blurb ${compact ? 'compact' : ''}`}>{item.blurb}</div>}
          <div className="discover-actions">
            {item.links && item.links.length
              ? item.links.map((link) => (
                <button key={link.url} onClick={() => shell.openExternal(link.url)} title={`Read ${link.label}`}>
                  {link.label}
                </button>
              ))
              : item.url && <button onClick={() => shell.openExternal(item.url as string)}>Read</button>}
            {buy && !(match && match.owned) && (
              <button className={`discover-buy ${buy.kind}`} onClick={() => shell.openExternal(buy.url)}>
                {BUY_LABELS[buy.kind]}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
