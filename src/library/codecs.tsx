import {execFile} from 'child_process';
import path from 'path';

/**
 * Which audio files MyMusic can actually play.
 *
 * Playback is Chromium's <audio>, which decodes MP3, AAC, FLAC, WAV, Ogg and Opus — and not
 * Apple Lossless, though iTunes and Apple Music do, so a lossless rip looks perfectly fine
 * everywhere except here. 68 tracks in the library were ALAC; each failed to load, was skipped
 * past, and was counted as a skip. They were found only by ear.
 */

/** Codecs (as `afinfo` names them) inside an otherwise playable container that Chromium cannot decode. */
const UNPLAYABLE_CODECS: Record<string, string> = {
  alac: 'Apple Lossless (ALAC)',
};

/** Containers Chromium cannot play whatever is inside them. */
const UNPLAYABLE_EXTENSIONS: Record<string, string> = {
  '.aif': 'AIFF',
  '.aifc': 'AIFF',
  '.aiff': 'AIFF',
  '.m4p': 'protected iTunes audio (DRM)',
  '.wma': 'Windows Media Audio',
};

/** Containers that may hold ALAC as easily as AAC, so only probing the file says which. */
const NEEDS_PROBE = /\.(m4a|m4b|mp4|caf)$/i;

/** Whether a file's playability depends on what is inside it rather than on its name. */
export function needsProbe(filePath: string): boolean {
  return NEEDS_PROBE.test(filePath);
}

/** Why a file cannot be played, or undefined when it can (or nothing says it cannot). */
export function unplayableReason(filePath: string, format?: string): string | undefined {
  const byExtension = UNPLAYABLE_EXTENSIONS[path.extname(filePath).toLowerCase()];
  if (byExtension) {
    return byExtension;
  }
  return format ? UNPLAYABLE_CODECS[format] : undefined;
}

/** The codec from `afinfo` output: `Data format:     2 ch,  44100 Hz, alac (0x00000001) …` → "alac". */
export function parseAfinfoFormat(output: string): string | undefined {
  const match = output.match(/Data format:\s+.*?Hz,\s*(\S+)/);
  return match ? match[1] : undefined;
}

/** Reads a file's codec with macOS's `afinfo`; undefined when it cannot tell. Never rejects. */
export function probeFormat(filePath: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile('afinfo', [filePath], {timeout: 10000}, (err, stdout) => {
      resolve(err ? undefined : parseAfinfoFormat(String(stdout)));
    });
  });
}

/** For a set of files about to be imported: the ones that will not play, and why. */
export async function findUnplayable<T extends {path: string}>(files: T[]): Promise<Array<{file: T; reason: string}>> {
  const found: Array<{file: T; reason: string}> = [];
  for (const file of files) {
    const reason = unplayableReason(file.path, needsProbe(file.path) ? await probeFormat(file.path) : undefined);
    if (reason) {
      found.push({file, reason});
    }
  }
  return found;
}
