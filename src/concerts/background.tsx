import {LibraryState} from '../redux/actionTypes';
import {notifyRefreshed, setUnseenCount} from './alerts';
import {getApiKey} from './api';
import {externalEffectsAllowed} from '../devSafety';
import {budgetRemaining, isStale, loadCache, matchableArtists, refreshConcerts} from './store';
import {ConcertCache} from './types';

/** How long after a failed refresh before the background tries again. */
export const RETRY_AFTER_FAILURE_MS = 6 * 60 * 60 * 1000;
/** How often it looks; it only spends calls when the cache is a day old. */
const CHECK_EVERY_MS = 60 * 60 * 1000;
/** After launch, so the first sweep does not compete with loading the library. */
const FIRST_CHECK_MS = 2 * 60 * 1000;

/**
 * Whether the background should sweep now. A day old, with budget left — and if the last attempt
 * failed, not again for a while: the tab only retried when it was opened, but an hourly check
 * would otherwise hammer a broken API all day, and each attempt costs a call.
 */
export function backgroundRefreshDue(cache: ConcertCache, now: number = Date.now()): boolean {
  if (!isStale(cache, now) || budgetRemaining(cache) <= 0) {
    return false;
  }
  return !cache.error || !cache.lastAttemptAt || now - cache.lastAttemptAt >= RETRY_AFTER_FAILURE_MS;
}

/**
 * Keeps concerts current whether or not the tab is ever opened. The tab used to be the only thing
 * that refreshed, so the sidebar's newly-announced count, the 🎟️ beside a playing artist and the
 * DJ's view of upcoming shows all stood still between visits. Checks shortly after launch and then
 * hourly, sweeping when the cache is a day old, so it is once a day however long the app runs or
 * the laptop sleeps. New shows land in the sidebar count. Not in a development copy (devSafety).
 */
export function startConcertRefresher(getLibrary: () => LibraryState): () => void {
  const check = (): void => {
    if (!getApiKey() || !externalEffectsAllowed('concerts') || !backgroundRefreshDue(loadCache())) {
      return;
    }
    refreshConcerts(matchableArtists(getLibrary())).then((cache) => {
      setUnseenCount(cache.unseen.length);
      notifyRefreshed(cache);
    }, () => undefined);
  };
  const first = window.setTimeout(check, FIRST_CHECK_MS);
  const every = window.setInterval(check, CHECK_EVERY_MS);
  return () => {
    window.clearTimeout(first);
    window.clearInterval(every);
  };
}
