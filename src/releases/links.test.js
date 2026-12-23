import {
  addLinks,
  ARTIST_RECHECK_MS,
  bandcampAlbumUrl,
  bandcampArtistUrl,
  buyLink,
  LINKS_VERSION,
  RELEASE_RECHECK_MS,
  shopUrls,
} from "./links";

const NOW = Date.now();
const mbid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const library = {artists: {
  a1: {id: "a1", mbid: mbid(1), name: "Julien Baker"},
  a2: {id: "a2", mbid: mbid(2), name: "Blondie"},
}};
const release = (over) => ({artistIds: ["a1"], credit: "Julien Baker", date: "2027-02-12", id: "rg-1",
  title: "This World or the Next", type: "Album", ...over});
const shown = () => true;

describe("reading Bandcamp urls", () => {
  it("takes an album page, over a track or the artist's front page", () => {
    expect(bandcampAlbumUrl([
      "https://music.apple.com/us/album/1",
      "http://julienbaker.bandcamp.com/track/one",
      "http://julienbaker.bandcamp.com/album/this-world",
    ])).toBe("https://julienbaker.bandcamp.com/album/this-world");
    expect(bandcampAlbumUrl(["https://julienbaker.bandcamp.com/"])).toBeUndefined();
  });

  it("finds an artist's page from any url on their subdomain, and not Bandcamp's own", () => {
    expect(bandcampArtistUrl(["https://open.spotify.com/x", "http://CloudNothings.bandcamp.com/music"]))
      .toBe("https://cloudnothings.bandcamp.com/");
    expect(bandcampArtistUrl(["https://daily.bandcamp.com/features/x", "https://bandcamp.com/x"])).toBeUndefined();
  });
});

describe("addLinks", () => {
  const lookups = (releaseUrls, artistUrls) => {
    const calls = [];
    return {
      calls,
      lookups: {
        artistUrls: async (id) => { calls.push(`artist:${id}`); return artistUrls[id] || []; },
        releaseUrls: async (id) => {
          calls.push(`release:${id}`);
          return (releaseUrls[id] || []).map((url) => ({type: "purchase for download", url}));
        },
      },
    };
  };

  it("uses the record's page, and only asks for the artist's when there is none", async () => {
    const {calls, lookups: l} = lookups(
      {"rg-1": ["https://julienbaker.bandcamp.com/album/x"]},
      {[mbid(2)]: ["https://blondie.bandcamp.com/"]},
    );
    const result = await addLinks([release(), release({artistIds: ["a2"], id: "rg-2"})],
      {releases: []}, library, shown, l, NOW);
    expect(result.releases[0].bandcamp).toBe("https://julienbaker.bandcamp.com/album/x");
    expect(result.artistBandcamp).toEqual({[mbid(2)]: {checkedAt: NOW, url: "https://blondie.bandcamp.com/"}});
    expect(calls).toEqual(["release:rg-1", "release:rg-2", `artist:${mbid(2)}`]);
  });

  it("carries forward what it found, and re-asks only once the wait is over", async () => {
    const {calls, lookups: l} = lookups({}, {});
    const previous = {
      artistBandcamp: {[mbid(1)]: {checkedAt: NOW - 1000}},
      releases: [
        release({linksCheckedAt: NOW - 1000, linksVersion: LINKS_VERSION}),
        release({bandcamp: "https://x.bandcamp.com/album/y", id: "rg-2", linksVersion: LINKS_VERSION}),
      ],
    };
    const fresh = [release(), release({id: "rg-2"})];
    const result = await addLinks(fresh, previous, library, shown, l, NOW);
    expect(calls).toEqual([]);
    expect(result.releases[1].bandcamp).toBe("https://x.bandcamp.com/album/y");

    await addLinks(fresh, previous, library, shown, l, NOW + RELEASE_RECHECK_MS);
    expect(calls).toEqual(["release:rg-1"]);
    await addLinks(fresh, previous, library, shown, l, NOW + ARTIST_RECHECK_MS);
    expect(calls).toContain(`artist:${mbid(1)}`);
  });

  it("asks nothing for records that are not shown, and survives a failed lookup", async () => {
    const failing = {artistUrls: async () => { throw new Error("503"); }, releaseUrls: async () => { throw new Error("503"); }};
    const result = await addLinks([release()], {releases: []}, library, shown, failing, NOW);
    expect(result.releases[0].linksCheckedAt).toBeUndefined();
    expect(result.artistBandcamp).toEqual({});
    const {calls, lookups: l} = lookups({}, {});
    await addLinks([release()], {releases: []}, library, () => false, l, NOW);
    expect(calls).toEqual([]);
  });
});

describe("shopUrls", () => {
  it("takes Apple and Qobuz only as downloads for sale, and not Qobuz's player", () => {
    expect(shopUrls([
      {type: "streaming", url: "https://music.apple.com/us/album/streamed"},
      {type: "purchase for download", url: "https://music.apple.com/us/album/bought"},
      {type: "purchase for download", url: "https://open.qobuz.com/album/player"},
      {type: "purchase for download", url: "https://www.qobuz.com/us-en/album/x/y"},
      {type: "free streaming", url: "https://a.bandcamp.com/album/b"},
    ])).toEqual({
      apple: "https://music.apple.com/us/album/bought",
      bandcamp: "https://a.bandcamp.com/album/b",
      qobuz: "https://www.qobuz.com/us-en/album/x/y",
    });
    expect(shopUrls([{type: "streaming", url: "https://music.apple.com/us/album/1"}]).apple).toBeUndefined();
  });

  it("looks a record up again once, when it was read before Apple and Qobuz were", async () => {
    const calls = [];
    const lookups = {
      artistUrls: async () => [],
      releaseUrls: async (id) => {
        calls.push(id);
        return [{type: "purchase for download", url: "https://music.apple.com/us/album/1"}];
      },
    };
    const old = release({linksCheckedAt: NOW - 1000});
    const result = await addLinks([release()], {releases: [old]}, library, shown, lookups, NOW);
    expect(calls).toEqual(["rg-1"]);
    expect(result.releases[0].apple).toBe("https://music.apple.com/us/album/1");
    await addLinks([release()], {releases: result.releases}, library, shown, lookups, NOW + 1000);
    expect(calls).toEqual(["rg-1"]);
  });
});

describe("buyLink", () => {
  it("goes Bandcamp, Apple, Qobuz, the artist's Bandcamp, then a search", () => {
    const shops = {apple: "https://music.apple.com/a", bandcamp: "https://a.bandcamp.com/album/b", qobuz: "https://www.qobuz.com/q"};
    expect(buyLink(release(shops), {}, library)).toEqual({kind: "bandcamp", url: shops.bandcamp});
    expect(buyLink(release({...shops, bandcamp: undefined}), {}, library)).toEqual({kind: "apple", url: shops.apple});
    expect(buyLink(release({qobuz: shops.qobuz}), {[mbid(1)]: {checkedAt: 1, url: "https://julienbaker.bandcamp.com/"}}, library))
      .toEqual({kind: "qobuz", url: shops.qobuz});
    expect(buyLink(release(), {[mbid(1)]: {checkedAt: 1, url: "https://julienbaker.bandcamp.com/"}}, library))
      .toEqual({kind: "artist", url: "https://julienbaker.bandcamp.com/"});
    expect(buyLink(release(), {[mbid(1)]: {checkedAt: 1}}, library)).toEqual({
      kind: "search",
      url: "https://bandcamp.com/search?q=Julien%20Baker%20This%20World%20or%20the%20Next&item_type=a",
    });
  });
});
