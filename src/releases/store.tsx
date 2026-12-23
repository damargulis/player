import {LibraryState} from '../redux/actionTypes';
import {whileBusy} from '../activity';
import {
  parseMbid,
  ReleaseGroupPage,
  ReleaseGroupResult,
  searchRecentReleaseGroups,
} from '../extensions/musicbrainz/api';
import {DATA_DIR} from '../constants';
import {externalEffectsAllowed} from '../devSafety';
import fs from 'fs';
import {addLinks, LinkLookups} from './links';
import {emptyCache, Release, ReleaseCache} from './types';
import {localDayKey, nameKey} from '../utils';

/**
 * New and announced records by artists in the library, from MusicBrainz.
 *
 * In their own file rather than library.json, for the same reasons as concerts: they expire,
 * they churn on every refresh, and they can always be fetched again.
 */
const CACHE_FILE = () => `${DATA_DIR}/releases.json`;

/** How far back a release still counts as new. */
export const WINDOW_DAYS = 60;
/** Refresh at most once a day; a full check of the library is ~26 requests. */
export const REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** Artists per search. 40 mbids keeps the url around 2KB. */
export const BATCH_SIZE = 40;
/** Pages per batch, singles included. A batch with more than 500 in two months is not a real one. */
const MAX_PAGES = 5;

/**
 * Secondary types that are not a new record: a live recording, a hits package, a remix album,
 * demos and outtakes, spoken word. Mixtapes and soundtracks stay — for some artists a mixtape is
 * the new record. Checked in the query and again on each result.
 */
export const EXCLUDED_TYPES = ['Live', 'Compilation', 'Remix', 'DJ-mix', 'Demo', 'Interview',
  'Audiobook', 'Spokenword', 'Audio drama', 'Field recording'];
/** Singles are fetched with everything else; the page shows them only when asked. */
const PRIMARY_TYPES = ['Album', 'EP', 'Single'];
/**
 * Whether a new single counts toward the sidebar's count and the New filter, which then shows it
 * even with singles hidden so the two numbers agree. On to start with; the switch if it gets noisy.
 */
export const SINGLES_COUNT_AS_NEW = true;

export function isSingle(release: Release): boolean {
  return release.type === 'Single';
}

export function loadCache(): ReleaseCache {
  try {
    return Object.assign(emptyCache(), JSON.parse(fs.readFileSync(CACHE_FILE(), 'utf8')));
  } catch (err) {
    // no cache yet, or it is unreadable; a fresh one costs nothing to rebuild
    return emptyCache();
  }
}

export function saveCache(cache: ReleaseCache): void {
  try {
    fs.writeFileSync(CACHE_FILE(), JSON.stringify(cache), 'utf8');
  } catch (err) {
    // a cache we cannot persist is still usable in memory for this session
  }
}

/** The first day that still counts as recent, as `YYYY-MM-DD` in local time. */
export function windowStart(now: Date = new Date()): string {
  return localDayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - WINDOW_DAYS));
}

const DATE_PATTERN = /^\d{4}(-\d{2}(-\d{2})?)?$/;

/**
 * Whether a release date is recent enough to show, or still to come.
 *
 * MusicBrainz dates are often partial. A month counts if it reaches into the window, which errs
 * towards showing. A bare year only counts when it is a future one — "2027" is an announcement,
 * but "2026" could be January and says nothing about whether it is new.
 */
export function inWindow(date: string, now: Date = new Date()): boolean {
  if (!DATE_PATTERN.test(date)) {
    return false;
  }
  if (date.length === 4) {
    return Number(date) > now.getFullYear();
  }
  const since = windowStart(now);
  return date.length === 7 ? date >= since.slice(0, 7) : date >= since;
}

/** Whether a release is announced but not out yet. A month is out once it has begun. */
export function isUpcoming(date: string, now: Date = new Date()): boolean {
  if (date.length === 4) {
    return Number(date) > now.getFullYear();
  }
  const today = localDayKey(now);
  return date.length === 7 ? date > today.slice(0, 7) : date > today;
}

/** Library artist ids by MusicBrainz artist id. A list, in case two entries share one. */
export function artistsByMbid(library: Pick<LibraryState, 'artists'>): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  Object.values(library.artists).forEach((artist) => {
    // parsed, not trusted: the ids go into a search query unescaped
    const mbid = parseMbid(artist.mbid);
    if (mbid) {
      (map[mbid] = map[mbid] || []).push(artist.id);
    }
  });
  return map;
}

/** The release, if it is a new record by someone in the library. */
export function toRelease(group: ReleaseGroupResult, byMbid: Record<string, string[]>,
                          now: Date = new Date()): Release | undefined {
  const credits = group['artist-credit'] || [];
  const artistIds: string[] = [];
  credits.forEach((credit) => {
    (credit.artist && byMbid[credit.artist.id] || []).forEach((id) => {
      if (artistIds.indexOf(id) < 0) {
        artistIds.push(id);
      }
    });
  });
  const date = group['first-release-date'] || '';
  const type = group['primary-type'] || '';
  if (!artistIds.length || PRIMARY_TYPES.indexOf(type) < 0 || !inWindow(date, now) ||
      (group['secondary-types'] || []).some((secondary) => EXCLUDED_TYPES.indexOf(secondary) >= 0)) {
    return undefined;
  }
  return {
    artistIds,
    credit: credits.map((credit) => credit.name + (credit.joinphrase || '')).join(''),
    date,
    id: group.id,
    title: group.title,
    type,
  };
}

/** The keys a title is compared on: as is, and without a trailing "(Deluxe)" or "[Bonus Tracks]". */
function titleKeys(title: string): string[] {
  const bare = title.replace(/\s*[([][^()[\]]*[)\]]\s*$/, '');
  return [nameKey(title), nameKey(bare)].filter(Boolean);
}

export interface Owned {
  mbids: Record<string, boolean>;
  /** Title keys of each artist's albums. */
  titles: Record<string, Record<string, boolean>>;
  /** Title keys of each artist's tracks: a single is owned when its song is. */
  tracks: Record<string, Record<string, boolean>>;
}

function addKeys(index: Record<string, Record<string, boolean>>, artistIds: string[], title: string): void {
  artistIds.forEach((artistId) => {
    const titles = index[artistId] = index[artistId] || {};
    titleKeys(title).forEach((key) => {
      titles[key] = true;
    });
  });
}

/** What the library already has, to leave out records you already own. */
export function ownedIndex(library: Pick<LibraryState, 'albums'> & Partial<Pick<LibraryState, 'tracks'>>): Owned {
  const owned: Owned = {mbids: {}, titles: {}, tracks: {}};
  Object.values(library.tracks || {}).forEach((track) => addKeys(owned.tracks, track.artistIds, track.name));
  Object.values(library.albums).forEach((album) => {
    if (album.mbid) {
      owned.mbids[album.mbid] = true;
    }
    addKeys(owned.titles, album.artistIds, album.name);
  });
  return owned;
}

/**
 * By release-group id, or by title among the albums of an artist on it — and for a single, among
 * their tracks too, since a single is usually a song off the album you already have.
 */
export function isOwned(release: Release, owned: Owned): boolean {
  if (owned.mbids[release.id]) {
    return true;
  }
  const keys = titleKeys(release.title);
  const indexes = isSingle(release) ? [owned.titles, owned.tracks] : [owned.titles];
  return release.artistIds.some((artistId) => indexes.some((index) => {
    const titles = index[artistId];
    return !!titles && keys.some((key) => titles[key]);
  }));
}

/** What the page shows: still in the window and not already in the library, newest first. */
export function visibleReleases(cache: ReleaseCache, owned: Owned, now: Date = new Date()): Release[] {
  return cache.releases
    .filter((release) => inWindow(release.date, now) && !isOwned(release, owned))
    .sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Which releases are new since the last refresh. Carries forward anything still unseen, so
 * nothing is lost when several refreshes pass between visits, and stays empty until a refresh
 * has got through once — on the first, every record in the window is technically new, and
 * flagging all of them is noise. Records already in the library are never new; singles are
 * unless `SINGLES_COUNT_AS_NEW` is off.
 */
export function findUnseen(previous: ReleaseCache, releases: Release[], owned: Owned): string[] {
  if (!previous.initialized) {
    return [];
  }
  const previousIds: Record<string, boolean> = {};
  previous.releases.forEach((release) => {
    previousIds[release.id] = true;
  });
  const carried = previous.unseen || [];
  return releases
    .filter((release) => (SINGLES_COUNT_AS_NEW || !isSingle(release)) && !isOwned(release, owned) &&
      (!previousIds[release.id] || carried.indexOf(release.id) >= 0))
    .map((release) => release.id);
}

/** Clears the badge once the listener has actually looked. */
export function markSeen(): ReleaseCache {
  const cache = loadCache();
  if (!cache.unseen.length) {
    return cache;
  }
  const next = Object.assign({}, cache, {unseen: []});
  saveCache(next);
  return next;
}

export function isStale(cache: ReleaseCache, now: number = Date.now()): boolean {
  return !cache.fetchedAt || now - cache.fetchedAt > REFRESH_INTERVAL_MS;
}

type Search = (mbids: string[], since: string, excluded: string[], offset: number) => Promise<ReleaseGroupPage>;

export interface RefreshOptions {
  /** Refresh even if the cache is fresh. */
  force?: boolean;
  /** The search; tests pass their own rather than waiting on the 1.1s pacing. */
  search?: Search;
  /** The link lookups; tests pass their own, as for `search`. */
  links?: LinkLookups;
  now?: Date;
  /** `phase` is the search over artists, then Bandcamp lookups for what it found, then for artists. */
  onProgress?(done: number, total: number, phase: 'search' | 'links' | 'artists'): void;
}

/** The refresh under way, if any; see refreshReleases. */
let inFlight: Promise<ReleaseCache> | undefined;

/**
 * Checks every artist with a MusicBrainz id and writes the result to disk. Returns the cache
 * unchanged when it is still fresh. One at a time: a second caller (the page and the background
 * asking at once) joins the refresh already running.
 */
export function refreshReleases(library: Pick<LibraryState, 'artists' | 'albums' | 'tracks'>,
                                options: RefreshOptions = {}): Promise<ReleaseCache> {
  if (!inFlight) {
    inFlight = runRefresh(library, options).then((cache) => {
      inFlight = undefined;
      return cache;
    }, (err) => {
      inFlight = undefined;
      throw err;
    });
  }
  return inFlight;
}

async function searchBatch(search: Search, mbids: string[], since: string): Promise<ReleaseGroupResult[]> {
  const groups: ReleaseGroupResult[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await search(mbids, since, EXCLUDED_TYPES, groups.length);
    groups.push(...result.groups);
    if (!result.groups.length || groups.length >= result.count) {
      break;
    }
  }
  return groups;
}

async function runRefresh(library: Pick<LibraryState, 'artists' | 'albums' | 'tracks'>,
                          options: RefreshOptions): Promise<ReleaseCache> {
  const cache = loadCache();
  if (!options.force && !isStale(cache)) {
    return cache;
  }
  // only an automatic refresh is gated; pressing Refresh is intentional (see devSafety.tsx)
  if (!options.force && !externalEffectsAllowed('releases')) {
    return cache;
  }
  // the sidebar's "New Releases ⟳" from here: past this point it is really asking MusicBrainz
  return whileBusy('releases', () => fetchReleases(library, options, cache));
}

async function fetchReleases(library: Pick<LibraryState, 'artists' | 'albums' | 'tracks'>,
                             options: RefreshOptions, cache: ReleaseCache): Promise<ReleaseCache> {
  const now = options.now || new Date();
  const search = options.search || searchRecentReleaseGroups;
  const since = windowStart(now);
  const byMbid = artistsByMbid(library);
  const mbids = Object.keys(byMbid);
  const batches: string[][] = [];
  for (let i = 0; i < mbids.length; i += BATCH_SIZE) {
    batches.push(mbids.slice(i, i + BATCH_SIZE));
  }
  const found: Record<string, Release> = {};
  const check = async (batch: string[]): Promise<boolean> => {
    try {
      (await searchBatch(search, batch, since)).forEach((group) => {
        const release = toRelease(group, byMbid, now);
        if (release) {
          found[release.id] = release;
        }
      });
      return true;
    } catch (err) {
      return false;
    }
  };
  const failed: string[][] = [];
  for (let i = 0; i < batches.length; i++) {
    if (options.onProgress) {
      options.onProgress(i + 1, batches.length, 'search');
    }
    if (!(await check(batches[i]))) {
      failed.push(batches[i]);
    }
  }
  // MusicBrainz answers 503 in bursts when busy, past the client's own retries: one more go at
  // whatever failed, now that the rest is done
  const unchecked: string[][] = [];
  for (const batch of failed) {
    if (!(await check(batch))) {
      unchecked.push(batch);
    }
  }
  const attemptAt = Date.now();
  if (batches.length && unchecked.length === batches.length) {
    const failure = Object.assign({}, cache, {
      error: 'MusicBrainz could not be reached, or was too busy to answer.',
      lastAttemptAt: attemptAt,
    });
    saveCache(failure);
    return failure;
  }
  // artists that could not be checked keep what the last refresh found for them
  const uncheckedIds: Record<string, boolean> = {};
  unchecked.forEach((batch) => batch.forEach((mbid) => byMbid[mbid].forEach((id) => {
    uncheckedIds[id] = true;
  })));
  cache.releases.forEach((release) => {
    if (!found[release.id] && inWindow(release.date, now) && release.artistIds.some((id) => uncheckedIds[id])) {
      found[release.id] = release;
    }
  });
  const owned = ownedIndex(library);
  const linked = await addLinks(Object.values(found), cache, library, (release) => !isOwned(release, owned),
    options.links, now.getTime(),
    (done, total, phase) => options.onProgress && options.onProgress(done, total, phase));
  const releases = linked.releases.sort((a, b) => b.date.localeCompare(a.date));
  const next: ReleaseCache = {
    artistBandcamp: linked.artistBandcamp,
    error: unchecked.length
      ? `${unchecked.length} of ${batches.length} groups of artists could not be checked (MusicBrainz was busy); ` +
        'they will be tried again.'
      : undefined,
    // a partial refresh leaves the cache stale, so the background comes back for the rest
    fetchedAt: unchecked.length ? cache.fetchedAt : attemptAt,
    initialized: true,
    lastAttemptAt: attemptAt,
    releases,
    unseen: findUnseen(cache, releases, owned),
  };
  saveCache(next);
  return next;
}
