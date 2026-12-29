# Community knowledge snapshot API

The public community catalog is available at `GET /api/community/games`.
Each published game has a downloadable, versioned JSON snapshot at
`GET /api/community/games/{game-id}/export`, also linked from its page in the
community library. This endpoint does not require a user session or subscription.

`GET /api/community/games/{game-id}` returns document metadata; fetch one
document's Markdown on demand with
`GET /api/community/games/{game-id}/documents?path={document-path}`. The
reader page lazy-loads documents this way and only the export endpoint returns
the complete bundle.

`curl -f https://bettergaming.dev/api/community/games/final-fantasy-resonance/export -o resonance.json`

Version 1 includes game metadata, Markdown documents (relative path, revision,
last updated time, SHA-256 of UTF-8 Markdown), prioritized KnowledgeHub links,
and approved source bookmarks. The final SHA-256 covers the compact
JSON.stringify representation of all preceding fields; unchanged database
content produces the same snapshot. It is not a cryptographic signature.

The database query selects only published community games. Private libraries,
pending contributions, review notes, chats, user identifiers, and logos are
intentionally excluded. Documents can contain source attribution and caveats;
a bookmark is not independent verification. Review source permissions before
redistributing. The bundle-level license remains null because content can have mixed
rights. Individual documents may declare CC-BY-SA-4.0 for original guide
prose; unmarked documents have no blanket assertion. The policy and source
links are included in the snapshot. Public access does not confer a license
to reuse or redistribute third-party content.

For live agent retrieval, use the read-only MCP service at `/mcp` via OAuth
(see README). The JSON snapshot is independent of the hosted chat application.

KnowledgeHub links can be removed through Knowledge Studio. Local owners
remove immediately; community removals are reviewable contributions with a
deletion diff. Previously removed seeded links are not silently reintroduced
by a restart. An explicit re-add follows the normal approval flow. The
snapshot only includes active, approved links.
