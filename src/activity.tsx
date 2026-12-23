/**
 * Background work in progress, for the sidebar's indicators: "Concerts ⟳" while a sweep is out,
 * "New Releases ⟳" while MusicBrainz is being asked. Set only around the network work itself, so
 * a refresh that finds its cache still fresh never flashes it. Outside Redux like the unseen
 * counts beside it (`concerts/alerts.tsx`), since nothing but the sidebar cares.
 */
export type Activity = 'concerts' | 'releases';

const busy: Partial<Record<Activity, boolean>> = {};
const listeners: Array<() => void> = [];

export function isBusy(activity: Activity): boolean {
  return !!busy[activity];
}

export function setBusy(activity: Activity, value: boolean): void {
  if (!!busy[activity] === value) {
    return;
  }
  busy[activity] = value;
  listeners.slice().forEach((listener) => listener());
}

/** Around a piece of work: busy until it settles, however it settles. */
export async function whileBusy<T>(activity: Activity, work: () => Promise<T>): Promise<T> {
  setBusy(activity, true);
  try {
    return await work();
  } finally {
    setBusy(activity, false);
  }
}

export function subscribeBusy(listener: () => void): () => void {
  listeners.push(listener);
  return () => {
    const i = listeners.indexOf(listener);
    if (i >= 0) {
      listeners.splice(i, 1);
    }
  };
}
