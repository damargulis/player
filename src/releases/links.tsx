import {LibraryState} from '../redux/actionTypes';
import {browseReleaseUrls, lookupArtistUrls, parseMbid} from '../extensions/musicbrainz/api';
import {ArtistLink, Release} from './types';

/**
 * Where to get a new record on Bandcamp.
 *
 * MusicBrainz links Bandcamp from a release's url relationships for about a fifth of the new
 * records here, and from the artist's for about half of the rest. So the page links the record's
 * own page when there is one, the artist's page otherwise — which is also where a pre-order of an
 * announced record appears — and a Bandcamp search when MusicBrainz knows of neither.
 */

const DAY = 24 * 60 * 60 * 1000;
/** Links are added after release, so a record without one is looked at again weekly. */
export const RELEASE_RECHECK_MS = 7 * DAY;
/** Artists rarely move, so monthly. */
export const ARTIST_RECHECK_MS = 30 * DAY;

/** An album (or EP) page on a Bandcamp subdomain, preferred over anything else. */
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

export interface LinkLookups {
  releaseUrls(releaseGroupMbid: string): Promise<string[]>;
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

/**
 * Fills in Bandcamp links, carrying forward what the last refresh found so each record and artist
 * costs one request now and then rather than one a day. Only for records shown — owned ones are
 * hidden — and an artist is only looked up for a record with no page of its own. A failed lookup
 * leaves things unchecked for next time; links are never worth failing a refresh over.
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
    return old ? Object.assign({}, release, {bandcamp: old.bandcamp, linksCheckedAt: old.linksCheckedAt}) : release;
  });
  const due = out.filter((release) => isShown(release) && !release.bandcamp &&
    (!release.linksCheckedAt || now - release.linksCheckedAt > RELEASE_RECHECK_MS));
  let done = 0;
  for (const release of due) {
    if (onProgress) {
      onProgress(++done, due.length, 'links');
    }
    try {
      release.bandcamp = bandcampAlbumUrl(await lookups.releaseUrls(release.id));
      release.linksCheckedAt = now;
    } catch (err) {
      // unchecked; next refresh asks again
    }
  }
  const artistMbids: string[] = [];
  out.filter((release) => isShown(release) && !release.bandcamp).forEach((release) => {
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

export interface BandcampLink {
  url: string;
  /** Which page it is: the record's, the artist's, or a search for the record. */
  kind: 'album' | 'artist' | 'search';
}

export function bandcampLink(release: Release, artistBandcamp: Record<string, ArtistLink> | undefined,
                             library: Pick<LibraryState, 'artists'>): BandcampLink {
  if (release.bandcamp) {
    return {kind: 'album', url: release.bandcamp};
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
