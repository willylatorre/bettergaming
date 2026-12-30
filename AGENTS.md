# BetterGaming development notes

- Keep the game knowledge service MCP-first and preserve OAuth protection.
- Generative UI catalog definitions and literal-only validation live in `server/ui.mjs`. The corresponding React registry lives in `web/game-ui.jsx`. Keep their component names, props and tests synchronized.
- Before using UI SDK, follow the UI SDK skill if installed and read `node_modules/@ui-sdk/react/docs/llms.txt` plus the documentation for the specific component. For new custom primitives, consult `docs/core.md` and `docs/rendering.md` in that package.
- Model-generated content must never execute arbitrary actions or mutate player memory. Only use approved components and validated specs.
- Run `npm test` and `npm run build` before publishing changes.
- Prefer existing, maintained and trusted npm libraries and installed UI SDK/components over custom implementations; use semantic native HTML where it already provides the needed behavior. Add a new dependency only when it provides a meaningful benefit.
