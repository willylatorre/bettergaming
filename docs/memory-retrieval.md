# Bounded player memory retrieval (#22)

Chat reads the current game's player progress, recent history, approved hub links and ranked active memory candidates in a single PostgreSQL snapshot. No private memory is sent to public knowledge or GitHub.

The default path uses an active-row GIN expression index on content and evidence, with PostgreSQL's language-neutral `simple` configuration for game names and multilingual terms. It matches up to 20 literal query words joined by OR, then ranks matching items by `ts_rank`. It also independently reads a bounded set of manual/progress and recent items using the signed-in player's ID, game ID and active status. Overlaps are deduplicated and ordered: progress, user edits, latest eight, relevance, then remaining recent items; ties use updated timestamp and ID. A question with no match falls back to the priority and recent pools. Full stored memory and the player memory editor are unchanged.

## Context limits

- `MEMORY_CONTEXT_MAX_ITEMS`: default 24, accepted range 1–48.
- `MEMORY_CONTEXT_MAX_CHARS`: default 16000, accepted range 512–16000, measured against serialized JSON. Invalid settings use defaults. Current progress is retained first (truncated only if needed); other items are included whole when they fit. The model boundary enforces the same cap independently.

The indexes are created by the normal idempotent application schema migration; the first build indexes existing active rows and may take time on a large deployment. Keep standard pre-deploy backups. No stored items are rewritten or deleted.

## Optional vector retrieval

[Supabase pgvector](https://supabase.com/docs/guides/database/extensions/pgvector) is supported through an explicit opt-in. On an authorized staging database, back up first, select a server-owned embedding model available through the installed OpenRouter SDK, then set `MEMORY_EMBEDDING_MODEL` and `MEMORY_VECTOR_DIMENSIONS` (default 768; ensure the model supports that output dimension). Set `MEMORY_VECTOR_ENABLED=true`, run `npm run memory:vector:migrate` using the **direct/session PostgreSQL connection**, then restart the app. Do not run the migration through a transaction-pooling URL. The migration enables `vector` if allowed and adds nullable embedding metadata and a daily budget table. On Supabase, an operator may need to enable `vector` under Database → Extensions before running it. The normal startup schema never enables the extension. Turn the feature off by setting `MEMORY_VECTOR_ENABLED=false`; data remains and chat uses FTS only.

A worker leases one active item at a time, embeds the item asynchronously, and writes the vector only if its memory version and lease still match. It retries failures with backoff. Old and superseded items are excluded from retrieval. A chat with at least `MEMORY_VECTOR_MIN_ITEMS` active items (default 40) embeds the current question and combines the nearest active same-model vectors with FTS results by reciprocal rank fusion, keeping progress, user edits and recent items first. The same item and character limits apply. A missing extension, budget exhaustion, model failure or vector mismatch falls back to FTS. Dimensions of an existing vector column must match configuration; changing them needs a separate migration and re-embedding plan.

Optional daily ceilings shared by worker and chat: `MEMORY_VECTOR_DAILY_CALLS=100`, `MEMORY_VECTOR_DAILY_CHARS=100000`. A reservation happens before each provider request, including failures. Each request sends only its own game memory item or current question to the configured model. Logs record numeric token and cost usage, never memory text. Turn the feature on only after checking the provider's data handling and prices for private player context. Evaluate relevance and query plans on authorized staging before production enablement. The default setting remains off. The vector query uses pgvector's exact distance operator without an approximate index; add a per-tenant index only if observed memory volumes justify it. See [pgvector's indexing guidance](https://github.com/pgvector/pgvector#exact-and-approximate-search).

The repository's development rules exclude local PostgreSQL integration tests. Mocked SQL tests cover scope, ordering, budgets, stale leases and provider fallback; the first live migration and query execution remain a staging validation task.
