import {loadCache} from './store';
import {ReleaseCache} from './types';

/**
 * How many new releases are waiting, shared between the sidebar and the page — the same shape as
 * `concerts/alerts.tsx`, and outside Redux for the same reason: it derives from a file on disk.
 */
let count: number | undefined;
const listeners: Array<() => void> = [];
const refreshListeners: Array<(cache: ReleaseCache) => void> = [];

export function unseenCount(): number {
  if (count === undefined) {
    // read lazily so the sidebar is right on launch without the page ever being opened
    count = loadCache().unseen.length;
  }
  return count;
}

export function setUnseenCount(next: number): void {
  if (next === count) {
    return;
  }
  count = next;
  listeners.slice().forEach((listener) => listener());
}

function subscribe<T>(list: T[], listener: T): () => void {
  list.push(listener);
  return () => {
    const i = list.indexOf(listener);
    if (i >= 0) {
      list.splice(i, 1);
    }
  };
}

export function subscribeUnseen(listener: () => void): () => void {
  return subscribe(listeners, listener);
}

/** A background refresh finished; an open (or hidden-but-mounted) page takes the new data. */
export function notifyRefreshed(cache: ReleaseCache): void {
  refreshListeners.slice().forEach((listener) => listener(cache));
}

export function subscribeRefreshed(listener: (cache: ReleaseCache) => void): () => void {
  return subscribe(refreshListeners, listener);
}
