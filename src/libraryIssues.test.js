import {albumIssues, ANY_ISSUE, FEATURING_WARNING, TITLE_WARNING, withIssue} from "./libraryIssues";

const tracks = {
  t1: {id: "t1", warning: {name: "Proper Title"}},
  t2: {id: "t2", warning: {featuring: ["SZA"]}},
  t3: {id: "t3", warning: {}},
  t4: {id: "t4"},
};
const album = (id, trackIds, errors = []) => ({artistIds: [], errors, id, name: id, trackIds});
const library = {
  albums: {
    clean: album("clean", ["t3", "t4"]),
    hinted: album("hinted", ["t1", "t2"]),
    wrong: album("wrong", ["t4"], ["Wrong number of tracks found."]),
  },
  artists: {a: {errors: ["No picture found."], id: "a", name: "A"}, b: {errors: [], id: "b", name: "B"}},
  tracks,
};

describe("library issues", () => {
  it("counts a track's hints against its album, once per kind, and an empty hint as none", () => {
    expect(albumIssues(library.albums.hinted, tracks)).toEqual([TITLE_WARNING, FEATURING_WARNING]);
    expect(albumIssues(library.albums.clean, tracks)).toEqual([]);
  });

  it("lists exactly what a row counts", () => {
    expect(withIssue(library, "album", ANY_ISSUE).map((a) => a.id).sort()).toEqual(["hinted", "wrong"]);
    expect(withIssue(library, "album", TITLE_WARNING).map((a) => a.id)).toEqual(["hinted"]);
    expect(withIssue(library, "album", "Wrong number of tracks found.").map((a) => a.id)).toEqual(["wrong"]);
    expect(withIssue(library, "artist", ANY_ISSUE).map((a) => a.id)).toEqual(["a"]);
  });
});
