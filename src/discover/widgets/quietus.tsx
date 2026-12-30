import {FeedEntry, fetchFeed, firstImage, plainText} from '../feed';
import {DiscoverItem, WidgetDefinition, WidgetSettings} from '../types';

const FEED = 'https://thequietus.com/feed';

/**
 * An album review is filed under "Reviews" at `/quietus-reviews/<slug>/`. The feed's other
 * entries under that path are columns and live reviews, one level deeper
 * (`/quietus-reviews/folk-music-reviews/…`, `/quietus-reviews/live-reviews/…`) and filed under
 * their own category; interviews, news, features and the year-end charts live elsewhere.
 */
export function isAlbumReview(entry: Pick<FeedEntry, 'categories' | 'link'>): boolean {
  return entry.categories.indexOf('Reviews') >= 0 && /\/quietus-reviews\/[^/]+\/?$/.test(entry.link);
}

/** The description's paragraphs as plain text: cover-and-artist, album, standfirst, … */
function paragraphs(html: string): string[] {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  return Array.from(doc.querySelectorAll('p')).map((p) => (p.textContent || '').replace(/\s+/g, ' ').trim());
}

/**
 * Artist and album. The title is "Artist – Album", and the description repeats them as its first
 * two paragraphs, which is the safer split (a title with a second dash would be ambiguous), so
 * the paragraphs win when they agree with the title.
 */
export function parseQuietusReview(entry: Pick<FeedEntry, 'title' | 'descriptionHtml'>):
  {album?: {artist: string; title: string}; blurb?: string} {
  const parts = paragraphs(entry.descriptionHtml);
  const [artist, title, blurb] = parts;
  if (artist && title && entry.title === `${artist} – ${title}`) {
    return {album: {artist, title}, blurb};
  }
  const match = entry.title.match(/^(.+?)\s+[–—-]\s+(.+)$/);
  return {
    album: match ? {artist: match[1].trim(), title: match[2].trim()} : undefined,
    blurb: parts.find((part) => part.length > 40 && !/^The post /.test(part)),
  };
}

export function quietusItems(entries: FeedEntry[], count: number): DiscoverItem[] {
  return entries.filter(isAlbumReview).slice(0, count).map((entry) => {
    const {album, blurb} = parseQuietusReview(entry);
    return {
      album,
      artist: album ? album.artist : undefined,
      blurb: blurb || plainText(entry.description).slice(0, 300),
      date: entry.date,
      id: entry.link,
      image: entry.image || firstImage(entry.descriptionHtml),
      title: album ? album.title : entry.title,
      url: entry.link,
    };
  });
}

export const quietus: WidgetDefinition = {
  defaultSize: 'tall',
  description: 'The Quietus\'s album reviews, without the interviews, news and columns.',
  maxAgeMs: 6 * 60 * 60 * 1000,
  settings: [{default: 6, key: 'count', label: 'How many', max: 20, min: 1, type: 'number'}],
  source: {label: 'The Quietus', url: 'https://thequietus.com/quietus-reviews/'},
  title: 'The Quietus',
  reviews: true,
  type: 'quietus-reviews',
  async fetch(settings: WidgetSettings): Promise<DiscoverItem[]> {
    return quietusItems(await fetchFeed(FEED), Number(settings.count));
  },
};
