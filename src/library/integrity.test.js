import {addToPlaylist, deleteAlbum, deleteArtist, deleteTrack, updateAlbum, updateArtist, updateLibrary,
  updateTrack} from "../redux/actions";
import {UPLOAD_FILES} from "../redux/actionTypes";
import reducer from "../redux/reducers/library";
import {planWarningAcceptance} from "../trackWarnings";
import {findProblems, repairLibrary} from "./integrity";

function track(id, albumIds, artistIds) {
  return {albumIds, artistIds, dateAdded: new Date(0), duration: 1000, favorites: [], filePath: `file:///m/${id}.mp3`,
    genreIds: ["g1"], id, name: `Song ${id}`, playCount: 0, playDate: new Date(0), skipCount: 0, year: 2000};
}

/** A small library that is consistent in every direction. */
function library() {
  return {
    albums: {
      al1: {artistIds: ["ar1"], errors: [], genreIds: ["g1"], id: "al1", name: "First", trackIds: ["t1", "t2"], year: 2000},
      al2: {artistIds: ["ar2"], errors: [], genreIds: [], id: "al2", name: "Second", trackIds: ["t3"], year: 2001},
    },
    artists: {
      ar1: {albumIds: ["al1"], errors: [], genreIds: [], id: "ar1", name: "One", trackIds: ["t1", "t2"]},
      ar2: {albumIds: ["al2"], errors: [], genreIds: [], id: "ar2", name: "Two", trackIds: ["t3"]},
    },
    genres: {g1: {name: "Rock"}},
    newTracks: ["t3"],
    playlists: {0: {name: "Mix", trackIds: ["t1", "t3"]}},
    tracks: {t1: track("t1", ["al1"], ["ar1"]), t2: track("t2", ["al1"], ["ar1"]), t3: track("t3", ["al2"], ["ar2"])},
  };
}

describe("findProblems", () => {
  it("finds nothing in a consistent library", () => {
    expect(findProblems(library())).toEqual([]);
  });

  it("finds the shape The Streets broke in: a credit for an artist that does not exist", () => {
    const lib = library();
    lib.tracks.t1.artistIds = ["ar1", "Ucp6KD5at"];
    lib.artists.undefined = {albumIds: [], errors: [], genreIds: [], name: "Kevin Mark Trail", trackIds: []};
    const kinds = findProblems(lib).map((p) => p.kind);
    expect(kinds).toContain("track.artistIds points at a missing artist");
    expect(kinds).toContain("artist id differs from its key");
  });

  it("finds memberships recorded on one side only", () => {
    const lib = library();
    lib.artists.ar1.trackIds = ["t1"];
    expect(findProblems(lib)).toEqual([{id: "ar1", kind: "track lists artist, which does not list it back",
      where: "track t2"}]);
  });
});

describe("repairLibrary", () => {
  it("leaves a consistent library as the very same object", () => {
    const lib = library();
    expect(repairLibrary(lib).library).toBe(lib);
  });

  it("fixes every kind of problem without losing anything that was really there", () => {
    const lib = library();
    lib.tracks.t1.artistIds = ["ar1", "gone", "ar1"];
    lib.artists.ar1.trackIds = ["t1"];
    delete lib.albums.al2.id;
    lib.playlists[0].trackIds = ["t1", "deleted"];
    lib.newTracks = ["t3", "deleted"];
    const {library: fixed, fixed: counts} = repairLibrary(lib);
    expect(findProblems(fixed)).toEqual([]);
    expect(fixed.tracks.t1.artistIds).toEqual(["ar1"]);
    // the side that had the membership wins: t2 still credits ar1, so ar1 lists t2 again
    expect(fixed.artists.ar1.trackIds).toEqual(["t1", "t2"]);
    expect(fixed.albums.al2.id).toBe("al2");
    expect(fixed.playlists[0].trackIds).toEqual(["t1"]);
    expect(fixed.newTracks).toEqual(["t3"]);
    expect(Object.keys(counts).length).toBeGreaterThan(0);
    // and it did not touch the input
    expect(lib.tracks.t1.artistIds).toEqual(["ar1", "gone", "ar1"]);
  });
});

/**
 * Every kind of action that changes who belongs to what, through the real reducer, with the
 * library checked after each. The artist created without its id passed every test that existed,
 * because none of them asked whether the library still held together afterwards.
 */
describe("the reducer keeps the library consistent", () => {
  const steps = [
    ["accept a featured artist from a track hint", (state) => {
      const plan = planWarningAcceptance(["t1", "t2"], [{featuring: ["Guest"]}, {featuring: ["Guest"]}],
        (id) => state.tracks[id], () => undefined, () => "guest");
      plan.newArtists.forEach((artist) => {
        state = reducer(state, updateArtist(artist.id, {albumIds: [], errors: [], genreIds: [], name: artist.name,
          trackIds: artist.trackIds}));
      });
      plan.trackUpdates.forEach(({id, info}) => {
        state = reducer(state, updateTrack(id, info));
      });
      return state;
    }],
    ["move a track to another album and artist", (state) => reducer(state, updateTrack("t2",
      {albumIds: ["al2"], artistIds: ["ar2"]}))],
    ["give an album a second artist", (state) => reducer(state, updateAlbum("al1", {artistIds: ["ar1", "ar2"]}))],
    ["take an album off an artist", (state) => reducer(state, updateArtist("ar2", {albumIds: ["al2"]}))],
    ["create an album with the editor", (state) => reducer(state, updateAlbum("al3",
      {artistIds: ["ar1"], errors: [], genreIds: [], name: "Third", trackIds: [], year: 2002}))],
    ["add tracks to a playlist", (state) => reducer(state, addToPlaylist(0, ["t2"]))],
    ["apply an extension's delta", (state) => reducer(state, updateLibrary({genres: {g2: {name: "Pop"}},
      tracks: {t1: {genreIds: ["g1", "g2"]}}}))],
    ["import a file by drag and drop", (state) => reducer(state, {payload: {files: [{path: "/m/new.mp3"}],
      metadatas: [{album: "Fourth", albumartist: [], artist: ["one"], disk: {no: 1, of: 1}, duration: 100,
        genre: ["Rock"], picture: [], title: "New", track: {no: 1, of: 1}, year: "2003"}]}, type: UPLOAD_FILES})],
    ["delete a track", (state) => reducer(state, deleteTrack(state.tracks.t3))],
    ["delete an album", (state) => reducer(state, deleteAlbum("al1"))],
    ["delete an artist", (state) => reducer(state, deleteArtist("ar2"))],
  ];

  it("after every step", () => {
    let state = library();
    steps.forEach(([name, step]) => {
      state = step(state);
      const problems = findProblems(state);
      if (problems.length) {
        throw new Error(`"${name}" broke the library: ${JSON.stringify(problems.slice(0, 5))}`);
      }
    });
  });
});
