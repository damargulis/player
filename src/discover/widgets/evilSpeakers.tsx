import {FeedEntry, fetchFeed, firstImage, plainText} from '../feed';
import {DiscoverItem, WidgetDefinition, WidgetSettings} from '../types';

/**
 * Steven Hyden's Evil Speakers newsletter. Paid, so its public feed carries each post's free
 * preview only — which is still enough: an "Album Reviews:" post opens with its first album as a
 * heading ("King Gizzard & The Lizard Wizard — Entropy") and an intro naming every artist it
 * covers, and a "Catalog Club:" title names the record outright. A paid subscriber's private
 * Substack feed would carry all four reviews; that is not what this reads.
 */

const FEED = 'https://stevenhyden.substack.com/feed';

/** "Artist — Album" from a review's heading; any dash with spaces, Substack puts a no-break space after it. */
export function splitHeading(heading: string): {artist: string; title: string} | undefined {
  const match = plainText(heading).match(/^(.+?)\s+[—–]\s*(.+)$/);
  return match ? {artist: match[1].trim(), title: match[2].trim()} : undefined;
}

/** "In this column I review new releases by A, B, C, and D." → [A, B, C, D]. */
export function reviewedArtists(intro: string): string[] {
  const match = plainText(intro).match(/review(?:s|ed)? new (?:releases|albums|records) (?:by|from) (.+?)\.(?:\s|$)/i);
  if (!match) {
    return [];
  }
  return match[1].split(/,\s*(?:and\s+)?|\s+and\s+/).map((name) => name.trim()).filter(Boolean);
}

/** "Catalog Club: Vince Guaraldi Trio’s “A Charlie Brown Christmas” (1965)". */
export function splitCatalogClub(title: string): {artist: string; title: string; year?: string} | undefined {
  const match = title.match(/^Catalog Club:\s*(.+?)(?:[’']s|[’'])\s+[“"](.+)[”"]\s*(?:\((\d{4})\))?\s*$/);
  return match ? {artist: match[1].trim(), title: match[2].trim(), year: match[3]} : undefined;
}

export function reviewItem(entry: FeedEntry): DiscoverItem | undefined {
  const heading = (entry.content.match(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/) || [])[1];
  const album = heading ? splitHeading(heading) : undefined;
  if (!album) {
    return undefined;
  }
  const intro = (entry.content.match(/<p>([\s\S]*?)<\/p>/) || [])[1] || '';
  const others = reviewedArtists(intro).filter((name) => name.toLowerCase() !== album.artist.toLowerCase());
  return {
    album,
    artist: album.artist,
    blurb: [entry.description, others.length ? `Also reviewed: ${others.join(', ')}.` : '']
      .filter(Boolean).join(' '),
    date: entry.date,
    id: entry.link,
    image: entry.image || firstImage(entry.content),
    title: album.title,
    url: entry.link,
  };
}

export function catalogItem(entry: FeedEntry): DiscoverItem | undefined {
  const album = splitCatalogClub(entry.title);
  if (!album) {
    return undefined;
  }
  return {
    album: {artist: album.artist, title: album.title},
    artist: album.artist,
    badge: album.year ? `Catalog Club · ${album.year}` : 'Catalog Club',
    blurb: entry.description,
    date: entry.date,
    id: entry.link,
    image: entry.image || firstImage(entry.content),
    title: album.title,
    url: entry.link,
  };
}

export function evilSpeakersItems(entries: FeedEntry[], mode: string, count: number): DiscoverItem[] {
  return entries.map((entry) => {
    if (/^Album Reviews:/i.test(entry.title) && mode !== 'catalog') {
      return reviewItem(entry);
    }
    if (/^Catalog Club:/i.test(entry.title) && mode !== 'reviews') {
      return catalogItem(entry);
    }
    return undefined;
  }).filter((item): item is DiscoverItem => !!item).slice(0, count);
}

export const evilSpeakers: WidgetDefinition = {
  defaultSize: 'tall',
  description: 'Steven Hyden\'s Evil Speakers: the albums he reviews, and his Catalog Club deep dives on ' +
    'older records.',
  maxAgeMs: 12 * 60 * 60 * 1000,
  reviews: true,
  settings: [
    {
      default: 'reviews',
      key: 'mode',
      label: 'Show',
      options: [
        {label: 'New album reviews', value: 'reviews'},
        {label: 'Catalog Club', value: 'catalog'},
        {label: 'Both', value: 'both'},
      ],
      type: 'select',
    },
    {default: 6, key: 'count', label: 'How many', max: 20, min: 1, type: 'number'},
  ],
  source: {label: 'Evil Speakers', url: 'https://stevenhyden.substack.com/'},
  title: 'Evil Speakers',
  type: 'evil-speakers',
  async fetch(settings: WidgetSettings): Promise<DiscoverItem[]> {
    return evilSpeakersItems(await fetchFeed(FEED), String(settings.mode), Number(settings.count));
  },
};
