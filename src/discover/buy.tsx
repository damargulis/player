import {LibraryState} from '../redux/actionTypes';
import {pickBestReleaseGroup, searchReleaseGroups} from '../extensions/musicbrainz/api';
import {atomicSave} from '../library/atomicSave';
import {DATA_DIR} from '../constants';
import fs from 'fs';
import {MUSICBRAINZ_LOOKUPS, shopUrls} from '../releases/links';
import {nameKey, sameNameKey} from '../utils';

/**
 * Where to buy an album a widget names, and whether the library already has it.
 *
 * The same shops and order as New Releases (`releases/links.tsx`): the record's Bandcamp page,
 * then Apple, then Qobuz, then a Bandcamp search. A widget only knows an artist and a title, so
 * the release group is found by MusicBrainz search first — two paced requests per album, once:
 * answers are kept in `DATA_DIR/discover-links.json`, and an album with no shop is asked again
 * after a week, since links are added after release.
 */

const LINKS_FILE = () => `${DATA_DIR}/discover-links.json`;
const RECHECK_MS = 7 * 24 * 60 * 60 * 1000;

export interface BuyInfo {
  /** The MusicBrainz release group, when one matched. */
  mbid?: string;
  kind: 'bandcamp' | 'apple' | 'qobuz' | 'search';
  url: string;
  checkedAt: number;
}

let links: Record<string, BuyInfo> | undefined;

function all(): Record<string, BuyInfo> {
  if (!links) {
    try {
      links = JSON.parse(fs.readFileSync(LINKS_FILE(), 'utf8'));
    } catch (err) {
      links = {};
    }
  }
  return links as Record<string, BuyInfo>;
}

export function albumKey(artist: string, title: string): string {
  return `${nameKey(artist)}|${nameKey(title)}`;
}

export function bandcampSearch(artist: string, title: string): string {
  return `https://bandcamp.com/search?q=${encodeURIComponent(`${artist} ${title}`)}&item_type=a`;
}

/** What is known without asking anything: a cached answer, or a search link to start with. */
export function knownBuyInfo(artist: string, title: string): BuyInfo {
  return all()[albumKey(artist, title)] || {checkedAt: 0, kind: 'search', url: bandcampSearch(artist, title)};
}

const inFlight: Record<string, Promise<BuyInfo>> = {};

/** The buy link, looking it up on MusicBrainz when it is not known or has aged out. Never rejects. */
export function resolveBuyInfo(artist: string, title: string, now: number = Date.now()): Promise<BuyInfo> {
  const key = albumKey(artist, title);
  const known = all()[key];
  if (known && (known.kind !== 'search' || now - known.checkedAt < RECHECK_MS)) {
    return Promise.resolve(known);
  }
  if (!inFlight[key]) {
    inFlight[key] = lookUp(artist, title, now).then((info) => {
      all()[key] = info;
      atomicSave(LINKS_FILE(), JSON.stringify(all())).catch(() => undefined);
      delete inFlight[key];
      return info;
    }, () => {
      delete inFlight[key];
      return knownBuyInfo(artist, title);
    });
  }
  return inFlight[key];
}

async function lookUp(artist: string, title: string, now: number): Promise<BuyInfo> {
  const group = pickBestReleaseGroup(await searchReleaseGroups(title, artist), title, [artist]);
  if (!group) {
    return {checkedAt: now, kind: 'search', url: bandcampSearch(artist, title)};
  }
  const shops = shopUrls(await MUSICBRAINZ_LOOKUPS.releaseUrls(group.id));
  const kind = shops.bandcamp ? 'bandcamp' : shops.apple ? 'apple' : shops.qobuz ? 'qobuz' : 'search';
  return {
    checkedAt: now,
    kind,
    mbid: group.id,
    url: shops.bandcamp || shops.apple || shops.qobuz || bandcampSearch(artist, title),
  };
}

export interface LibraryMatch {
  /** The album is in the library. */
  owned: boolean;
  /** Its artist is, so it is not entirely new. */
  artistId?: string;
}

/** Strips "(Deluxe Edition)" and the like, so an edition matches the album. */
function bareTitle(title: string): string {
  return sameNameKey(title.replace(/\s*[([][^()[\]]*[)\]]\s*$/, ''));
}

/** Whether the library has this album, or at least its artist. By name, and by mbid when known. */
export function libraryMatch(library: Pick<LibraryState, 'albums' | 'artists'>, artist: string, title: string,
                             mbid?: string): LibraryMatch {
  const artistKey = sameNameKey(artist);
  const found = Object.values(library.artists).find((candidate) => sameNameKey(candidate.name) === artistKey);
  const titleKey = bareTitle(title);
  const owned = Object.values(library.albums).some((album) => (mbid && album.mbid === mbid) ||
    (!!found && album.artistIds.indexOf(found.id) >= 0 && bareTitle(album.name) === titleKey));
  return {artistId: found ? found.id : undefined, owned};
}
