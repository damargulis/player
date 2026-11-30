import {remote} from 'electron';

/**
 * Asks before unlinking a MusicBrainz match. Remembering it as wrong is easy to undo by hand but
 * invisible from the page, so the dialog says what will happen.
 */
export function confirmWrongMatch(kind: 'album' | 'artist'): boolean {
  return remote.dialog.showMessageBoxSync(remote.getCurrentWindow(), {
    buttons: ['Cancel', 'Unlink'],
    cancelId: 0,
    defaultId: 0,
    detail: `The MusicBrainz link is removed and remembered as wrong, so no later run picks the same ${kind} ` +
      'again. Its picture and the genres it supplied are removed too. A later run may still find a ' +
      'different, right match.',
    message: `Is this the wrong ${kind}?`,
    type: 'question',
  }) === 1;
}
