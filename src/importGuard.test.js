import {describeDownloads, inDownloads} from "./importGuard";

const DL = "/Users/me/Downloads";
const file = (path, type = "audio/mpeg") => ({path, type});

/**
 * Tracks are linked where they are, so an import from Downloads is lost when Downloads is cleaned
 * out; 98 tracks were found there. The drop asks first when any file is inside it.
 */
describe("inDownloads", () => {
  it("finds audio files inside Downloads, at any depth", () => {
    const files = [file(`${DL}/Album/01.mp3`), file(`${DL}/loose.mp3`), file("/Users/me/Music/Artist/01.mp3")];
    expect(inDownloads(files, DL).map((f) => f.path)).toEqual([`${DL}/Album/01.mp3`, `${DL}/loose.mp3`]);
  });

  it("is not fooled by a folder that only starts with the same name", () => {
    expect(inDownloads([file("/Users/me/Downloads-old/01.mp3")], DL)).toEqual([]);
  });

  it("ignores files that would not be imported anyway", () => {
    expect(inDownloads([file(`${DL}/cover.jpg`, "image/jpeg"), file(`${DL}/notes.txt`, "text/plain")], DL)).toEqual([]);
  });
});

describe("describeDownloads", () => {
  it("names the folders to move, loose files included", () => {
    const files = [file(`${DL}/SAULT - UNTITLED (Rise)/01.mp3`), file(`${DL}/SAULT - UNTITLED (Rise)/02.mp3`),
      file(`${DL}/loose.mp3`)];
    expect(describeDownloads(files, DL)).toBe("SAULT - UNTITLED (Rise)\n(loose in Downloads)");
  });

  it("counts the rest past a few", () => {
    const files = ["a", "b", "c"].map((d) => file(`${DL}/${d}/1.mp3`));
    expect(describeDownloads(files, DL, 2)).toBe("a\nb\n…and 1 more");
  });
});
