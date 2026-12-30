import {parseFeed} from '../feed';
import https from 'https';
import {DiscoverItem, WidgetDefinition, WidgetSettings} from '../types';

const FEED = 'https://www.youtube.com/feeds/videos.xml?channel_id=UCt7fwAhXDy3oNFTAzF2o8Pw';

/**
 * Anthony Fantano's reviews are titled "Artist - Album ALBUM REVIEW" (or EP / MIXTAPE REVIEW).
 * Track reviews, lists, shorts and the rest have other titles and are not albums.
 */
export function parseReviewTitle(title: string): {artist: string; title: string; kind: string} | undefined {
  const match = title.match(/^(.+?)\s+[-–—]\s+(.+?)\s+(ALBUM|EP|MIXTAPE)\s+REVIEW\b/);
  return match ? {artist: match[1].trim(), kind: match[3], title: match[2].trim()} : undefined;
}

/**
 * The score is a line of its own near the end of the description: "7/10", or a joke one for a
 * guest review ("GIGGENS LOVE IT/10"), kept as he gives it.
 */
export function reviewScore(description: string): string | undefined {
  const lines = description.split('\n').map((line) => line.trim()).filter((line) => /^\S.*\/10$/.test(line));
  return lines.length ? lines[lines.length - 1] : undefined;
}

/** His one-line take, the first paragraph that is not a link or the boilerplate. */
export function reviewBlurb(description: string): string | undefined {
  return description.split(/\n\s*\n/).map((part) => part.trim()).find((part) =>
    !!part && !/^(Listen|Review by|More .*reviews|Subscribe|=)/i.test(part) && !/https?:\/\//.test(part));
}

/**
 * `parseFeed` reads the entries, but YouTube nests each video's description in `media:group`,
 * where it does not look; this reads them, in the same order as the entries.
 */
function descriptions(xml: string): string[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return Array.from(doc.getElementsByTagName('entry')).map((entry) => {
    const found = Array.from(entry.getElementsByTagName('*')).find((child) => child.localName === 'description');
    return found ? found.textContent || '' : '';
  });
}

export function needleDropItems(xml: string, mode: string, count: number): DiscoverItem[] {
  const texts = descriptions(xml);
  const items: DiscoverItem[] = [];
  parseFeed(xml).forEach((entry, index) => {
    const review = parseReviewTitle(entry.title);
    if (!review && mode !== 'all') {
      return;
    }
    const description = texts[index] || '';
    items.push({
      album: review ? {artist: review.artist, title: review.title} : undefined,
      artist: review ? review.artist : undefined,
      badge: review && review.kind !== 'ALBUM' ? review.kind : undefined,
      blurb: review ? reviewBlurb(description) : undefined,
      date: entry.date,
      id: entry.link,
      image: entry.image,
      score: review ? reviewScore(description) : undefined,
      title: review ? review.title : entry.title,
      url: entry.link,
    });
  });
  return items.slice(0, count);
}

/**
 * YouTube's feeds answer 503 to a browser User-Agent, which the renderer's `fetch` always sends,
 * so this goes through Node's `https`, which sends none. They also answer 503 about half the
 * time to anything, browser or not (seen on 2026-12-30 from curl and Node alike), so a 503 is
 * tried again a few times before giving up.
 */
export function fetchWithoutUserAgent(url: string, attempts: number = 5): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = https.get(url, (res) => {
      if (res.statusCode === 503 && attempts > 1) {
        res.resume();
        setTimeout(() => fetchWithoutUserAgent(url, attempts - 1).then(resolve, reject), (6 - attempts) * 1000);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`YouTube answered ${res.statusCode}.`));
        return;
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => body += chunk);
      res.on('end', () => resolve(body));
    });
    request.on('error', () => reject(new Error('Could not reach YouTube. Are you offline?')));
    request.setTimeout(15000, () => {
      request.abort();
      reject(new Error('YouTube took too long to answer.'));
    });
  });
}

export const needleDrop: WidgetDefinition = {
  defaultSize: 'tall',
  description: 'The Needle Drop: Anthony Fantano\'s latest album reviews and scores.',
  maxAgeMs: 6 * 60 * 60 * 1000,
  settings: [
    {
      default: 'reviews',
      key: 'mode',
      label: 'Show',
      options: [{label: 'Album reviews', value: 'reviews'}, {label: 'All videos', value: 'all'}],
      type: 'select',
    },
    {default: 6, key: 'count', label: 'How many', max: 15, min: 1, type: 'number'},
  ],
  source: {label: 'The Needle Drop', url: 'https://www.youtube.com/@theneedledrop'},
  title: 'The Needle Drop',
  reviews: true,
  type: 'needle-drop',
  async fetch(settings: WidgetSettings): Promise<DiscoverItem[]> {
    return needleDropItems(await fetchWithoutUserAgent(FEED), String(settings.mode), Number(settings.count));
  },
};
