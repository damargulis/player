import path from 'path';

/**
 * Of the files being imported, the ones inside the Downloads folder.
 *
 * The library links each track to its file where it is — nothing is copied — so a track imported
 * from Downloads is lost the day Downloads gets cleaned out. 98 tracks across 10 albums were
 * found living there. Only audio files are considered, as only they are imported.
 */
export function inDownloads<T extends {path: string; type: string}>(files: T[], downloads: string): T[] {
  const root = path.resolve(downloads) + path.sep;
  return files.filter((file) => file.type.split('/')[0] === 'audio' && path.resolve(file.path).startsWith(root));
}

/** The confirmation's detail: which folders they are in, so it is clear what to move. */
export function describeDownloads(files: Array<{path: string}>, downloads: string, shown: number = 5): string {
  const folders = Array.from(new Set(files.map((file) => {
    const relative = path.relative(downloads, path.dirname(file.path));
    return relative ? relative.split(path.sep)[0] : '(loose in Downloads)';
  })));
  const listed = folders.slice(0, shown).join('\n');
  return folders.length > shown ? `${listed}\n…and ${folders.length - shown} more` : listed;
}
