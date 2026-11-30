import {Track} from '../redux/actionTypes';
import {atomicSave} from './atomicSave';
import {needsProbe, probeFormat, unplayableReason} from './codecs';
import {DATA_DIR} from '../constants';
import fs from 'fs';
import {normalizeTrackPath} from '../backup/musicBackup';

/**
 * Which tracks in the library cannot be played, for the Stats page's Library health.
 *
 * Runs in the background after launch. Only files whose name cannot settle it are probed — the
 * ~1,900 `.m4a`s, which may be AAC or Apple Lossless — and each answer is cached by size and
 * modification time in `codec-cache.json`, so after the first scan a launch probes only files
 * that are new or have changed. Probing is `afinfo`, a few at a time, off the main thread.
 */

const CACHE_FILE = () => `${DATA_DIR}/codec-cache.json`;
const CONCURRENCY = 4;

interface CacheEntry {
  size: number;
  mtimeMs: number;
  format?: string;
}

export interface UnplayableTrack {
  id: string;
  name: string;
  reason: string;
}

export interface PlayabilityState {
  scanning: boolean;
  checkedAt?: number;
  unplayable: UnplayableTrack[];
}

let state: PlayabilityState = {scanning: false, unplayable: []};
const listeners: Array<() => void> = [];

export function playability(): PlayabilityState {
  return state;
}

export function subscribePlayability(listener: () => void): () => void {
  listeners.push(listener);
  return () => {
    const index = listeners.indexOf(listener);
    if (index >= 0) {
      listeners.splice(index, 1);
    }
  };
}

function update(next: PlayabilityState): void {
  state = next;
  listeners.slice().forEach((listener) => listener());
}

function loadCache(): Record<string, CacheEntry> {
  try {
    return JSON.parse(fs.readFileSync(CACHE_FILE(), 'utf8'));
  } catch (err) {
    return {};
  }
}

/** Checks every track; resolves with the unplayable ones. Never rejects. */
export async function scanPlayability(tracks: Track[]): Promise<UnplayableTrack[]> {
  update({...state, scanning: true});
  const cache = loadCache();
  const unplayable: UnplayableTrack[] = [];
  const queue = tracks.filter((track) => track.filePath);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < queue.length) {
      const track = queue[next++];
      const filePath = normalizeTrackPath(track.filePath);
      let format: string | undefined;
      if (needsProbe(filePath)) {
        try {
          const stat = await fs.promises.stat(filePath);
          const cached = cache[filePath];
          if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) {
            format = cached.format;
          } else {
            format = await probeFormat(filePath);
            cache[filePath] = {format, mtimeMs: stat.mtimeMs, size: stat.size};
          }
        } catch (err) {
          continue;
        }
      }
      const reason = unplayableReason(filePath, format);
      if (reason) {
        unplayable.push({id: track.id, name: track.name, reason});
      }
    }
  };
  await Promise.all(Array.from({length: CONCURRENCY}, worker));
  // awaited, so the cache is on disk before anyone is told the scan is done
  await atomicSave(CACHE_FILE(), JSON.stringify(cache)).catch(() => undefined);
  update({checkedAt: Date.now(), scanning: false, unplayable});
  return unplayable;
}
