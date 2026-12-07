import {execFileSync} from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import {backfillDurations, needsDuration, probeDuration} from "./durations";

/**
 * 45 drag-and-drop imports were stored with no length — 0, or null (NaN saved as JSON) — because
 * musicmetadata's browser build sometimes gives none for an MP3. The decoder fills the gaps.
 */
describe("needsDuration", () => {
  it("catches 0, null, NaN and missing, and leaves real lengths alone", () => {
    [0, null, NaN, undefined, -1].forEach((duration) => expect(needsDuration({duration})).toBe(true));
    expect(needsDuration({duration: 261494})).toBe(false);
  });
});

describe("backfillDurations", () => {
  it("probes only the tracks without a length, as one update", async () => {
    const probed = [];
    const tracks = [
      {duration: 0, filePath: "file:///m/a.mp3", id: "a"},
      {duration: null, filePath: "file:///m/b.mp3", id: "b"},
      {duration: 200000, filePath: "file:///m/c.mp3", id: "c"},
      {duration: 0, filePath: "file:///m/unreadable.mp3", id: "d"},
    ];
    const updates = await backfillDurations(tracks, (file) => {
      probed.push(file);
      return Promise.resolve(file.includes("unreadable") ? undefined : 180000);
    });
    expect(probed).toEqual(["file:///m/a.mp3", "file:///m/b.mp3", "file:///m/unreadable.mp3"]);
    expect(updates).toEqual({a: {duration: 180000}, b: {duration: 180000}});
  });
});

const ffmpeg = (() => {
  try {
    execFileSync("which", ["ffmpeg"]);
    return true;
  } catch (err) {
    return false;
  }
})();

(ffmpeg ? describe : describe.skip)("probeDuration, with a real file", () => {
  it("reads the length the way the player does", async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "duration-")), "three # seconds.mp3");
    execFileSync("ffmpeg", ["-nostdin", "-loglevel", "error", "-f", "lavfi", "-i", "sine=duration=3", file]);
    const ms = await probeDuration(file);
    expect(Math.abs(ms - 3000)).toBeLessThan(100);
  });
});
