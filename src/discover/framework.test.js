import {addWidget, defaultLayout, dropWidget, moveWidget, removeWidget, resizeWidget, updateSettings} from "./layout";
import {isFresh, withDeadline} from "./cache";
import {parseFeed, plainText, withinDays} from "./feed";
import {settingsFor} from "./types";
import {splitAlbumOfTheWeek} from "./widgets/stereogum";

const defs = ["a", "b", "c"].map((type) => ({defaultSize: "small", description: "", title: type, type}));

describe("layout", () => {
  const ids = (layout) => layout.widgets.map((widget) => widget.type);

  it("starts with one of each, and moves a widget before another or to the end", () => {
    const layout = defaultLayout(defs);
    expect(ids(layout)).toEqual(["a", "b", "c"]);
    const c = layout.widgets[2].id;
    const a = layout.widgets[0].id;
    expect(ids(moveWidget(layout, c, a))).toEqual(["c", "a", "b"]);
    expect(ids(moveWidget(layout, a, undefined))).toEqual(["b", "c", "a"]);
    expect(ids(moveWidget(layout, a, a))).toEqual(["a", "b", "c"]);
  });

  it("drops a widget after the one it lands on when dragged forward, before it when dragged back", () => {
    const layout = defaultLayout(["a", "b", "c", "d"].map((type) => ({defaultSize: "small", description: "", title: type, type})));
    const [a, b, , d] = layout.widgets.map((widget) => widget.id);
    expect(ids(dropWidget(layout, a, b))).toEqual(["b", "a", "c", "d"]);
    expect(ids(dropWidget(layout, a, d))).toEqual(["b", "c", "d", "a"]);
    expect(ids(dropWidget(layout, d, b))).toEqual(["a", "d", "b", "c"]);
    expect(ids(dropWidget(layout, b, b))).toEqual(["a", "b", "c", "d"]);
    expect(ids(dropWidget(layout, a, undefined))).toEqual(["b", "c", "d", "a"]);
  });

  it("resizes, configures, removes and adds without touching the others", () => {
    const layout = defaultLayout(defs);
    const b = layout.widgets[1].id;
    expect(resizeWidget(layout, b, "large").widgets.map((w) => w.size)).toEqual(["small", "large", "small"]);
    expect(updateSettings(updateSettings(layout, b, {days: 7}), b, {count: 3}).widgets[1].settings)
      .toEqual({count: 3, days: 7});
    expect(ids(removeWidget(layout, b))).toEqual(["a", "c"]);
    const added = addWidget(layout, defs[0]);
    expect(ids(added)).toEqual(["a", "b", "c", "a"]);
    expect(new Set(added.widgets.map((w) => w.id)).size).toBe(4);
  });

  it("fills settings in from the definition's defaults", () => {
    const def = {settings: [{default: 30, key: "days"}, {default: 5, key: "count"}]};
    expect(settingsFor(def, {settings: {days: 7}})).toEqual({count: 5, days: 7});
  });
});

describe("cache freshness", () => {
  const def = {maxAgeMs: 1000};
  it("refetches when old or when the settings changed", () => {
    const entry = {fetchedAt: 10000, items: [], settingsKey: JSON.stringify({days: 7})};
    expect(isFresh(entry, def, {days: 7}, 10500)).toBe(true);
    expect(isFresh(entry, def, {days: 7}, 11500)).toBe(false);
    expect(isFresh(entry, def, {days: 30}, 10500)).toBe(false);
    expect(isFresh({items: []}, def, {}, 0)).toBe(false);
  });
});

describe("feeds", () => {
  it("reads RSS items, decoding entities and finding the image", () => {
    const xml = `<?xml version="1.0"?><rss xmlns:media="http://search.yahoo.com/mrss/"><channel>
      <item><title>Album Of The Week: King Gizzard &amp;#038; The Lizard Wizard Entropy</title>
      <link>https://example.com/a</link><pubDate>Mon, 28 Dec 2026 05:00:00 +0000</pubDate>
      <category><![CDATA[Reviews]]></category>
      <description><![CDATA[The post Album Of The Week: King Gizzard &amp; The Lizard Wizard <em>Entropy</em> appeared first.]]></description>
      <media:content url="https://example.com/cover.jpg" medium="image"/></item></channel></rss>`;
    const [entry] = parseFeed(xml);
    expect(entry.link).toBe("https://example.com/a");
    expect(entry.categories).toEqual(["Reviews"]);
    expect(entry.image).toBe("https://example.com/cover.jpg");
    expect(entry.description).toBe("The post Album Of The Week: King Gizzard & The Lizard Wizard Entropy appeared first.");
    expect(splitAlbumOfTheWeek(entry.descriptionHtml)).toEqual({artist: "King Gizzard & The Lizard Wizard", title: "Entropy"});
  });

  it("reads Atom entries", () => {
    const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Review</title>
      <link rel="alternate" href="https://example.com/v"/><published>2026-12-29T10:00:00Z</published>
      <summary>Short &lt;b&gt;take&lt;/b&gt;</summary></entry></feed>`;
    const [entry] = parseFeed(xml);
    expect(entry.link).toBe("https://example.com/v");
    expect(entry.description).toBe("Short take");
  });

  it("strips tags and keeps undated entries in a window", () => {
    expect(plainText("<p>One&nbsp;<i>two</i></p>")).toBe("One two");
    expect(withinDays(undefined, 7)).toBe(true);
    expect(withinDays(new Date(Date.now() - 3 * 864e5).toISOString(), 7)).toBe(true);
    expect(withinDays(new Date(Date.now() - 9 * 864e5).toISOString(), 7)).toBe(false);
  });
});

describe("the fetch deadline", () => {
  it("gives up on work that never settles, and passes through work that does", async () => {
    await expect(withDeadline(new Promise(() => undefined), 20)).rejects.toThrow(/took too long/);
    await expect(withDeadline(Promise.resolve(3), 1000)).resolves.toBe(3);
    await expect(withDeadline(Promise.reject(new Error("503")), 1000)).rejects.toThrow("503");
  });
});
