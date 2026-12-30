# BetterGaming development notes

- Keep the game knowledge service MCP-first and preserve OAuth protection.
- Generative UI catalog definitions and literal-only validation live in `server/ui.mjs`. The corresponding React registry lives in `web/game-ui.jsx`. Keep their component names, props and tests synchronized.
- Before using UI SDK, follow the UI SDK skill if installed and read `node_modules/@ui-sdk/react/docs/llms.txt` plus the documentation for the specific component. For new custom primitives, consult `docs/core.md` and `docs/rendering.md` in that package.
- Model-generated content must never execute arbitrary actions or mutate player memory. Only use approved components and validated specs.
- Run `npm test` and `npm run build` before publishing changes.
- Prefer existing, maintained and trusted npm libraries and installed UI SDK/components over custom implementations; use semantic native HTML where it already provides the needed behavior. Add a new dependency only when it provides a meaningful benefit.
- Prefer the AI SDK ecosystem for inference and UI transport when it supports the required provider capabilities. Use its supported UI-message lifecycle, data parts, transport, hooks and stream utilities rather than inventing another wire protocol. Preserve server-authoritative MCP tools, spending limits and structured UI validation when changing providers or agent orchestration.
- Do not run browser or paid-provider benchmarks on the owner’s computer; use deterministic tests and opt-in metrics from an authorized deployment.

## Community knowledge is a separate project

- **Canonical public repository:** https://github.com/willylatorre/bettergaming-knowledge. All community guides/game manifests belong in `games/<id>/...` there. The app no longer bundles community seeds. Starter logo references belong in the public game manifests. Canonical reviewed community KnowledgeHub/source links belong in `games/<id>/links.json`; keep the file even when empty. Legacy DB links are readable until per-game reconciliation, and local links always stay private.
- `server/community-git.mjs` owns the persistent local Git object checkout, exact document reads, Git revisions, and rebuildable section search; `server/knowledge.mjs` is the MCP tool boundary. Preserve scoped private game access and do not add per-chat GitHub calls or duplicate published community Markdown in PostgreSQL.
- `server/community-publication.mjs` owns approved GitHub PR publication, conflict detection, retry and synchronization. All public Markdown writes (community proposals, Studio direct edits, authorized ingestion/YouTube results, restores, new game manifests) must use this flow; `server/community.mjs` and `server/jobs.mjs` orchestrate review. Only approved, rights-cleared original Markdown or public game/link manifests may leave the application; no raw transcripts, chats, private memory, tokens or private game metadata.
- PostgreSQL holds user/account/private-game state, drafts, votes, review/job metadata, links and the migration archive. Keep migration data intact until an operator explicitly verifies and backs it up. No PostgreSQL integration tests. Keep payment/Stripe integrations deferred.
- Update both repositories' documentation when changing the knowledge format; do not trigger app redeploys for knowledge-only changes. Follow `docs/community-git.md` for Coolify and migration. Keep tests targeted to meaningful lifecycle, retrieval and security regressions.
