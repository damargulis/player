import {mergeDuplicateGenres} from "./genreMerge";

/**
 * MusicBrainz names genres in lowercase, formatGenre capitalises each word, and exact matching
 * then made "R&b" a second genre beside "R&B" — five such pairs split ~700 references.
 */
describe("mergeDuplicateGenres", () => {
  const library = () => ({
    albums: {al: {genreIds: ["rb2"], id: "al"}},
    artists: {ar: {genreIds: ["rb1", "rb2"], id: "ar"}},
    genres: {rb1: {name: "R&B"}, rb2: {name: "R&b"}, rock: {name: "Rock"}, uk: {name: "Uk Garage"}, uk2: {name: "UK Garage"}},
    newTracks: [], playlists: {},
    tracks: {t1: {genreIds: ["rb2", "rock"], id: "t1"}, t2: {genreIds: ["uk"], id: "t2"}, t3: {genreIds: ["rock"], id: "t3"}},
  });

  it("keeps the properly capitalised spelling and moves every reference to it", () => {
    const {library: merged, merged: count} = mergeDuplicateGenres(library());
    expect(count).toBe(2);
    expect(Object.keys(merged.genres).sort()).toEqual(["rb1", "rock", "uk2"]);
    expect(merged.tracks.t1.genreIds).toEqual(["rb1", "rock"]);
    expect(merged.tracks.t2.genreIds).toEqual(["uk2"]);
    expect(merged.albums.al.genreIds).toEqual(["rb1"]);
    // an entity that had both spellings ends up with one
    expect(merged.artists.ar.genreIds).toEqual(["rb1"]);
  });

  it("merges spellings that differ by a hyphen, keeping the one used most", () => {
    const lib = {...library(), genres: {a: {name: "Hip Hop"}, b: {name: "Hip-Hop"}},
      tracks: {t1: {genreIds: ["a"], id: "t1"}, t2: {genreIds: ["a"], id: "t2"}, t3: {genreIds: ["b"], id: "t3"}},
      albums: {}, artists: {}};
    const {library: merged} = mergeDuplicateGenres(lib);
    expect(merged.genres).toEqual({a: {name: "Hip Hop"}});
    expect(merged.tracks.t3.genreIds).toEqual(["a"]);
  });

  it("leaves untouched entities as the same objects, and a clean library as the same library", () => {
    const lib = library();
    expect(mergeDuplicateGenres(lib).library.tracks.t3).toBe(lib.tracks.t3);
    const clean = {...lib, genres: {rock: {name: "Rock"}}};
    expect(mergeDuplicateGenres(clean).library).toBe(clean);
  });
});
