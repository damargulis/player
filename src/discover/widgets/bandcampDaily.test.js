import fs from "fs";
import path from "path";
import {parseFeed} from "../feed";
import {bandcampItems, featuredAlbumUrl, splitAlbumOfTheDay, standfirst} from "./bandcampDaily";

const read = (name) => fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8");

describe("bandcamp daily", () => {
  const entries = parseFeed(read("bandcampDaily-feed.xml"));

  it("splits an Album of the Day title", () => {
    expect(splitAlbumOfTheDay("Damon Locks & D-Composed, “Dawning”"))
      .toEqual({artist: "Damon Locks & D-Composed", title: "Dawning"});
    expect(splitAlbumOfTheDay("Justice, “Grand Theft Auto VI: Original Score”"))
      .toEqual({artist: "Justice", title: "Grand Theft Auto VI: Original Score"});
    expect(splitAlbumOfTheDay("The Best Jazz of 2026")).toBeUndefined();
    expect(standfirst("A record. Read full story on the Bandcamp Daily.")).toBe("A record.");
  });

  it("keeps only Albums of the Day by default, each one an album", () => {
    const items = bandcampItems(entries, "aotd", 30);
    expect(items.length).toBe(11);
    expect(items.every((item) => item.album && item.image && item.blurb && item.url)).toBe(true);
    expect(items[1]).toMatchObject({
      album: {artist: "Shane Butler", title: "Heavy Debt"},
      blurb: "On his first solo outing, the ex-Quilt member adds ambient minimalism and meditative drones to his " +
        "swirling folk-rock and psychedelia.",
      image: "https://f4.bcbits.com/img/0048937543_10.jpg",
      url: "https://daily.bandcamp.com/album-of-the-day/shane-butler-heavy-debt-review",
    });
    expect(items.find((item) => item.artist === "Various Artists").title)
      .toBe("Sound City Joburg: South Africa’s Township Soul 1969-1981");
    expect(bandcampItems(entries, "aotd", 3).length).toBe(3);
  });

  it("shows features without an album when asked for everything", () => {
    const items = bandcampItems(entries, "all", 40);
    expect(items.length).toBe(entries.length);
    expect(items[0]).toMatchObject({badge: "Best of 2026", title: "The Best Latin Music of 2026"});
    expect(items[0].album).toBeUndefined();
    expect(items.filter((item) => item.album).length).toBe(11);
  });

  it("finds the featured album's own page in the article, not a record it mentions", () => {
    expect(featuredAlbumUrl(read("bandcampDaily-article.html"))).toBe("https://shanesbutler.bandcamp.com/album/heavy-debt");
    expect(featuredAlbumUrl("<html><body><p>none</p></body></html>")).toBeUndefined();
  });
});
