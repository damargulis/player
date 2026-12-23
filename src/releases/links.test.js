import {
  addLinks,
  ARTIST_RECHECK_MS,
  bandcampAlbumUrl,
  bandcampArtistUrl,
  bandcampLink,
  RELEASE_RECHECK_MS,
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
        releaseUrls: async (id) => { calls.push(`release:${id}`); return releaseUrls[id] || []; },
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
      releases: [release({linksCheckedAt: NOW - 1000}), release({bandcamp: "https://x.bandcamp.com/album/y", id: "rg-2"})],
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

describe("bandcampLink", () => {
  it("prefers the record, then the artist, then a search", () => {
    expect(bandcampLink(release({bandcamp: "https://a.bandcamp.com/album/b"}), {}, library))
      .toEqual({kind: "album", url: "https://a.bandcamp.com/album/b"});
    expect(bandcampLink(release(), {[mbid(1)]: {checkedAt: 1, url: "https://julienbaker.bandcamp.com/"}}, library))
      .toEqual({kind: "artist", url: "https://julienbaker.bandcamp.com/"});
    expect(bandcampLink(release(), {[mbid(1)]: {checkedAt: 1}}, library)).toEqual({
      kind: "search",
      url: "https://bandcamp.com/search?q=Julien%20Baker%20This%20World%20or%20the%20Next&item_type=a",
    });
  });
});
