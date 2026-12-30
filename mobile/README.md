# BetterGaming mobile companion

Separate Expo Router project. Root web/server build and deployment are unchanged. The native preview uses the same public catalog/document APIs, account entitlements, and streaming chat endpoint: no second game database or model keys.

## Local development

Use Node 24 and an Expo development build:
```sh
cd mobile
npm install
npx expo install --check
npm run typecheck
npm test
npm run start
```
For native iOS/Android: `npm run ios` or `npm run android`. Set `EXPO_PUBLIC_API_ORIGIN` to the HTTPS backend origin; defaults to production, so use a dedicated HTTPS test environment for chat. Never configure provider secrets in the app.

Native email login uses Better Auth's signed bearer session plugin, opt-in via the backend flag `ENABLE_NATIVE_EMAIL_AUTH=true`. It is disabled by default; enable only on a test deployment first. Tokens are persisted in Expo SecureStore, not preferences; server-side player identity and entitlements remain authoritative. The native preview supports existing email/password users; Google OAuth/deep-link integration remains a follow-up. The app does not create accounts, purchase subscriptions, or expose MCP access tokens.

## EAS

The owner must link the project in their Expo account and set `EXPO_PUBLIC_EAS_PROJECT_ID` to its project ID in the EAS environment. The project updates URL is derived from this public ID. Without it, Expo Updates is disabled. Run `eas init` under the owner's account and verify the generated project metadata before builds. The profiles/channels are development (internal development client), preview (internal), and production (store build). Keep credentials in EAS, not the repo.

```sh
eas build --profile development --platform ios
eas build --profile preview --platform all
eas update --channel preview --environment preview --message "Preview update"
```

Production builds and an explicit production update require owner approval. Increase app version for native dependency/config changes before publishing OTA updates (runtime policy is appVersion). Use the preview environment/channel to smoke-test updates before production. CI runs dependency install/typecheck/tests/bundling without credentials and uploads the generated lockfile; commit the verified lockfile before switching CI to npm ci. CI does not publish to EAS.

## Remaining release checks

- Device/simulator verification of secure session, login/logout/expiry, navigation and streaming; enable the backend flag only after review.
- Native Google sign-in, richer Markdown and the validated native response component registry.
- Add platform icons/splash, privacy disclosures, and approved store billing approach before distribution. No native payments implemented.
