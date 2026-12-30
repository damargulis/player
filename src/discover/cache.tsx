import {atomicSave} from '../library/atomicSave';
import {DATA_DIR} from '../constants';
import fs from 'fs';
import {DiscoverItem, WidgetDefinition, WidgetSettings} from './types';

/**
 * Each widget instance's last fetch, in `DATA_DIR/discover-cache.json`, so opening the tab shows
 * what was there at once and only reaches the network when a widget's items have aged out
 * (`maxAgeMs`, 6h unless the widget says) or its settings changed. Refresh forces it.
 */

const CACHE_FILE = () => `${DATA_DIR}/discover-cache.json`;
export const DEFAULT_MAX_AGE_MS = 6 * 60 * 60 * 1000;
/**
 * How long a fetch may run before the widget gives up on it. A fetch that never settled used to
 * leave its widget on "Loading…" until the app restarted, since every later load joins the one in
 * flight — Similar artists did, for hours, while MusicBrainz was refusing two requests in three.
 */
export const FETCH_DEADLINE_MS = 20 * 60 * 1000;

/** `work`, or a rejection once `ms` have passed. The work itself is not cancelled; it is ignored. */
export function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('This took too long; it will be tried again on the next refresh.')),
      ms);
    work.then((value) => {
      clearTimeout(timer);
      resolve(value);
    }, (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

export interface WidgetCache {
  fetchedAt?: number;
  items: DiscoverItem[];
  /** The settings the items were fetched with; different settings mean a fresh fetch. */
  settingsKey?: string;
  error?: string;
}

let cache: Record<string, WidgetCache> | undefined;

function all(): Record<string, WidgetCache> {
  if (!cache) {
    try {
      cache = JSON.parse(fs.readFileSync(CACHE_FILE(), 'utf8'));
    } catch (err) {
      cache = {};
    }
  }
  return cache as Record<string, WidgetCache>;
}

export function cachedItems(instanceId: string): WidgetCache {
  return all()[instanceId] || {items: []};
}

const listeners: Array<() => void> = [];

/** Told whenever any widget's items change, for a widget built from the others' (Critics' consensus). */
export function subscribeCache(listener: () => void): () => void {
  listeners.push(listener);
  return () => {
    const i = listeners.indexOf(listener);
    if (i >= 0) {
      listeners.splice(i, 1);
    }
  };
}

function store(instanceId: string, entry: WidgetCache): void {
  all()[instanceId] = entry;
  listeners.slice().forEach((listener) => listener());
  atomicSave(CACHE_FILE(), JSON.stringify(all())).catch(() => undefined);
}

/** Drops a removed widget's items. */
export function forget(instanceId: string): void {
  delete all()[instanceId];
  atomicSave(CACHE_FILE(), JSON.stringify(all())).catch(() => undefined);
}

export function isFresh(entry: WidgetCache, definition: WidgetDefinition, settings: WidgetSettings,
                        now: number = Date.now()): boolean {
  return !!entry.fetchedAt && entry.settingsKey === JSON.stringify(settings) &&
    now - entry.fetchedAt < (definition.maxAgeMs || DEFAULT_MAX_AGE_MS);
}

const inFlight: Record<string, Promise<WidgetCache>> = {};

/**
 * The instance's items, fetching when stale or forced. One fetch per instance at a time. A
 * failure keeps the last good items and records the error beside them.
 */
export function loadItems(instanceId: string, definition: WidgetDefinition, settings: WidgetSettings,
                          force: boolean = false): Promise<WidgetCache> {
  const entry = cachedItems(instanceId);
  if (!definition.fetch || (!force && isFresh(entry, definition, settings))) {
    return Promise.resolve(entry);
  }
  if (!inFlight[instanceId]) {
    const fetchItems = definition.fetch;
    inFlight[instanceId] = withDeadline(fetchItems(settings), FETCH_DEADLINE_MS).then((items) => {
      const next = {fetchedAt: Date.now(), items, settingsKey: JSON.stringify(settings)};
      store(instanceId, next);
      return next;
    }, (err) => {
      const next = {...entry, error: err instanceof Error ? err.message : String(err)};
      store(instanceId, next);
      return next;
    }).then((result) => {
      delete inFlight[instanceId];
      return result;
    });
  }
  return inFlight[instanceId];
}
