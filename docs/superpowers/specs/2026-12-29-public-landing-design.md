# BetterGaming.dev public landing design

GitHub: [#7](https://github.com/willylatorre/bettergaming/issues/7) · [Platform roadmap #11](https://github.com/willylatorre/bettergaming/issues/11)

## Goal

Give BetterGaming a public home at https://bettergaming.dev without exposing the existing private workspace or changing the current authentication and MCP security model.

## Approaches

1. **Recommended: extend the existing React/Vite app.** Keep the same Node HTTP server, deployment artifact and authentication origin. Add a dedicated landing component and route boundary. No new framework or service required.
2. Separate marketing application: offers deployment independence and server-rendered SEO, but requires a second deployable service and routing setup.
3. Migrate the existing web app to a full-stack framework: potentially useful later, but unnecessarily risks the current chat and OAuth flows.

## Information architecture

- `/`: public landing, for signed-in and anonymous visitors.
- `/app`: existing authenticated workspace; anonymous visitors see login with a return to the app.
- `/sign-in`: existing login, preserving OAuth authorization parameters when invoked by an MCP client.
- `/consent`: existing authenticated MCP consent flow; preserve its query parameters through login.
- `/api/*`, `/mcp` and `/.well-known/*`: unchanged server security boundaries.
- The public `/games` library is already implemented upstream with its own public API. Preserve that implementation and link to it from the landing.

## Visual direction and content

An original editorial gaming/technology look: deep charcoal, warm off-white type, restrained acid-green accents matching the current workspace, generous whitespace and an original product-preview illustration. Responsive layouts with readable type and keyboard-accessible navigation.

Hero: “Better knowledge. Better gaming.” Explain that shared gaming knowledge and MCP are intended to be open, while the personalized hosted assistant is the paid product.

Sections:
- Open knowledge: source-backed, community-reviewed, versioned game guides. Use the existing upstream community functionality, while marking paid chat and native app as planned.
- MCP: connect an AI client to curated knowledge, with setup/documentation links.
- The companion: personalized chat, progress and recommendations; web/mobile paid experience and proposed limited trial, labeled as in development until available.
- Footer: repository, sign-in, domain.

Use the existing product capabilities for preview content; no invented verified game facts, ratings, user counts, pricing, licensing claims or unavailable download links. No protected game artwork as decorative material. The landing must visibly distinguish open-source intent from current licensing status until #1 is completed.

## Implementation boundaries

Keep the existing workspace code and server URL structure. Extract the public landing component and its scoped styles to avoid changing workspace styling. Set the example production origin to https://bettergaming.dev and update README deployment reference, page metadata and favicon. Keep explicit local development origin support. Never modify DNS, Coolify or actual environment secrets.

Do not enable signup, change admin bootstrap, expose public data from existing private APIs, implement payment or charge money in this issue.

## Acceptance and verification

- Anonymous GET / renders landing without requesting private workspace data.
- Landing calls to action reach real destinations or are explicitly marked as future capabilities.
- /app retains the existing authenticated experience; signed-out visitors can sign in.
- /sign-in and /consent preserve MCP OAuth query parameters and flow; existing protected endpoints remain protected.
- At narrow mobile and desktop widths, no horizontal overflow, readable type, visible keyboard focus and functional navigation.
- Existing tests and production build pass. Test route selection and verify landing and login manually at desktop and mobile sizes.
