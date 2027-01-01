<p align="center">
  <a href="https://bettergaming.dev"><img src="docs/assets/bettergaming-logo.svg" alt="BetterGaming" width="600"></a>
</p>

<p align="center"><strong>Open gaming knowledge. An AI companion that plays alongside you.</strong></p>
<p align="center">
  <a href="https://bettergaming.dev/games">Browse games</a> ·
  <a href="https://github.com/willylatorre/bettergaming-knowledge">Explore the knowledge repository</a> ·
  <a href="docs/mcp.md">Connect an agent</a> ·
  <a href="https://github.com/willylatorre/bettergaming/issues/11">Roadmap</a>
</p>

> [!IMPORTANT]
> **Looking for game guides or contributing gaming knowledge? Go to [BetterGaming Knowledge](https://github.com/willylatorre/bettergaming-knowledge).** It is a separate public Markdown repository, usable by anybody without BetterGaming, a login, API key, or MCP server. This repository contains the MIT-licensed application, not the authoritative game guides. Original guide prose is CC BY-SA 4.0; third-party material retains separate rights. Community guides are no longer bundled with the application.

## Mission

Gaming knowledge should be open, searchable, portable and improved by players, not locked inside a chat product. BetterGaming makes the community corpus useful while playing: ask a question, get sourced answers, compare equipment and builds, track progress, and propose better guides. Any agent or developer can use the raw Markdown independently.

| Project | Responsibility |
| --- | --- |
| [BetterGaming Knowledge](https://github.com/willylatorre/bettergaming-knowledge) | Public community Markdown, game manifests, Git history and original-guide licensing. |
| [BetterGaming](https://github.com/willylatorre/bettergaming) | Chat, MCP, generative UI, contribution review, ingestion and private player features. |

### How the app works

- **Chat & MCP:** Search bounded Markdown sections and read exact guides with citations. The same MCP catalog serves the app and external agents.
- **Community contributions:** Review changes, votes, and an advisory AI assessment; only approved Markdown enters the public repository.
- **Knowledge Studio:** Process authorized notes, documents and YouTube transcripts into private proposed edits; publish only after verification.
- **Personal companion:** Keep your own local games, chats, progress and memory private.

```mermaid
flowchart LR
    G[Public knowledge Git repository] -->|Background fetch| L[Local Git object cache + section index]
    L --> M[BetterGaming MCP]
    M --> C[Chat and external agents]
    I[Studio and community proposals] --> R[Private review queue]
    R -->|Admin approval| P[GitHub publication PR]
    P --> G
    D[(PostgreSQL)] --- R
    D --- C
```

No chat-time GitHub calls. Knowledge commits do not trigger app deployments. See [Git knowledge architecture and migration](docs/community-git.md) for the rollout and Coolify settings. [Contributing](CONTRIBUTING.md) · [Licensing](NOTICE.md) · [Community export format](docs/community-export.md) · [Revision history](docs/revision-history.md).

## Quick start

Copy `.env.example` to `.env` and set a strong admin password, a random APP_SECRET (at least 32 characters), and a database password. Set DATABASE_URL to the corresponding PostgreSQL credentials (URL-encode special characters). Set APP_ORIGIN to your exact public origin; for local development use http://localhost:3000. Start with:

```sh
docker compose up -d --build
```

For local development without Docker, provision PostgreSQL and Git, export the variables from your own .env, and set `KNOWLEDGE_GIT_ENABLED=true` and `KNOWLEDGE_GIT_DIR` to a writable directory outside the source tree, then:

```sh
npm ci
npm run build
npm start
```

To add BetterGaming to an iPhone Home Screen without an Apple Developer account, follow the [iPhone install guide](docs/iphone-install.md). The native Capacitor preview lives in [mobile/](mobile/README.md) and requires separate signing and device setup.

The server handles the built React app and API on port 3000. The public landing is at `/`, the self-host vs hosted pricing page at `/pricing`, community knowledge at `/games`, and the private companion at `/app`. Public game pages keep reading, sources and exports open without an account; their chat CTA sends visitors to `/sign-in` and returns them to the game afterward. MCP OAuth uses the existing `/sign-in` and `/consent` routes. To iterate on the frontend, use `npx vite` in another terminal. Better Auth automatically migrates its schema and bootstraps the configured administrator on first launch. Public sign-up is disabled; password changes are not yet exposed in the UI.

## Coolify

Create a Docker Compose application from this repository, configure the environment variables in the example file, and point the app service (port 3000) at your domain (e.g. https://bettergaming.dev). Configure DNS to your Coolify host and use HTTPS. The PostgreSQL service is internal with a persistent volume. Back up PostgreSQL for chats, private memory, local games, review queues and legacy migration history. Mount the persistent knowledge data volume. Compose enables Git-backed knowledge by default; existing legacy DB installations must follow [the Git cutover checklist](docs/community-git.md) before migrating. Change the bootstrap credentials before first deployment. The configured bootstrap password does not reset an existing password. Do not commit any secrets.

## Hosted access and self-hosting

Set `DEPLOYMENT_MODE=hosted` for the hosted BetterGaming.dev service; `self-hosted` is the default and has no trials, quotas or entitlement checks. In hosted mode, access state lives in the `entitlements` table keyed by immutable player ID and is separate from admin roles. New and existing non-admin accounts default to an active `trial` plan; the configured owner receives a `complimentary` plan. For now, the hosted trial has the same all-games, all-features, unlimited access as paid users while the service is being tested; `message_limit` and `status` are ready for future billing or limits. Every hosted chat request reserves usage atomically and permanently before model inference: provider errors, timeouts, client disconnects and aborted responses never refund or release usage because BetterGaming pays for inference. Private chat, Knowledge Studio ingestion/transcription and model-backed jobs require an active hosted entitlement; public knowledge, exports and community MCP remain free. Paid/Stripe integration is explicitly deferred; no billing or checkout is active.

## Models and tools

Set the server `OPENROUTER_API_KEY` environment variable. Both hosted and self-hosted deployments use this single server-owned key; there is no per-player or BYOK key setting. In hosted mode the server also chooses the chat and processing models from `CHAT_MODEL` and `PROCESSING_MODEL`. In self-hosted mode those environment variables provide defaults, and each account can still choose models from the searchable Settings dropdowns (populated from the public OpenRouter Models API, cached for 15 minutes). Chat and processing models default to `deepseek/deepseek-v4.1-flash-1214`. Chat choices advertise tool calling, tool choice and the Responses API; processing supports text models. Both dropdowns include `openrouter/auto`, which selects a model dynamically at that model’s price. Catalog token prices are estimates, not a spending cap. Screenshot messages use the separate server-configured `CHAT_VISION_MODEL`; see [chat composer](docs/chat-composer.md) for image limits, voice dictation and research activity. Optional server-only `CHAT_PROVIDER_SORT=latency|throughput|price` is for explicit provider-routing evaluation; leave unset for the default. See [performance evaluation](docs/performance.md#provider-routing-evaluation-45) before changing the deployed default.

The official OpenRouter Client SDK handles model discovery and processing; the Agent SDK executes bounded chat tool loops through an actual in-process MCP client connected to the same SDK tool catalog exposed at `/mcp`. AI SDK streams text, tool activity and validated UI data as message parts to the React client. The defaults limit a run to five agent steps and a $0.10 cost stopping threshold (not a hard billing limit); configure `AGENT_MAX_STEPS` and `AGENT_MAX_COST_USD` to override. Remote clients use Better Auth OAuth, with discovery, explicitly enabled DCR, PKCE and authorization scope `knowledge:read`, or a revocable read-only API key created in Settings (`Authorization: Bearer bgk_...`). The public-facing MCP catalog exposes only game documents and saved source links, not user history or admin operations.

## Knowledge

Community Markdown lives in the public knowledge repository. In Git mode BetterGaming fetches into `/data/knowledge/checkout`, builds a local exact-section index, and publishes approved edits through GitHub before refreshing the index. Fresh installations bootstrap from Git; explicit legacy mode is reserved for existing PostgreSQL archives after reconciliation. Game manifests include starter logo references. Reviewed public bookmarks and KnowledgeHub links live in `games/<id>/links.json` after per-game reconciliation; local links remain private in PostgreSQL. Existing community links are preserved until the link manifest is reviewed and merged. Local games use the PostgreSQL section index; community reads do not query legacy Markdown in Git mode. Both retrieval paths return bounded ranked sections. MCP `list_games` is searchable and paginated, `get_game_info` returns full game metadata/categories/document IDs/counts, and `list_documents` exposes categories/path metadata without Markdown. Hot per-game responses (searches, document metadata, single documents) live in a bounded single-flighted LRU cache invalidated when documents, hubs or sources change; configure it with `KNOWLEDGE_CACHE_MAX_ENTRIES`, `KNOWLEDGE_CACHE_MAX_BYTES` and `KNOWLEDGE_CACHE_TTL_MS`. The chat agent prefetches a bounded knowledge index through MCP, then searches/reads on demand; its tool catalog is cached instead of rediscovered every chat. API keys store only a SHA-256 digest and display prefix. The community knowledge collection includes Final Fantasy Resonance, Phantom Blade Zero and the FromSoftware Soulsborne titles (Demon's Souls, Dark Souls, Dark Souls II, Dark Souls III, Bloodborne, Sekiro and Elden Ring), all with starter corpora and source links. Add more through the private Knowledge Studio, choose a target document or use automatic selection, submit authorized transcripts or notes, and approve the proposed changes. No automatic downloading from YouTube. For authorized audio uploads, configure AUDIO_TRANSCRIPTION_URL (an OpenAI-compatible audio transcription endpoint) and AUDIO_TRANSCRIPTION_API_KEY. Legacy non-TranscriptFetch endpoints still work with the original variables.

The assistant maintains structured per-player, per-game memory asynchronously (`memory_items`: progress, goal, preference, question_topic and decision items with evidence quotes, source message IDs, user/extractor provenance and supersede links). Extraction only stores explicit player statements backed by quotes from the user message; assistant answers are context, never evidence. Progress updates supersede the prior item rather than deleting history, and user-edited items cannot be overwritten by extraction. The existing `/api/games/:id/memory` summary remains compatible, while `/api/games/:id/memory/items` lists and edits individual items. Raw chat history is separate.

### Live sources and knowledge gaps

Chat searches curated MCP documents first and may call bounded live search for missing or current information, YouTube links, or map images. Live search calls Brave Search directly using the server-only `BRAVE_SEARCH_API_KEY`, without an additional OpenRouter model round trip (at most two agent search calls per answer, five sources per provider result). Image and video searches try their dedicated endpoints, then web search if necessary; without a key, live search is unavailable. Provider search costs and asynchronous gap classification are additional to the main agent's cost threshold. Videos open on YouTube rather than embedding a player.

Chat uses AI SDK native text, step and tool lifecycle parts for live research, with a stop-generation control that cancels the request. Tool activity is a bounded, redacted in-flight view; raw arguments, documents and provider error details are not sent as tool parts. Validated JSON Render widgets and search results remain separate AI SDK data parts. Search results are populated from provider metadata, not model-generated UI URLs. Admin users can save a result directly in chat. Sources are deduplicated per game, persist across sessions, and are available through the read-only MCP `search_sources` tool. A bookmark is not a verified game fact: Knowledge Studio lets you submit authorized notes and review a proposed Markdown update. No automatic media downloading or transcription is triggered by bookmarking.

An asynchronous processing-model job identifies gaps in curated evidence after admin conversations, even when live search found a useful result. Review open gaps in Knowledge Studio and mark them resolved or dismissed. Classification is heuristic and may miss or duplicate topics.

## Current implementation

React/Vite, Node HTTP server, PostgreSQL, Better Auth + MCP plugin, official MCP SDK, OpenRouter Client and Agent SDKs, AI SDK UI streaming, JSON Render, and UI SDK. The shared catalog exposes FactCard, PartyBuild, EquipmentComparison, ProgressionPath, BossStrategy, and QuestChecklist under a bounded Stack. Model specs are validated as literal-only shallow trees before storage and rendering; arbitrary actions, state bindings, and unknown components are rejected. Legacy card arrays are converted without a database migration. UI SDK powers the interactive checklist and boss accordion. UI specs are delivered as validated AI SDK data parts after the answer, with checklist checkmarks local to the current view. Initial search is keyword-ranked rather than vector search. Ingestion processes one document per approved job; no unattended wiki scraping or multi-user signup yet.

```sh
npm test
npm run build
```

## Local and community game libraries

`/games` is a public, read-only catalog of published community games, their approved documents, KnowledgeHub links and source bookmarks. The application still requires login for chat and contributions; open registration is deliberately disabled. Local libraries are server-side, account-owned private games, not device-local browser storage. Their documents, sources and hubs are inaccessible to other accounts and their MCP sessions. The seeded community games include Final Fantasy Resonance, Phantom Blade Zero and the FromSoftware Soulsborne titles; existing starter documents are retained (their caveats still apply). Final Fantasy Resonance uses publisher promotional title art from Square Enix's TGS page; the other seeded games use title logos from their Fextralife wikis. Upload a small PNG/JPEG/WebP logo when adding other games; absent logos use initials.

In the private workspace, **Add a game** defaults to choosing an existing published community game; use the separate submission action when the game is missing, or create a local private game. A local game can be submitted via **Submit to community** as a new pending metadata-only game; the original local game, guides, sources, logo, chat, progress and memory are neither copied nor made public. No duplicate published/pending community title can be submitted through the app (case, accents and punctuation are ignored). A human admin must approve even their own new game submissions.

Local ingestion jobs publish successful Markdown revisions automatically. New community games, source links, KnowledgeHub links, and document edits enter a shared admin review queue. The dashboard shows a line-based diff, contributor, source, status and approval/rejection; revision conflicts require regeneration rather than overwriting approved content. Community game submissions are private to their contributor until approved. The admin dashboard never reviews local games. Human approval is required for every community merge.

Signed-in readers can suggest an edit, add a note, or report a problem from the public document reader; anonymous readers see a **Sign in to contribute** action. Pending submissions appear on the game page and on the public `/contributions` page with thumbs up/down votes and an advisory AI assessment (approve / needs changes / reject / uncertain). In Git mode, **Approve & merge** queues a public GitHub PR; the new guide is published only when the PR is merged and the local Git snapshot catches up. Submissions never modify published documents before approval; stale edit proposals are marked stale instead of overwriting newer revisions. Note/report approvals do not publish knowledge, and pending submissions are excluded from public exports and MCP.

The chat knowledge loop automatically submits provider-returned links in the background: local games save after dispatch, community games queue review. The final answer, durable outbox event and chat lease release commit atomically before the AI SDK finish event. A DB-only dispatcher retries interrupted transactions; a lightweight source-status endpoint reconciles saved and pending badges without delaying chat. Memory extraction has its own worker lane, separate from long ingestion and review inference. Existing job quotas still apply; quota-denied follow-ups are logged and skipped. No extra inference service is required for self-hosting. For operations, authenticated admins can GET `/api/admin/background` for aggregate queue counts and oldest outbox age (no private content). The `chat_outbox` table contains queued and failed events (successful events are removed); failures retry with backoff up to five attempts. One memory inference job and one non-memory inference job may run concurrently per instance; all existing quotas and review rules still apply. When the provider supplies an actual citation excerpt, up to one additional Markdown processing job is queued per answer; snippets may not be adequate, so documents explicitly mark uncertainty. Links alone are bookmarks, not proof, and no automatic YouTube downloading or transcription is performed. Search first uses curated Markdown, then approved KnowledgeHub URLs via a domain-constrained search (citations outside the link's path are filtered), then broad live search as needed. These additional calls incur provider costs. Private memory and chat text are never included in public contributions. Knowledge gaps remain personal.

The test suite runs without PostgreSQL, Docker, or live provider credentials. Run `npm test` and `npm run build`. Keep tests focused on complex flows, security boundaries and regressions; validate production migrations and database behavior through code review and deployment checks, not database-backed CI tests.

## Private YouTube transcripts (admin only)

Normal ingestion still never downloads YouTube URLs. The server exposes an admin-only extraction service (`POST /api/admin/youtube/extract`) used by the Knowledge Studio **Contribute → Text or document** form when the signed-in account has `admin=true`; other accounts receive `403 Admin only` and do not see the control. It extracts captions with `yt-dlp` first, then downloads/compresses audio with `ffmpeg` and transcribes through OpenRouter's speech-to-text endpoint using the same `OPENROUTER_API_KEY` as chat (`OPENROUTER_TRANSCRIPTION_MODEL`, default `openai/whisper-large-v3-turbo` — open weights and roughly 33× cheaper than `openai/whisper-1`; use `openai/whisper-large-v3` for more accuracy at about 13× cheaper than whisper-1). Native extraction requires no separate transcription key. Optionally configure `TRANSCRIPTION_URL=https://transcriptfetch.com` (or its full transcript endpoint) and `TRANSCRIPTION_API_KEY` for the official TranscriptFetch SDK as a last-resort public-caption provider after native extraction and budgeted OpenRouter audio transcription are unavailable or fail. The fallback uses captions-only mode, never sends YouTube account cookies, does not retry known login-gated or rate-limited videos, and leaves all results as private admin drafts for review. Keep audio upload credentials separate. Extraction starts a process-local admin-only job (POST returns an ID; poll GET /api/admin/youtube/extract/:id). It permits one active extraction per server, expires finished drafts after 30 minutes, and shows failures inline. A server restart discards unfinished drafts; no transcript is published automatically. Community ingestion goes through the same private review and Git publication queue as manual edits; only approved original guide prose is committed. The Docker image installs `yt-dlp[default]` (including its JavaScript solver), enables the Node runtime and installs `ffmpeg`; for local development set `YT_DLP_PATH`/`FFMPEG_PATH` if they are not on `PATH`.

To keep the result private, select a Local game before extracting/processing: local games are account-owned, auto-publish only for the owner, and never enter public or community review. A local CLI wrapper remains available for owner-only use and writes to the gitignored `private/youtube/<video-id>.md` folder (two nested levels):

```sh
npm run youtube:private -- "https://www.youtube.com/watch?v=XxMB1egPXls"
npm run youtube:private -- "https://www.youtube.com/watch?v=HnmRUQ0OxIo&t=2768s" --audio
```

## Source ingestion and reviewer recommendation

In Knowledge Studio, submit a public HTTPS article URL and choose **Fetch article text from this URL**, or supply authorized notes or a transcript. The fetcher resolves each hostname, rejects private/reserved addresses and redirects to them, pins the vetted DNS address for the connection, limits redirects, time and response size, and only processes readable HTML or plain text. If a page blocks fetching, supplied notes are used; otherwise the job reports a clear failure. Video URLs, paywalled content, PDFs, and sites that require JavaScript may require an authorized transcript or notes. A source link alone never downloads video or audio.

The worker summarizes the source into an existing or new Markdown document with its URL and provenance. Local game revisions are applied when processing succeeds. Community revisions remain in the cross-user review queue with a line diff. A separate bounded call to the user's selected processing model gives an **approve / needs changes / reject / uncertain** recommendation, confidence, rationale, source evidence, conflicts, and spoiler indication. If the model fails, the review remains available with an unavailable recommendation. This is advisory only; an admin must approve a community merge.

URL fetching is opt-in per ingestion submission and requires the existing source-permission checkbox. The source article text is not persisted as a full downloaded document; the review stores the URL, method, and paraphrased proposal. Reviewer recommendations add a separate OpenRouter request and associated cost.

## Google OAuth (optional)
Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the server environment. Register the exact callback `https://bettergaming.dev/api/auth/callback/google` (or the matching dev origin). Sign in with the configured existing admin password, open Settings, and explicitly link the Google account with the same email. After linking, Google sign-in is available. New accounts cannot register through Google while signup is disabled. `ADMIN_USERNAME` is a display name only; the configured `ADMIN_EMAIL` and immutable Better Auth user ID determine bootstrap identity. Existing players are migrated to immutable IDs without changing their database IDs or game data. Do not commit client secrets.

### Player memory controls

The game workspace's Player memory page lists active structured facts with their source chat reference and evidence, plus read-only superseded history. Add, edit or forget individual facts. Clear memory resets progress and active facts for this player and game only; it retains previous conversation for reading and memory history for audit, but excludes pre-reset messages from future model context and prevents older queued memory jobs from reintroducing facts. Clear is unavailable while a reply is running.

For production rolling updates, follow [the Coolify rolling deployment runbook](docs/rolling-deployments.md).
