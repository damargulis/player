import {getGenreIds} from "./genreIds";
import {getArtistByName} from "./selectors";
import reduxStore from "./store";
import {sameNameKey} from "../utils";

/**
 * Exact name matching is how the library came to hold "ScHoolboy Q" beside "Schoolboy Q" and
 * "R&B" beside "R&b". And a genre was created by writing into whatever state object the caller
 * held, so it existed only if the caller later sent it back.
 */
describe("matching names", () => {
  it("folds case, accents and spacing, but keeps punctuation", () => {
    expect(sameNameKey("ScHoolboy  Q")).toBe(sameNameKey("Schoolboy Q"));
    expect(sameNameKey("Sigur Rós")).toBe(sameNameKey("sigur ros"));
    expect(sameNameKey("B.o.B")).not.toBe(sameNameKey("Bob"));
  });

  it("finds an artist whatever the capitalisation", () => {
    const state = {library: {artists: {326: {id: "326", name: "ScHoolboy Q"}}}};
    expect(getArtistByName(state, "Schoolboy Q").id).toBe("326");
    expect(getArtistByName(state, "Schoolbo Q")).toBeUndefined();
  });
});

describe("getGenreIds", () => {
  it("reuses a genre whatever the capitalisation, and lists it once", () => {
    const state = {library: {genres: {g1: {name: "R&B"}}}};
    expect(getGenreIds(state, ["R&b", "r&b"])).toEqual(["g1"]);
  });

  it("treats a hyphen as a space, so Folk-pop is Folk Pop", () => {
    const state = {library: {genres: {fp: {name: "Folk Pop"}, rock: {name: "Rock"}}}};
    expect(getGenreIds(state, ["Folk-pop", "folk pop", "Folk–Pop", "Rock"])).toEqual(["fp", "rock"]);
  });

  it("creates a new genre in the live store, not only in the caller's copy", () => {
    const state = {library: {genres: {}}};
    const [id] = getGenreIds(state, ["Shoegaze Revival"]);
    expect(reduxStore.getState().library.genres[id]).toEqual({name: "Shoegaze Revival"});
    // and the caller's own copy, so the rest of an extension run finds it
    expect(state.library.genres[id]).toEqual({name: "Shoegaze Revival"});
    // a second lookup in another run reuses it rather than creating it again
    expect(getGenreIds({library: {genres: {}}}, ["shoegaze revival"])).toEqual([id]);
  });
});
