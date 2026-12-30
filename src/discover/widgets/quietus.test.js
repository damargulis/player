import fs from "fs";
import path from "path";
import {parseFeed} from "../feed";
import {isAlbumReview, parseQuietusReview, quietusItems} from "./quietus";

const read = (name) => fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8");

describe("the quietus", () => {
  const entries = parseFeed(read("quietus-feed.xml"));

  it("tells album reviews from columns, live reviews, interviews and news", () => {
    const review = (link, categories = ["Reviews"]) => isAlbumReview({categories, link});
    expect(review("https://thequietus.com/quietus-reviews/qasu-serpent-of-the-invisible/")).toBe(true);
    expect(review("https://thequietus.com/quietus-reviews/folk-music-reviews/new-folk/", ["Folk"])).toBe(false);
    expect(review("https://thequietus.com/quietus-reviews/live-reviews/deep-time-review/", ["Live Reviews"])).toBe(false);
    expect(review("https://thequietus.com/quietus-reviews/live-reviews/deep-time-review/")).toBe(false);
    expect(review("https://thequietus.com/interviews/juan-atkins-interview/", ["A Quietus Interview"])).toBe(false);
  });

  it("reads artist, album and standfirst from the description", () => {
    const items = quietusItems(entries, 30);
    expect(items.map((item) => `${item.artist} – ${item.title}`)).toEqual([
      "Qasu – Serpent Of The Invisible",
      "Kemialliset Ystävät – Joskussaaret",
      "Kali Malone – Burning Song",
      "On Fillmore – Inferno",
      "NikNak – Azul",
      "Mayo Thompson – Quiet Days in Cliché",
      "Test Dept | Brith Gof – Gododdin",
    ]);
    expect(items[0]).toMatchObject({
      album: {artist: "Qasu", title: "Serpent Of The Invisible"},
      image: "https://thequietus.com/app/uploads/2026/12/qasu-serpent-of-the-invisible.avif",
      url: "https://thequietus.com/quietus-reviews/qasu-serpent-of-the-invisible/",
    });
    expect(items[0].blurb).toMatch(/^Following up their tQ Album of the Week/);
    expect(quietusItems(entries, 2).length).toBe(2);
  });

  it("falls back to the title when the description is not in the usual shape", () => {
    expect(parseQuietusReview({descriptionHtml: "<p>Something else entirely, at some length here.</p>",
      title: "Bruce Gilbert – London Orbital"}).album).toEqual({artist: "Bruce Gilbert", title: "London Orbital"});
  });
});
