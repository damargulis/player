import {backgroundRefreshDue, RETRY_AFTER_FAILURE_MS} from "./background";
import {loadCache, REFRESH_INTERVAL_MS, refreshConcerts, saveCache} from "./store";
import {emptyCache} from "./types";

const DAY = REFRESH_INTERVAL_MS;
const NOW = Date.now();

/**
 * The tab was the only thing that refreshed concerts, so nothing new arrived between visits. A
 * background check now sweeps once a day — and must neither double-spend with the tab nor hammer
 * a failing API every hour, since each attempt costs a call from a 1,000-a-month budget.
 */
describe("backgroundRefreshDue", () => {
  const cache = (over) => ({...emptyCache(), ...over});

  it("sweeps a day-old cache, and leaves a fresh one alone", () => {
    expect(backgroundRefreshDue(cache({fetchedAt: NOW - DAY - 1}), NOW)).toBe(true);
    expect(backgroundRefreshDue(cache({fetchedAt: NOW - 1000}), NOW)).toBe(false);
    expect(backgroundRefreshDue(cache({}), NOW)).toBe(true);
  });

  it("waits after a failure instead of retrying every hour", () => {
    const failed = cache({error: "503", fetchedAt: NOW - 3 * DAY, lastAttemptAt: NOW - 60 * 60 * 1000});
    expect(backgroundRefreshDue(failed, NOW)).toBe(false);
    expect(backgroundRefreshDue({...failed, lastAttemptAt: NOW - RETRY_AFTER_FAILURE_MS}, NOW)).toBe(true);
  });

  it("stops when the month's budget is spent", () => {
    const spent = cache({fetchedAt: NOW - 2 * DAY});
    spent.usage = {...spent.usage, calls: 100000};
    expect(backgroundRefreshDue(spent, NOW)).toBe(false);
  });
});

describe("refreshConcerts", () => {
  const realFetch = window.fetch;
  let requests;
  beforeAll(() => {
    process.env.JAMBASE_API_KEY = process.env.JAMBASE_API_KEY || "test-key";
  });
  beforeEach(() => {
    requests = 0;
    saveCache(emptyCache());
  });
  afterEach(() => {
    window.fetch = global.fetch = realFetch;
  });

  it("lets a second caller join the sweep already running instead of starting another", async () => {
    window.fetch = global.fetch = () => {
      requests++;
      return new Promise((resolve) => setTimeout(() => resolve(new Response(JSON.stringify(
        {events: [], pagination: {totalItems: 0, totalPages: 1}}), {status: 200})), 20));
    };
    const [a, b] = await Promise.all([refreshConcerts([], {force: true}), refreshConcerts([], {force: true})]);
    expect(requests).toBe(1);
    expect(a).toBe(b);
    expect(loadCache().usage.calls).toBe(1);
  });

  it("counts the calls of a sweep that failed, and records the attempt", async () => {
    window.fetch = global.fetch = () => {
      requests++;
      return Promise.resolve(new Response(JSON.stringify({title: "Service Unavailable"}), {status: 503}));
    };
    const cache = await refreshConcerts([], {force: true});
    expect(cache.error).toBe("Service Unavailable");
    expect(cache.usage.calls).toBe(1);
    expect(cache.lastAttemptAt).toBeGreaterThan(NOW - 1000);
    expect(backgroundRefreshDue(cache)).toBe(false);
  });
});
