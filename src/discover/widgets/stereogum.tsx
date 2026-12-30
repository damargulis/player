import {fetchFeed, pageSummary, plainText} from '../feed';
import {DiscoverItem, WidgetDefinition, WidgetSettings} from '../types';

const FEED = 'https://www.stereogum.com/category/album-of-the-week/feed/';

/**
 * "Album Of The Week: Roc Marciano <em>Mount Marci II</em>" — the album is the emphasised part of
 * the description and the artist is what comes before it. The title has the same words with the
 * emphasis gone, which is why it cannot be split on its own.
 */
export function splitAlbumOfTheWeek(descriptionHtml: string): {artist: string; title: string} | undefined {
  const decoded = plainTextKeepingEm(descriptionHtml);
  const match = decoded.match(/Album Of The Week:\s*(.+?)\s*<em>(.+?)<\/em>/i);
  return match ? {artist: plainText(match[1]), title: plainText(match[2])} : undefined;
}

/** The description is HTML escaped inside the feed: decode it once, leaving its tags in place. */
function plainTextKeepingEm(html: string): string {
  const textarea = document.createElement('textarea');
  textarea.innerHTML = html;
  return textarea.value;
}

export const stereogum: WidgetDefinition = {
  defaultSize: 'tall',
  description: 'Stereogum\'s Album of the Week: this week\'s pick and the ones before it.',
  maxAgeMs: 12 * 60 * 60 * 1000,
  settings: [{default: 4, key: 'count', label: 'How many', max: 20, min: 1, type: 'number'}],
  source: {label: 'Stereogum', url: 'https://www.stereogum.com/category/album-of-the-week/'},
  title: 'Album of the Week',
  reviews: true,
  type: 'stereogum-aotw',
  async fetch(settings: WidgetSettings): Promise<DiscoverItem[]> {
    const entries = (await fetchFeed(FEED)).slice(0, Number(settings.count));
    return Promise.all(entries.map(async (entry) => {
      const album = splitAlbumOfTheWeek(entry.descriptionHtml);
      // the feed's description is boilerplate; the article's own summary is the blurb
      const page = await pageSummary(entry.link).catch(() => ({description: undefined, image: undefined}));
      return {
        album,
        artist: album ? album.artist : undefined,
        blurb: page.description,
        date: entry.date,
        id: entry.link,
        image: entry.image || page.image,
        title: album ? album.title : entry.title.replace(/^Album Of The Week:\s*/i, ''),
        url: entry.link,
      };
    }));
  },
};
