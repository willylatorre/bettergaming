# Bounded player memory retrieval (#22)

Chat reads the current game's player progress, recent history, approved hub links and ranked active memory candidates in a single PostgreSQL snapshot. No private memory is sent to search providers, GitHub or public knowledge.

The query uses an active-row GIN expression index on content and evidence, with PostgreSQL's language-neutral `simple` configuration for game names and multilingual terms. It matches up to 20 literal query words joined by OR, then ranks matching items by `ts_rank`. It also independently reads a bounded set of manual/progress and recent items using the signed-in player's ID, game ID and active status. Overlaps are deduplicated and ordered: progress, user edits, latest eight, relevance, then remaining recent items; ties use updated timestamp and ID. A question with no match falls back to the priority and recent pools. Full stored memory and the player memory editor are unchanged.

## Configuration

- `MEMORY_CONTEXT_MAX_ITEMS`: default 24, accepted range 1–48.
- `MEMORY_CONTEXT_MAX_CHARS`: default 16000, accepted range 512–16000, measured against the serialized JSON. Invalid settings fall back to defaults. Current progress is retained first (truncated only if necessary); other items are included whole when they fit. The model boundary independently enforces the default cap.

Both limits apply before inference. No embedding provider, new dependency, new content table, paid request or pgvector extension is needed. The indexes are created by the normal idempotent application schema migration; the first build indexes existing active rows and may take time on a large deployment. Keep standard pre-deploy backups. No stored items are rewritten or deleted.

## Follow-up

Phase 2 (pgvector, optional hybrid ranking) remains tracked in #22. Enable it only once relevance evaluation and actual memory volume justify embedding costs; it requires explicit provider/model configuration, bounded background embeddings, backfill and verification on an authorized Supabase deployment.
