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

  // the fixture is a real response (2026-12-30), trimmed to the fields asked for
  it("builds items from a real response, leaving out the unrated round-ups", () => {
    const items = parseSearch(fixture, 0);
    expect(items).toHaveLength(8);
    expect(items.map((item) => item.title)).not.toContain(expect.stringMatching(/Five we missed/));
    const slayyyter = items.find((item) => item.artist === "Slayyyter");
    expect(slayyyter).toMatchObject({album: {artist: "Slayyyter", title: "Worst Man in America"}, score: "★★★★☆"});
    expect(slayyyter.image).toMatch(/^https:/);
    expect(slayyyter.url).toMatch(/^https:\/\/www\.theguardian\.com\//);
  });

  it("names the artist from a music keyword tag when the headline does not, and never a place", () => {
    const items = parseSearch(fixture, 0);
    const gizzard = items.find((item) => /King Gizzard/.test(item.title));
    expect(gizzard.artist).toBe("King Gizzard and the Lizard Wizard");
    expect(gizzard.score).toBe("★★☆☆☆");
    const jazz = items.find((item) => /best jazz album/.test(item.title));
    expect(jazz.artist).toBeUndefined();
  });

  it("filters by minimum stars", () => {
    expect(parseSearch(fixture, 4)).toHaveLength(7);
    expect(parseSearch(fixture, 5)).toHaveLength(0);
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
    expect(url).toContain("show-tags=keyword");
  });
});
