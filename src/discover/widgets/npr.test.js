import fs from "fs";
import path from "path";
import {parseFeed} from "../feed";
import {newMusicFridayItems, parseNewMusicFriday, parseNmfLine, reviewAlbum, reviewItems} from "./npr";

const read = (name) => fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8");

describe("npr music", () => {
  it("reads a New Music Friday line", () => {
    expect(parseNmfLine("- Slayyyter, 'wor$t man in america'")).toEqual({artist: "Slayyyter", title: "wor$t man in america"});
    expect(parseNmfLine("- Star's Revenge, 'Star's Revenge II'")).toEqual({artist: "Star's Revenge", title: "Star's Revenge II"});
    expect(parseNmfLine("- Star Moles, 'Highway to Hell' (vinyl reissue)")).toEqual({artist: "Star Moles", title: "Highway to Hell"});
    expect(parseNmfLine("- Sam Barsh, Keyon Harrold & Mark Guiliana, 'Straight08'"))
      .toEqual({artist: "Sam Barsh, Keyon Harrold & Mark Guiliana", title: "Straight08"});
    expect(parseNmfLine("- PPJ, 'Joker' EP")).toEqual({artist: "PPJ", title: "Joker"});
    expect(parseNmfLine("- Kevin Morby, 'Little Wide Open")).toEqual({artist: "Kevin Morby", title: "Little Wide Open"});
  });

  it("lists an episode's albums, the Starting 5 before the lightning round", () => {
    const [episode] = parseFeed(read("npr-podcast.xml")).filter((entry) => /^New Music Friday/.test(entry.title));
    const albums = parseNewMusicFriday(episode.descriptionHtml);
    expect(albums.map((album) => album.title)).toEqual(["wor$t man in america", "a+e", "decembers", "Cocoon", "Dawning",
      "A World of Wounds", "Nitrous", "Is This How Empires Die?", "Ordem Micelial", "Highway to Hell"]);
    expect(albums.map((album) => album.lightning)).toEqual([false, false, false, false, false, true, true, true, true, true]);
    expect(albums[4].artist).toBe("Damon Locks & D-Composed");
  });

  it("reads the one-line layout, where the timestamp heads \"Artist, 'Album'\"", () => {
    const notes = "Intro, in the lightning round.<br/><br/>The Starting 5<br/><br/>(00:00) Introduction & Jobi Riccio, " +
      "'Face The Feeling'<br>(07:49) Dua Saleh, 'Of Earth &amp; Wires'<br/><br/>(33:01) The Lightning Round<br/><br/>" +
      "- Eluvium, 'Virga III'<br/><br/>Sample the albums via our playlist<br>- Not, 'This'";
    expect(parseNewMusicFriday(notes)).toEqual([
      {artist: "Jobi Riccio", lightning: false, title: "Face The Feeling"},
      {artist: "Dua Saleh", lightning: false, title: "Of Earth & Wires"},
      {artist: "Eluvium", lightning: true, title: "Virga III"},
    ]);
  });

  it("makes an item of every album in the newest episodes, and nothing of other episodes", () => {
    const items = newMusicFridayItems(parseFeed(read("npr-podcast.xml")), 40);
    expect(items.length).toBe(23);
    expect(items.filter((item) => /Nov. 20/.test(item.blurb)).map((item) => `${item.artist}|${item.title}|${item.badge}`)).toEqual([
      "Lambchop|Demoed|Starting 5", "Nicole Mitchell & Joe Westerlund|Written in the Universe|Starting 5",
      "Julianna Barwick and Mary Lattimore|Threshold|Starting 5", "Appleseed|Morning Blue|Starting 5",
      "Lael Neale|As Killers Do|Starting 5", "Joshua Redman|If Ever You Would Leave Us (we play for Rollins)|Lightning round",
      "V/A|Grand Theft Auto VI: The Album|Lightning round", "Mineral|Might As Well Be Here|Lightning round",
      "MPH|Here, Forever|Lightning round", "Sheherazaad|Khudgarzi|Lightning round",
    ]);
    expect(items.every((item) => item.album && /new-music-friday/.test(item.url))).toBe(true);
    expect(items[0]).toMatchObject({badge: "Starting 5", blurb: "New Music Friday: The best albums out Dec. 4",
      title: "wor$t man in america"});
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
    expect(newMusicFridayItems(parseFeed(read("npr-podcast.xml")), 4).length).toBe(4);
  });

  it("finds the album in single-album reviews and none in roundups", () => {
    const items = reviewItems(parseFeed(read("npr-reviews.xml")), 20);
    expect(items.map((item) => item.album)).toEqual([
      undefined, // two albums
      undefined, // holiday songs, "From Olivia Rodrigo to 'The Gilded Age,'"
      {artist: "Jim Pugh", title: "New American Symphonies"},
      undefined, // jazz in 1926
      undefined, // Armand Hammer: the album is not named in the feed
      {artist: "U2", title: "Carnaval De Luz"},
      undefined, // three rappers
      {artist: "Stevie Wonder", title: "Songs in the Key of Life"},
      {artist: "Beth Taylor", title: "The Deeps Have Music"},
      {artist: "Leon Bridges", title: "Happiness Anytime"},
    ]);
    expect(items.every((item) => item.blurb && !/</.test(item.blurb))).toBe(true);
    expect(items.some((item) => item.image && /tracking/.test(item.image))).toBe(false);
  });

  it("takes the artist from the url slug only when it names someone", () => {
    expect(reviewAlbum({descriptionHtml: "", link: "https://www.npr.org/2026/12/14/x/from-olivia-rodrigo-to-the-gilded-age",
      title: "From Olivia Rodrigo to 'The Gilded Age,' these artists' holiday songs"})).toBeUndefined();
  });
});
