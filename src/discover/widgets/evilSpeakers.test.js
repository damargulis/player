import {evilSpeakersItems, reviewedArtists, splitCatalogClub, splitHeading} from "./evilSpeakers";
import fs from "fs";
import {parseFeed} from "../feed";
import path from "path";

// the real feed (2026-12-30), each post trimmed to its cover, opening and first heading
const entries = parseFeed(fs.readFileSync(path.join(__dirname, "fixtures/evilSpeakers-feed.xml"), "utf8"));

describe("Evil Speakers", () => {
  it("splits a review heading on its dash, whatever space follows it", () => {
    expect(splitHeading("King Gizzard & The Lizard Wizard — Entropy"))
      .toEqual({artist: "King Gizzard & The Lizard Wizard", title: "Entropy"});
    expect(splitHeading("Not a review heading")).toBeUndefined();
  });

  it("reads the artists a column covers from its intro", () => {
    expect(reviewedArtists("Thank you for reading Evil Speakers. In this column I review new releases by King Gizzard " +
      "& The Lizard Wizard, the Rolling Stones, Emma Ogier, and Font. Next week, look for my list."))
      .toEqual(["King Gizzard & The Lizard Wizard", "the Rolling Stones", "Emma Ogier", "Font"]);
    expect(reviewedArtists("Nothing to see here.")).toEqual([]);
  });

  it("reads a Catalog Club title, possessive apostrophe or not", () => {
    expect(splitCatalogClub("Catalog Club: Vince Guaraldi Trio’s “A Charlie Brown Christmas” (1965)"))
      .toEqual({artist: "Vince Guaraldi Trio", title: "A Charlie Brown Christmas", year: "1965"});
    expect(splitCatalogClub("Catalog Club: The Beach Boys’ “The Beach Boys’ Christmas Album” (1964)"))
      .toEqual({artist: "The Beach Boys", title: "The Beach Boys’ Christmas Album", year: "1964"});
  });

  it("shows the first album of each review post from the real feed, with the others named", () => {
    const items = evilSpeakersItems(entries, "reviews", 10);
    expect(items.map((item) => `${item.artist} — ${item.title}`)).toEqual([
      "King Gizzard & The Lizard Wizard — Entropy",
      expect.stringMatching(/ — /),
    ]);
    expect(items[0].album).toEqual({artist: "King Gizzard & The Lizard Wizard", title: "Entropy"});
    expect(items[0].blurb).toContain("Also reviewed: the Rolling Stones, Emma Ogier, Font.");
    expect(items[0].image).toMatch(/^https:\/\/substackcdn\.com\//);
  });

  it("switches to Catalog Club, and never shows the playlists and essays", () => {
    const catalog = evilSpeakersItems(entries, "catalog", 10);
    expect(catalog.map((item) => item.title)).toEqual(["A Charlie Brown Christmas"]);
    expect(catalog[0].badge).toBe("Catalog Club · 1965");
    expect(evilSpeakersItems(entries, "both", 10)).toHaveLength(3);
  });
});
