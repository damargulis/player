import {LibraryState} from '../../redux/actionTypes';
import {loadCache, shareAGenre, upcomingConcerts} from '../../concerts/store';
import store from '../../redux/store';
import {Concert} from '../../concerts/types';
import {DiscoverItem, WidgetDefinition, WidgetSettings} from '../types';
import {localDate, nameKey} from '../../utils';

/**
 * Artists you don't have, playing upcoming local shows alongside artists you do: openers,
 * co-headliners, festival lineups. Read entirely from the concert cache (`concerts.json`), which
 * the daily JamBase sweep writes, so it costs no calls. `Concert.otherPerformers` only exists in
 * caches written since it was added; until the next sweep there is nothing to show.
 */

type BillLibrary = Pick<LibraryState, 'artists' | 'tracks' | 'genres'>;

export interface OnTheBillOptions {
  count: number;
  /** Genre names the listener plays; when given, a performer must share one. */
  genres?: string[];
}

/** Total plays of an artist's tracks, for the library artists on the bill only. */
function artistPlays(library: BillLibrary, artistId: string, memo: Record<string, number>): number {
  if (memo[artistId] === undefined) {
    const artist = library.artists[artistId];
    memo[artistId] = (artist ? artist.trackIds : []).reduce((sum, trackId) => {
      const track = library.tracks[trackId];
      return sum + (track && track.playCount ? track.playCount : 0);
    }, 0);
  }
  return memo[artistId];
}

/** The genres of everything the listener has played at least once. */
export function listenedGenres(library: BillLibrary): string[] {
  const ids: Record<string, boolean> = {};
  Object.values(library.tracks).forEach((track) => {
    if (track.playCount > 0) {
      (track.genreIds || []).forEach((id) => ids[id] = true);
    }
  });
  return Object.keys(ids).map((id) => library.genres[id] && library.genres[id].name).filter(Boolean) as string[];
}

/** "hip-hop-rap" → "Hip Hop Rap": JamBase genres are slugs. */
export function genreLabel(slug: string): string {
  return slug.split(/[-_\s]+/).filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

/** Whether any show in the cache was written by a sweep that keeps the rest of the bill. */
export function hasBillData(concerts: Concert[]): boolean {
  return concerts.some((concert) => concert.otherPerformers !== undefined);
}

/**
 * Each unfamiliar performer once, with their next show, most interesting first: by how much the
 * listener plays the library artists sharing that bill, then soonest. `concerts` must already be
 * upcoming-only and soonest first (`upcomingConcerts`), which is what makes the first show seen
 * for a performer their next one.
 */
export function onTheBillItems(concerts: Concert[], library: BillLibrary,
                               options: OnTheBillOptions): DiscoverItem[] {
  const plays: Record<string, number> = {};
  const picked: Record<string, {concert: Concert; genres: string[]; name: string; score: number}> = {};
  const order: string[] = [];
  concerts.forEach((concert) => {
    (concert.otherPerformers || []).forEach((performer) => {
      const key = nameKey(performer.name);
      if (!key || picked[key]) {
        return;
      }
      if (options.genres && !shareAGenre(performer.genres || [], options.genres)) {
        return;
      }
      const score = concert.artistIds.reduce((sum, id) => sum + artistPlays(library, id, plays), 0);
      picked[key] = {concert, genres: performer.genres || [], name: performer.name, score};
      order.push(key);
    });
  });
  // the sort is stable on soonest-first order, so equal scores stay soonest first
  return order.map((key, index) => ({index, key, pick: picked[key]}))
    .sort((a, b) => b.pick.score - a.pick.score || a.index - b.index)
    .slice(0, Math.max(0, options.count))
    .map(({key, pick}) => {
      const {concert} = pick;
      const withNames = concert.artistIds.map((id) => library.artists[id] && library.artists[id].name)
        .filter(Boolean).join(', ');
      const day = localDate(concert.date).toLocaleDateString(undefined, {day: 'numeric', month: 'short'});
      const artist = [withNames ? `with ${withNames}` : '', day, concert.venue].filter(Boolean).join(' · ');
      return {
        artist,
        badge: pick.genres.length ? genreLabel(pick.genres[0]) : undefined,
        blurb: concert.name || undefined,
        id: key,
        title: pick.name,
        url: concert.url,
      };
    });
}

export const onTheBill: WidgetDefinition = {
  emptyMessage: 'Nothing yet. This fills in after the next daily concert refresh, which now keeps the ' +
    'other acts on each bill; and only shows with one of your artists count.',
  defaultSize: 'tall',
  description: 'Artists you don\'t have, on upcoming local bills with artists you do: openers, ' +
    'co-headliners, festival lineups. Fills after the daily concert refresh.',
  maxAgeMs: 60 * 60 * 1000,
  settings: [
    {default: 10, key: 'count', label: 'How many', max: 50, min: 1, type: 'number'},
    {
      default: 'all',
      key: 'genres',
      label: 'Genres',
      options: [{label: 'Any genre', value: 'all'}, {label: 'Only genres I listen to', value: 'mine'}],
      type: 'select',
    },
  ],
  source: {label: 'JamBase', url: 'https://www.jambase.com'},
  title: 'On the bill',
  type: 'on-the-bill',
  async fetch(settings: WidgetSettings): Promise<DiscoverItem[]> {
    const concerts = upcomingConcerts(loadCache());
    if (!hasBillData(concerts)) {
      // a cache from before `otherPerformers`: the next daily sweep fills it, nothing to fetch now
      return [];
    }
    const library = store.getState().library;
    return onTheBillItems(concerts, library, {
      count: Number(settings.count),
      genres: settings.genres === 'mine' ? listenedGenres(library) : undefined,
    });
  },
};
