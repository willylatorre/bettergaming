# Install BetterGaming on iPhone

The signed-in web companion can run from the iPhone Home Screen now. It uses the same account, conversation, knowledge and game progress as bettergaming.dev.

1. Open **https://bettergaming.dev/app** in **Safari** on the iPhone and sign in.
2. Tap **Share** → **Add to Home Screen** → **Add**. If Add to Home Screen is not visible, scroll to the bottom of the Share sheet, choose **Edit Actions**, and enable it.
3. Open the BetterGaming icon on your Home Screen. If you recently added it before the install manifest deployed, delete that shortcut and add it again to pick up the new icon and standalone display.

The Home Screen app still needs an internet connection; it intentionally does not cache private conversations or gameplay content offline. Safari and the Home Screen app can hold separate website sessions, so sign in again if prompted.

## Native iPhone development build

The Capacitor project in [mobile/](../mobile/README.md) locally bundles the same web interface. A Mac with full Xcode 26 or later and a USB-connected iPhone can install a development build with a personal signing team; it does not need a Metro or Vite development server. App Store or TestFlight distribution requires Apple Developer Program membership. Native email sign-in is opt-in on the backend (ENABLE_NATIVE_EMAIL_AUTH=true). Secure storage, streaming and navigation require device verification before distribution.

For a compile-only check without using your Mac, run the **iOS preview** workflow from GitHub Actions. Its unsigned simulator artifact is not installable on an iPhone; physical-device installation still requires Apple signing in Xcode.
