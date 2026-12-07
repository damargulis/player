import {Track, TrackInfo} from '../redux/actionTypes';
import url from 'url';

/**
 * Track lengths that the import failed to read.
 *
 * Drag-and-drop imports take the length from `musicmetadata`, and in the app's build (the
 * library's browser version, which webpack picks) it sometimes gives none for an MP3 — 45 tracks
 * across four albums were stored as 0 or null, while the same files read fine from Node. The
 * dependable source is the player itself: Chromium's decoder, which is what plays the file. It
 * fills gaps at import, when a track plays, and for any left in the library after launch.
 */

/** A track whose length was never read: 0, null (NaN on import, saved as null) or missing. */
export function needsDuration(track: Pick<Track, 'duration'>): boolean {
  return !(typeof track.duration === 'number' && track.duration > 0);
}

/** A file URL for an <audio> element, from a stored file URL or a plain path. */
function toFileUrl(fileUrlOrPath: string): string {
  return fileUrlOrPath.startsWith('file://') ? fileUrlOrPath : url.pathToFileURL(fileUrlOrPath).href;
}

/**
 * The length in milliseconds as Chromium reads it, or undefined when it cannot. Loads metadata
 * only, muted, and gives up after a few seconds. Never rejects.
 */
export function probeDuration(fileUrlOrPath: string, timeoutMs: number = 8000): Promise<number | undefined> {
  return new Promise((resolve) => {
    const audio = new Audio();
    audio.muted = true;
    audio.preload = 'metadata';
    const done = (value?: number) => {
      window.clearTimeout(timer);
      audio.removeAttribute('src');
      audio.load();
      resolve(value);
    };
    const timer = window.setTimeout(() => done(undefined), timeoutMs);
    audio.addEventListener('loadedmetadata', () => {
      done(isFinite(audio.duration) && audio.duration > 0 ? Math.round(audio.duration * 1000) : undefined);
    });
    audio.addEventListener('error', () => done(undefined));
    audio.src = toFileUrl(fileUrlOrPath);
  });
}

/**
 * Lengths for every track that lacks one, as a single update. One at a time: there are few of
 * them, and the work is the decoder's, on the thread that is also playing music.
 */
export async function backfillDurations(
  tracks: Track[],
  probe: (fileUrl: string) => Promise<number | undefined> = probeDuration,
): Promise<Record<string, TrackInfo>> {
  const updates: Record<string, TrackInfo> = {};
  for (const track of tracks) {
    if (needsDuration(track) && track.filePath) {
      const duration = await probe(track.filePath);
      if (duration) {
        updates[track.id] = {duration};
      }
    }
  }
  return updates;
}
