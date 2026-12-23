import {backgroundRefreshDue, RETRY_AFTER_FAILURE_MS} from "./background";
import {
  BATCH_SIZE,
  findUnseen,
  inWindow,
  isOwned,
  isUpcoming,
  loadCache,
  ownedIndex,
  refreshReleases,
  saveCache,
  toRelease,
  visibleReleases,
  WINDOW_DAYS,
} from "./store";
import {emptyCache} from "./types";
import {localDayKey} from "../utils";
import {isBusy, subscribeBusy} from "../activity";
import {recentReleaseGroupsQuery} from "../extensions/musicbrainz/api";

const NOW = new Date();
/** A date `days` from today, as MusicBrainz writes one. Never hardcoded: see CLAUDE.md. */
const day = (days) => localDayKey(new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + days));

/** Link lookups that find nothing, so refresh tests never reach the network. */
const NO_LINKS = {artistUrls: async () => [], releaseUrls: async () => []};

const mbid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

const group = (over) => ({
  "artist-credit": [{artist: {id: mbid(1)}, name: "Big Thief"}],
  "first-release-date": day(-5),
  "id": "rg-1",
  "primary-type": "Album",
  "score": 100,
  "secondary-types": [],
  "title": "Double Infinity",
  ...over,
});

describe("the release window", () => {
  it("takes the last 60 days and anything announced, by day", () => {
    expect(inWindow(day(0), NOW)).toBe(true);
    expect(inWindow(day(-WINDOW_DAYS), NOW)).toBe(true);
    expect(inWindow(day(-WINDOW_DAYS - 1), NOW)).toBe(false);
    expect(inWindow(day(30), NOW)).toBe(true);
    expect(inWindow("", NOW)).toBe(false);
  });

  it("reads partial dates generously, and a bare year only when it is a future one", () => {
    expect(inWindow(day(-5).slice(0, 7), NOW)).toBe(true);
    expect(inWindow(day(-WINDOW_DAYS - 40).slice(0, 7), NOW)).toBe(false);
    expect(inWindow(String(NOW.getFullYear()), NOW)).toBe(false);
    expect(inWindow(String(NOW.getFullYear() + 1), NOW)).toBe(true);
  });

  it("calls a release upcoming only once it is still to come", () => {
    expect(isUpcoming(day(1), NOW)).toBe(true);
    expect(isUpcoming(day(0), NOW)).toBe(false);
    expect(isUpcoming(day(-3), NOW)).toBe(false);
    expect(isUpcoming(localDayKey(NOW).slice(0, 7), NOW)).toBe(false);
    expect(isUpcoming(String(NOW.getFullYear() + 1), NOW)).toBe(true);
  });
});

describe("toRelease", () => {
  const byMbid = {[mbid(1)]: ["a1"], [mbid(2)]: ["a2"]};

  it("attributes a record to every library artist in its credit, by id", () => {
    const release = toRelease(group({
      "artist-credit": [
        {artist: {id: mbid(1)}, joinphrase: " & ", name: "Big Thief"},
        {artist: {id: mbid(2)}, joinphrase: " with ", name: "SZA"},
        {artist: {id: mbid(9)}, name: "Someone Else"},
      ],
    }), byMbid, NOW);
    expect(release.artistIds).toEqual(["a1", "a2"]);
    expect(release.credit).toBe("Big Thief & SZA with Someone Else");
  });

  it("drops what is not a new record by someone in the library", () => {
    expect(toRelease(group({"artist-credit": [{artist: {id: mbid(9)}, name: "X"}]}), byMbid, NOW)).toBeUndefined();
    expect(toRelease(group({"secondary-types": ["Live"]}), byMbid, NOW)).toBeUndefined();
    expect(toRelease(group({"primary-type": "Broadcast"}), byMbid, NOW)).toBeUndefined();
    expect(toRelease(group({"primary-type": "Single"}), byMbid, NOW).type).toBe("Single");
    expect(toRelease(group({"first-release-date": day(-200)}), byMbid, NOW)).toBeUndefined();
    expect(toRelease(group({"secondary-types": ["Mixtape/Street"]}), byMbid, NOW)).toBeDefined();
  });

  it("asks for the window and the types in the query itself", () => {
    const query = recentReleaseGroupsQuery([mbid(1), mbid(2)], "2026-01-01", ["Live", "DJ-mix"]);
    expect(query).toBe(`arid:(${mbid(1)} OR ${mbid(2)}) AND firstreleasedate:[2026-01-01 TO *]` +
      ' AND primarytype:(album OR ep OR single) AND NOT secondarytype:("live" OR "dj-mix")');
  });
});

describe("what you already own", () => {
  const library = {albums: {
    x: {artistIds: ["a1"], id: "x", mbid: "rg-owned", name: "Something Else"},
    y: {artistIds: ["a1"], id: "y", name: "Double Infinity (Deluxe)"},
  }};
  const release = (over) => ({artistIds: ["a1"], credit: "", date: day(-1), id: "rg-1", title: "T", type: "Album", ...over});

  it("matches by release-group id, or by title on the same artist ignoring a trailing edition", () => {
    const owned = ownedIndex(library);
    expect(isOwned(release({id: "rg-owned"}), owned)).toBe(true);
    expect(isOwned(release({title: "Double Infinity"}), owned)).toBe(true);
    expect(isOwned(release({title: "double infinity [Bonus Tracks]"}), owned)).toBe(true);
    expect(isOwned(release({artistIds: ["a2"], title: "Double Infinity"}), owned)).toBe(false);
    expect(isOwned(release({title: "Double"}), owned)).toBe(false);
  });

  it("counts a single as owned when its song is in the library, but not an album", () => {
    const owned = ownedIndex({...library, tracks: {t: {artistIds: ["a1"], id: "t", name: "Vampire Empire"}}});
    expect(isOwned(release({title: "Vampire Empire (Radio Edit)", type: "Single"}), owned)).toBe(true);
    expect(isOwned(release({title: "Vampire Empire", type: "Album"}), owned)).toBe(false);
    expect(isOwned(release({artistIds: ["a2"], title: "Vampire Empire", type: "Single"}), owned)).toBe(false);
  });

  it("leaves owned and expired records off the page", () => {
    const cache = {...emptyCache(), releases: [
      release({id: "rg-owned"}), release({date: day(-WINDOW_DAYS - 2), id: "old"}), release({id: "keep"}),
    ]};
    expect(visibleReleases(cache, ownedIndex(library), NOW).map((r) => r.id)).toEqual(["keep"]);
  });
});

describe("findUnseen", () => {
  const owned = ownedIndex({albums: {}});
  const r = (id) => ({artistIds: ["a1"], credit: "", date: day(-1), id, title: id, type: "Album"});

  it("flags nothing until a refresh has got through once", () => {
    expect(findUnseen(emptyCache(), [r("1")], owned)).toEqual([]);
  });

  it("flags new records and carries forward the ones not yet seen", () => {
    const previous = {...emptyCache(), initialized: true, releases: [r("1"), r("2")], unseen: ["2"]};
    expect(findUnseen(previous, [r("1"), r("2"), r("3")], owned)).toEqual(["2", "3"]);
  });

  it("flags new singles too, while SINGLES_COUNT_AS_NEW is on", () => {
    const previous = {...emptyCache(), initialized: true};
    expect(findUnseen(previous, [{...r("4"), type: "Single"}, r("5")], owned)).toEqual(["4", "5"]);
  });

  it("never flags a record already in the library", () => {
    const previous = {...emptyCache(), initialized: true};
    const ownedTitle = ownedIndex({albums: {x: {artistIds: ["a1"], id: "x", name: "3"}}});
    expect(findUnseen(previous, [r("3")], ownedTitle)).toEqual([]);
  });
});

describe("refreshReleases", () => {
  const artists = {};
  for (let i = 1; i <= BATCH_SIZE + 5; i++) {
    artists[`a${i}`] = {id: `a${i}`, mbid: mbid(i), name: `Artist ${i}`};
  }
  artists.none = {id: "none", name: "No Id"};
  const library = {albums: {}, artists};

  beforeEach(() => saveCache(emptyCache()));

  it("searches in batches, follows pages, and keeps only what qualifies", async () => {
    const calls = [];
    const search = async (mbids, since, excluded, offset) => {
      calls.push({count: mbids.length, offset});
      if (mbids.includes(mbid(1))) {
        const page = offset === 0
          ? [group({id: "rg-a"}), group({"id": "rg-live", "secondary-types": ["Live"]})]
          : [group({id: "rg-b"})];
        return {count: 3, groups: page};
      }
      return {count: 0, groups: []};
    };
    const cache = await refreshReleases(library, {force: true, links: NO_LINKS, search});
    expect(calls).toEqual([{count: BATCH_SIZE, offset: 0}, {count: BATCH_SIZE, offset: 2}, {count: 5, offset: 0}]);
    expect(cache.releases.map((r) => r.id).sort()).toEqual(["rg-a", "rg-b"]);
    expect(cache.fetchedAt).toBeDefined();
    expect(cache.unseen).toEqual([]);
    expect(loadCache().releases).toHaveLength(2);
  });

  it("keeps the last results for artists it could not check, and comes back for them", async () => {
    const previous = {artistIds: [`a${BATCH_SIZE + 1}`], credit: "", date: day(-3), id: "rg-kept", title: "K", type: "Album"};
    saveCache({...emptyCache(), fetchedAt: 1, initialized: true, releases: [previous]});
    const search = async (mbids) => {
      if (mbids.includes(mbid(BATCH_SIZE + 1))) {
        throw new Error("503");
      }
      return {count: 1, groups: [group({id: "rg-new"})]};
    };
    const cache = await refreshReleases(library, {force: true, links: NO_LINKS, search});
    expect(cache.releases.map((r) => r.id).sort()).toEqual(["rg-kept", "rg-new"]);
    expect(cache.unseen).toEqual(["rg-new"]);
    expect(cache.error).toMatch(/1 of 2/);
    expect(cache.fetchedAt).toBe(1);
    expect(backgroundRefreshDue(cache, cache.lastAttemptAt + RETRY_AFTER_FAILURE_MS)).toBe(true);
    expect(backgroundRefreshDue(cache, cache.lastAttemptAt + 1000)).toBe(false);
  });

  it("changes nothing but the error when every batch fails", async () => {
    const kept = {artistIds: ["a1"], credit: "", date: day(-3), id: "rg-kept", title: "K", type: "Album"};
    saveCache({...emptyCache(), initialized: true, releases: [kept]});
    const cache = await refreshReleases(library, {force: true, links: NO_LINKS, search: async () => { throw new Error("503"); }});
    expect(cache.releases).toEqual([kept]);
    expect(cache.error).toBeDefined();
    expect(cache.fetchedAt).toBeUndefined();
  });

  it("shows as busy while it asks MusicBrainz, and not when the cache is fresh", async () => {
    const seen = [];
    const stop = subscribeBusy(() => seen.push(isBusy("releases")));
    let busyDuringSearch;
    await refreshReleases(library, {force: true, links: NO_LINKS, search: async () => {
      busyDuringSearch = isBusy("releases");
      return {count: 0, groups: []};
    }});
    expect(busyDuringSearch).toBe(true);
    expect(isBusy("releases")).toBe(false);
    expect(seen).toEqual([true, false]);
    seen.length = 0;
    saveCache({...emptyCache(), fetchedAt: Date.now()});
    await refreshReleases(library, {links: NO_LINKS, search: async () => ({count: 0, groups: []})});
    expect(seen).toEqual([]);
    stop();
  });

  it("does not refresh on its own under test or in a dev copy", async () => {
    let called = false;
    await refreshReleases(library, {search: async () => { called = true; return {count: 0, groups: []}; }});
    expect(called).toBe(false);
  });
});
