# src/releases/ — new records by artists in the library

The **New Releases** page (`src/NewReleasesPage.tsx`) lists albums and EPs (and singles, on request) by library artists
released in the last `WINDOW_DAYS` (60), plus anything **announced** with a future date, which
MusicBrainz often lists weeks early. It is deliberately not a discography: nothing older than the
window is fetched, stored or shown. It is built the same way as the concert tracker
(`src/concerts/CLAUDE.md`), so read that first.

## How it asks

**One search per 40 artists, not one browse per artist.** `recentReleaseGroupsQuery`
(`extensions/musicbrainz/api.tsx`) puts a whole batch in one Lucene query —
`arid:(a OR b …) AND firstreleasedate:[<60 days ago> TO *] AND primarytype:(album OR ep OR single) AND NOT
secondarytype:(…)` — so the ~1,013 artists with an mbid cost ~26 requests (about 30s at 1 req/s
on a quiet day) and every artist is checked daily. Browsing release groups per artist would be
~1,000 requests, plus paging for prolific artists. The type exclusion is in the query because
without it a batch fills with dated live bootlegs (one artist here has a dozen "2026-04-24:
Brixton Academy" albums). Results carry each credit's artist id, which is how a record is
attributed — by id, never by name. Ids go into the query **unescaped**, so `artistsByMbid` only
takes what `parseMbid` accepts.

`EXCLUDED_TYPES` drops Live, Compilation, Remix, DJ-mix, Demo and spoken word. Mixtape/Street and
Soundtrack stay: for some artists a mixtape is the new record.

## Dates

MusicBrainz dates are partial. `inWindow` takes a month if it reaches into the window and a bare
year **only if it is a future one** — "2027" is an announcement, "2026" could be January. Date
strings compare lexicographically, which orders partial dates correctly. Never `new Date()` them
(see `localDate` in the root CLAUDE.md). The query's date range is a prefilter only: the search
engine treats "2024" as overlapping `[2024-06-01 TO *]`, so `toRelease` re-checks every result.

## Already owned

Records you already have are hidden and never flagged: by release-group id against `Album.mbid`,
or by title among the albums of an artist on the credit, each side also compared without a
trailing "(Deluxe)"/"[Bonus Tracks]". Checked at render too, so importing the album makes it
disappear without a refresh.

## Where to buy

Each record gets one buy button (`links.tsx`), the first of: the record's **Bandcamp** page, its
**Apple** (iTunes Store) page, its **Qobuz** page, the **artist's Bandcamp** (also where a pre-order
of an announced record appears), or a **Bandcamp search** for artist + title, which is a plain
link. Stores selling *this record* come before the artist's page, which may not have it yet. The
label says which; a search is drawn quieter. Record links come from one
`release?release-group=…&inc=url-rels` request; Apple and Qobuz count only when MusicBrainz files
them as **"purchase for download"** (a streaming link is not a shop), and `open.qobuz.com` is
Qobuz's player, not its store. Across 59 records the download links were Qobuz 33, Apple 33,
Bandcamp 20, 7digital 13, HDtracks 4, Beatport 2, Bleep and mora 1. The artist's page is looked
up only for a record with no shop of its own.

Lookups are carried forward in `releases.json` (`Release.bandcamp`/`apple`/`qobuz`/
`linksCheckedAt`/`linksVersion`, `artistBandcamp` by artist mbid) so they are not repeated daily:
a record with a Bandcamp page is settled, any other is re-asked weekly (links get added after
release), an artist monthly, and only for records shown, not owned ones. `LINKS_VERSION` is
stored per record so that reading a new kind of link re-asks every record once instead of
waiting out the week — the same idea as `Track.genius.missedBy`. A failed lookup is left
unchecked and never fails the refresh.

## Singles

Singles are fetched with everything else but shown only with the **Singles** toggle (off by
default — they outnumber albums and EPs, 101 to 57 here, and an album's run-up is usually three or
four of them). They **do** count as new, for now (`SINGLES_COUNT_AS_NEW`, the one switch if the
count gets noisy — December brings a lot of Christmas singles), so the **New** filter shows new
singles even with the toggle off; otherwise the sidebar would count records the page will not
show. A single is also owned when one of its artist's **tracks** has its title (trailing
"(Radio Edit)" and the like ignored), since a single is usually a song off an album already in
the library.

## Failures

MusicBrainz 503s in bursts when busy, past `fetchWithRetry`'s four attempts — on the first real
run 3 of 26 batches failed. So a failed batch does not fail the refresh: failed batches get one
more try after the rest, artists still unchecked **keep what the last refresh found** for them,
the error says how many groups were missed, and `fetchedAt` is **left alone**, so the cache stays
stale and the background (`backgroundRefreshDue`, 6h after a failure) comes back for a full pass.
Only when every batch fails is the refresh a failure, changing nothing but the error. The page's
"checked … ago" reads `lastAttemptAt` for that reason.

## New, and the sidebar

As concerts: `findUnseen` diffs each refresh and carries unseen ids forward until the page is
opened, `markSeen` clears them, the page's `highlighted` outlives that so the **New** toggle keeps
working, **Favorites** keeps records by an artist with a favourited track (the concerts
page's definition), and the count reaches the sidebar through `alerts.tsx`. Nothing is flagged until a
refresh has got through once (`initialized`), since on the first every record is technically new.

The sidebar shows **New Releases ⟳** while a refresh is actually asking MusicBrainz (and
**Concerts ⟳** during a sweep) through `src/activity.tsx`. It is set inside the refresh, after the
freshness and dev-copy checks, so a refresh that finds the cache fresh never flashes it.

`background.tsx` checks 3 minutes after launch (a minute after concerts) and hourly, refreshing a
day-old cache. A development copy never refreshes on its own (`externalEffectsAllowed('releases')`,
`MYMUSIC_DEV_EFFECTS=releases` to allow it); Refresh on the page always works. Results live in
`DATA_DIR/releases.json`, not `library.json`.

A record attributed to the wrong artist ("Girls²" under a library "Girls") is the artist's
MusicBrainz match being wrong; **Wrong match** on the artist page fixes it.
