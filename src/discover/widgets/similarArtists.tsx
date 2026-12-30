import {LibraryState} from '../../redux/actionTypes';
import {
  ArtistRelation,
  browseArtistAlbums,
  COVER_ART_BASE,
  getGenreNames,
  lookupArtistRelations,
  musicBrainzUrl,
  parseMbid,
  ReleaseGroupResult,
} from '../../extensions/musicbrainz/api';
import store from '../../redux/store';
import {DiscoverItem, WidgetDefinition, WidgetSettings} from '../types';
import {sameNameKey} from '../../utils';

/**
 * "Similar artists": artists the library does not have, found from the ones it plays most.
 *
 * ListenBrainz's labs similar-artists dataset gives, for one artist, up to 100 others with a
 * score from listening sessions. The algorithm is the one listenbrainz.org's own artist pages use
 * (`entity_pages.py` in listenbrainz-server), so the results match what the site shows.
 *
 * **One request per seed, on purpose.** The endpoint takes several seeds in one POST, but the
 * merged answer is broken exactly where it matters: a candidate similar to two seeds comes back
 * twice, both times attributed to the same seed with that seed's score (checked 2026-12-30 with
 * Radiohead + Big Thief: all ten shared artists said Radiohead). Agreement between seeds is the
 * signal this widget ranks on, so it asks one seed at a time.
 *
 * The album to start with is the artist's latest studio album, and their genres, from MusicBrainz
 * (two paced requests per recommendation). ListenBrainz knows which album is most listened to, but
 * its popularity API was put behind a login token to keep scrapers off, and the JSON behind its
 * artist pages is the site's own, so neither is used.
 */

const SIMILAR_URL = 'https://labs.api.listenbrainz.org/similar-artists/json';
const ALGORITHM = 'session_based_days_7500_session_300_contribution_3_threshold_10_limit_100_filter_True_skip_30';
/** ListenBrainz is not paced by the MusicBrainz client; these are sent one at a time, this far apart. */
const REQUEST_SPACING_MS = 300;
/** A favourited track counts as this many extra plays. */
const FAVORITE_PLAYS = 5;
const VARIOUS_ARTISTS_MBID = '89ad4ac3-39f7-470e-963a-56509c546377';
const SKIPPED_SECONDARY_TYPES = ['Live', 'Compilation', 'Remix', 'DJ-mix', 'Demo', 'Interview', 'Mixtape/Street'];

export interface SimilarArtist {
  artist_mbid: string;
  name: string;
  comment?: string;
  type?: string | null;
  score: number;
  reference_mbid?: string;
}

export interface Seed {
  mbid: string;
  name: string;
  /** Plays, with favourites counted up. */
  weight: number;
}

export interface Candidate {
  mbid: string;
  name: string;
  score: number;
  /** The seeds pointing at this artist, most similar first. */
  similarTo: Array<{name: string; contribution: number}>;
}

/** The library's artists with a MusicBrainz id, by play weight, heaviest first. */
export function chooseSeeds(library: Pick<LibraryState, 'artists' | 'tracks'>, count: number): Seed[] {
  const weights: Record<string, number> = {};
  Object.values(library.tracks).forEach((track) => {
    const weight = (track.playCount || 0) + FAVORITE_PLAYS * (track.favorites || []).length;
    (track.artistIds || []).forEach((artistId) => {
      weights[artistId] = (weights[artistId] || 0) + weight;
    });
  });
  // two library artists can share an mbid (a misspelt duplicate): one seed, plays summed
  const byMbid: Record<string, Seed> = {};
  Object.values(library.artists).forEach((artist) => {
    const mbid = parseMbid(artist.mbid);
    const weight = weights[artist.id] || 0;
    if (!mbid || mbid === VARIOUS_ARTISTS_MBID || weight <= 0) {
      return;
    }
    const seed = byMbid[mbid];
    if (seed) {
      seed.weight += weight;
    } else {
      byMbid[mbid] = {mbid, name: artist.name, weight};
    }
  });
  return Object.values(byMbid).sort((a, b) => b.weight - a.weight).slice(0, count);
}

/** The similar-artists response: a list, or an error object, or something else entirely. */
export function parseSimilar(data: unknown): SimilarArtist[] {
  if (!Array.isArray(data)) {
    return [];
  }
  return data.filter((entry) => entry && typeof entry.artist_mbid === 'string' &&
    typeof entry.name === 'string' && typeof entry.score === 'number');
}

/** What the library already has: its artists' mbids and name keys. */
export function libraryArtistKeys(library: Pick<LibraryState, 'artists'>): {mbids: Set<string>; names: Set<string>} {
  const mbids = new Set<string>();
  const names = new Set<string>();
  Object.values(library.artists).forEach((artist) => {
    const mbid = parseMbid(artist.mbid);
    if (mbid) {
      mbids.add(mbid);
    }
    names.add(sameNameKey(artist.name));
  });
  return {mbids, names};
}

/**
 * Candidates across all seeds, best first.
 *
 * Each seed's scores are on their own scale (Radiohead's run 1,500–3,800, Big Thief's 220–970),
 * so a candidate's similarity is its score over the seed's best. That is weighted by the seed's
 * share of the heaviest seed's plays, square-rooted so the top artist does not drown the rest,
 * and summed over seeds — so an artist several seeds point at rises above one only a single
 * seed names.
 */
export function scoreCandidates(results: Array<{seed: Seed; similar: SimilarArtist[]}>,
                                owned: {mbids: Set<string>; names: Set<string>}): Candidate[] {
  const heaviest = Math.max(1, ...results.map((result) => result.seed.weight));
  const seedMbids = new Set(results.map((result) => result.seed.mbid));
  const candidates: Record<string, Candidate> = {};
  results.forEach(({seed, similar}) => {
    const best = Math.max(0, ...similar.map((entry) => entry.score));
    if (best <= 0) {
      return;
    }
    const seedWeight = Math.sqrt(seed.weight / heaviest);
    const seen = new Set<string>();
    similar.forEach((entry) => {
      const mbid = parseMbid(entry.artist_mbid);
      if (!mbid || seen.has(mbid) || seedMbids.has(mbid) || owned.mbids.has(mbid) ||
          owned.names.has(sameNameKey(entry.name))) {
        return;
      }
      seen.add(mbid);
      const contribution = seedWeight * entry.score / best;
      const candidate = candidates[mbid] = candidates[mbid] || {mbid, name: entry.name, score: 0, similarTo: []};
      candidate.score += contribution;
      candidate.similarTo.push({contribution, name: seed.name});
    });
  });
  return Object.values(candidates)
    .map((candidate) => ({
      ...candidate,
      similarTo: candidate.similarTo.slice().sort((a, b) => b.contribution - a.contribution),
    }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

/** "Similar to Big Thief, Adrianne Lenker and 2 more". */
export function similarToLine(candidate: Candidate, shown: number = 3): string {
  const names = candidate.similarTo.map((seed) => seed.name);
  const more = names.length - shown;
  return `Similar to ${names.slice(0, shown).join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
}

export interface AlbumPick {
  title: string;
  year?: string;
  mbid: string;
  image?: string;
  listens?: number;
}

function isStudio(secondary?: string[] | null): boolean {
  return !(secondary || []).some((type) => SKIPPED_SECONDARY_TYPES.indexOf(type) >= 0);
}

/** The artist's latest studio album, from their MusicBrainz release groups. */
export function pickFromReleaseGroups(groups: ReleaseGroupResult[]): AlbumPick | undefined {
  const albums = groups.filter((entry) => entry['primary-type'] === 'Album' && isStudio(entry['secondary-types']))
    .sort((a, b) => (b['first-release-date'] || '').localeCompare(a['first-release-date'] || ''));
  const group = albums[0];
  return group ? {
    mbid: group.id,
    title: group.title,
    year: (group['first-release-date'] || '').slice(0, 4) || undefined,
  } : undefined;
}

export function toItem(candidate: Candidate, pick?: AlbumPick, genres: string[] = []): DiscoverItem {
  const blurb = [
    genres.length ? genres.join(', ') : '',
    pick ? `Start with ${pick.title}${pick.year ? ` (${pick.year})` : ''}.` : '',
  ].filter((part) => part).join('. ');
  return {
    album: pick ? {artist: candidate.name, title: pick.title} : undefined,
    artist: similarToLine(candidate),
    badge: candidate.similarTo.length > 1 ? `${candidate.similarTo.length} of yours` : undefined,
    blurb: blurb || undefined,
    id: `similar-artist:${candidate.mbid}`,
    image: pick ? pick.image || `${COVER_ART_BASE}/release-group/${pick.mbid}/front-250` : undefined,
    title: candidate.name,
    url: musicBrainzUrl('artist', candidate.mbid),
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchSimilar(mbid: string): Promise<SimilarArtist[]> {
  const url = `${SIMILAR_URL}?artist_mbids=${mbid}&algorithm=${ALGORITHM}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`ListenBrainz similar artists failed: ${res.status}`);
  }
  return parseSimilar(await res.json());
}

/**
 * Whether an artist is (or was) a member of a band the library already has. The similarity data
 * is built from listening sessions, so a band's members score as "similar" to it — on the first
 * real run the top six were Ed O'Brien, Black Francis, Albert Hammond Jr., Meg White, Dominic
 * Howard and Andrew VanWyngarden. Their side projects are not discovery.
 */
export function memberOfLibraryBand(relations: ArtistRelation[] | undefined,
                                    keys: {mbids: Set<string>; names: Set<string>}): boolean {
  return (relations || []).some((relation) => relation.type === 'member of band' && relation.direction !== 'backward' &&
    !!relation.artist && (keys.mbids.has(relation.artist.id) || keys.names.has(sameNameKey(relation.artist.name))));
}

/** The artist's genres and relationships, then an album to start with — unless they are a member. */
async function detailsFor(candidate: Candidate, keys: {mbids: Set<string>; names: Set<string>}):
    Promise<{member: boolean; pick?: AlbumPick; genres: string[]}> {
  // through the MusicBrainz client, which paces every request in the app at one a second
  const lookup = await lookupArtistRelations(candidate.mbid).catch(() => undefined);
  if (lookup && memberOfLibraryBand(lookup.relations, keys)) {
    return {genres: [], member: true};
  }
  const found = await browseArtistAlbums(candidate.mbid).catch(() => undefined);
  return {
    genres: lookup ? getGenreNames(lookup.genres).slice(0, 3) : [],
    member: false,
    pick: found ? pickFromReleaseGroups(found) : undefined,
  };
}

export const similarArtists: WidgetDefinition = {
  defaultSize: 'tall',
  description: 'Artists you don\'t have yet, like the ones you play most, each with an album to start on.',
  loadingMessage: 'Finding artists like the ones you play most. This asks MusicBrainz about each one, ' +
    'one request a second, so the first load takes a few minutes; after that it is cached for 12 hours.',
  maxAgeMs: 12 * 60 * 60 * 1000,
  settings: [
    {default: 10, key: 'count', label: 'How many', max: 30, min: 1, type: 'number'},
    {default: 25, key: 'seeds', label: 'Seed artists', max: 60, min: 1, type: 'number'},
  ],
  source: {label: 'ListenBrainz', url: 'https://labs.api.listenbrainz.org/similar-artists'},
  title: 'Similar artists',
  type: 'listenbrainz-similar-artists',
  async fetch(settings: WidgetSettings): Promise<DiscoverItem[]> {
    const library = store.getState().library;
    const seeds = chooseSeeds(library, Number(settings.seeds));
    if (!seeds.length) {
      throw new Error('No played artist has a MusicBrainz id yet: run the MusicBrainz extension first.');
    }
    const results: Array<{seed: Seed; similar: SimilarArtist[]}> = [];
    let failures = 0;
    for (const seed of seeds) {
      if (results.length || failures) {
        await delay(REQUEST_SPACING_MS);
      }
      try {
        results.push({seed, similar: await fetchSimilar(seed.mbid)});
      } catch (err) {
        failures++;
      }
    }
    if (!results.length) {
      throw new Error('ListenBrainz did not answer for any of your top artists.');
    }
    const keys = libraryArtistKeys(library);
    const count = Number(settings.count);
    // band members of library bands are skipped as they turn up, so look further down the list
    const candidates = scoreCandidates(results, keys).slice(0, count * 3);
    const items: DiscoverItem[] = [];
    for (const candidate of candidates) {
      if (items.length >= count) {
        break;
      }
      const {member, pick, genres} = await detailsFor(candidate, keys);
      if (!member) {
        items.push(toItem(candidate, pick, genres));
      }
    }
    return items;
  },
};
