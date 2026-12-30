# BetterGaming MCP

The remote read-only MCP endpoint is
`https://bettergaming.dev/mcp` (or your configured APP_ORIGIN + /mcp).
Choose an MCP client supporting Streamable HTTP and OAuth discovery, dynamic
client registration and PKCE. Add the URL as a remote MCP server, sign in
with an existing BetterGaming account, and consent to `knowledge:read`.
Use the client's OAuth flow rather than pasting an OpenRouter key.

No chat-model key or hosted-chat subscription is required for these tools.
Access currently requires an existing provisioned account; public signup is
still a separate rollout gate. Remote MCP exposes published community games
only, even for administrators. Account-owned local games are accessible only
through the authenticated in-app companion; no private history, progress,
memory, settings, pending proposals, or old revision content is exposed.

## API key authentication

For clients that cannot complete OAuth, create a read-only knowledge API key
in Settings. Send it as `Authorization: Bearer bgk_...` to `/mcp`. Keys are
stored as SHA-256 digests, can be revoked at any time, and grant the same
published community knowledge tools as remote OAuth. They cannot access local
games, private account data or admin operations.

```sh
curl -s https://bettergaming.dev/mcp \
  -H "Authorization: Bearer $BETTERGAMING_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

Knowledge search runs in PostgreSQL with GIN full-text indexes and returns
only bounded top excerpts; the server does not load each game's full document
corpus into memory. Hot game responses are kept in a bounded, single-flighted
in-memory LRU cache keyed by game and invalidated on writes, so many users
asking about the same game reuse the same warm results without cold-starting
the knowledge lookup. Tune it with `KNOWLEDGE_CACHE_MAX_ENTRIES`,
`KNOWLEDGE_CACHE_MAX_BYTES` and `KNOWLEDGE_CACHE_TTL_MS`.

## Tools

| Tool | Input | Result |
| --- | --- | --- |
| list_games | query?, limit?, offset? | Published community games, paginated and searchable |
| get_game_info | game | Full game metadata, category counts, document/hub/source counts, document IDs (paths) |
| list_documents | game, category?, query?, limit?, offset? | Document categories and path metadata without Markdown |
| search_knowledge | game, query | Relevant Markdown excerpts with paths and revisions |
| read_document | game, path | Exact Markdown, revision, update time, guide license (if verified) |
| search_sources | game, query | Approved source bookmarks |
| list_knowledge_hubs | game | Prioritized resource URLs and titles |

Example tool arguments:

```json
{"game":"final-fantasy-resonance","query":"vision leveling"}
```

Call list_games first to discover game IDs (use query/limit/offset at scale),
then get_game_info for metadata/categories/document IDs, search_knowledge and
read_document to retrieve evidence. Use list_documents to page through
categories and document paths without loading Markdown. For knowledge gaps, inspect list_knowledge_hubs and search_sources;
those links are not verified fact claims on their own. Do not assume an
unmentioned item or strategy exists.

## Verify an independent client

After adding the endpoint and completing OAuth in a compatible MCP client:

1. List tools and confirm the seven read-only tools above.
2. Call list_games and find Final Fantasy Resonance.
3. Call search_knowledge with the example arguments.
4. Open an exact returned document path using read_document.
5. Confirm a private or pending game ID returns "Game not found."

These checks depend on the deployed endpoint and a provisioned test account.
The repository uses the official MCP SDK in deterministic tests to verify tool behavior and authorization boundaries without a database. These tests do not validate a deployed OAuth handshake or actual database constraints.

If an OAuth client cannot connect, check HTTPS, APP_ORIGIN, discovery URLs,
the configured redirect, account provisioning and the knowledge:read scope.
For offline read-only retrieval, use the [public knowledge snapshot](community-export.md).
