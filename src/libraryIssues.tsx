import {Album, Artist, LibraryState} from './redux/actionTypes';
import {ExtensionError} from './extensions/errors';

/**
 * What can be wrong with an album or artist, for the Stats page's "Free of errors and warnings"
 * and the lists it opens. One definition for both, so a row's count and the list behind it
 * cannot disagree.
 *
 * Errors are `entity.errors` (`extensions/errors.tsx`). Warnings are the per-track hints an
 * album page offers to accept — a title the sources spell differently, featured artists missing
 * from the credit (`Track.warning`) — counted against the album, which is where they are seen
 * and dealt with.
 */

export type IssueEntity = 'album' | 'artist';

/** Any issue at all: the "clean" row. */
export const ANY_ISSUE = 'any';
export const TITLE_WARNING = 'warning:title';
export const FEATURING_WARNING = 'warning:featuring';

const LABELS: Record<string, string> = {
  [ExtensionError.ALBUM_ART]: 'No album art',
  [ExtensionError.GENRE]: 'No genres',
  [ExtensionError.LOOKUP]: 'Lookup failed',
  [ExtensionError.NO_MATCH]: 'No match',
  [ExtensionError.PARSER]: 'Parser error',
  [ExtensionError.PIC]: 'No picture',
  [ExtensionError.TRACK]: 'Track count differs',
  [ExtensionError.TRACKLIST]: 'Unreadable tracklist',
  [ExtensionError.YEAR]: 'No year',
  [TITLE_WARNING]: 'Track titles differ',
  [FEATURING_WARNING]: 'Featured artists missing',
};

export function issueLabel(issue: string): string {
  return LABELS[issue] || issue;
}

export function isWarning(issue: string): boolean {
  return issue === TITLE_WARNING || issue === FEATURING_WARNING;
}

/** An album's issues: its errors, then a warning for each kind any of its tracks carries. */
export function albumIssues(album: Album, tracks: LibraryState['tracks']): string[] {
  const issues = (album.errors || []).slice();
  let title = false;
  let featuring = false;
  album.trackIds.forEach((id) => {
    const warning = tracks[id] && tracks[id].warning;
    title = title || !!(warning && warning.name);
    featuring = featuring || !!(warning && warning.featuring && warning.featuring.length);
  });
  if (title) {
    issues.push(TITLE_WARNING);
  }
  if (featuring) {
    issues.push(FEATURING_WARNING);
  }
  return issues;
}

export function artistIssues(artist: Artist): string[] {
  return (artist.errors || []).slice();
}

export function issuesOf(entity: IssueEntity, item: Album | Artist, tracks: LibraryState['tracks']): string[] {
  return entity === 'album' ? albumIssues(item as Album, tracks) : artistIssues(item as Artist);
}

export function hasIssue(issues: string[], issue: string): boolean {
  return issue === ANY_ISSUE ? issues.length > 0 : issues.indexOf(issue) >= 0;
}

/** The albums or artists with an issue, for the list a Stats row opens. */
export function withIssue(library: Pick<LibraryState, 'albums' | 'artists' | 'tracks'>, entity: IssueEntity,
                          issue: string): Array<Album | Artist> {
  const items: Array<Album | Artist> = Object.values(entity === 'album' ? library.albums : library.artists);
  return items.filter((item) => hasIssue(issuesOf(entity, item, library.tracks), issue));
}
