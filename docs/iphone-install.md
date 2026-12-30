# Install BetterGaming on iPhone

The signed-in web companion can run from the iPhone Home Screen now. It uses the same account, conversation, knowledge and game progress as bettergaming.dev.

1. Open **https://bettergaming.dev/app** in **Safari** on the iPhone and sign in.
2. Tap **Share** → **Add to Home Screen** → **Add**. If Add to Home Screen is not visible, scroll to the bottom of the Share sheet, choose **Edit Actions**, and enable it.
3. Open the BetterGaming icon on your Home Screen. If you recently added it before the install manifest deployed, delete that shortcut and add it again to pick up the new icon and standalone display.

The Home Screen app still needs an internet connection; it intentionally does not cache private conversations or gameplay content offline. Safari and the Home Screen app can hold separate website sessions, so sign in again if prompted.

## Native iPhone development build later

The Expo project lives in `mobile/`. A Mac with full Xcode and a USB-connected iPhone can install a development build using a free Apple ID; the development build needs a local Metro server. A standalone EAS `preview` build uses Apple's ad hoc signing and requires an Apple Developer Program account plus registering the device. The current Mac only has Command Line Tools, so install full Xcode before the local route. Native email sign-in requires `ENABLE_NATIVE_EMAIL_AUTH=true` on an authorized test server; Google sign-in and native response components still need implementation. See `mobile/README.md`.
