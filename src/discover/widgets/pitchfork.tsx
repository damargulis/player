import {FeedEntry, fetchFeed, fetchText, plainText, withinDays} from '../feed';
import {DiscoverItem, WidgetDefinition, WidgetSettings} from '../types';

/**
 * Pitchfork: Best New Music, and the latest album reviews.
 *
 * The album-reviews RSS gives the album title, a one-line dek, the date and the cover, but no
 * artist and no Best New Music flag, so each review shown is fetched once (about 1MB each) for its
 * JSON-LD (`itemReviewed.name` is "Artist: Album") and for the review's own `musicRating` in the
 * embedded page state. The feed only reaches back about three weeks (30 items), so Best New Music
 * is read from Pitchfork's own BNM list page instead, whose JSON-LD `ItemList` is the review urls,
 * newest first.
 *
 * Scores come from the same `musicRating`. They were left off at first on a misreading — the page
 * has a `blurred` style for the score circle, seen before it finished loading — but the page marks
 * the review free to read (`"isPaywalled": false`) and the score shows to anyone.
 */

const FEED = 'https://pitchfork.com/feed/feed-album-reviews/rss';
const BEST_ALBUMS = 'https://pitchfork.com/reviews/best/albums/';
/** Pages fetched at once: each is about 1MB. */
const CONCURRENCY = 6;
/** Never fetch more review pages than this in one refresh. */
const MAX_PAGES = 30;

export interface PitchforkReview {
  artist?: string;
  title?: string;
  blurb?: string;
  image?: string;
  date?: string;
  /** Undefined when the page's rating could not be found, which is not the same as false. */
  isBestNewMusic?: boolean;
  isBestNewReissue?: boolean;
  /** As Pitchfork prints it, "8.0". Paywalled on the site; see the note at the top. */
  score?: string;
}

/** "Artist: Album" → its parts. The artist is before the first ": "; album titles have colons too. */
export function splitItemReviewed(name: string): {artist: string; title: string} | undefined {
  const at = name.indexOf(': ');
  if (at <= 0) {
    return undefined;
  }
  const artist = name.slice(0, at).trim();
  const title = name.slice(at + 2).trim();
  return artist && title ? {artist, title} : undefined;
}

/** The parts of the schema.org JSON-LD that are read here. */
interface LdNode {
  '@type'?: string;
  alternativeHeadline?: string;
  datePublished?: string;
  description?: string;
  headline?: string;
  image?: {url?: string};
  itemListElement?: Array<{position?: number; url?: string}>;
  itemReviewed?: {name?: string; image?: {url?: string}};
}

/** Every JSON-LD object in a page; ones that do not parse are skipped. */
function jsonLd(html: string): LdNode[] {
  const found: LdNode[] = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match = re.exec(html);
  while (match) {
    try {
      const value = JSON.parse(match[1]);
      found.push(...(Array.isArray(value) ? value : [value]));
    } catch (err) {
      // a malformed block says nothing about the others
    }
    match = re.exec(html);
  }
  return found;
}

/**
 * The review's own rating. A review page also embeds ratings of related reviews (often Best New
 * Music ones), so the first `isBestNewMusic` in the page is not this review's: the one that is sits
 * directly after `"isMusicReview":true,"isTrackReview":…` in the review's own data. The multi-review
 * header's first reviewed item carries the same rating, and is the fallback.
 */
export function reviewRating(html: string): {isBestNewMusic: boolean; isBestNewReissue: boolean; score?: number}
  | undefined {
  const own = html.match(/"isMusicReview":true,"isTrackReview":(?:true|false),"musicRating":(\{[^{}]*\})/);
  let raw = own ? own[1] : undefined;
  if (!raw) {
    const header = html.indexOf('"multiReviewHeaderProps"');
    const rest = header >= 0 ? html.slice(header, header + 20000) : '';
    const item = rest.match(/"itemsReviewed":\[\{[^\]]*?"musicRating":(\{[^{}]*\})/);
    raw = item ? item[1] : undefined;
  }
  if (!raw) {
    return undefined;
  }
  try {
    const rating = JSON.parse(raw);
    return {
      isBestNewMusic: rating.isBestNewMusic === true,
      isBestNewReissue: rating.isBestNewReissue === true,
      score: typeof rating.score === 'number' ? rating.score : undefined,
    };
  } catch (err) {
    return undefined;
  }
}

/** A review page → the fields the widgets use. */
export function parseReviewPage(html: string): PitchforkReview {
  const review = jsonLd(html).find((value) => value && value['@type'] === 'Review');
  const item = review && review.itemReviewed;
  const split = item && typeof item.name === 'string' ? splitItemReviewed(plainText(item.name)) : undefined;
  const image = (item && item.image && item.image.url) || (review && review.image && review.image.url);
  const rating = reviewRating(html);
  return {
    artist: split ? split.artist : undefined,
    blurb: review ? plainText(review.description || review.alternativeHeadline || '') || undefined : undefined,
    date: review ? review.datePublished || undefined : undefined,
    image: image || undefined,
    isBestNewMusic: rating ? rating.isBestNewMusic : undefined,
    isBestNewReissue: rating ? rating.isBestNewReissue : undefined,
    score: rating && rating.score !== undefined ? rating.score.toFixed(1) : undefined,
    title: split ? split.title : (review && review.headline) || undefined,
  };
}

/** The Best New Music list page → its review urls, newest first. */
export function parseBestList(html: string): string[] {
  const list = jsonLd(html).find((value) => value && value['@type'] === 'ItemList');
  if (!list || !Array.isArray(list.itemListElement)) {
    return [];
  }
  return list.itemListElement
    .slice()
    .sort((a, b) => (a.position || 0) - (b.position || 0))
    .map((element) => element.url || '')
    .filter((url) => /\/reviews\//.test(url));
}

/** The feed's album reviews (it carries only those today, but the category says so). */
export function albumReviews(entries: FeedEntry[]): FeedEntry[] {
  return entries.filter((entry) => /\/reviews\//.test(entry.link) &&
    (!entry.categories.length || entry.categories.some((c) => /review/i.test(c))));
}

function badgeFor(review: PitchforkReview): string | undefined {
  if (review.isBestNewMusic) {
    return 'Best New Music';
  }
  return review.isBestNewReissue ? 'Best New Reissue' : undefined;
}

/**
 * One card. The page's fields win where it has them (it has the artist); the feed fills in the
 * rest, and is all there is when the page could not be fetched.
 */
export function toItem(url: string, review: PitchforkReview, entry?: FeedEntry): DiscoverItem {
  const title = review.title || (entry ? entry.title : '') || url;
  return {
    album: review.artist && review.title ? {artist: review.artist, title: review.title} : undefined,
    artist: review.artist,
    badge: badgeFor(review),
    blurb: (entry && entry.description) || review.blurb,
    date: review.date || (entry ? entry.date : undefined),
    id: url,
    image: (entry && entry.image) || review.image,
    score: review.score,
    title,
    url,
  };
}

/** Runs `fn` over `values`, at most `limit` at a time, keeping their order. */
async function mapLimited<T, R>(values: T[], limit: number, fn: (value: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < values.length; i += limit) {
    results.push(...await Promise.all(values.slice(i, i + limit).map(fn)));
  }
  return results;
}

async function fetchReview(url: string): Promise<PitchforkReview> {
  try {
    return parseReviewPage(await fetchText(url));
  } catch (err) {
    return {};
  }
}

export const pitchforkBestNew: WidgetDefinition = {
  defaultSize: 'tall',
  description: 'Albums Pitchfork named Best New Music recently, newest first.',
  maxAgeMs: 12 * 60 * 60 * 1000,
  settings: [{default: 30, key: 'days', label: 'Days back', max: 120, min: 1, type: 'number'}],
  source: {label: 'Pitchfork', url: BEST_ALBUMS},
  title: 'Best New Music',
  reviews: true,
  type: 'pitchfork-best-new-music',
  async fetch(settings: WidgetSettings): Promise<DiscoverItem[]> {
    const days = Number(settings.days);
    const urls = parseBestList(await fetchText(BEST_ALBUMS)).slice(0, MAX_PAGES);
    if (!urls.length) {
      throw new Error('Pitchfork\'s Best New Music page had no albums in it. Its layout may have changed.');
    }
    const items: DiscoverItem[] = [];
    // the list is newest first: stop at the first batch that reaches past the window
    for (let i = 0; i < urls.length; i += CONCURRENCY) {
      const batch = urls.slice(i, i + CONCURRENCY);
      const reviews = await Promise.all(batch.map(fetchReview));
      let reachedEnd = false;
      reviews.forEach((review, n) => {
        if (!review.title) {
          return; // the page could not be fetched or read: the url alone makes no card
        }
        if (withinDays(review.date, days)) {
          items.push({...toItem(batch[n], review), badge: 'Best New Music'});
        } else {
          reachedEnd = true;
        }
      });
      if (reachedEnd) {
        break;
      }
    }
    return items.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  },
};

export const pitchforkLatest: WidgetDefinition = {
  defaultSize: 'tall',
  description: 'Pitchfork\'s latest album reviews.',
  maxAgeMs: 12 * 60 * 60 * 1000,
  settings: [{default: 8, key: 'count', label: 'How many', max: MAX_PAGES, min: 1, type: 'number'}],
  source: {label: 'Pitchfork', url: 'https://pitchfork.com/reviews/albums/'},
  title: 'Latest Pitchfork reviews',
  reviews: true,
  type: 'pitchfork-latest-reviews',
  async fetch(settings: WidgetSettings): Promise<DiscoverItem[]> {
    const entries = albumReviews(await fetchFeed(FEED)).slice(0, Math.min(Number(settings.count), MAX_PAGES));
    return mapLimited(entries, CONCURRENCY, async (entry) => toItem(entry.link, await fetchReview(entry.link), entry));
  },
};
