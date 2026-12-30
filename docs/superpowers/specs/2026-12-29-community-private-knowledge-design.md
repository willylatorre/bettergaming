# Community and private knowledge isolation (#10)

## Scope and implementation
- A game is either community (`scope='community'`) or local (`scope='local'`, single owner). Community games are publicly readable only once `publication='published'`; local games are visible only to their owner. Admin roles do not bypass private knowledge ownership.
- Existing IDs/revisions and player records are preserved; new local games use UUIDs. Existing seeded knowledge remains community data.

- Public GET `/api/public/games` and GET `/api/public/games/:id` expose allowlisted metadata and published documents. Private game list, detail, memory, chat and enqueue must check game access before reading or mutating anything. No registration changes.
- Remote MCP remains authenticated but subscription-free and community-only; in-app MCP is bounded by the owner identity and active game. Model arguments cannot widen that scope.
- Jobs recheck access before processing and publishing. Existing ingestion approval flow remains until #5, which introduces private auto-apply and community submissions.
- `/games` and `/games/:id` expose anonymous catalog and document browsing; neutral initials mark when no licensed artwork is provided. Signed-in users can create their own local game.

## Verification
Unit and actual SDK tests cover read-only public routes, scope binding, and active game substitution. A disposable PostgreSQL integration test covers legacy migration/revision retention, constraints, ownership, public and private reads, and MCP calls. CI provisions PostgreSQL 17. Local database startup is denied by environment shared-memory restrictions; #13 owns dev integration and browser smoke testing. Public registration remains disabled; no deployment until verified.
