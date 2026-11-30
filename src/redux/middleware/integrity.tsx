import {IS_DEV, IS_TEST} from '../../constants';
import {findProblems} from '../../library/integrity';
import {Action, Dispatch, MiddlewareAPI} from 'redux';

/**
 * In development, checks the library's references after every action that changed it, and names
 * the action that broke them. The artist created without its id would have been reported here the
 * moment Accept ran, rather than found days later as pages that crashed on every visit.
 *
 * Development only: a full check is tens of milliseconds over this library. Actions that leave the
 * library alone — `timeupdate`, four a second — are skipped by identity, so playback costs nothing.
 */
export function checkAfter(before: unknown, after: {library: unknown}, actionType: string,
                           report: (message: string, problems: unknown[]) => void): void {
  if (before === after.library) {
    return;
  }
  const problems = findProblems(after.library as Parameters<typeof findProblems>[0]);
  if (problems.length) {
    report(`Library integrity broken by ${actionType} (${problems.length} problem(s))`, problems.slice(0, 20));
  }
}

const integrity = ({getState}: MiddlewareAPI) => (next: Dispatch) => (action: Action) => {
  if (!IS_DEV || IS_TEST) {
    return next(action);
  }
  const before = getState().library;
  const result = next(action);
  // tslint:disable-next-line no-console
  checkAfter(before, getState(), String(action.type), (message, problems) => console.error(message, problems));
  return result;
};

export default integrity;
