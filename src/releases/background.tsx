import {LibraryState} from '../redux/actionTypes';
import {notifyRefreshed, setUnseenCount} from './alerts';
import {externalEffectsAllowed} from '../devSafety';
import {isStale, loadCache, refreshReleases} from './store';
import {ReleaseCache} from './types';

/** How long after a failed or partial refresh before the background tries again. */
export const RETRY_AFTER_FAILURE_MS = 6 * 60 * 60 * 1000;
/** How often it looks; it only reaches MusicBrainz when the cache is a day old. */
const CHECK_EVERY_MS = 60 * 60 * 1000;
/** After launch, and a minute after the concerts check, so neither competes with loading. */
const FIRST_CHECK_MS = 3 * 60 * 1000;

/** A day old — and if the last attempt failed, not again for a while. */
export function backgroundRefreshDue(cache: ReleaseCache, now: number = Date.now()): boolean {
  if (!isStale(cache, now)) {
    return false;
  }
  return !cache.error || !cache.lastAttemptAt || now - cache.lastAttemptAt >= RETRY_AFTER_FAILURE_MS;
}

/**
 * Checks for new records once a day whether or not the page is opened, the same way concerts are
 * kept current. New ones land in the sidebar count. Not in a development copy (devSafety).
 */
export function startReleaseRefresher(getLibrary: () => LibraryState): () => void {
  const check = (): void => {
    if (!externalEffectsAllowed('releases') || !backgroundRefreshDue(loadCache())) {
      return;
    }
    refreshReleases(getLibrary()).then((cache) => {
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
