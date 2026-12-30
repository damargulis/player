import fs from "fs";
import path from "path";
import {parseFeed} from "../feed";
import {
  albumReviews, parseBestList, parseReviewPage, reviewRating, splitItemReviewed, toItem,
} from "./pitchfork";

const fixture = (name) => fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8");

describe("pitchfork: review pages", () => {
  it("reads a Best New Music review", () => {
    expect(parseReviewPage(fixture("pitchfork-review-bnm.html"))).toEqual({
      artist: "Able Baker",
      blurb: expect.stringMatching(/^The Midwest band’s debut full-length/),
      date: "2026-12-14T00:03:00.000-05:00",
      image: expect.stringMatching(/^https:\/\/media\.pitchfork\.com\/photos\/6b1c3d99be1ad41f0e4e2fba\//),
      isBestNewMusic: true,
      isBestNewReissue: false,
      score: "8.2",
      title: "Able Baker",
    });
  });

  it("takes the review's own rating, not a related Best New Music one earlier or later in the page", () => {
    const html = fixture("pitchfork-review-plain.html");
    // the page does embed other reviews marked Best New Music, which is the trap
    expect(html).toMatch(/"isBestNewMusic":true/);
    const review = parseReviewPage(html);
    expect(review.isBestNewMusic).toBe(false);
    expect(review.score).toBe("7.5");
    expect(review.artist).toBe("Cameron Winter / Dave Harrington");
    expect(review.title).toBe("Heavy Metal Redux");
  });

  it("reads Best New Reissue, and prints whole scores the way Pitchfork does", () => {
    const review = parseReviewPage(fixture("pitchfork-review-reissue.html"));
    expect(review).toMatchObject({artist: "Silkworm", isBestNewMusic: false, isBestNewReissue: true,
      score: "8.5", title: "Firewater (30th Anniversary Edition)"});
    expect(reviewRating('"isMusicReview":true,"isTrackReview":false,"musicRating":{"isBestNewMusic":false,"score":8}'))
      .toEqual({isBestNewMusic: false, isBestNewReissue: false, score: 8});
  });

  it("falls back to the multi-review header, and says unknown rather than false when there is neither", () => {
    const header = '"multiReviewHeaderProps":{"artistDetails":[],"itemsReviewed":[{"albumId":"x","dangerousHed":"A",' +
      '"musicRating":{"isBestNewMusic":true,"isBestNewReissue":false,"score":9.1},"image":{}}]}';
    expect(reviewRating(header)).toEqual({isBestNewMusic: true, isBestNewReissue: false, score: 9.1});
    expect(reviewRating('"ratingValue":{"isBestNewMusic":true}')).toBeUndefined();
    expect(parseReviewPage("<html></html>")).toEqual({});
  });

  it("splits the artist off at the first colon only", () => {
    expect(splitItemReviewed("Lotti Tauber: Concern and Simplicity Volume 1: Original Recordings, 1981–1986"))
      .toEqual({artist: "Lotti Tauber", title: "Concern and Simplicity Volume 1: Original Recordings, 1981–1986"});
    expect(splitItemReviewed("No colon here")).toBeUndefined();
  });
});

describe("pitchfork: feed and list", () => {
  it("reads the feed's album reviews", () => {
    const entries = albumReviews(parseFeed(fixture("pitchfork-feed.xml")));
    expect(entries.length).toBe(30);
    expect(entries[1]).toMatchObject({
      date: "Tue, 29 Dec 2026 05:00:00 +0000",
      image: expect.stringMatching(/^https:\/\/media\.pitchfork\.com\//),
      link: "https://pitchfork.com/reviews/personal-trainer-human-assholes/",
      title: "Human Assholes",
    });
    expect(entries[1].description).toMatch(/^The Amsterdam indie rockers’ third album/);
  });

  it("reads the Best New Music list's urls in order", () => {
    const urls = parseBestList(fixture("pitchfork-best-albums.html"));
    expect(urls.length).toBeGreaterThan(10);
    expect(urls.slice(0, 3)).toEqual([
      "https://pitchfork.com/reviews/albums/able-baker-able-baker/",
      "https://pitchfork.com/reviews/albums/happydranker-the-clean-up-crew-volume-1/",
      "https://pitchfork.com/reviews/albums/atlas-sound-thanatos/",
    ]);
  });

  it("makes a card from the feed entry and the page, with the album for the buy link", () => {
    const entry = albumReviews(parseFeed(fixture("pitchfork-feed.xml")))
      .find((e) => /able-baker-able-baker/.test(e.link));
    const item = toItem(entry.link, parseReviewPage(fixture("pitchfork-review-bnm.html")), entry);
    expect(item).toMatchObject({
      album: {artist: "Able Baker", title: "Able Baker"},
      artist: "Able Baker",
      badge: "Best New Music",
      id: entry.link,
      title: "Able Baker",
      url: entry.link,
    });
    expect(item.score).toBeUndefined();
    expect(item.image).toBe(entry.image);
    // a page that could not be fetched still leaves a card, without an album to look up
    expect(toItem(entry.link, {}, entry)).toMatchObject({album: undefined, badge: undefined, title: "Able Baker"});
  });
});
