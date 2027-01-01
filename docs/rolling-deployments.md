# Coolify rolling deployments

## Before changing production

Coolify supports start-before-stop updates on Dockerfile applications when both
containers can run side by side. Docker Compose applications do not use this
sequence. See [Rolling updates](https://coolify.io/docs/applications/deployments/rolling-updates)
and [Health checks](https://coolify.io/docs/applications/configuration/health-checks).

**Deploy this compatibility release through the existing Compose resource first.**
Older application versions did not coordinate writers to the shared knowledge
checkout. Do not overlap an older version with this one. That first deployment
and the resource cutover require a maintenance window.

- Verify the current PostgreSQL major version, actual persistent volume name,
  database size, restore credentials, and latest verified backup. Keep the
  original resource and volumes; do not delete them or run `docker compose down -v`.
- Record the current app commit, knowledge commit, current deployment
  settings, app domain and internal network. Preserve the same `APP_ORIGIN`,
  `APP_SECRET`, authentication and provider environment settings. Never paste
  credentials into a PR, logs or a chat. Preserve the Coolify backup schedule.
- Check the host has memory/CPU and DB connection capacity for two app
  containers plus the image build. The app uses up to `DATABASE_POOL_MAX` pool
  connections per replica, plus dedicated startup/knowledge locks and health
  probes (the latter use the pool).

## One-time cutover (operator-run, no destructive volume operations)

1. Create an independent private PostgreSQL 17 resource on the same Coolify
   destination. Do not expose PostgreSQL to the internet. Restore a verified
   backup to rehearse; inspect application-critical tables and row counts.
2. Create a separate Dockerfile application for the same repo/branch. Use
   repository root, Dockerfile and internal port 3000, and a temporary domain for
   the initial readiness check. Do not bind a host port, set a fixed container
   name or IP, or enable a public preview database. Connect it to the database's
   internal network; use the new database's internal connection URL. Mirror all
   needed runtime environment variables from the old Compose app, including the
   verified Git-mode settings. The old app remains authoritative until cutover.
3. Preserve the original knowledge volume as a rollback copy. Configure a
   writable persistent mount at `/data/knowledge` on the new app (UID/GID 1000).
   With the old app stopped, copy its validated checkout into the new mount,
   preserving permissions, or initialize the public repository afresh and verify
   the commit matches the recorded authoritative history. Do not reset the old
   checkout or share it with an uncoordinated process. Subsequent replicas of the
   **same new resource** can share its persistent mount.
4. Disable automatic deploys on the old resource. Stop the old app's request and
   worker traffic and verify no PostgreSQL writers remain. Take a final consistent
   backup and restore it to the independent database; do not start two PostgreSQL
   servers against the same data directory. Verify row counts, auth, player memory,
   messages, approvals, job state and the public knowledge commit. Retain the
   original database/volumes untouched for rollback.
5. Start the Dockerfile app with the final database and correct production
   `APP_ORIGIN`. Confirm its internal readiness and verify the public landing page,
   authorized workspace and MCP through the production domain after switching the
   domain from the old resource. Enable automatic deployment only on the new
   app. Verify the independent database backup schedule and a successful backup.
   Never delete the original resource/volumes as part of this runbook.

If verification fails before the new app accepts writes, route back to the old
resource and database. After new writes, rollback the **app image** against the
new database only if schema/API compatibility is verified; returning to the old
database would lose those writes. Keep the old data until the operator explicitly
approves removal.

## New application settings

- Use the image's Dockerfile health check (dashboard Healthcheck override off),
  or an equivalent CMD check of `http://127.0.0.1:3000/ready` using Node fetch.
  The image checks every 5 seconds, allows 120 seconds for startup and bounds
  probe time. `/health` is a cheap liveness check; `/ready` checks DB reachability
  and stops reporting ready during shutdown. Startup completes schema/auth,
  Git snapshot initialization and the production web build check before listening.
- Advanced / Operations: rolling update drain time **10 seconds**; stop grace
  period **200 seconds** (at least `SHUTDOWN_GRACE_SECONDS` + 10 seconds). The
  app defaults to 180 seconds for existing requests and in-flight scheduled
  work; after that, remaining connections are closed and there is a short
  cleanup window. Slow or interrupted work can still need recovery/retry.
- Use deployment-specific container names, no host port mapping, no custom IP.
- Verify deployment logs show a replacement starting before the previous one
  stops. Observe `/ready` and normal HTTP requests through the proxy while
  deploying; do not issue paid inference/benchmark calls.

## Rules for future releases

- Startup migrations are serialized by a DB advisory lock; unchanged schema
  contents do not reapply DDL. The schema migration takes a short lock timeout
  and fails rather than waiting indefinitely for live traffic. This does not
  make arbitrary migrations safe: use expand/contract releases. Add nullable
  fields first, support both versions, and remove obsolete fields only after
  all older containers have retired. For incompatible changes use a planned
  maintenance window with a verified backup.
- Sessions are DB-backed with a stable secret. Chat admission/leases, job claims
  and outbox/publication processing use existing PostgreSQL coordination.
  The shared knowledge checkout fetch/validation/manifest update uses its own
  advisory lock across coordinated app replicas. Do not point different
  databases at the same writable checkout.
- Preserve compatibility of APIs, queue payloads and cached frontends during
  overlap. Old browsers may need to refresh if a lazy chunk is no longer present
  in the new build. A rolling replacement is not a hard zero-downtime guarantee
  for in-flight SSE, provider calls, resource exhaustion or incompatible releases.


### Frontend assets across rolling deployments

The Docker image publishes content-hashed Vite assets to `WEB_ASSET_CACHE_DIR` before listening. Compose uses `/data/knowledge/web-assets` inside the existing persistent knowledge volume; share that writable directory between overlapping replicas. Non-Compose deployments can set another shared writable directory (unset to disable retention). Current builds refresh daily; inactive hashes are retained for 14 days. Missing assets return 404, never the SPA HTML. A failed lazy import offers a deliberate reload rather than automatically discarding an unsent chat draft.

The first deployment introducing this feature cannot make the previous, unmodified container read the shared cache or retroactively publish its assets. Subsequent deployments with the shared directory support both old and new hashed URLs during overlap. Do not delete the volume or its web asset cache as part of a rolling update.
