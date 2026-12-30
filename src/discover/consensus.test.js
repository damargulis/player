import {consensusItem, findConsensus, verdicts} from "./consensus";

const NOW = Date.now();
const daysAgo = (n) => new Date(NOW - n * 864e5).toISOString();
const album = (artist, title, over = {}) => ({album: {artist, title}, artist, date: daysAgo(3), id: `${artist}-${title}`,
  title, url: `https://example.com/${title}`, ...over});

describe("critics' consensus", () => {
  it("counts outlets, not widgets: an album in two Pitchfork widgets is one vote", () => {
    const groups = findConsensus([
      {items: [album("Able Baker", "Able Baker", {badge: "Best New Music"}), album("Able Baker", "Able Baker", {score: "8.2"})],
        outlet: "Pitchfork"},
    ], 30, 2, NOW);
    expect(groups).toEqual([]);
  });

  it("finds albums two outlets name, ignoring a trailing edition and case", () => {
    const groups = findConsensus([
      {items: [album("King Gizzard & The Lizard Wizard", "Entropy")], outlet: "Stereogum"},
      {items: [album("King Gizzard and the Lizard Wizard", "Entropy (Deluxe)", {score: "★★☆☆☆"})], outlet: "The Guardian"},
      {items: [album("Someone Else", "Solo")], outlet: "The Quietus"},
    ], 30, 2, NOW);
    expect(groups).toHaveLength(1);
    expect(groups[0].mentions.map((m) => m.outlet)).toEqual(["Stereogum", "The Guardian"]);
  });

  it("joins a review that names only the artist to their one album in the window, and never guesses between two", () => {
    const guardianProse = {artist: "Factory Floor", date: daysAgo(2), id: "g", score: "★★★★☆", title: "Pummelling trio's first album in a decade"};
    const one = findConsensus([
      {items: [album("Factory Floor", "Between Signals")], outlet: "The Quietus"},
      {items: [guardianProse], outlet: "The Guardian"},
    ], 30, 2, NOW);
    expect(one).toHaveLength(1);
    const two = findConsensus([
      {items: [album("Factory Floor", "Between Signals"), album("Factory Floor", "Remixes")], outlet: "The Quietus"},
      {items: [guardianProse], outlet: "The Guardian"},
    ], 30, 2, NOW);
    expect(two).toEqual([]);
  });

  it("keeps to the window and ranks by outlets, then recency", () => {
    const groups = findConsensus([
      {items: [album("A", "Old", {date: daysAgo(40)}), album("B", "Two"), album("C", "Three", {date: daysAgo(1)})], outlet: "X"},
      {items: [album("A", "Old", {date: daysAgo(35)}), album("B", "Two"), album("C", "Three")], outlet: "Y"},
      {items: [album("B", "Two")], outlet: "Z"},
    ], 30, 2, NOW);
    expect(groups.map((g) => g.title)).toEqual(["Two", "Three"]);
  });

  it("builds the card from what each outlet said", () => {
    const [group] = findConsensus([
      {items: [album("Able Baker", "Able Baker", {badge: "Best New Music", image: "https://img", score: "8.2"})], outlet: "Pitchfork"},
      {items: [album("Able Baker", "Able Baker", {buyUrl: "https://ab.bandcamp.com/album/ab", date: daysAgo(1)})],
        outlet: "Bandcamp Daily"},
    ], 30, 2, NOW);
    expect(verdicts(group)).toBe("Pitchfork (Best New Music, 8.2) · Bandcamp Daily");
    expect(consensusItem(group)).toMatchObject({
      album: {artist: "Able Baker", title: "Able Baker"}, badge: "2 outlets", buyUrl: "https://ab.bandcamp.com/album/ab",
      image: "https://img", url: "https://example.com/Able Baker",
    });
  });
});
