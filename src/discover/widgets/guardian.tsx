import {readEnvValue} from '../../envFile';
import {plainText} from '../feed';
import {DiscoverItem, WidgetDefinition, WidgetSettings} from '../types';

const SEARCH = 'https://content.guardianapis.com/search';

/** One result of the Open Platform's /search, with the fields this widget asks for. */
export interface GuardianResult {
  id: string;
  webTitle: string;
  webUrl: string;
  webPublicationDate?: string;
  fields?: {starRating?: string; trailText?: string; thumbnail?: string; headline?: string; byline?: string};
  tags?: Array<{id: string; type: string; webTitle: string}>;
}

export function searchUrl(apiKey: string, count: number): string {
  const params = [
    ['api-key', apiKey],
    ['section', 'music'],
    ['tag', 'tone/albumreview'],
    ['order-by', 'newest'],
    ['page-size', String(Math.max(1, Math.min(50, count)))],
    ['show-fields', 'starRating,trailText,thumbnail,headline,byline'],
    // keyword tags name the artist when the headline does not ("King Gizzard … stumble on this foray")
    ['show-tags', 'keyword'],
  ];
  return `${SEARCH}?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}

/** "★★★★☆" for a rating of 4 (of 5); undefined when there is none. */
export function stars(rating: string | number | undefined): string | undefined {
  const n = Number(rating);
  if (!rating || !isFinite(n) || n < 0 || n > 5) {
    return undefined;
  }
  const whole = Math.round(n);
  return '★'.repeat(whole) + '☆'.repeat(5 - whole);
}

/**
 * The album out of a review headline. The usual form is "Artist: Album review – blurb"; the
 * Guardian also uses "Artist – Album review" and "Album by Artist review", and tacks on suffixes
 * such as "| Alexis Petridis's album of the week". Classical reviews read "Composer: Work review –
 * Performer"; those still split, with the composer as the artist. Round-ups ("The month's best
 * jazz") do not match and get no album.
 */
export function parseReviewTitle(webTitle: string): {artist: string; title: string} | undefined {
  let text = (webTitle || '').replace(/\s+/g, ' ').trim();
  text = text.replace(/\s*\|.*$/, '');               // "| X's album of the week"
  const reviewAt = text.search(/\sreview(\s*[–—-]|\s*$|:)/i);
  if (reviewAt < 0) {
    return undefined;
  }
  const head = text.slice(0, reviewAt).trim();
  let match = head.match(/^(.+?):\s+(.+)$/) || head.match(/^(.+?)\s+[–—]\s+(.+)$/);
  if (match) {
    return clean(match[1], match[2]);
  }
  match = head.match(/^(.+)\s+by\s+(.+)$/i);
  return match ? clean(match[2], match[1]) : undefined;
}

function clean(artist: string, title: string): {artist: string; title: string} | undefined {
  const strip = (s: string) => s.trim().replace(/^[‘'"“]+|[’'"”]+$/g, '').trim();
  const a = strip(artist);
  const t = strip(title);
  return a && t ? {artist: a, title: t} : undefined;
}

/** Items from a /search response body, dropping those under `minStars` (0 = any). */
export interface GuardianBody {
  message?: string;
  response?: {status: string; message?: string; results?: GuardianResult[]};
}

/** Tag titles that are topics rather than artists: genres, "Music", "Culture". */
const TOPIC = new RegExp('\\b(music|culture|pop|rock|jazz|folk|classical|opera|electronic|dance|hip-?hop|rap|country|' +
  'soul|r&b|metal|indie|experimental|world|reggae|blues|punk|ambient|singer-songwriters?|festivals?|grime|house|' +
  'techno|soundtracks?|orchestras?|reissues?)\\b', 'i');

/**
 * The artist, from the review's keyword tags, for a headline that does not name them in a form
 * `parseReviewTitle` reads. Only `music/` tags (the jazz review's other tag is "Mongolia"), and
 * not the genre and topic ones. Not every review is tagged with its artist: Factory Floor's was not.
 */
export function artistFromTags(tags: GuardianResult['tags']): string | undefined {
  const tag = (tags || []).find((candidate) => candidate.type === 'keyword' && /^music\//.test(candidate.id) &&
    !TOPIC.test(candidate.webTitle));
  return tag ? tag.webTitle : undefined;
}

export function parseSearch(body: GuardianBody, minStars: number): DiscoverItem[] {
  const response = body && body.response;
  if (!response || response.status !== 'ok' || !Array.isArray(response.results)) {
    const message = (response && response.message) || (body && body.message);
    throw new Error(`The Guardian answered without results${message ? `: ${message}` : '.'}`);
  }
  return response.results
    // every album review carries stars; what the tag also holds without them are round-ups
    // ("Five we missed", "the year in classical recordings")
    .filter((result) => (result.fields || {}).starRating !== undefined)
    .filter((result) => !minStars || Number((result.fields || {}).starRating || 0) >= minStars)
    .map((result) => {
      const fields = result.fields || {};
      const album = parseReviewTitle(fields.headline || result.webTitle) || parseReviewTitle(result.webTitle);
      return {
        album,
        artist: album ? album.artist : artistFromTags(result.tags),
        badge: fields.byline || undefined,
        blurb: plainText(fields.trailText || '') || undefined,
        date: result.webPublicationDate,
        id: result.webUrl || result.id,
        image: fields.thumbnail,
        score: stars(fields.starRating),
        title: album ? album.title : result.webTitle,
        url: result.webUrl,
      };
    });
}

export const guardianReviews: WidgetDefinition = {
  defaultSize: 'tall',
  description: 'The Guardian\'s latest album reviews, with their star ratings.',
  isConfigured: () => !!readEnvValue('GUARDIAN_API_KEY'),
  maxAgeMs: 6 * 60 * 60 * 1000,
  settings: [
    {default: 8, key: 'count', label: 'How many', max: 30, min: 1, type: 'number'},
    {default: '0', key: 'minStars', label: 'Minimum stars', options: [
      {label: 'Any', value: '0'}, {label: '3+', value: '3'}, {label: '4+', value: '4'}, {label: '5', value: '5'},
    ], type: 'select'},
  ],
  setupHelp: 'Needs a free Guardian Open Platform key: register at https://open-platform.theguardian.com/access/ ' +
    'and add GUARDIAN_API_KEY=... to the same env file as the other keys, then restart the app.',
  source: {label: 'The Guardian', url: 'https://www.theguardian.com/tone/albumreview'},
  title: 'Guardian Album Reviews',
  reviews: true,
  type: 'guardian-album-reviews',
  async fetch(settings: WidgetSettings): Promise<DiscoverItem[]> {
    const key = readEnvValue('GUARDIAN_API_KEY');
    if (!key) {
      throw new Error('No GUARDIAN_API_KEY set.');
    }
    const minStars = Number(settings.minStars) || 0;
    // over-fetch when filtering, so a high minimum still fills the widget
    const count = Number(settings.count) || 8;
    const res = await fetch(searchUrl(key, minStars ? count * 3 : count));
    if (res.status === 401 || res.status === 403) {
      throw new Error('The Guardian rejected the API key (GUARDIAN_API_KEY).');
    }
    if (!res.ok) {
      throw new Error(`The Guardian answered ${res.status}.`);
    }
    return parseSearch(await res.json(), minStars).slice(0, count);
  },
};
