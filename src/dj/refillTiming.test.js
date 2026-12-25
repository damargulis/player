import {NEXT_TRACK, SET_PLAYLIST, UPDATE_LIBRARY} from "../redux/actionTypes";
import RandomAlbumPlaylist from "../playlist/RandomAlbumPlaylist";
import {RETRY_DELAYS_MS} from "./api";
import {executeTool} from "./tools";
import session from "./session";
import store from "../redux/store";

/**
 * The DJ was told "Only 2 track(s) left" with 15 queued, "right after I add tracks". The low-queue
 * check ran on a track change in the middle of the DJ's own turn, counted the queue before the
 * DJ's additions landed, and the notice waited behind that turn — arriving after the top-up with
 * a count that had been true a minute earlier. These drive the real session against a stubbed fetch.
 */

const IDS = Array.from({length: 20}, (_, i) => `t${i + 1}`);

function track(id) {
  return {
    albumIds: ["al1"], artistIds: ["ar1"], dateAdded: new Date(0), duration: 180000,
    favorites: [], filePath: `file:///music/${id}.mp3`, genreIds: [], id, name: id,
    playCount: 0, playDate: new Date(0), skipCount: 0, year: 2000,
  };
}

function sse(events) {
  const text = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
  return new Response(new Blob([text]).stream(), {status: 200});
}

function toolCall(id, name, input) {
  return sse([
    {type: "message_start", message: {id: "m", usage: {input_tokens: 1, output_tokens: 1}}},
    {type: "content_block_start", index: 0, content_block: {type: "tool_use", id, name}},
    {type: "content_block_delta", index: 0, delta: {partial_json: JSON.stringify(input)}},
    {type: "content_block_stop", index: 0},
    {type: "message_delta", delta: {stop_reason: "tool_use"}},
  ]);
}

function reply(text) {
  return sse([
    {type: "message_start", message: {id: "m", usage: {input_tokens: 1, output_tokens: 1}}},
    {type: "content_block_start", index: 0, content_block: {type: "text", text: ""}},
    {type: "content_block_delta", index: 0, delta: {text}},
    {type: "content_block_stop", index: 0},
    {type: "message_delta", delta: {stop_reason: "end_turn"}},
  ]);
}

let responses;
let bodies;
const realFetch = window.fetch;

function idle() {
  return new Promise((resolve) => {
    const check = () => (session.getState().busy ? setTimeout(check, 5) : resolve());
    setTimeout(check, 5);
  });
}

/** What the session told the DJ on its own, as opposed to what the listener typed. */
function queueUpdates() {
  return bodies.map((body) => body.messages[body.messages.length - 1])
    .filter((message) => message.role === "user")
    .map((message) => message.content.map((block) => block.text || "").join(""))
    .filter((text) => text.includes("[Queue update"));
}

beforeAll(() => {
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || "test-key";
  RETRY_DELAYS_MS.splice(0, RETRY_DELAYS_MS.length, 1, 1, 1);
});

beforeEach(async () => {
  const tracks = {};
  IDS.forEach((id) => { tracks[id] = track(id); });
  store.dispatch({
    payload: {library: {
      albums: {al1: {artistIds: ["ar1"], errors: [], favorites: [], genreIds: [], id: "al1",
        name: "Album", playCount: 0, skipCount: 0, trackIds: IDS, year: 2000}},
      artists: {ar1: {albumIds: ["al1"], errors: [], genreIds: [], id: "ar1", name: "Artist", trackIds: IDS}},
      tracks,
    }},
    type: UPDATE_LIBRARY,
  });
  store.dispatch({payload: {play: false, playlist: new RandomAlbumPlaylist([])}, type: SET_PLAYLIST});
  session.reset();
  bodies = [];
  window.fetch = global.fetch = (url, init) => {
    bodies.push(JSON.parse(init.body));
    const next = responses.shift();
    return Promise.resolve(typeof next === "function" ? next() : next);
  };
  // a set under way: t1 playing, t2-t4 queued, one turn already in the conversation
  executeTool("set_queue", {track_ids: ["t1", "t2", "t3", "t4"]});
  store.dispatch({type: NEXT_TRACK});
  responses = [reply("Here we go.")];
  session.send("play something");
  await idle();
  bodies = [];
});

afterAll(() => {
  window.fetch = global.fetch = realFetch;
});

describe("the low-queue notice", () => {
  it("is not sent stale when the queue runs low during the DJ's own turn and it tops up", async () => {
    responses = [
      () => {
        // the song ends while the DJ is thinking: 2 left, which is low
        store.dispatch({type: NEXT_TRACK});
        return toolCall("c1", "add_to_queue", {track_ids: IDS.slice(5, 20)});
      },
      reply("Added fifteen."),
    ];
    session.send("keep it going");
    await idle();
    await idle();
    expect(queueUpdates()).toEqual([]);
    expect(bodies).toHaveLength(2);
  });

  it("is still sent after the turn when the DJ did not top up, with the count as it is then", async () => {
    responses = [
      () => {
        store.dispatch({type: NEXT_TRACK});
        store.dispatch({type: NEXT_TRACK});
        return reply("Just chatting.");
      },
      reply("Topping up."),
    ];
    session.send("how's it going");
    await idle();
    await idle();
    const updates = queueUpdates();
    expect(updates).toHaveLength(1);
    expect(updates[0]).toContain("Only 0 track(s) left");
  });
});
