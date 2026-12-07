import {readEnvValue} from '../envFile';
import {Concert, ConcertLocation} from './types';
import {localDayKey} from '../utils';

// JamBase Data API. The Developer tier is free for non-commercial use but allows only 1000
// calls a month, so everything here is built around one cheap location sweep rather than a
// lookup per artist, and performers are matched to the library afterwards by name.
//
// It used to ask for `expandExternalIdentifiers`, which put a MusicBrainz id on every performer
// and let the match be exact. JamBase moved that parameter to its paid Startup plan in November
// 2026, and from then every sweep failed outright — the page kept showing a cache two weeks old.
// Dropping the parameter alone would have been worse: the matching keyed only on those ids, so
// a sweep would have "succeeded" and found nothing. Name matching, and its guard for names short
// enough to collide, is in store.tsx.

const BASE_URL = 'https://api.data.jambase.com/v3';
const KEY_NAME = 'JAMBASE_API_KEY';
const PAGE_SIZE = 100;
/** Stop a runaway sweep; a wide radius over a long window can be many pages. */
const MAX_PAGES = 40;

export function getApiKey(): string | undefined {
  return readEnvValue(KEY_NAME);
}

export function apiKeyHelp(): string {
  return `Add ${KEY_NAME}=... to .env.local (dev) or data/.env (packaged). ` +
    'A free Developer key comes from data.jambase.com.';
}

export class ConcertApiError extends Error {
  public status: number;
  /**
   * Calls a failed sweep had already made, the failing one included. They count against the
   * month whether or not the sweep finished; dropping them let a run of failures spend the
   * budget unseen.
   */
  public calls: number = 0;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface Performer {
  name?: string;
  /** JamBase's own genre slugs: `indie`, `rock`, `hip-hop-rap`, `rhythm-and-blues-soul`, `edm`. */
  genre?: string[];
}

interface EventLocation {
  name?: string;
  address?: {
    addressLocality?: string;
    addressRegion?: {alternateName?: string; name?: string};
  };
  geo?: {latitude?: number; longitude?: number};
}

interface RawEvent {
  identifier?: string;
  name?: string;
  startDate?: string;
  url?: string;
  offers?: Array<{url?: string}>;
  location?: EventLocation;
  performer?: Performer[];
}

interface EventsResponse {
  pagination?: {page?: number; totalPages?: number; totalItems?: number};
  events?: RawEvent[];
}

/** One name on the bill, with what JamBase says they play. */
export interface FetchedPerformer {
  name: string;
  genres: string[];
}

/** An event plus everyone on the bill, before library matching. */
export interface FetchedEvent {
  concert: Omit<Concert, 'artistIds'>;
  performers: FetchedPerformer[];
}

export interface SweepResult {
  events: FetchedEvent[];
  calls: number;
  totalItems: number;
}

/**
 * The query range is in local days, as the events are.
 *
 * `toISOString()` would make an evening sweep ask for events from tomorrow, quietly dropping
 * tonight's shows from the cache.
 */
function iso(date: Date): string {
  return localDayKey(date);
}

function performersOf(performers: Performer[]): FetchedPerformer[] {
  return performers
    .filter((performer) => performer.name)
    .map((performer) => ({genres: performer.genre || [], name: performer.name as string}));
}

function toConcert(raw: RawEvent): Omit<Concert, 'artistIds'> | undefined {
  if (!raw.identifier || !raw.startDate) {
    return undefined;
  }
  const location = raw.location || {};
  const address = location.address || {};
  const region = address.addressRegion || {};
  const offer = (raw.offers || []).find((o) => o.url);
  return {
    city: address.addressLocality || '',
    date: raw.startDate,
    id: raw.identifier,
    lat: location.geo && location.geo.latitude,
    lon: location.geo && location.geo.longitude,
    name: raw.name || '',
    region: region.alternateName || region.name || '',
    url: (offer && offer.url) || raw.url,
    venue: location.name || '',
  };
}

async function getPage(url: string, key: string): Promise<EventsResponse> {
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${key}`,
    },
  });
  const text = await res.text();
  if (!res.ok) {
    let detail = text;
    try {
      const parsed = JSON.parse(text) as {detail?: string; title?: string};
      detail = parsed.detail || parsed.title || text;
    } catch (err) {
      // keep the raw body
    }
    throw new ConcertApiError(res.status, detail);
  }
  return JSON.parse(text) as EventsResponse;
}

/**
 * Precise location from the OS. On macOS this reaches CoreLocation, which resolves nearby wifi
 * through Apple rather than Google — but only once the bundle declares
 * NSLocationWhenInUseUsageDescription (see the mac build config) and the user has granted
 * Location Services. It fails cleanly everywhere else, so callers fall back to IP.
 */
export function locateByDevice(timeoutMs: number = 9000): Promise<CityResult> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new ConcertApiError(0, 'This build has no geolocation support.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({
        label: 'Current location',
        lat: position.coords.latitude,
        lon: position.coords.longitude,
      }),
      (error) => reject(new ConcertApiError(0, error.message || 'Location unavailable')),
      {enableHighAccuracy: false, maximumAge: 10 * 60 * 1000, timeout: timeoutMs},
    );
  });
}

/**
 * Approximate location from the connection's IP. JamBase's own geoIp parameter reports its
 * servers rather than the caller, so this asks a geolocation service directly. Accuracy is
 * ISP-level — a few miles — which is fine for centring a 25-mile radius, and the city picker
 * is there for anyone who wants it exact.
 */
export async function locateByIp(): Promise<CityResult> {
  const providers = [
    {
      parse: (d: Record<string, unknown>) => ({
        label: `${d.city || 'Here'}, ${d.region_code || d.region || ''}`.replace(/, $/, ''),
        lat: Number(d.latitude),
        lon: Number(d.longitude),
      }),
      url: 'https://ipapi.co/json/',
    },
    {
      parse: (d: Record<string, unknown>) => ({
        label: `${d.city || 'Here'}, ${d.region || ''}`.replace(/, $/, ''),
        lat: Number(d.lat),
        lon: Number(d.lon),
      }),
      url: 'http://ip-api.com/json/?fields=status,city,region,lat,lon',
    },
  ];
  let lastError = 'Could not work out where you are.';
  for (const provider of providers) {
    try {
      const res = await fetch(provider.url);
      if (!res.ok) {
        lastError = `Location lookup failed (${res.status})`;
        continue;
      }
      const parsed = provider.parse(JSON.parse(await res.text()) as Record<string, unknown>);
      if (isFinite(parsed.lat) && isFinite(parsed.lon) && (parsed.lat !== 0 || parsed.lon !== 0)) {
        return parsed;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  throw new ConcertApiError(0, lastError);
}

export interface CityResult {
  label: string;
  lat: number;
  lon: number;
}

interface RawCity {
  name?: string;
  geo?: {latitude?: number; longitude?: number};
  address?: {addressRegion?: string; addressCountry?: string};
}

/** Looks up candidate cities by name, so the listener can pick where "near me" means. */
export async function searchCities(name: string): Promise<CityResult[]> {
  const key = getApiKey();
  if (!key) {
    throw new ConcertApiError(401, `No ${KEY_NAME} found. ${apiKeyHelp()}`);
  }
  const url = `${BASE_URL}/geographies/cities?geoCityName=${encodeURIComponent(name)}&perPage=10`;
  const res = await fetch(url, {
    headers: {Accept: 'application/json', Authorization: `Bearer ${key}`},
  });
  if (!res.ok) {
    throw new ConcertApiError(res.status, `City search failed (${res.status})`);
  }
  const body = JSON.parse(await res.text()) as {cities?: RawCity[]};
  return (body.cities || [])
    .filter((city) => city.geo && city.geo.latitude !== undefined && city.geo.longitude !== undefined)
    .map((city) => {
      const address = city.address || {};
      // regions arrive as ISO codes like "US-NY"; the suffix is the useful half
      const region = (address.addressRegion || '').split('-').pop() || '';
      const country = address.addressCountry || '';
      const place = [city.name, region || country].filter(Boolean).join(', ');
      return {
        label: place,
        lat: (city.geo as {latitude: number}).latitude,
        lon: (city.geo as {longitude: number}).longitude,
      };
    });
}

/**
 * Pages through every music event near `location` in its window. Returns the raw events with
 * their performers' MusicBrainz ids; matching against the library happens separately so it can
 * be re-run without spending calls.
 */
export async function sweep(
  location: ConcertLocation,
  onProgress?: (page: number, totalPages: number) => void,
): Promise<SweepResult> {
  const key = getApiKey();
  if (!key) {
    throw new ConcertApiError(401, `No ${KEY_NAME} found. ${apiKeyHelp()}`);
  }
  const from = new Date();
  const to = new Date(from.getTime() + location.windowDays * 24 * 60 * 60 * 1000);
  const base = `${BASE_URL}/events?geoLatitude=${location.lat}&geoLongitude=${location.lon}` +
    `&geoRadiusAmount=${location.radiusMiles}&geoRadiusUnits=mi` +
    `&eventDateFrom=${iso(from)}&eventDateTo=${iso(to)}` +
    `&perPage=${PAGE_SIZE}`;

  const events: FetchedEvent[] = [];
  let calls = 0;
  let totalItems = 0;
  let page = 1;
  let totalPages = 1;
  while (page <= totalPages && page <= MAX_PAGES) {
    calls++;
    let body;
    try {
      body = await getPage(`${base}&page=${page}`, key);
    } catch (err) {
      const failure = err instanceof ConcertApiError ? err : new ConcertApiError(0, String(err));
      failure.calls = calls;
      throw failure;
    }
    const pagination = body.pagination || {};
    totalPages = pagination.totalPages || 1;
    totalItems = pagination.totalItems || 0;
    if (onProgress) {
      onProgress(page, Math.min(totalPages, MAX_PAGES));
    }
    (body.events || []).forEach((raw) => {
      const concert = toConcert(raw);
      const performers = performersOf(raw.performer || []);
      if (concert && performers.length) {
        events.push({concert, performers});
      }
    });
    page++;
  }
  return {calls, events, totalItems};
}
