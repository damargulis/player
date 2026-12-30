import fixture from "./fixtures/guardian-search.json";
import {parseReviewTitle, parseSearch, searchUrl, stars} from "./guardian";

describe("guardian", () => {
  it("parses the review headline formats", () => {
    expect(parseReviewTitle("Taylor Swift: The Life of a Showgirl review – a glossy record"))
      .toEqual({artist: "Taylor Swift", title: "The Life of a Showgirl"});
    expect(parseReviewTitle("Wolf Alice: The Clearing review | Alexis Petridis's album of the week"))
      .toEqual({artist: "Wolf Alice", title: "The Clearing"});
    expect(parseReviewTitle("Blood Orange – Essex Honey review")).toEqual({artist: "Blood Orange", title: "Essex Honey"});
    expect(parseReviewTitle("Lux by Rosalía review – heavenly")).toEqual({artist: "Rosalía", title: "Lux"});
    expect(parseReviewTitle("The month's best folk albums")).toBeUndefined();
  });

  it("draws stars", () => {
    expect(stars("4")).toBe("★★★★☆");
    expect(stars(undefined)).toBeUndefined();
  });

  it("builds items from the fixture", () => {
    const items = parseSearch(fixture, 0);
    expect(items).toHaveLength(5);
    expect(items[0]).toMatchObject({
      album: {artist: "Taylor Swift", title: "The Life of a Showgirl"},
      blurb: "The superstar’s 12th album is slick & knowing",
      date: "2025-10-03T07:00:12Z", score: "★★★☆☆", title: "The Life of a Showgirl",
      url: "https://www.theguardian.com/music/2025/oct/03/taylor-swift-the-life-of-a-showgirl-review",
    });
    expect(items[0].image).toMatch(/^https:/);
    expect(items[3].album).toBeUndefined();
    expect(items[3].score).toBeUndefined();
  });

  it("filters by minimum stars", () => {
    expect(parseSearch(fixture, 4).map((i) => i.artist)).toEqual(["Wolf Alice", "Blood Orange", "Mahler"]);
    expect(parseSearch(fixture, 5)).toHaveLength(1);
  });

  it("throws on an error response", () => {
    expect(() => parseSearch({response: {status: "error", message: "Invalid authentication credentials"}}, 0))
      .toThrow(/Invalid authentication/);
  });

  it("asks for album reviews", () => {
    const url = searchUrl("k", 8);
    expect(url).toContain("tag=tone%2Falbumreview");
    expect(url).toContain("page-size=8");
    expect(url).toContain("order-by=newest");
  });
});
