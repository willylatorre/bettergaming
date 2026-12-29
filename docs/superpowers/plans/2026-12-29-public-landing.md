# BetterGaming.dev landing implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Ship an anonymous marketing page with real navigation while preserving the private app and existing MCP OAuth.
**Architecture:** One Vite SPA, explicit route selection before mounting the authenticated workspace, and isolated marketing styles. Existing server SPA fallback and auth handlers remain unchanged.
**Tech Stack:** React, Vite, Node test runner, CSS, Lucide.

## Global constraints
No public registration or new private API access. Do not change Coolify, secrets, billing, or native release state. Future features must be labeled accurately. Keep local origin configurable.

### Task 1: Route boundaries
Files: `web/routes.mjs`, `test/routes.test.mjs`, `web/main.jsx`.
- [x] Add tests for landing, app, sign-in, consent and unknown paths; paths with trailing slash normalize.
- [x] Run `node --test test/routes.test.mjs` and observe the missing module failure.
- [x] Implement `routeForPath(pathname)` returning landing, workspace, sign-in, consent, or not-found. Implement `postLoginDestination(pathname, search)` returning the same-origin OAuth authorization URL for sign-in with query, /app for ordinary sign-in, otherwise null.
- [x] Mount marketing independently of App; keep existing consent and sign-in query flow, and redirect ordinary successful sign-in to /app.
- [x] Run route tests for green.

### Task 2: Public landing
Files: `web/landing.jsx`, `web/landing.css`, `web/main.jsx`.
- [x] Create responsive landing with hero, conceptual product preview, sections for community knowledge and MCP, paid companion, development status, and repository links.
- [x] Use anchors for internal navigation, real GitHub links, and /app; no inaccessible or fake CTAs.
- [x] Add accessible semantics and keyboard focus, responsive stacking below 850px, scoped CSS.
- [x] Add public not-found state with link to landing.
- [x] Verify production build.
- [ ] Inspect desktop/mobile in a real browser (local listen denied with EPERM; headless Chrome blocked).

### Task 3: Production domain and metadata
Files: `.env.example`, `README.md`, `index.html`, `public/favicon.png`.
- [x] Change example origin to https://bettergaming.dev; update README Coolify, route and product boundary documentation.
- [x] Add descriptive title, description, theme color, canonical root URL, social metadata and local favicon.
- [x] Run `npm test`, `npm run build`, and `git diff --check`.
- [x] Record results on #7, leave open until verified.
- [ ] Commit once Git metadata is writable or the owner commits the working tree.
