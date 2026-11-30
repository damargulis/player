import {unlinkAlbum, unlinkArtist, withoutRejected} from "./wrongMatch";

/**
 * An artist matched to the wrong MusicBrainz entity kept its picture however often it was removed:
 * the next run looked the same id up again — or searched, found the same best candidate, and
 * re-linked it. "Wrong match" unlinks it, remembers it, and takes back what it brought.
 */
const state = () => ({library: {genres: {gw: {name: "Shoegaze"}, gm: {name: "Wrong Genre"}},
  tracks: {t1: {id: "t1", mbid: "rec-1"}, t2: {id: "t2"}}}});

describe("unlinkArtist", () => {
  const artist = {albumIds: [], errors: [], genreIds: ["gm", "gw"], id: "a1", mbid: "wrong-1", name: "Someone",
    metaSources: {genres: {musicbrainz: ["Wrong Genre"], wikipedia: ["Shoegaze"]}}, rejectedMbids: ["wrong-0"],
    trackIds: []};

  it("unlinks it and remembers it as wrong, alongside earlier rejections", () => {
    const info = unlinkArtist(state(), artist);
    expect(info.mbid).toBeUndefined();
    expect("mbid" in info).toBe(true);
    expect(info.rejectedMbids).toEqual(["wrong-0", "wrong-1"]);
  });

  it("takes back the genres the wrong match supplied and keeps the other sources'", () => {
    const info = unlinkArtist(state(), artist);
    expect(info.metaSources.genres).toEqual({wikipedia: ["Shoegaze"]});
    expect(info.genreIds).toEqual(["gw"]);
  });

  it("removes the picture", () => {
    const info = unlinkArtist(state(), {...artist, artFile: undefined});
    expect("artFile" in info).toBe(true);
    expect(info.artFile).toBeUndefined();
    expect(info.errors).toContain("No picture found.");
  });
});

describe("unlinkAlbum", () => {
  it("also clears the recording ids the wrong release put on its tracks, and the cover-art marker", () => {
    const album = {artistIds: [], coverArt: {maxPx: 1200, target: 1200}, errors: [], genreIds: [], id: "al1",
      mbid: "wrong-rg", metaSources: {year: ["musicbrainz", "wikipedia"]}, name: "X", trackIds: ["t1", "t2"]};
    const {album: info, tracks} = unlinkAlbum(state(), album);
    expect(info.mbid).toBeUndefined();
    expect(info.rejectedMbids).toEqual(["wrong-rg"]);
    expect(info.coverArt).toBeUndefined();
    expect(info.metaSources.year).toEqual(["wikipedia"]);
    expect(tracks).toEqual({t1: {mbid: undefined}});
  });
});

describe("withoutRejected", () => {
  it("drops the candidates marked as wrong, so the search cannot pick them again", () => {
    const results = [{id: "wrong-1", name: "Someone"}, {id: "right", name: "Someone"}];
    expect(withoutRejected(results, ["wrong-1"]).map((r) => r.id)).toEqual(["right"]);
    expect(withoutRejected(results, undefined)).toBe(results);
  });
});
