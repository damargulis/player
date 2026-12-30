# src/discover/ — the Discover tab

A gallery of widgets (`src/DiscoverPage.tsx`), each showing new music from one source. Widgets are
dragged by their header to reorder, sized from four presets (`SIZES` in `types.tsx`: small, wide,
tall, large — fixed presets rather than free resizing, which the old React here does badly), and
configured from their ⚙. The arrangement is saved to `DATA_DIR/discover.json` (`layout.tsx`).

## Writing a widget

A widget is a `WidgetDefinition` (`types.tsx`) in `widgets/<name>.tsx`, listed in `registry.tsx`.
Most implement only `fetch(settings)`, returning `DiscoverItem`s, and the shared `ItemCard` draws
them: cover, title, artist, score/badge chips, a blurb, **Read** (the item's `url`) and a **buy
button**. Set `item.album = {artist, title}` whenever the item is one album: that is what the buy
link (`buy.tsx`: the record's Bandcamp → Apple → Qobuz via MusicBrainz, else a Bandcamp search;
cached in `discover-links.json`) and the "In library" / "Artist you have" chips key on. Leave it
off for features, lists and videos.

- **Fetching**: `feed.tsx` has `fetchFeed` (RSS and Atom via `DOMParser`), `fetchText`,
  `pageSummary` (a page's `og:description`/`og:image`, for feeds whose descriptions are
  boilerplate), `plainText`, `withinDays`. The windows run with `webSecurity: false`, so any host
  can be fetched from the renderer. The renderer's `fetch` always sends Chromium's User-Agent and
  cannot change it; a host that rejects that (YouTube's feeds answer 503 to a browser UA) needs
  Node's `https` instead, which the renderer can use (`nodeIntegration`).
- **Caching**: `cache.tsx` keeps each instance's last items in `discover-cache.json` and only calls
  `fetch` again when they are older than `maxAgeMs` (6h default) or the settings changed; Refresh
  forces it. A failed fetch keeps the last good items and shows the error above them. So `fetch`
  should simply throw a readable `Error` on failure.
- **Settings**: `settings: WidgetSetting[]` (number or select), read with the defaults filled in.
- **Keys**: a widget needing an API key reads it with `readEnvValue` (`src/envFile.tsx`; a miss
  is cached for the process, so adding one needs a restart) and sets `isConfigured`/`setupHelp`.
- **Own interface**: a widget that is not a list (the DJ) supplies `Component` instead of `fetch`.
- Keep a widget's parsing in pure exported functions and test them against a saved sample of the
  real response (`widgets/fixtures/`), as `framework.test.js` does for Stereogum: feeds change, and
  a fixture is how a broken parser shows up as a failing test rather than an empty widget.

## Sources

Verified reachable on 2026-12-30 (see the research notes in the commit history for more):
Pitchfork album reviews RSS, Stereogum Album of the Week RSS, Bandcamp Daily RSS (items carry an
"Album of the Day" category), The Quietus RSS, NPR Music (`feeds.npr.org/1105/rss.xml`), The
Needle Drop's YouTube feed (no browser UA), the Guardian Open Platform API (needs a free key; the
public `test` key is gone and the RSS answers 403). Not usable: Album of the Year and Metacritic
(no API, scraping against their terms), Brooklyn Vegan, Resident Advisor, NPR Tiny Desk, Reddit
without OAuth.
