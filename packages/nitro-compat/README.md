# nitro-compat

React Native compatibility primitives for NitroUI applications. Provides the
core `react-native` APIs that the NitroUI runtime does not expose, with the
same API shapes, so ecosystem libraries written against React Native work
unmodified.

## Installation

Install the package as a **direct dependency** of the NitroUI application (even when another library such as `nitro-web-browser` lists it as a peer dependency), so `nitro-ui-cli` autolinks its native Swift/Kotlin code and Android `CompatActivityInitializer` and only one runtime instance exists:

```sh
npm install nitro-compat
```

Or with Bun:

```sh
bun add nitro-compat
```

`nitro-ui-core` and `nitro-ui-renderer` (`>=0.3.0`) are declared as peer dependencies and are already provided by NitroUI applications. After installing `nitro-compat`, run the normal NitroUI preparation and native build commands for your target platform (`nitro-ui prepare`, `nitro-ui ios`, `nitro-ui android`, or your macOS desktop build).

## APIs

### AppState

```ts
import { AppState } from "nitro-compat";

AppState.isAvailable; // true
AppState.currentState; // 'active' | 'background' | 'inactive' | ... | null
const subscription = AppState.addEventListener("change", (state) => {
  // foreground/background transitions
});
const memorySubscription = AppState.addEventListener("memoryWarning", () => {
  // low-memory / memory-pressure notification
});
subscription.remove();
memorySubscription.remove();
```

### Linking

```ts
import { Linking } from "nitro-compat";

await Linking.getInitialURL(); // cold-start deep link or Universal Link, or null
const subscription = Linking.addEventListener("url", ({ url }) => {
  // warm custom-scheme links or Universal Links while the app is running
});
await Linking.openURL("https://example.com");
await Linking.canOpenURL("example://auth");
await Linking.openSettings();
```

Matching React Native semantics, cold-start links do not emit `url` events;
they remain readable through `getInitialURL()` for the session (on Android, a
non-configuration launch restart clears the prior initial URL, and intents
replayed from Recents with `FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY` are ignored).
Links delivered while the app is running emit `url` events without overwriting
`getInitialURL()`.

## Usage notes

- Import the package statically from your application entry. Even when installed
  via native early bootstrap (iOS and macOS) or activity initializer (Android),
  static import clears stale listeners on dev hot reloads.
- Incoming links require the platform configuration any native app needs:
  - **Custom schemes:** `CFBundleURLTypes` on iOS/macOS, and an exported
    `VIEW`/`BROWSABLE` `<intent-filter>` on the main activity in
    `android/app/src/main/AndroidManifest.xml` (using `android:launchMode="singleTask"`
    or `"singleTop"` so warm links reach the existing activity).
  - **Universal Links / App Links:** Associated Domains (`applinks:...`) on
    iOS/macOS, or HTTPS `<intent-filter>` on Android.
- `canOpenURL` on Android respects package visibility (`<queries>` in
  `AndroidManifest.xml`), and on iOS respects `LSApplicationQueriesSchemes`.
- Android reports `'active'` while resumed and `'background'` when paused or
  stopped (`'inactive'` is iOS/macOS-only, matching React Native). On macOS,
  an unfocused but visible app reports `'inactive'`, while hidden, minimized,
  other-Space, or completely occluded apps report `'background'`.

## Platform support & limitations

iOS 16+, macOS 13+, and Android API 26+.

- `AppState.addEventListener` supports `'change'` and `'memoryWarning'`; `'blur'`
  and `'focus'` (Windows-only in upstream React Native) throw `TypeError`.
- `AppState.currentState` is typed as `AppStateStatus | null` because Android may
  return `null` before an activity attaches or after the last live activity is
  destroyed outside of a configuration change.
- `Linking.canOpenURL` resolves to `false` for empty or scheme-less URLs rather
  than rejecting, while `Linking.openURL` rejects on invalid or unhandled URLs.
- Android `Linking.sendIntent` is not included in the cross-platform surface.

## How it works

- **Android** attaches to `NitroActivity` through NitroUI's activity
  initializer API: `ON_RESUME` / `ON_PAUSE` / `ON_STOP` drive `AppState`, a
  `ComponentCallbacks2` listener delivers `memoryWarning` (excluding
  `TRIM_MEMORY_UI_HIDDEN`), the launch intent provides `getInitialURL`, and
  `onNewIntent` delivers warm links.
- **iOS** installs early capture via `NitroCompatBootstrap` (`+load` observing
  `UIApplicationDidFinishLaunchingNotification`) before `UIWindowScene` connects,
  so both Debug (dev launcher) and Release builds capture cold-start URLs and
  Universal Links (`scene(_:willConnectTo:options:)`), plus warm custom URLs
  (`scene(_:openURLContexts:)`) and Universal Links
  (`scene(_:continue:)`). `AppState` observes `UIApplication` notifications
  matching React Native (`willEnterForegroundNotification` maps to
  `'background'` so returning foreground transitions `'background' -> 'active'`).
- **macOS** hooks `NSApplication` notifications (`didBecomeActive`,
  `didResignActive`, `didHide`, `didUnhide`, `didChangeOcclusionState`),
  `DispatchSource` memory pressure (`warning` / `critical`), `NSWorkspace`
  for `openURL` / `canOpenURL` (`urlForApplication(toOpen:)`) / `openSettings`
  (`x-apple.systempreferences:`), and `NSApplicationDelegate`
  (`application(_:open:)`, `application(_:continue:restorationHandler:)`) with an
  `NSAppleEventManager` (`kInternetEventClass` / `kAEGetURL`) fallback when no
  delegate is installed.

## Testing

Host unit tests run with:

```sh
bun test
```

End-to-end device harness tests for iOS and Android live in `apps/example/__tests__` and run via:

```sh
bun run test:ios
bun run test:android
```

macOS native builds are verified via SwiftPM (`apps/example` currently includes iOS and Android harness targets).
