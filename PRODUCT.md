# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

BetterGaming.dev serves two distinct products under one brand:

- **Open Knowledge + MCP (public info service).** Primary users are players who connect their own AI client to BetterGaming knowledge so the assistant answers from curated, sourced, versioned game documentation instead of guessing. Contributors and human reviewers sustain the corpus; developers integrating the MCP endpoint are a secondary audience.
- **Hosted Companion (personal chat product).** Primary users are players who want a ready-made, first-party chat experience that already knows the curated game library, remembers their current game and progress across sessions, and renders structured answers (builds, boss phases, checklists) without wiring up MCP themselves.

## Product Purpose

- **Open Knowledge + MCP** makes community-maintained game knowledge retrievable by any compatible AI client: a public Markdown catalog, reviewed revisions, source links, knowledge hubs and a remote read-only MCP endpoint. It succeeds when players get cited, trustworthy game answers inside their own AI client and when contributors can propose improvements through human review.
- **Hosted Companion** is a streaming chat workspace that consumes the same knowledge layer and adds per-player, per-game memory and validated interactive response components. It succeeds when a player gets a personal, progress-aware answer without setup.

## Positioning

One open, community-reviewed, source-backed, versioned Markdown corpus — with per-document provenance, revision history and explicit licensing — served read-only via MCP to any AI client and reused by the companion for personalized answers, memory and validated interactive UI. The shared reviewed corpus and its provenance pipeline are the claim a neighboring product could not truthfully copy: chat UI or scraped guides are copyable, but not a human-reviewed, versioned, source-cited knowledge base feeding both open MCP access and a personal companion.

## Operating Context

- **MCP access:** connect a compatible AI client to `/mcp` (Streamable HTTP) via OAuth discovery, dynamic client registration, PKCE and scope `knowledge:read`, or use a revocable read-only API key (`Authorization: Bearer bgk_...`). Tools: `list_games`, `search_knowledge`, `read_document`, `search_sources`, `list_knowledge_hubs`.
- **Companion chat:** authenticated workspace at `/app`; streamed chat answers with tool activity, live search fallback (bounded web/video/image search) and validated UI specs delivered as data parts. The assistant maintains editable per-player, per-game Markdown memory asynchronously.
- **Public reading and export:** `/games` public catalog and categorized Markdown reader; published-only versioned community knowledge exports. Public landing at `/`.
- **Contribution and review:** Knowledge Studio submits authorized notes, transcripts or opt-in fetched public article text against a target document (or automatic selection). Local private-game revisions apply after processing; community games enter a cross-user admin review queue with line-based diffs and an advisory model recommendation (approve/needs changes/reject/uncertain). An admin must approve every community merge. No automatic YouTube downloading, paywall bypass or unattended wiki scraping.
- **Live sources and gaps:** provider-returned links are saved (local games immediately, community games queue review); when a citation excerpt is present, up to one additional Markdown processing job may be queued per answer. Knowledge gaps are identified asynchronously and remain personal.
- **Game libraries:** seeded community game (Final Fantasy Resonance) plus account-owned private local games; logos are small uploaded images or initials fallback.

## Capabilities and Constraints

- **Public beta, free for now:** the companion is free during public beta with open self-serve signup; no payment, checkout, paid plan or trial billing is active for now, and paid plans are planned future work. The repository as of this record still disables public signup and uses private-preview wording on the landing; aligning code and copy with open public-beta access is an open implementation task.
- **Free/open layer:** public knowledge, knowledge exports and community MCP are free. Account-provisioned self-hosted mode has no trials, quotas or entitlement checks; hosted mode has an `entitlements` table ready for future billing/limits. Hosted chat usage is reserved atomically and non-refundable because BetterGaming pays for inference.
- **Privacy boundary:** remote MCP exposes published community games only, even for admins; account-owned local games are accessible only through the authenticated companion. No private history, progress, memory, settings, pending proposals, old revisions or player data are exposed publicly. Private memory and chat text are never included in public contributions.
- **Knowledge integrity:** approved revisions are versioned in PostgreSQL and never silently overwritten on redeploy; revision conflicts require regeneration. Atomically committed seed files live under `knowledge/games/<game>/`; published DB changes are not overwritten by seed edits. Retrieval is keyword-ranked in SQL with bounded excerpts and lazy per-document loading; no vector search yet.
- **Generative UI safety:** only approved catalog components are allowed (`FactCard`, `PartyBuild`, `EquipmentComparison`, `ProgressionPath`, `BossStrategy`, `QuestChecklist` under a bounded `Stack`), validated as literal-only shallow trees; arbitrary actions, state bindings and unknown components are rejected. Checklist checkmarks are local to the current view.
- **Models and cost controls:** single server-owned `OPENROUTER_API_KEY` (no BYOK); hosted mode chooses models via `CHAT_MODEL` / `PROCESSING_MODEL`, self-hosted accounts can choose from OpenRouter’s public model catalog; defaults `deepseek/deepseek-v4.1-flash-1214`; agent loop defaults to five steps and a $0.10 cost stopping threshold (not a hard billing cap). Live search and gap classification incur additional provider cost.
- **Licensing status:** code is MIT; original community guide contributions are CC BY-SA 4.0 only where rights-verified (license label applied only after reviewer verification). Third-party game titles, trademarks, logos, screenshots, artwork, media and source excerpts are excluded; source bookmarks and automatic provider excerpts are not a license grant. The open-knowledge/rights roadmap (#1) is not complete; openness must be stated as intent/current status accurately.
- **Not built yet:** native iOS/Android companion (roadmap #11, in development); other game corpora beyond the seeded Final Fantasy Resonance pack; payments/subscriptions; automatic signup in current code; password-change UI.

## Brand Commitments

- Name and wordmark **BetterGaming.dev** (three-bar mark; GitHub repository link).
- Plain, factual voice: distinguish verified observations from recommendations and uncertainty, label spoilers, and never invent proof, ratings, user counts or game facts.
- Keep licensing and provenance distinctions visible in copy rather than claiming blanket openness.

## Evidence on Hand

- **Real content:** nine seeded game corpora dated 2026-12-29 under `knowledge/games/`: Final Fantasy Resonance, Phantom Blade Zero, and the FromSoftware Soulsborne titles (Demon's Souls, Dark Souls, Dark Souls II, Dark Souls III, Bloodborne, Sekiro: Shadows Die Twice and Elden Ring). Each contains an original starter corpus of source-cited guides covering combat, progression, equipment, walkthrough, world, bosses, quests, collectibles, endings and trophies.
- **Real product surfaces/assets:** public landing (`web/landing.jsx`), public `/games` catalog/reader (`web/community.jsx`, `web/catalog.mjs`), authenticated workspace and Knowledge Studio (`web/studio.jsx`), MCP docs (`docs/mcp.md`), community export format (`docs/community-export.md`), revision history (`docs/revision-history.md`), repository/roadmap issues (#1 licensing, #11 platform).
- **Illustrative content:** the landing phone preview uses illustrative game data (“Arin”, “Lyra”, “Stone Guardian”) rendered through real response components, labeled as a mobile concept. No real screenshots or game title-art asset are stored in the repo (only `public/favicon.png`); absent game logos use initials.
- **Absences future work must not fabricate:** testimonials, user counts, pricing figures, official ratings/benchmarks, other game corpora, native mobile builds, payment flows, press or third-party endorsements, verified game facts beyond the sourced corpus.

## Product Principles

1. **Open knowledge is the foundation, not a marketing claim.** The public catalog, exports and community MCP stay usable without the companion; both products share one reviewed corpus.
2. **Provenance beats volume.** Prefer source-backed, versioned, human-reviewed guides; label uncertainty and spoilers; a bookmark is not evidence.
3. **Two products, one corpus, separate jobs.** MCP serves any AI client read-only; the companion adds personal memory, progress awareness and validated interactive UI on top without crossing the privacy boundary.
4. **Players get answers with minimal setup.** The MCP path and the companion path should each let a player reach a trustworthy answer without extra configuration.
5. **Claims follow the record.** Beta status, licensing, planned features and capabilities are stated exactly as they are; planned work is labeled planned.

## Accessibility & Inclusion

Working target: baseline WCAG 2.2 AA — keyboard-operable navigation, visible focus, readable type and contrast, and no horizontal overflow at narrow mobile and desktop widths; applies to both public and signed-in surfaces.
