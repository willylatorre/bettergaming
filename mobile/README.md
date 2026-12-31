# BetterGaming native preview (Capacitor)

The same locally bundled React/Vite UI, chat transport, validated widgets, knowledge and contributions run on iOS and Android. No remote WebView URL, Expo or duplicate UI. The normal web build remains unchanged.

From the repo root, use Node 24 and install root and mobile dependencies. Build and generate platform projects:

```sh
npm ci
npm ci --prefix mobile
npm run build --prefix mobile
cd mobile
npx cap add ios --packagemanager SPM
npx cap add android
npx cap sync
```

Open Xcode or Android Studio with `npm run ios` or `npm run android` in mobile. Generated projects are currently disposable preview artifacts, not release sources. Commit reviewed platform projects, signing metadata (not secrets), icons and privacy configuration before distribution. Mobile CI installs the committed lockfile and uploads the native web bundle on native-specific pull requests or manual runs from Actions. Ordinary web/UI changes only run standard CI, which includes the native-session regression tests; a fresh native bundle can be requested manually after those merges. The **iOS preview** GitHub Actions workflow compiles and packages an unsigned iOS simulator app on macOS 26 / Xcode 26 or newer for iOS project, Capacitor configuration and mobile dependency changes, and can also be run manually from Actions. Download the artifact from a successful run; it is simulator-only, not an IPA for physical devices. No workflow signs, launches, uses production credentials or publishes builds.

The backend defaults to https://bettergaming.dev. For a preview deployment, set VITE_NATIVE_API_ORIGIN at build time to its HTTPS origin. Enable ENABLE_NATIVE_EMAIL_AUTH=true on that deployment first; the server allows only the configured Capacitor origins, never cookies or wildcard CORS. Native email/password sign-in uses signed Better Auth bearer sessions in device Keychain/Keystore, not browser storage. Google/account linking remains web-only; native OAuth and store compliance require separate review.

Keep CapacitorHttp fetch interception disabled to preserve the AI SDK SSE stream. Before store distribution, verify device login, logout, expiry, navigation, streaming/stop, network switching, keyboard/safe areas, and external links; review Apple/Google account, sign-in, privacy, billing and signing requirements. No store submission is performed by CI.
