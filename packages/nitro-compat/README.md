# nitro-compat

React Native compatibility primitives for NitroUI applications. Provides the
core `react-native` APIs that the NitroUI runtime does not expose, with the
same API shapes, so ecosystem libraries written against React Native work
unmodified.

## APIs

### AppState

```ts
import { AppState } from 'nitro-compat'

AppState.currentState // 'active' | 'background' | 'inactive' | ...
const subscription = AppState.addEventListener('change', (state) => {
  // foreground/background transitions
})
subscription.remove()
```

### Linking

```ts
import { Linking } from 'nitro-compat'

Linking.getInitialURL() // cold-start deep link, or null
const subscription = Linking.addEventListener('url', ({ url }) => {
  // warm deep links while the app is running
})
await Linking.openURL('https://example.com')
await Linking.canOpenURL('example://auth')
```

Matching React Native semantics, cold-start links do not emit `url` events;
they are consumed once through `getInitialURL`. Links delivered while the app
is running emit `url` events.

## Usage notes

- Import the package statically from your application entry. The first import
  installs the native lifecycle and URL capture hooks, and JavaScript evaluates
  before the first scene connects, so cold-start links are captured reliably.
- Incoming links require the platform deep-link configuration any NitroUI app
  needs regardless of this package: a custom URL scheme in the iOS bundle's
  `CFBundleURLTypes`, and an exported `VIEW`/`BROWSABLE` intent-filter with
  your scheme on the main activity in `android/app/src/main/AndroidManifest.xml`.
  The main activity must use `android:launchMode="singleTask"` or
  `"singleTop"` for warm links to reach a running app.
- `openURL`/`canOpenURL` on Android query package visibility; add a
  `<queries>` declaration for schemes you need to check with `canOpenURL`.

## Platform support

iOS and Android. Other platforms resolve to `null`/rejected promises.

## How it works

- **Android** attaches to the host activity through NitroUI's activity
  initializer API: lifecycle events drive `AppState`, the launch intent
  provides the initial URL, and `onNewIntent` delivers warm links.
- **iOS** observes `UIApplication` lifecycle notifications for `AppState` and
  installs URL capture on `NitroUISceneDelegate` through the Objective-C runtime:
  `scene(_:openURLContexts:)` is added for warm links, and
  `scene(_:willConnectTo:options:)` is forwarded through a capture shim for
  cold-start links. No application delegate boilerplate is required in standard
  Release builds (in Debug builds using the dev launcher, JS evaluates after the
  initial scene connects, so cold-start URLs are not captured before JS loads). If
  you use a custom `SceneDelegate` subclass, avoid overriding
  `scene(_:openURLContexts:)` or `scene(_:willConnectTo:options:)`, since a Swift
  override on a subclass does not dispatch through the runtime-installed hooks.
