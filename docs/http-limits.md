# HTTP and inference admission

The app applies PostgreSQL-backed fixed-window limits across replicas. These
limits are independent of billing/entitlements, and apply to both hosted
and self-hosted deployments. A rejected request returns HTTP 429 and
Retry-After (a conservative wait for the window to roll over). The free MCP
is not gated by a paid subscription, but abuse limits still apply.

| Variable | Default | Scope / window |
| --- | ---: | --- |
| HTTP_RATE_NETWORK | 600 | API requests per IP / minute |
| HTTP_RATE_PUBLIC | 240 | public catalog and discovery per IP / minute |
| HTTP_RATE_AUTH | 60 | auth requests per IP / minute |
| HTTP_RATE_MCP_NETWORK | 180 | MCP requests per IP / minute |
| HTTP_RATE_MCP_ACCOUNT | 120 | authenticated MCP requests per account / minute |
| HTTP_RATE_ACCOUNT_READ | 240 | authenticated app reads per account / minute |
| HTTP_RATE_ACCOUNT_WRITE | 60 | authenticated app mutations per account / minute |
| HTTP_RATE_CHAT | 15 | chat attempts per account / 10 minutes |
| HTTP_RATE_CHAT_DAILY | 100 | chat admissions per account / UTC day |
| HTTP_RATE_CHAT_GLOBAL_DAILY | 500 | chat admissions across all accounts / UTC day |
| CHAT_MAX_ACTIVE_PER_PLAYER | 1 | concurrent chats per account |
| CHAT_MAX_ACTIVE_GLOBAL | 8 | concurrent chats across replicas |

Limits count attempts, not only successful replies. Chat admission reserves
a replica-wide lease before hosted quota consumption; leases are released
after model completion or cancellation. Crashed workers' leases expire
after five minutes. The model request itself has a three-minute deadline.
Fixed windows allow bursts across a boundary.

**Reverse proxy:** RATE_LIMIT_TRUST_PROXY_HOPS defaults to zero, ignoring
X-Forwarded-For. Set it to the exact number of trusted proxy hops only when
the application is not directly reachable and the proxy appends/overwrites
client addresses correctly. For a single trusted Coolify reverse proxy this
is typically one; verify the actual topology before enabling. Never blindly
trust a header sent directly by a client. Without this setting, clients
behind one proxy share its network limits.

Rate identifiers are HMAC hashes keyed with APP_SECRET; raw IPs, account
IDs, API keys and chat text are not stored in rate-window rows. Short
windows expire after two hours and daily windows after two days; periodic
cleanup runs every 15 minutes. Active leases contain internal player IDs
only. Health checks and static files are exempt.

These are admission limits, not hard currency limits. A chat may make
several provider calls, including live search, and background tasks have
their own [processing limits](processing-limits.md). Configure the
OpenRouter account's provider spending limits separately. Billing limits,
model cost thresholds and rate limits are intentionally separate controls.
For volumetric network attacks, place network-level throttling in front of
the service; database-backed limits do not replace a WAF or CDN.
