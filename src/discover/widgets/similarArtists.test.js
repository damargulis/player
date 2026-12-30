import {chooseSeeds, libraryArtistKeys, memberOfLibraryBand, parseSimilar, pickFromReleaseGroups,
  scoreCandidates, similarToLine, toItem} from "./similarArtists";

const radiohead = require("./fixtures/similarArtists-radiohead.json");
const bigThief = require("./fixtures/similarArtists-bigthief.json");

const RADIOHEAD = "a74b1b7f-71a5-4011-9441-d0b5e4122711";
const BIG_THIEF = "9f81247f-7f57-42f3-a8ba-75bef554e591";

function track(id, artistIds, playCount, favorites = []) {
  return {artistIds, favorites, id, playCount};
}

const library = {
  artists: {
    a1: {id: "a1", mbid: BIG_THIEF, name: "Big Thief"},
    a2: {id: "a2", mbid: `https://musicbrainz.org/artist/${RADIOHEAD}`, name: "Radiohead"},
    a3: {id: "a3", name: "No Id Band"},
    a4: {id: "a4", mbid: "89ad4ac3-39f7-470e-963a-56509c546377", name: "Various Artists"},
    a5: {id: "a5", mbid: BIG_THIEF, name: "Big Theif"},
    a6: {id: "a6", mbid: "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d", name: "The Beatles"},
    a7: {id: "a7", name: "angel olsen"},
    a8: {id: "a8", mbid: "11111111-1111-1111-1111-111111111111", name: "Unplayed"},
  },
  tracks: {
    t1: track("t1", ["a1"], 40, [2024, 2025]),
    t2: track("t2", ["a2"], 45),
    t3: track("t3", ["a3"], 500),
    t4: track("t4", ["a4"], 900),
    t5: track("t5", ["a5"], 3),
    t6: track("t6", ["a6"], 1),
  },
};

describe("similar artists: seeds", () => {
  it("ranks artists with an mbid by plays, favourites counted up, merging a shared mbid", () => {
    const seeds = chooseSeeds(library, 25);
    expect(seeds.map((seed) => seed.name)).toEqual(["Big Thief", "Radiohead", "The Beatles"]);
    expect(seeds[0]).toEqual({mbid: BIG_THIEF, name: "Big Thief", weight: 40 + 10 + 3});
    expect(seeds[1].mbid).toBe(RADIOHEAD);
    expect(chooseSeeds(library, 1).length).toBe(1);
  });
});

describe("similar artists: parsing and scoring", () => {
  it("reads the saved responses and rejects anything that is not a list", () => {
    expect(parseSimilar(bigThief)[0]).toMatchObject({name: "Angel Olsen", score: 971});
    expect(parseSimilar(radiohead).length).toBe(100);
    expect(parseSimilar({code: 400, error: "bad"})).toEqual([]);
    expect(parseSimilar([{name: "x"}, null])).toEqual([]);
  });

  it("drops library artists by mbid and by name, and ranks shared candidates up", () => {
    const seeds = chooseSeeds(library, 25);
    const results = [
      {seed: seeds[0], similar: parseSimilar(bigThief)},
      {seed: seeds[1], similar: parseSimilar(radiohead)},
    ];
    const candidates = scoreCandidates(results, libraryArtistKeys(library));
    const names = candidates.map((candidate) => candidate.name);
    expect(names).not.toContain("The Beatles"); // by mbid
    expect(names).not.toContain("Angel Olsen"); // by name, case folded
    expect(names).not.toContain("Big Thief");
    // the fixtures share these; both seeds point at them
    const shared = candidates.filter((candidate) => candidate.similarTo.length === 2).map((c) => c.name);
    expect(shared).toEqual(expect.arrayContaining(["Vampire Weekend", "Fleet Foxes"]));
    // Vampire Weekend is named by both seeds, so it outranks Japanese Breakfast, Big Thief's
    // own second pick, though it is further down Big Thief's list
    expect(names.indexOf("Vampire Weekend")).toBeLessThan(names.indexOf("Japanese Breakfast"));
    expect(candidates[0].similarTo.length).toBe(2);
    const vw = candidates.find((candidate) => candidate.name === "Vampire Weekend");
    expect(similarToLine(vw)).toBe("Similar to Big Thief, Radiohead");
    expect(new Set(candidates.map((candidate) => candidate.mbid)).size).toBe(candidates.length);
  });

  it("says how many more seeds there are past three", () => {
    const candidate = {similarTo: ["A", "B", "C", "D", "E"].map((name) => ({contribution: 1, name}))};
    expect(similarToLine(candidate)).toBe("Similar to A, B, C and 2 more");
  });
});

describe("similar artists: an album to start with", () => {
  it("starts with the latest studio album MusicBrainz lists", () => {
    const pick = pickFromReleaseGroups([
      {"first-release-date": "2010-01-01", "id": "a", "primary-type": "Album", "title": "Old"},
      {"first-release-date": "2020-05-01", "id": "b", "primary-type": "Album", "secondary-types": ["Live"], "title": "Live"},
      {"first-release-date": "2018-03-01", "id": "c", "primary-type": "Album", "title": "Newer"},
      {"first-release-date": "2022-03-01", "id": "d", "primary-type": "Single", "title": "Single"},
    ]);
    expect(pick).toEqual({mbid: "c", title: "Newer", year: "2018"});
  });

  it("builds the card", () => {
    const candidate = {mbid: "185527bf-c293-4c24-8213-ed98fb8976be", name: "Angel Olsen", score: 1,
      similarTo: [{contribution: 1, name: "Big Thief"}, {contribution: 0.5, name: "Adrianne Lenker"}]};
    const item = toItem(candidate, {mbid: "c9db1003-a83a-49b7-b04c-237e05260969", title: "MY WOMAN", year: "2016"},
      ["folk", "indie rock"]);
    expect(item).toMatchObject({
      album: {artist: "Angel Olsen", title: "MY WOMAN"},
      artist: "Similar to Big Thief, Adrianne Lenker",
      badge: "2 of yours",
      blurb: "folk, indie rock. Start with MY WOMAN (2016).",
      id: "similar-artist:185527bf-c293-4c24-8213-ed98fb8976be",
      title: "Angel Olsen",
      url: "https://musicbrainz.org/artist/185527bf-c293-4c24-8213-ed98fb8976be",
    });
    expect(toItem(candidate).album).toBeUndefined();
  });
});

describe("similar artists: band members", () => {
  it("skips members of a band the library has, by id or name, but keeps everyone else", () => {
    const keys = {mbids: new Set(["pixies-id"]), names: new Set(["the strokes"])};
    const member = (id, name, direction = "forward") => ({artist: {id, name}, direction, type: "member of band"});
    expect(memberOfLibraryBand([member("pixies-id", "Pixies")], keys)).toBe(true);
    expect(memberOfLibraryBand([member("x", "The Strokes")], keys)).toBe(true);
    expect(memberOfLibraryBand([member("other", "Some Other Band")], keys)).toBe(false);
    // a band whose members are in the library is still a band, not a member
    expect(memberOfLibraryBand([member("pixies-id", "Pixies", "backward")], keys)).toBe(false);
    expect(memberOfLibraryBand([{artist: {id: "pixies-id", name: "Pixies"}, type: "collaboration"}], keys)).toBe(false);
    expect(memberOfLibraryBand(undefined, keys)).toBe(false);
  });
});
