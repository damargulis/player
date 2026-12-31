# src/discover/ — the Discover tab

A gallery of widgets (`src/DiscoverPage.tsx`), each showing new music from one source. Widgets are
dragged by their header to reorder, sized from four presets (`SIZES` in `types.tsx`: small, wide,
tall, large — fixed presets rather than free resizing, which the old React here does badly), and
configured from their ⚙. The arrangement is saved to `DATA_DIR/discover.json` (`layout.tsx`). **Moving uses plain mouse
events, not HTML5 drag and drop** (`grab` in `DiscoverPage.tsx`): press on a header, move over
another widget (it highlights, the carried one fades), release. HTML5 drag and drop in this
Electron window highlighted the targets and then dropped nothing on release, through two fixes
that only the browser's own drag gesture could have tested, which DevTools cannot start here.
Mouse events can be driven through `Input.dispatchMouseEvent` and were checked that way, both
directions. A drop lands **after** the target going forward and **before** it going back
(`dropWidget`). Presses on the header's buttons, menus and links are left alone. Note when testing
with synthetic input: a widget below the window's visible area, or the part of one under the
player bar, receives nothing.

Cards: an artist already in the library is shown by their name being the link to them (a dotted
underline), with no extra label. A fetch that runs past `FETCH_DEADLINE_MS` (20 min) gives up with
a message instead of leaving the widget on "Loading…" for good (`withDeadline` in `cache.tsx`);
`loadingMessage` tells a slow widget's reader what to expect. The main window runs with
`backgroundThrottling: false` (`public/electron.js`): Chromium otherwise slows a hidden or covered
window's timers to about one a minute, and every paced MusicBrainz request waits on one.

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
  It is given `WidgetComponentProps`: its settings, the library, `goToArtist`, and every widget
  definition — the last so DJ Picks can read the other widgets without importing the registry,
  which lists it (that import was a cycle).
- **A known shop page**: set `item.buyUrl` when the source names the record's page (Bandcamp
  Daily's articles embed it); the card uses it instead of a MusicBrainz lookup.
- **Empty**: `emptyMessage` replaces "Nothing here right now." when that would mislead.
- **Type-checking**: `tsc -p tsconfig.json` includes `./src/*` and what it imports, so a widget is
  only checked once `registry.tsx` imports it, and `tslint --project` refuses it until then (use
  `tslint -c tslint.json <file>`). Register before trusting a clean `tsc`.
- Keep a widget's parsing in pure exported functions and test them against a saved sample of the
  real response (`widgets/fixtures/`), as `framework.test.js` does for Stereogum: feeds change, and
  a fixture is how a broken parser shows up as a failing test rather than an empty widget.

## The widgets

| Widget | Source | Notes |
|---|---|---|
| Critics' consensus | the other widgets' caches | `consensus.tsx`. Albums named by two or more outlets (widgets with `reviews: true`, counted per `source.label`, so Pitchfork's two widgets are one vote) in the last N days; no requests of its own, and it redraws on `subscribeCache`. "&" and "and" match. A review naming only the artist (Guardian prose headlines) joins that artist's album only when the window holds exactly one. It measures attention, not acclaim: a 2-star review counts, and each card shows the verdicts. Each outlet gets its own read button (`DiscoverItem.links`) instead of one Read. Dates compare as times, never as text: feeds write "Mon, 01 Dec 2026" and APIs "2026-12-04" |
| DJ Picks | Anthropic API | `src/discover/dj/`; a separate conversation from the playback DJ, sharing its memory; see src/dj/CLAUDE.md. Its ⚙ picks the model (`optionsFrom` fills the list from the DJ's Models API cache); the choice is fixed per conversation, since replayed thinking is only valid with the model that wrote it |
| Best New Music, Latest Pitchfork reviews | pitchfork.com | BNM from the `/reviews/best/albums/` list (the RSS reaches back only ~19 days), each review page's own `musicRating.isBestNewMusic` (other copies on a page belong to related reviews). scores from the same `musicRating` (the review is marked free to read, `isPaywalled: false`) |
| Album of the Week | Stereogum RSS | album is the `<em>` in the description; blurb from the article's `og:description` |
| Bandcamp Daily | RSS | Album of the Day by category; each article's embedded player gives the exact `buyUrl` |
| Similar artists | ListenBrainz labs + MusicBrainz | one request per seed (batching misattributes shared candidates); album to start with = latest studio album from MusicBrainz. ListenBrainz's popularity API needs a token and the JSON behind its artist pages is the site's own, so neither is used. Members of library bands are skipped (`member of band` relations) — they dominated the first real run. Producers and session players still get through |
| On the bill | the concert cache | `Concert.otherPerformers`, kept by `matchConcerts` from the next sweep on; no network |
| Evil Speakers | `stevenhyden.substack.com/feed` | Steven Hyden's paid newsletter; the public feed carries each post's free preview only, so an "Album Reviews:" post gives its first album (the first heading, "Artist — Album") and the other artists by name from the intro. Catalog Club titles name the record and year. The feed holds the last 20 posts, so around year-end it can show only a couple of reviews |
| The Quietus | RSS | album reviews are category "Reviews" at exactly `/quietus-reviews/<slug>/` |
| NPR Music | `feeds.npr.org/510019` (All Songs Considered's New Music Friday) / `1104` (reviews) | `1105` is interviews; `1108` stopped in 2025 |
| The Needle Drop | YouTube channel feed via Node `https` | YouTube 503s a browser UA, and was 503ing everything from here on 2026-12-30 |
| Guardian reviews | Open Platform API, `tone/albumreview` | needs `GUARDIAN_API_KEY` (in `.env.local` for dev, `DATA_DIR/.env` for the installed app). Many headlines are prose ("King Gizzard … stumble on this foray"), so the artist falls back to a `music/` keyword tag; unrated results are round-ups and dropped. Fixture is a real response |

Not built: Consequence (its reviews feed is almost all film and TV, headlines unparseable).


## Sources

Verified reachable on 2026-12-30 (see the research notes in the commit history for more):
Pitchfork album reviews RSS, Stereogum Album of the Week RSS, Bandcamp Daily RSS (items carry an
"Album of the Day" category), The Quietus RSS, NPR Music (`feeds.npr.org/1105/rss.xml`), The
Needle Drop's YouTube feed (no browser UA), the Guardian Open Platform API (needs a free key; the
public `test` key is gone and the RSS answers 403). Not usable: Album of the Year and Metacritic
(no API, scraping against their terms), Brooklyn Vegan, Resident Advisor, NPR Tiny Desk, Reddit
without OAuth.
