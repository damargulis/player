import {LibraryState} from '../redux/actionTypes';
import {browseReleaseUrls, LinkedUrl, lookupArtistUrls, parseMbid} from '../extensions/musicbrainz/api';
import {ArtistLink, Release} from './types';

/**
 * Where to buy a new record.
 *
 * In order: the record's own Bandcamp page, then its Apple (iTunes Store) and Qobuz download
 * pages, then the artist's Bandcamp page — which is also where a pre-order of an announced record
 * appears — and a Bandcamp search when MusicBrainz knows of none of those. The stores that sell
 * *this record* come before the artist's page, which may not have it yet. Among 59 new records
 * here, MusicBrainz filed 33 Apple and 33 Qobuz download links against 20 Bandcamp ones.
 */

const DAY = 24 * 60 * 60 * 1000;
/** Links are added after release, so a record without a Bandcamp page is looked at again weekly. */
export const RELEASE_RECHECK_MS = 7 * DAY;
/** Artists rarely move, so monthly. */
export const ARTIST_RECHECK_MS = 30 * DAY;
/**
 * What a record's links were read for. Bumped when a new kind of link is read, so records looked
 * up before it get asked once more instead of waiting out the week; 2 added Apple and Qobuz.
 */
export const LINKS_VERSION = 2;

/** Only links MusicBrainz files as a download for sale: a streaming link is not a shop. */
const PURCHASE = 'purchase for download';

/** An album (or EP) page on a Bandcamp subdomain, whatever MusicBrainz filed it as. */
export function bandcampAlbumUrl(urls: string[]): string | undefined {
  const album = urls.find((url) => /^https?:\/\/[a-z0-9-]+\.bandcamp\.com\/album\//i.test(url));
  return album && album.replace(/^http:/i, 'https:');
}

/** The front page of an artist's Bandcamp, from any url on their subdomain. */
export function bandcampArtistUrl(urls: string[]): string | undefined {
  for (const url of urls) {
    const match = url.match(/^https?:\/\/([a-z0-9-]+)\.bandcamp\.com(\/|$)/i);
    // bandcamp.com itself and its editorial site are not anyone's page
    if (match && ['www', 'daily'].indexOf(match[1].toLowerCase()) < 0) {
      return `https://${match[1].toLowerCase()}.bandcamp.com/`;
    }
  }
  return undefined;
}

function purchaseUrl(linked: LinkedUrl[], host: RegExp): string | undefined {
  const found = linked.find((link) => link.type === PURCHASE && host.test(link.url));
  return found && found.url.replace(/^http:/i, 'https:');
}

/**
 * The shops a record's links name. Qobuz is its store at qobuz.com; `open.qobuz.com` is its
 * streaming player, which MusicBrainz sometimes files as a purchase.
 */
export function shopUrls(linked: LinkedUrl[]): Pick<Release, 'apple' | 'bandcamp' | 'qobuz'> {
  return {
    apple: purchaseUrl(linked, /^https?:\/\/(music|itunes)\.apple\.com\//i),
    bandcamp: bandcampAlbumUrl(linked.map((link) => link.url)),
    qobuz: purchaseUrl(linked, /^https?:\/\/(www\.)?qobuz\.com\//i),
  };
}

export interface LinkLookups {
  releaseUrls(releaseGroupMbid: string): Promise<LinkedUrl[]>;
  artistUrls(artistMbid: string): Promise<string[]>;
}

export const MUSICBRAINZ_LOOKUPS: LinkLookups = {
  artistUrls: lookupArtistUrls,
  releaseUrls: browseReleaseUrls,
};

export interface WithLinks {
  releases: Release[];
  artistBandcamp: Record<string, ArtistLink>;
}

function hasShop(release: Release): boolean {
  return !!(release.bandcamp || release.apple || release.qobuz);
}

/**
 * Fills in where to buy each record, carrying forward what the last refresh found so each record
 * and artist costs one request now and then rather than one a day. Only for records shown — owned
 * ones are hidden — and an artist is only looked up for a record with no shop of its own. A
 * failed lookup leaves things unchecked for next time; links are never worth failing a refresh over.
 */
export async function addLinks(
  releases: Release[],
  previous: {releases: Release[]; artistBandcamp?: Record<string, ArtistLink>},
  library: Pick<LibraryState, 'artists'>,
  isShown: (release: Release) => boolean,
  lookups: LinkLookups = MUSICBRAINZ_LOOKUPS,
  now: number = Date.now(),
  onProgress?: (done: number, total: number, phase: 'links' | 'artists') => void,
): Promise<WithLinks> {
  const before: Record<string, Release> = {};
  previous.releases.forEach((release) => {
    before[release.id] = release;
  });
  const artistBandcamp: Record<string, ArtistLink> = Object.assign({}, previous.artistBandcamp || {});
  const out = releases.map((release) => {
    const old = before[release.id];
    return old ? Object.assign({}, release, {
      apple: old.apple,
      bandcamp: old.bandcamp,
      linksCheckedAt: old.linksCheckedAt,
      linksVersion: old.linksVersion,
      qobuz: old.qobuz,
    }) : release;
  });
  // a Bandcamp page is the best there is, so a record with one is settled; any other is asked
  // again weekly in case one has been added, and at once if it was read for fewer kinds of link
  const due = out.filter((release) => isShown(release) && (release.linksVersion !== LINKS_VERSION ||
    !release.bandcamp && (!release.linksCheckedAt || now - release.linksCheckedAt > RELEASE_RECHECK_MS)));
  let done = 0;
  for (const release of due) {
    if (onProgress) {
      onProgress(++done, due.length, 'links');
    }
    try {
      Object.assign(release, shopUrls(await lookups.releaseUrls(release.id)),
        {linksCheckedAt: now, linksVersion: LINKS_VERSION});
    } catch (err) {
      // unchecked; next refresh asks again
    }
  }
  const artistMbids: string[] = [];
  out.filter((release) => isShown(release) && !hasShop(release)).forEach((release) => {
    release.artistIds.forEach((id) => {
      const artist = library.artists[id];
      const mbid = artist && parseMbid(artist.mbid);
      const known = mbid && artistBandcamp[mbid];
      if (mbid && artistMbids.indexOf(mbid) < 0 && (!known || now - known.checkedAt > ARTIST_RECHECK_MS)) {
        artistMbids.push(mbid);
      }
    });
  });
  done = 0;
  for (const mbid of artistMbids) {
    if (onProgress) {
      onProgress(++done, artistMbids.length, 'artists');
    }
    try {
      artistBandcamp[mbid] = {checkedAt: now, url: bandcampArtistUrl(await lookups.artistUrls(mbid))};
    } catch (err) {
      // unchecked; next refresh asks again
    }
  }
  return {artistBandcamp, releases: out};
}

export interface BuyLink {
  url: string;
  /** Which page it is: the record on Bandcamp, Apple or Qobuz, the artist's Bandcamp, or a search. */
  kind: 'bandcamp' | 'apple' | 'qobuz' | 'artist' | 'search';
}

export function buyLink(release: Release, artistBandcamp: Record<string, ArtistLink> | undefined,
                        library: Pick<LibraryState, 'artists'>): BuyLink {
  if (release.bandcamp) {
    return {kind: 'bandcamp', url: release.bandcamp};
  }
  if (release.apple) {
    return {kind: 'apple', url: release.apple};
  }
  if (release.qobuz) {
    return {kind: 'qobuz', url: release.qobuz};
  }
  const artists = release.artistIds.map((id) => library.artists[id]).filter(Boolean);
  for (const artist of artists) {
    const mbid = parseMbid(artist.mbid);
    const known = mbid && artistBandcamp && artistBandcamp[mbid];
    if (known && known.url) {
      return {kind: 'artist', url: known.url};
    }
  }
  const query = `${artists.length ? artists[0].name : release.credit} ${release.title}`;
  return {kind: 'search', url: `https://bandcamp.com/search?q=${encodeURIComponent(query)}&item_type=a`};
}
