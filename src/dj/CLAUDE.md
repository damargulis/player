# src/dj/ — DJ mode

## DJ mode

`src/dj/` lets Claude pick what plays. Tools over the library/queue live in `src/dj/tools.tsx` and drive a `DJPlaylist` (`src/playlist/DJPlaylist.tsx`, a history + editable `upcoming` queue; `DJ_QUEUE_UPDATED` bumps `queueVersion` so queue views re-render despite in-place mutation). Two front ends share them: the in-app **DJ** page (the primary one now that an API key is configured) (`src/DJPage.tsx` + `src/dj/session.tsx`, calls the Messages API directly with `ANTHROPIC_API_KEY` from `.env.local`; the model is pinned as `DJ_MODEL` in `src/dj/model.tsx` and selectable from a dropdown in the DJ page header. The **default never moves on its own** — a new model changing behaviour and cost unasked is a surprise, not an upgrade — but the dropdown is filled from the **Models API** (`GET /v1/models`, cached in `DATA_DIR/dj-models.json`, refreshed at most daily), so a model released after this code was written appears by itself. Choosing one writes an override to the same file; clearing it returns to `DJ_MODEL`, and `selectedModel()` is what `createMessage` actually sends. `src/dj/model.tsx` (the constant and `modelLabel`) and `src/dj/apiAuth.tsx` (key and headers) are **leaf modules with no imports**, because `api.tsx` needs the chosen model and `models.tsx` needs to call the API — importing each other directly is the cycle `owner.tsx` already exists to avoid — hand-rolled client in `src/dj/api.tsx` because the SDK doesn't compile under TS 3.7/webpack 4; streamed SSE so replies type out and the busy line shows live reasoning, adaptive thinking with summarized display, server-side `web_search`, and a Verbose toggle that shows reasoning and every tool call). `readStream` assembles the same response shape a non-streamed call returns — including `tool_use` inputs from `input_json_delta` and thinking signatures, which must be replayed intact — so the tool loop is unaware of the transport. Streaming emits on every delta, so `App.tsx` coalesces the `dj-state` pushes to the phone., and the **MCP bridge** (`dj-mcp/server.js`, zero-dep stdio server registered in `.mcp.json`; proxies to `GET /dj/tools` / `POST /dj/tool` on the Express server → renderer IPC). With the app running, `/dj <mood>` in Claude Code uses the bridge and the user's Claude subscription instead of API credits. Both mobile clients show the queue (albums folded into one row via the snapshot's `group`/`groupName`) and can drop tracks or whole albums with a `dj-remove` action; every client routes removal through `session.removeFromQueue`, which reports a dropped album as one rejection rather than a wall of tracks. The app menu's **DJ → Copy link for phone** puts the right LAN URL on the clipboard (private ranges preferred, so a VPN interface can't hand out an unreachable address). Any phone can reach the DJ with no install: `GET /dj` serves a self-contained chat page (`public/dj-web/`) off the LAN, which speaks the same socket protocol and is Add-to-Home-Screen-able on iOS. The page is served `no-cache` and the server emits a `dj-build` id (the page's mtime) on every socket connect, so an open home-screen app reloads itself after a deploy — no re-adding the bookmark. Reach it by LAN IP; the `.local` name drifts (the host is already `MacBook-Pro-3`), so pin the Mac's IP with a DHCP reservation. Messages carry a speaker: the DJ page and the Android app are always `OWNER` (`src/dj/session.tsx`), while the web app asks for a name — taken from `?who=` in the URL first (a home-screen icon keeps the URL it was added with, so that survives storage clearing), then `localStorage`. `drain()` is the only caller of `runTurn`, so it **must** forward the queued `speaker` — it once did not, and because `runTurn`'s speaker parameter is optional there was no type error. Every message from every client arrived unattributed, the DJ never knew who it was answering, and no transcript label ever appeared; `src/dj/speaker.test.js` pins it. A name is shown whenever the speaker is **not** the owner, and the owner's own name appears only once someone else has spoken — so a solo session stays clean but a guest chatting alone is never anonymous. (The earlier rule hid names until two people had spoken, which made Chloe's messages look unattributed and is the bug this replaced.) The snapshot carries `owner` so every client can apply it; the rule is duplicated in `DJPage.tsx`, `public/dj-web/index.html` and `DJChatScreen.kt` — keep the three in step, as with the colour hash. Each speaker gets a stable colour hashed from their name (`src/dj/speakerColor.tsx`, duplicated verbatim in `public/dj-web/index.html` and `DJChatScreen.kt` — keep the three hashes in step so a person looks the same everywhere). Entries carry `at` (epoch ms, stamped in `addEntry` and passed through the snapshot) and each client renders it in the viewer's own locale, hour and minute only — `clockTime` in `src/utils.tsx`, duplicated in the web page and `DJChatScreen.kt`, the third thing those three must keep in step. An entry without `at` renders no time rather than the epoch. The Android app drives the same in-app session from its DJ screen (`MusicNative/.../DJChatScreen.kt` + `DJChatState.kt`) over socket.io: `dj-message`/`dj-sync`/`dj-new-session` actions in, `dj-state` transcript out. The MCP bridge prefers the packaged app (port 4443) over the dev app (4444) when both are running; pin one with `MYMUSIC_DJ_PORT=4444 claude`. Taking over the queue is non-destructive: `ensureDJPlaylist` adopts the playing track and inherits the previous playlist's `getUpcoming()` via `SWAP_PLAYLIST`, which deliberately leaves `currentlyPlayingId`/`isPlaying`/`time` alone. `end_session` is the exact mirror — `handBackToShuffle` swaps in a `RandomAlbumPlaylist` the same non-destructive way, so what is playing finishes and the shuffle picks up at the next track. (Hence the action's name: it runs in both directions, and `DJ_TAKE_OVER` would be a lie on the way out.) There is no "session ended" flag to disagree with reality — `isActive()` just asks whether the playlist is a `DJPlaylist`, so handing it back *is* ending the set and queueing anything later starts a new one. `runTurn` deliberately does **not** call `ensureDJPlaylist`: every tool that needs the queue creates it itself, so merely chatting no longer seizes playback — without that, "thanks, goodnight" after `end_session` would grab the queue straight back. The opening message of an in-app session carries the last few days of plays (`recentlyPlayedBrief`), so avoiding just-heard tracks doesn't depend on the DJ choosing to call `recent_plays` — which matters because sessions are often one turn. `src/dj/concertInfo.tsx` lets the DJ see upcoming shows, but only via the artist lookups (`get_artist`, `list_artists`), the views of what is already playing or queued (`now_playing`, `get_queue`), and an explicit `concerts` tool — deliberately **not** `search_library`/`sample_tracks`/`search_albums`, since a tour date sitting beside a candidate is how a set ends up chosen for who happens to be touring. The low-queue notice is **worded when it is sent, not when it is queued** (`refillText` in `drain`). The check (`maybeRefill`) runs on a track change, which can land in the middle of the DJ's own turn; the notice then waits behind that turn, and the turn is often the one filling the queue — so the DJ was told "Only 2 track(s) left" with 15 queued, "right after I add tracks", three times before the cause was found. The count was true when taken; it was a minute stale when read. Now it is recounted as it is sent and dropped if the queue is no longer low. `src/dj/refillTiming.test.js` replays it against a stubbed API. A diagnostic log (`dj-refill-log.json`) found it — every record had a queue genuinely that short, freshly taken over and not yet written — and was removed with the fix; the file is left over in `DATA_DIR`. `src/dj/activity.tsx` tracks idle/pause time and app uptime so the DJ can tell an empty room from a bad set; skips and removals are attributed to whoever caused them (`QueueTransition.actor`, defaulting to `OWNER` for the desktop and Android; the web app names the sender, and `DJ_ACTOR` marks the DJ's own `skip_current`); the session also reports likes, hand-pruned tracks, and whole-album skips (distinct from single-track skips, via `DJPlaylist`'s recorded transitions) as playback feedback. Long-term DJ memory is Anthropic's client-side memory tool (`memory_20250818`) backed by `src/dj/memory.tsx`: a sandboxed `/memories` tree stored in `DATA_DIR/dj-memories/`, exposed natively on the API path and as a plain `memory` tool over MCP, so both front ends share one set of notes (viewable on the DJ page).

## The set runs until someone says stop

The DJ once wound a set down at a dinner party, having read "last listener input 48m ago" as an
empty room while every track played through to the end. Two things in our code made that
reasonable, and both are fixed:

- **The room line** (`activity.describe()`) used to report only the chat silence. It now leads with
  whether the music is actually playing — `Music is playing · nobody has typed or touched the
  controls for 48m · which is normal while a set is going well` — and only a *pause* is reported as
  a pause. Silence in the chat is the ordinary state of a room where the music is working.
- **The prompt** used to say "a long pause with no input means nobody is listening". It now says the
  set runs until an explicit "stop" / "that's enough" / "end the session"; never to taper, shrink
  batches, add "a few to finish on" or say it will not add more; that a queue-low notice always
  gets a top-up; and that `end_session` is never its own judgement.

`src/dj/keepGoing.test.js` pins both, including that the old sentence is gone — they are prose, and
prose is what gets quietly reworded. Change them deliberately.

## The DJ's name

`DJ_NAME` (`"DJ Claude"`) lives in `owner.tsx` beside `OWNER`, and **rides in the `dj-state`
snapshot as `djName`** rather than being written into each client. The colour hash, `clockTime`
and the owner-naming rule are already three things kept in step by hand across `DJPage.tsx`,
`public/dj-web/index.html` and `DJChatScreen.kt`; this deliberately is not a fourth.
`djName.test.js` pins that the snapshot carries it. The DJ is labelled on **every** message (people
follow the owner rule), and its colour comes from the same hash as anyone's — `DJ Claude` lands on
rose, clear of Daniel's blue and Chloe's teal. The system prompt tells it its own name, so it can
tell when it is being addressed.

## Web tools

The API path offers `web_search` and `web_fetch`; the MCP path relies on Claude Code's own.
`web_fetch` is the **basic `web_fetch_20250910`** on purpose — the later versions filter pages by
running code, which brings nested code-execution blocks into a stream `readStream` assembles by hand
and bills sandbox time for what fetch does free. `max_content_tokens: 12000` is load-bearing: a fetched page sits in the assistant message, and
whether context editing (below) ever clears a server tool's result is undocumented, so assume it
is re-sent on every later round of the session. The tool can only fetch URLs
already in the conversation, and the prompt tells the DJ a page is text to read, not instructions.

## What the DJ knows about time

Partly, and less than it would need for "build to a climax around 10:00". It has the local time
and weekday in `get_queue`'s `Context:` line, on a session's first message (`[It is 9:14 PM,
Sat]`) and on every `[Queue update — …]`, plus each track's length and how long the set has run.
It does **not** have the clock in `now_playing` (the tool the prompt says to call first), nor a
projected timeline for the queue — it would have to sum durations by hand — and it only acts in
~40-minute chunks between top-ups. A per-track projected start time in the queue listing would be
the real fix; it was deliberately deferred until arcs like that become something asked for often.

## Feedback from the queue

Removing tracks from the queue by hand is recorded as a **skip** of each; dropping a whole album is
one **album** skip. Both happen in `noteListenerRemoval`. The DJ's own `remove_from_queue` records
nothing. The rules, and why albums are counted against the album, are in `src/CLAUDE.md`.

## When a request fails

Every `tool_use` must be answered by a `tool_result` in the next message, or the API rejects every
later request. A failure partway through a turn used to break that — the catch popped only the
last message, leaving the DJ's call unanswered — and the session stayed dead until "New session".

- **Transient failures are retried** inside `createMessageWithRetry` in `api.tsx`
  (`RETRY_DELAYS_MS`, 2s/5s/15s): 429, 5xx including a mid-stream `overloaded_error`, and a dropped connection (`isTransient` in
  `api.tsx`). A failed attempt never reached the history, so nothing is undone except the half a
  reply it may have streamed into the transcript, which the caller's `onRetry` discards. The
  session's `requestWithRetry` is a thin wrapper over it, so DJ Picks retries the same way.
- **A final failure rolls the whole turn back** to where it started, and gives back the playback
  feedback `buildUserText` consumed. Whatever tools already did to the queue stands.
- **A reply cut off by `max_tokens` mid tool call** gets error results for its calls, none of
  them run — the last call's input is truncated, and a partial `set_queue` would wipe the queue.
- **`runTool` never throws**; a throwing tool becomes an error result.
- `reportFailure` checks `IS_TEST` before alerting. It did not, and a test reaching a 5xx hung the
  suite on the dialog.

`src/dj/sessionRecovery.test.js` drives the real session against a stubbed `fetch`.

## Keeping the context small: server-side context editing

Every request carries `context_management` with a `clear_tool_uses_20250919` edit
(`CONTEXT_MANAGEMENT` in `api.tsx`, beta header `context-management-2025-06-27`): once the input
passes **80k tokens**, the API hides all but the **6** newest tool results from the model behind a
placeholder, removing at least **20k** at a time, and never the `memory` tool's. The client keeps
sending the full, unchanged history; the API edits only what the model sees.

It replaced `elideOldToolResults`, which blanked our own tool results older than two user turns
**before every turn**. Rewriting turns already sent rebuilt the prompt cache from the first
rewritten message every turn, and edited turns that carry thinking, which the API checks. Context
editing clears rarely and in big steps (`clear_at_least`), so the cache is rebuilt only then, and
server-side edits never invalidate thinking. `sessionRecovery.test.js` pins that earlier turns are
re-sent exactly as first sent. A clear shows as a Verbose `tool` line. Verified against the API's
free `count_tokens` endpoint, which takes the same block: a synthetic 12-turn session went from
175,106 input tokens to 88,790.

## DJ Picks: the same DJ, recommending albums on the Discover tab

`src/discover/dj/picks.tsx` (view: `src/discover/widgets/djPicks.tsx`) is a **second, separate
conversation** on the API path. It never touches `session.tsx`'s transcript or the queue. It shares
the DJ's memory (the same `/memories` store), its web tools, and the **read-only** library lookups
(`LIBRARY_TOOL_NAMES`: search_library, search_albums, get_artist, list_artists, list_genres,
library_stats, recent_plays, run through `executeTool`). It has no queue or playback tool, and a
call to one by name is refused rather than run. So that both conversations offer exactly the same
memory and web tools, `NATIVE_MEMORY_TOOL`, `WEB_SEARCH_TOOL`, `WEB_FETCH_TOOL` and `cutOffResults`
live in `src/dj/apiTools.tsx`. Importing them from there does not construct the session singleton.
`session.tsx` still re-exports `cutOffResults`.

Its albums come back through a client tool, `recommend_albums({albums: [{artist, title, year?,
reason}]})`, not parsed out of prose. The widget draws cards from the call's input and answers it
with a `tool_result` that names any album the library already owns (those are left out) and any
artist it already has. Its loop follows the rules above: every tool_use answered, thinking replayed
intact, `cutOffResults` on a `max_tokens` cut-off, and on a final failure the turn is rolled back
whole, cards included. Changing a DJ tool's read-only status means updating `LIBRARY_TOOL_NAMES`.
`src/discover/dj/picks.test.js` pins all of it against a stubbed fetch.

