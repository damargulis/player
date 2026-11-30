import {execFileSync} from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import {findUnplayable, needsProbe, parseAfinfoFormat, unplayableReason} from "./codecs";

/**
 * Chromium cannot decode Apple Lossless, though iTunes can, so 68 lossless tracks looked fine
 * everywhere but here — each failed to load and was counted as a skip, and they were found by ear.
 */
describe("which files MyMusic can play", () => {
  it("reads the codec out of afinfo", () => {
    expect(parseAfinfoFormat("Data format:     2 ch,  44100 Hz, alac (0x00000001) from 16-bit source")).toBe("alac");
    expect(parseAfinfoFormat("Data format:     2 ch,  44100 Hz, aac  (0x00000000) 0 bits/channel")).toBe("aac");
    expect(parseAfinfoFormat("nothing useful")).toBeUndefined();
  });

  it("flags Apple Lossless inside an .m4a, and nothing else that plays", () => {
    expect(unplayableReason("/m/song.m4a", "alac")).toBe("Apple Lossless (ALAC)");
    expect(unplayableReason("/m/song.m4a", "aac")).toBeUndefined();
    expect(unplayableReason("/m/song.mp3")).toBeUndefined();
  });

  it("flags containers that never play, whatever is inside", () => {
    expect(unplayableReason("/m/song.AIFF")).toBe("AIFF");
    expect(unplayableReason("/m/song.m4p")).toBe("protected iTunes audio (DRM)");
  });

  it("probes only files whose name cannot settle it", () => {
    expect(needsProbe("/m/a.m4a")).toBe(true);
    expect(needsProbe("/m/a.mp3")).toBe(false);
  });
});

const tools = (() => {
  try {
    execFileSync("which", ["afinfo"]);
    execFileSync("which", ["ffmpeg"]);
    return true;
  } catch (err) {
    return false;
  }
})();

(tools ? describe : describe.skip)("findUnplayable, with real files", () => {
  it("finds the lossless file and passes the AAC one", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codecs-"));
    const make = (name, codec) => {
      const file = path.join(dir, name);
      execFileSync("ffmpeg", ["-nostdin", "-loglevel", "error", "-f", "lavfi", "-i", "sine=duration=1",
        "-c:a", codec, file]);
      return {name, path: file};
    };
    const lossless = make("lossless.m4a", "alac");
    const lossy = make("lossy.m4a", "aac");
    const found = await findUnplayable([lossless, lossy]);
    expect(found.map((f) => [f.file.name, f.reason])).toEqual([["lossless.m4a", "Apple Lossless (ALAC)"]]);
  });
});
