import {loadCache} from './store';
import {ConcertCache} from './types';

/**
 * How many newly announced shows are waiting, shared between the sidebar badge and the
 * concerts tab. Kept here rather than in Redux because it is derived from a file on disk,
 * not from library state, and only two components care.
 */
let count: number | undefined;
const listeners: Array<() => void> = [];

export function unseenCount(): number {
  if (count === undefined) {
    // read lazily so the badge is right on launch without the tab ever being opened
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

/**
 * A background refresh finished. The tab subscribes so an open (or hidden-but-mounted) tab shows
 * the new data instead of the cache it loaded when it was opened.
 */
const refreshListeners: Array<(cache: ConcertCache) => void> = [];

export function notifyRefreshed(cache: ConcertCache): void {
  refreshListeners.slice().forEach((listener) => listener(cache));
}

export function subscribeRefreshed(listener: (cache: ConcertCache) => void): () => void {
  refreshListeners.push(listener);
  return () => {
    const i = refreshListeners.indexOf(listener);
    if (i >= 0) {
      refreshListeners.splice(i, 1);
    }
  };
}

export function subscribeUnseen(listener: () => void): () => void {
  listeners.push(listener);
  return () => {
    const i = listeners.indexOf(listener);
    if (i >= 0) {
      listeners.splice(i, 1);
    }
  };
}
