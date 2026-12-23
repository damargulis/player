/** A new or announced album or EP by an artist in the library. */
export interface Release {
  /** MusicBrainz release-group id, stable across refreshes. */
  id: string;
  title: string;
  /** "Album", "EP" or "Single". */
  type: string;
  /** `first-release-date` as MusicBrainz gives it: "2026-11-19", "2026-11" or "2027". */
  date: string;
  /** Library artists credited on it. */
  artistIds: string[];
  /** The whole credit as MusicBrainz writes it, e.g. "Kendrick Lamar & SZA". */
  credit: string;
  /** The record's own Bandcamp page, when MusicBrainz links one. */
  bandcamp?: string;
  /** Its iTunes Store and Qobuz download pages, when MusicBrainz files them as purchases. */
  apple?: string;
  qobuz?: string;
  /** When its links were last looked up; one without a Bandcamp page is looked at again weekly. */
  linksCheckedAt?: number;
  /** `LINKS_VERSION` when they were; an older one is looked up again. */
  linksVersion?: number;
}

/** An artist's Bandcamp page, or that they had none when last asked. */
export interface ArtistLink {
  url?: string;
  checkedAt: number;
}

export interface ReleaseCache {
  /** epoch ms of the last refresh that checked every artist. */
  fetchedAt?: number;
  /** When a refresh last went out, whether or not it worked: the background retry waits on it. */
  lastAttemptAt?: number;
  /** Whether any refresh has ever got through. Until one has, nothing is flagged as new. */
  initialized?: boolean;
  /** Set when the last refresh failed in whole or in part, so the page can say why. */
  error?: string;
  releases: Release[];
  /** Artists' Bandcamp pages by MusicBrainz artist id, for records without one of their own. */
  artistBandcamp?: Record<string, ArtistLink>;
  /** Releases that have appeared since the listener last opened the page. */
  unseen: string[];
}

export function emptyCache(): ReleaseCache {
  return {releases: [], unseen: []};
}
