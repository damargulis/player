import {FeedEntry, fetchFeed, fetchText, firstImage} from '../feed';
import {DiscoverItem, WidgetDefinition, WidgetSettings} from '../types';

const FEED = 'https://daily.bandcamp.com/feed';
export const ALBUM_OF_THE_DAY = 'Album of the Day';

/**
 * An Album of the Day post is titled `Artist, “Album”`. The comma before the opening quote is
 * the split: artists have commas of their own far less often than they have quotes.
 */
export function splitAlbumOfTheDay(title: string): {artist: string; title: string} | undefined {
  const match = title.match(/^(.+?),\s*[“"](.+)[”"]\s*$/);
  return match ? {artist: match[1].trim(), title: match[2].trim()} : undefined;
}

/** The feed's description is the post's standfirst followed by a "Read full story on…" line. */
export function standfirst(description: string): string {
  return description.replace(/\s*Read full story on the Bandcamp Daily\.?\s*$/i, '').trim();
}

/**
 * The album's own Bandcamp page, from an Album of the Day article. The feed does not carry it;
 * the article's embedded player does (`data-player-infos`, its first entry being the featured
 * record), which is more reliable than the links in the text, as those also name albums the
 * review only compares it to. The player's `band_name` is often the label, so the artist and
 * title still come from the post's title.
 *
 * Not used by `fetch` yet: `DiscoverItem` has no field for a direct buy link, and fetching every
 * article only to throw the answer away would be waste.
 */
export function featuredAlbumUrl(articleHtml: string): string | undefined {
  const doc = new DOMParser().parseFromString(articleHtml, 'text/html');
  const element = doc.querySelector('[data-player-infos]');
  if (!element) {
    return undefined;
  }
  try {
    const players = JSON.parse(element.getAttribute('data-player-infos') || '[]');
    const url = players.length ? players[0].tralbum_url : undefined;
    return typeof url === 'string' && /^https:\/\/[^/]+\/(album|track)\//.test(url) ? url : undefined;
  } catch (err) {
    return undefined;
  }
}

/** Items for the posts in a feed, Album of the Day only unless `mode` is `all`. */
export function bandcampItems(entries: FeedEntry[], mode: string, count: number): DiscoverItem[] {
  return entries
    .filter((entry) => mode === 'all' || entry.categories.indexOf(ALBUM_OF_THE_DAY) >= 0)
    .slice(0, count)
    .map((entry) => {
      const isAlbum = entry.categories.indexOf(ALBUM_OF_THE_DAY) >= 0;
      const album = isAlbum ? splitAlbumOfTheDay(entry.title) : undefined;
      return {
        album,
        artist: album ? album.artist : undefined,
        badge: mode === 'all' ? entry.categories[0] : undefined,
        blurb: standfirst(entry.description) || undefined,
        date: entry.date,
        id: entry.link,
        image: entry.image || firstImage(entry.descriptionHtml),
        title: album ? album.title : entry.title,
        url: entry.link,
      };
    });
}

export const bandcampDaily: WidgetDefinition = {
  defaultSize: 'tall',
  description: 'Bandcamp Daily\'s Album of the Day, or everything the Daily publishes.',
  maxAgeMs: 12 * 60 * 60 * 1000,
  settings: [
    {
      default: 'aotd',
      key: 'mode',
      label: 'Show',
      options: [{label: 'Album of the Day', value: 'aotd'}, {label: 'All features', value: 'all'}],
      type: 'select',
    },
    {default: 6, key: 'count', label: 'How many', max: 30, min: 1, type: 'number'},
  ],
  source: {label: 'Bandcamp Daily', url: 'https://daily.bandcamp.com/album-of-the-day'},
  title: 'Bandcamp Daily',
  reviews: true,
  type: 'bandcamp-daily',
  async fetch(settings: WidgetSettings): Promise<DiscoverItem[]> {
    const items = bandcampItems(await fetchFeed(FEED), String(settings.mode), Number(settings.count));
    // each Album of the Day article embeds the record itself: its page is the buy link, exactly,
    // where a MusicBrainz lookup by name could miss or pick another release
    return Promise.all(items.map(async (item) => {
      if (!item.album || !item.url) {
        return item;
      }
      const buyUrl = await fetchText(item.url).then(featuredAlbumUrl, () => undefined);
      return buyUrl ? {...item, buyUrl} : item;
    }));
  },
};
