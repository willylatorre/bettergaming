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

## Tools

| Tool | Input | Result |
| --- | --- | --- |
| list_games | none | Published community games |
| search_knowledge | game, query | Relevant Markdown excerpts with paths and revisions |
| read_document | game, path | Exact Markdown, revision, update time, guide license (if verified) |
| search_sources | game, query | Approved source bookmarks |
| list_knowledge_hubs | game | Prioritized resource URLs and titles |

Example tool arguments:

```json
{"game":"final-fantasy-resonance","query":"vision leveling"}
```

Call list_games first to discover game IDs, then search_knowledge and
read_document to retrieve evidence. For knowledge gaps, inspect
list_knowledge_hubs and search_sources; those links are not verified fact
claims on their own. Do not assume an unmentioned item or strategy exists.

## Verify an independent client

After adding the endpoint and completing OAuth in a compatible MCP client:

1. List tools and confirm the five read-only tools above.
2. Call list_games and find Final Fantasy Resonance.
3. Call search_knowledge with the example arguments.
4. Open an exact returned document path using read_document.
5. Confirm a private or pending game ID returns "Game not found."

These checks depend on the deployed endpoint and a provisioned test account.
The repository's PostgreSQL integration test uses a separate official MCP SDK
client and validates actual tool results for published, private and pending
games; it does not test a deployed OAuth handshake.

If an OAuth client cannot connect, check HTTPS, APP_ORIGIN, discovery URLs,
the configured redirect, account provisioning and the knowledge:read scope.
For offline read-only retrieval, use the [public knowledge snapshot](community-export.md).
