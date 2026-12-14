# nitro-web-browser

System browser and web authentication sessions for NitroUI, ported from the native-relevant parts of `expo-web-browser`.

The package opens an in-app or system browser for ordinary web content and a system authentication session for OAuth-style sign-in flows. It targets iOS 16+, macOS 13+, and Android API 26+.

## Installation

Install the package and its `nitro-compat` (`>=0.1.0`) peer dependency directly in the NitroUI application:

```sh
npm install nitro-web-browser nitro-compat
```

Or with Bun:

```sh
bun add nitro-web-browser nitro-compat
```

Because `nitro-ui-cli` autolinks native modules only from direct app dependencies (not transitive ones), `nitro-compat` must be installed directly so its native module and Android `CompatActivityInitializer` are linked and only a single shared instance is present. `nitro-ui-core` and `nitro-ui-renderer` (`>=0.3.0`) are also peer dependencies already provided by NitroUI applications.

After adding them, run the normal NitroUI preparation and native build commands for your application.

## Usage

Import from the package's entry point rather than deep paths: `index.ts` calls
`NativeWebBrowser.initialize()` at module scope, which is what clears pending
browser state when the JavaScript runtime reloads in development. A deep import
that skips the entry point leaves stale sessions and promises behind on reload.

Open a browser:

```ts
import { openBrowserAsync } from "nitro-web-browser";

await openBrowserAsync("https://nitro-ui.com", {
  toolbarColor: "#ffffff",
  controlsColor: "#007aff",
});
```

Open an authentication session:

```ts
import { openAuthSessionAsync } from "nitro-web-browser";

const result = await openAuthSessionAsync(
  "https://provider.example/oauth/authorize?client_id=example",
  "myapp://auth",
);

if (result.type === "success") {
  console.log(result.url);
}
```

`maybeCompleteAuthSession()` is a web-oriented compatibility API. On native platforms it returns a failure result when there is no browser flow to complete. `dismissBrowser()` and `dismissAuthSession()` request programmatic dismissal where the platform supports it. Android Custom Tabs and macOS external browser windows cannot be dismissed programmatically, so `dismissBrowser()` rejects on Android and macOS (and `dismissAuthSession()` throws on Android).

Android applications can use the Custom Tabs service lifecycle helpers when they need lower-level control:

```ts
import {
  coolDownAsync,
  getCustomTabsSupportingBrowsersAsync,
  mayInitWithUrlAsync,
  warmUpAsync,
} from "nitro-web-browser";
```

## Android application setup

The consuming application must expose Custom Tabs service discovery and register the package-owned browser activities in its `AndroidManifest.xml`.

Add the Custom Tabs service query inside the top-level `<manifest>` element:

```xml
<queries>
  <intent>
    <action android:name="android.support.customtabs.action.CustomTabsService" />
  </intent>
</queries>
```

Register the internal proxy activity inside `<application>`:

```xml
<activity
  android:name="com.margelo.nitro.webbrowser.BrowserProxyActivity"
  android:taskAffinity=".webContainer"
  android:launchMode="singleTop"
  android:theme="@android:style/Theme.Translucent.NoTitleBar"
  android:exported="false" />
```

For every redirect scheme used by `openAuthSessionAsync`, register `BrowserRedirectActivity` with an exported, browsable `VIEW` intent filter. Replace `myapp` with the application's redirect scheme:

```xml
<activity
  android:name="com.margelo.nitro.webbrowser.BrowserRedirectActivity"
  android:theme="@android:style/Theme.Translucent.NoTitleBar"
  android:exported="true"
  android:excludeFromRecents="true">
  <intent-filter>
    <action android:name="android.intent.action.VIEW" />
    <category android:name="android.intent.category.DEFAULT" />
    <category android:name="android.intent.category.BROWSABLE" />
    <data android:scheme="myapp" />
  </intent-filter>
</activity>
```

If a redirect URL has no matching registration, Android auth session creation rejects before opening the browser. The error names `BrowserRedirectActivity` and the required intent-filter shape.

Also ensure `nitro-compat` is installed directly in the application so its `CompatActivityInitializer` attaches to `MainActivity`, and keep `android:launchMode="singleTask"` (the NitroUI default) or `"singleTop"` on `MainActivity` so `BrowserRedirectActivity` delivers completed redirects to `MainActivity` via `onNewIntent` (you do not need to add the `myapp` scheme to `MainActivity`'s own `<intent-filter>`).

See `apps/example/android/app/src/main/AndroidManifest.xml` for a complete working registration using the `nitroexample` scheme.

## iOS setup

Ordinary browser sessions and custom-scheme authentication sessions need no additional application setup. Universal-link authentication callbacks require the application's normal Associated Domains and universal-link configuration. Ephemeral authentication sessions are controlled with `preferEphemeralSession`; authentication headers require iOS 17.4 or later.

## macOS setup

- `openBrowserAsync` validates `http`/`https` URLs, opens them in the user's default browser via `NSWorkspace`, and resolves `{ type: 'opened' }` immediately. Browser chrome and presentation options are ignored on macOS, and `dismissBrowser()` rejects because external browser windows cannot be closed programmatically. This intentionally diverges from `expo-web-browser`'s experimental `WKWebView` window so desktop apps follow native macOS browser behavior.
- `openAuthSessionAsync` and `dismissAuthSession()` use `ASWebAuthenticationSession`, which macOS delegates to the user's default browser when supported (or Safari otherwise).
- Custom-scheme authentication callbacks require no `CFBundleURLTypes` entry in `Info.plist`. Universal-link callbacks (`preferUniversalLinks`) and authentication headers (`additionalHeaderFields`) require macOS 14.4 or later (and Associated Domains + code signing for universal links).
- Multi-window and windowless/menu-bar apps are supported automatically: the session anchors to the active visible window or creates a temporary invisible anchor window when no standard window is open.
- Non-cancellation `ASWebAuthenticationSessionError` errors reject the promise rather than resolving `{ type: 'cancel' }`.
- Ad-hoc signed macOS development builds with non-Safari default browsers (such as Chrome) can show extra OS trust prompts or browser-specific cancellation quirks.

## Architecture

The public TypeScript API preserves the shape of `expo-web-browser` while the implementation uses a Nitro `HybridObject` boundary.

Android authentication uses `AppState` and `Linking` from `nitro-compat`:

- `BrowserRedirectActivity` forwards completed OAuth redirect intents back to the host activity, where `nitro-compat` emits `Linking` `url` events
- application lifecycle state (`AppState`) is observed through `nitro-compat` activity hooks

NitroUI colors cross the native boundary in packed `0xRRGGBBAA` form. Platform differences that cannot be represented by a static Nitro method are exposed as rejections or no-op-compatible facade behavior rather than platform-specific exports.

## Authentication headers

Custom authentication headers are supported across platforms subject to platform rules:

- iOS requires iOS 17.4 or later; macOS requires macOS 14.4 or later.
- Android verifies HTTPS origins through Custom Tabs Digital Asset Links before opening a browser with headers.
- Android verification can be cancelled by a newer authentication attempt and times out if the browser service does not respond.

A real public Digital Asset Links deployment is not required for the local test suite. Low-level orchestration is covered in host tests, while end-to-end redirect coverage uses a controlled local server.

## Limitations

- Android Custom Tabs and macOS external browser windows cannot be closed programmatically. Android auth-session cleanup handles that platform limitation internally; direct `dismissBrowser()` calls reject on Android and macOS.
- If the application process is destroyed while an authentication session is open, the original JavaScript promise is not resurrected after process death. Native state is scoped to the process and does not leak into a later process.
- The package excludes Expo's web implementation, React Native runtime glue, Expo config plugins, and Expo-specific build scaffolding.
- Upstream behavior is preserved where it is observable, but errors are Nitro rejections rather than Expo module exceptions, so exact native error formatting can differ.

## Porting baseline

- Upstream package: `expo-web-browser@58.1.0`
- Upstream tag: `expo-web-browser@58.1.0`
- Upstream revision: `328760b60ba9c0bb82eb75b6e492a7702b5b0338`
- Target platforms: iOS 16+, macOS 13+, and Android API 26+

## Testing

Host orchestration tests run with:

```sh
bun test
```

End-to-end device tests for iOS and Android live in `apps/example/__tests__` and use the real native implementation. The example starts a controlled local redirect server on port 9876 during harness runs, avoiding third-party network dependencies. Run them with:

```sh
bun run test:ios
bun run test:android
```

macOS facade behavior is covered in the host test suite (`bun test`), and macOS native builds are verified against SwiftPM; `apps/example` does not currently include a macOS harness target.

Some platform cancellation paths require user interaction with the system browser and therefore cannot be fully automated inside an in-process harness. Android covers controlled redirect completion end-to-end; that auth flow is also the device-level ordinary browser launch coverage. Standalone ordinary-browser opening, repeated redirect completion, and user-driven cancellation remain host-test or manual-device coverage because Android Custom Tabs cannot be closed programmatically and Chrome can retain or throttle consecutive automatic navigations. iOS covers programmatic auth dismissal end-to-end; visual redirect completion for `ASWebAuthenticationSession` remains a manual device check because the system authentication browser does not reliably load the loopback test server in the in-process harness. On a fresh Android emulator, complete Chrome's first-run interstitial before running browser harness tests.

## Attribution

Substantial portions are adapted from Expo's MIT-licensed `expo-web-browser` package. Copyright notices are retained in the repository license and adapted source files.
