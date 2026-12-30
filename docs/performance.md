# Performance baseline (#34)

## Enable and capture

- Server: set `PERF_SAMPLE_RATE=1` on a development/staging deployment (default 0; values between 0 and 1 sample requests). Collect application logs containing `BG_PERF`. Do not use 100% sampling on busy production instances.
- Web: in the browser console, run `sessionStorage.setItem('bettergaming:perf','1'); location.reload()`. The page retains up to 200 timing records, without message content. Export only these records with `copy(JSON.stringify(window.bettergamingPerf()))` in Chromium DevTools; save as browser.json. Disable using `sessionStorage.removeItem('bettergaming:perf'); location.reload()`.
- Run `node scripts/performance-report.mjs server.log browser.json`. It groups numeric metrics by endpoint and cold/warm navigation, reports sample count, p50 and p95, excludes failed/interrupted requests, and correlates server/browser chat traces with the random trace ID in the response header.

The server measures request wall time, first provider event and text delta, admission/history/context, provider finish and atomic answer/outbox persistence, model turns/usage, tool calls, bytes written to the response body (SSE framing included, HTTP/TLS framing excluded), and queue wait from job or outbox creation. Query counters cover the shared store query function, shared transactions and hosted chat admission (including BEGIN/COMMIT). Older traces did not count those transaction statements; compare like-for-like versions. Other driver transaction and auth internals remain outside these counters. Client metrics measure time to response headers, submitted feedback and visible assistant text (double-animation-frame approximation), completion of the streaming status, React commit count and long tasks where supported. Navigation measures initial selected chat readiness and subsequent in-app game navigation, distinguishing cached state from cold state. These are estimates, not a browser paint profiler or an exhaustive DB trace. Live search uses direct Brave requests, not nested model calls; usage reports actual SDK counters where available. Outbox scheduling runs outside chat and emits a separately sampled queue-delay record.

No request path containing a game ID, player ID, prompt, source text, SQL, credentials or raw error body is included in telemetry. Server timing is sampled and browser timing is opt-in; no client data is uploaded.

## Reproducible workload

Use the same selected game (e.g. Final Fantasy Resonance), version, model, provider configuration, account context and network conditions when comparing changes. Work with synthetic player context in staging. Repeat 20 times per scenario; report cold and warm sequences separately, allowing for quota limits. Never send personal data to live search.

1. Simple fact: "What does a Vision do?"
2. Multi-step progression: "At chapter 3, how should I prioritize my party's Vision training?"
3. Ambiguous follow-up: "Which one should I level next?" after the previous response.
4. Live discovery: "Find a video guide for the chapter 3 dungeon."
5. Navigate from the workspace to another game, return, and reload the workspace. Record cold page and warm revisit separately.

Record qualitative correctness/grounding, spoilers, citations and structured UI validity alongside metrics. Keep question category runs in separate log files for comparison; do not add question text as telemetry labels. Record browser long tasks and actual render work using DevTools/React Profiler for a representative long conversation.

## Budgets (targets, not measured claims)

| Metric | Target |
| --- | --- |
| Warm game navigation | <100 ms |
| Send-to-feedback | <50 ms |
| First visible token, simple answer | near 1 s when provider allows |
| Simple grounded question | one generation round after #43 |
| Stream body size | linear with answer size after #37 |

Actual live baseline must be captured in a configured staging deployment using the above procedure before claiming a performance improvement. Local tests and builds do not exercise deployed inference or production query latency.


## Database hot paths (#39)

Structural statement counts, excluding authentication, general HTTP rate limiting and provider/MCP execution (not latency measurements):

| Existing library game | Before | After |
| --- | ---: | ---: |
| Game visibility + membership | 2 | 1 |
| Context reads after user-message commit | 4 | 1 |
| Chat lease statements inside transaction (excluding BEGIN/COMMIT) | 4 | 2 |
| Daily rate buckets | 2 | 1 |
| Hosted allowance transaction statements (existing entitlement, excluding BEGIN/COMMIT) | 5 | 2 |
| State assembly after visibility (excluding membership lookup) | 6 sequential | 4 concurrent |

The self-hosted pre-provider path saves seven statements at the above boundaries; hosted chat saves three more for an existing entitlement. A new library membership or entitlement still requires its creation. The lease retains a separate advisory lock statement to acquire a fresh READ COMMITTED snapshot after waiting. Expired leases are ignored during admission and cleaned periodically instead of deleting on each chat. Personal/global daily accounting and duplicate hosted request IDs preserve their previous ordering and rejection behavior. Active memory, reset-filtered history (latest 20) and approved hubs (latest 10) are read in one snapshot. State reads keep their original response shape; they run concurrently after authorization and membership.

No local browser/provider benchmark or database integration test is required. Use the deployment's opt-in metrics for actual latency and pool contention; this is an analytical statement-count reduction, not a claimed throughput gain.

## Retrieval-first generation (#43)

Only short, self-contained definition/effect questions qualify for an optional scoped MCP section lookup before inference. The routing decision is deterministic, requires an entity phrase in the excerpt and source attribution, and uses the same MCP service for both public Git-backed and private database knowledge. No classifier request or direct GitHub call is added. The initial tool choice is automatic only when a sourced section qualifies; the model can still call tools if evidence conflicts or is incomplete. Everything else retains the required-first-tool agent flow. The same model, step/cost ceilings, cancellation, evidence persistence, spoiler rules, and UI SDK stream are retained.

Expected generation count for a sufficiently grounded simple question: 1, instead of 2 (verified by a mocked provider/MCP fixture, not a live latency measurement). The optional search has a 2.5-second deadline, and misses or failures fall back to the normal agent. Opt-in `BG_PERF` request logs include `chatPath` (`prefetched`, `prefetch_miss`, or `agent`); compare `modelTurns`, `modelCalls`, and first-token timing by route. A prefetched request with multiple model turns indicates tool fallback. No live provider or browser benchmark ran locally; real-world accuracy, fallback rate and TTFT remain deployment evaluation tasks.

## Workspace navigation (#44)

The authenticated workspace bootstrap replaces the sequential session, library, entitlement and selected-game state requests with one request (entitlement and games read concurrently). State and history responses return the newest 25 messages plus a cursor, with older and incremental pages scoped to the signed-in player and selected game. The in-memory cache is reset per session, deduplicates in-flight loads and keeps fresh state for 30 seconds; hover/focus prefetch warms likely navigation. Revisit renders cached state immediately while expired state revalidates. The SDK keeps active streams and optimistic messages; completed/aborted chats reconcile persisted message IDs with bounded forward pages rather than rereading the entire state. Memory uses a separate targeted read, and the existing source-status lifecycle remains independent.

The initial message count bound drops from 100 to 25 (75% fewer rows at the maximum; bytes and real navigation latency vary). Normal successful chat reconciliation reads only newly persisted messages (typically two), not the full game state. The server trace includes the workspace bootstrap route. Deterministic race and cursor fixtures cover cache deduplication, stale responses, session reset, pagination and bigint precision. No browser/provider benchmarks or PostgreSQL service tests ran; use deployed metrics for actual timings.

## Route-level JavaScript (#40)

The HTML entry now selects a lazy route. Authenticated workspace views have independent Suspense/error boundaries; intent (hover/focus and navigation) preloads the requested view, sharing the same import promise. Direct workspace links warm their selected view in parallel with bootstrap. Save-Data suppresses speculative imports. Mobile-only drawers, contribution tools, Markdown, JSON Render and the Lexical editor load when required. The landing example still uses the real JSON Render components. The workspace only mounts chat controllers for visited games, preserving the AI SDK stream and its Activity-hidden presentation across navigation. Navigation traces end after the visible Chat commits, including any deferred chat download.

Production artifact comparison using gzip on unique built JS files in each route's static import closure (decimal kB, no browser/provider benchmark):

| Route | Previous eager entry | New JS |
| --- | ---: | ---: |
| HTML entry (shared runtime) | 252.1 | 68.7 |
| Landing shell | 252.1 | 73.3 |
| Landing including interactive JSON Render preview | not separately measured | 155.7 |
| Public catalog | 252.1 | 74.8 |
| Signed-in workspace shell | 252.1 | 78.1 |
| Empty desktop chat | 252.1 | 133.1 |
| Desktop chat with Markdown history | 252.1 | 183.8 |
| Mobile chat with Markdown history and drawer code | 252.1 | 226.7 |
| Desktop Studio (before editor opens) | 252.1 | 168.3 |

The previous 821.3 kB minified monolith is gone; the largest remaining JS chunk is the on-demand Lexical editor (347.2 kB / 114.1 kB gzip). The entry CSS dropped from 80.8 kB to 37.0 kB (16.6 to 8.3 gzip); view styles load separately. Static route graphs exclude further conditional loading such as JSON Render history widgets, popup sheet presentation and the editor. The Vite build guards against unintended eager route/dependency imports and prints compressed route closures in CI. These byte counts are not page-load, parsing, execution or interaction latency measurements; confirm real desktop/mobile and OAuth navigation behavior on a deployed browser. No local browser or provider benchmark was run.

## Provider routing evaluation (#45)

The existing configured chat/processing models, per-call 3,500 chat output-token limit, tool requirements, and step/cost stopping conditions remain unchanged. The server now reuses one authenticated SDK client for the current server-owned key (replaced when the key changes); request tools, context, cancellation signals and answer state remain request-local. Only one full-stream consumer is used, so the Agent SDK can discard consumed replay events instead of retaining them for later consumers. Final text and aggregate usage use the SDK's final-result accessors. The stable gameplay and UI instructions precede the active game and bounded player context; this allows provider-supported prefix reuse without enabling explicit response caching or sharing player/session identifiers as cache keys.

OpenRouter's [provider selection](https://openrouter.ai/docs/guides/routing/provider-selection) and [prompt caching](https://openrouter.ai/docs/guides/best-practices/prompt-caching) describe automatic routing, preference sorts and model-specific caching. Set `CHAT_PROVIDER_SORT=latency`, `throughput` or `price` only for an intentional comparison; unset/empty/default/unknown values preserve the existing routing. This is chat-only, server-owned, and does not change the processing model or the configured chat model. Faster providers can cost more and absolute latency is not guaranteed. No forced provider order, new privacy settings, classifier call, or automatic fast-model switch is introduced.

### Compare without local paid benchmarks

- On an authorized staging deployment, fix the model, game, revision, task corpus, synthetic player context, output budget and sampling rate. Save separate logs by model/configuration and workload, e.g. default vs latency vs throughput; vary one setting at a time. Use a separately approved capped evaluation run or ordinary opt-in traffic; do not enable live provider calls in local tests or CI.
- The existing report includes overall attempts, successes and failures and splits chat records by requested routing sort and retrieval path. An HTTP-200 SSE completion without persisted answer is not a successful run. Correlate sampled browser chat timing only with successful matching server traces.
- Compare provider TTFT (dispatch to first provider text delta), effective output tokens/sec (all generated tokens divided by provider wall time, including tool rounds), aggregate cache-read ratio, reasoning tokens, tool-result failures, full cost accounting, and valid/invalid/absent structured UI. Costs are included only when every completed model call reported cost, including actual zero; unknown or partial cost must not be read as free. Missing widgets are not intrinsically incorrect. Inspect gameplay grounding, citation accuracy, spoiler safety and task-appropriate UI separately; telemetry alone cannot judge answer quality.
- Retain default routing unless comparable representative samples show a material improvement without correctness, reliability or cost regression. Keep issues #34 and #45 open until real deployment measurements exist. No live benchmark was run as part of this change.
