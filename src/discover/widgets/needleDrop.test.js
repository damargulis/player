import fs from "fs";
import path from "path";
import {needleDropItems, parseReviewTitle, reviewBlurb, reviewScore} from "./needleDrop";

const read = (name) => fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8");

describe("the needle drop", () => {
  const xml = read("needleDrop-feed.xml");

  it("reads review titles and nothing else", () => {
    expect(parseReviewTitle("Genital Shame - Wellness Plan ALBUM REVIEW"))
      .toEqual({artist: "Genital Shame", kind: "ALBUM", title: "Wellness Plan"});
    expect(parseReviewTitle("Jay-Z - Some Album EP REVIEW")).toEqual({artist: "Jay-Z", kind: "EP", title: "Some Album"});
    expect(parseReviewTitle("Top 50 Albums of 2026")).toBeUndefined();
    expect(parseReviewTitle("Kendrick Lamar - Song TRACK REVIEW")).toBeUndefined();
  });

  it("finds the score and the one-line take in a description", () => {
    const description = "Listen: https://x.bandcamp.com/album/y\n\nA very good record.\n\nMore rock reviews: " +
      "https://youtube.com/p\n\n===\nSubscribe: http://bit.ly/x\n===\n\nFAV TRACKS: A, B\n\n8/10\n\nY'all know";
    expect(reviewScore(description)).toBe("8/10");
    expect(reviewBlurb(description)).toBe("A very good record.");
    expect(reviewScore("no score here")).toBeUndefined();
  });

  it("keeps only the reviews by default, with scores, takes and thumbnails", () => {
    const items = needleDropItems(xml, "reviews", 10);
    expect(items).toEqual([
      {
        album: {artist: "Genital Shame", title: "Wellness Plan"},
        artist: "Genital Shame",
        badge: undefined,
        blurb: "A very creative and well-engineered black metal project.",
        date: "2026-12-12T18:30:35+00:00",
        id: "https://www.youtube.com/watch?v=w4KSjKjA3gM",
        image: "https://i4.ytimg.com/vi/w4KSjKjA3gM/hqdefault.jpg",
        score: "7/10",
        title: "Wellness Plan",
        url: "https://www.youtube.com/watch?v=w4KSjKjA3gM",
      },
      expect.objectContaining({album: {artist: "Isobel", title: "scarlet"}, score: "GIGGENS LOVE IT/10"}),
    ]);
  });

  it("shows every video, without an album, when asked", () => {
    const items = needleDropItems(xml, "all", 20);
    expect(items.length).toBe(15);
    expect(items[0]).toMatchObject({title: "TOP 5 SINGER-SONGWRITER ALBUMS OF 2026"});
    expect(items[0].album).toBeUndefined();
    expect(needleDropItems(xml, "all", 3).length).toBe(3);
  });
});
