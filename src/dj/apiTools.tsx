import {ToolDefinition, ToolResultBlock, ToolUseBlock} from './api';

/**
 * The Anthropic-defined tools every API conversation offers (memory, web search, web fetch), and
 * the answer for a reply cut off mid tool call. Shared by the playback DJ (`session.tsx`) and the
 * Discover tab's DJ Picks (`src/discover/dj/`), which is a separate conversation with the same
 * memory and web tools but none of the queue ones. Kept apart from `session.tsx` so importing
 * these does not construct the DJ session singleton.
 */

export const MEMORY_TOOL_NAME = 'memory';

/** The API path gets Anthropic's native memory tool; the MCP path gets the same backend as a plain tool. */
export const NATIVE_MEMORY_TOOL: ToolDefinition = {type: 'memory_20250818', name: MEMORY_TOOL_NAME};

/** Server-side web search: runs on Anthropic's side, so there is nothing for us to execute. */
export const WEB_SEARCH_TOOL: ToolDefinition = {max_uses: 5, name: 'web_search', type: 'web_search_20260209'};

/**
 * Reading a page the listener links to, which search alone cannot do.
 *
 * The basic version on purpose: the later ones filter the page by running code, which brings
 * nested code-execution blocks into a stream this client assembles by hand — and metered
 * sandbox time for what web fetch itself is free to do.
 *
 * `max_content_tokens` is not a nicety. A `web_fetch_tool_result` lives in the assistant
 * message, and whether server-side context editing (`CONTEXT_MANAGEMENT` in api.tsx) ever
 * clears one is undocumented, so assume a fetched page is re-sent on every later round; an
 * average page is ~2.5k tokens and a big documentation page ~25k. The tool can only fetch a URL
 * that already appeared in the conversation, so it cannot wander off after one of its own invention.
 */
export const WEB_FETCH_TOOL: ToolDefinition = {
  max_content_tokens: 12000,
  max_uses: 3,
  name: 'web_fetch',
  type: 'web_fetch_20250910',
};

/**
 * Answers for tool calls in a reply that was cut off (`max_tokens`). The last call's input is
 * incomplete — `readStream` falls back to `{}` — and acting on a truncated `set_queue` would wipe
 * the queue, so none of them is run; each still gets its result, which is what keeps the history
 * valid, and the model is told to try again.
 */
export function cutOffResults(toolUses: ToolUseBlock[]): ToolResultBlock[] {
  return toolUses.map((use) => ({
    content: 'Your reply was cut off before this tool call was complete, so nothing was run. Make the call again.',
    is_error: true,
    tool_use_id: use.id,
    type: 'tool_result' as 'tool_result',
  }));
}
