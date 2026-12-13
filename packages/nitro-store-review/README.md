# nitro-store-review

Native in-app review requests and store review page links for NitroUI
applications. Ported from `expo-store-review`, with an explicit
`openStorePage()` fallback because NitroUI apps do not carry Expo's
`ios.appStoreUrl` / `android.playStoreUrl` config fields.

Targets iOS 16+, macOS 13+, and Android API 26+.

## Installation

Install the package as a **direct dependency** of the NitroUI application so
`nitro-ui-cli` autolinks its native Swift/Kotlin code:

```sh
npm install nitro-store-review
```

Or with Bun:

```sh
bun add nitro-store-review
```

`nitro-ui-core` and `nitro-ui-renderer` (`>=0.3.0`) are declared as peer
dependencies and are already provided by NitroUI applications. Android also
links the Google Play In-App Review library from the package's Gradle file.

After installing, run the normal NitroUI preparation and native build commands
for your target platform (`nitro-ui prepare`, `nitro-ui ios`, `nitro-ui
android`, or your macOS desktop build).

## API

```ts
import {
  hasAction,
  isAvailableAsync,
  openStorePage,
  requestReview,
  storeUrl,
  MissingStoreIdentifierError,
  type StorePageOptions,
} from 'nitro-store-review'
```

### `isAvailableAsync()`

```ts
const available = await isAvailableAsync()
```

Returns whether the native in-app review flow is available. On iOS and macOS
this reports `false` for TestFlight builds, matching expo-store-review. On
Android it performs the Play In-App Review `requestReviewFlow()` request and
reports whether usable review information was returned.

### `requestReview()`

```ts
await requestReview()
```

Requests `AppStore.requestReview` on iOS, `SKStoreReviewController.requestReview`
on macOS, and Google Play's `ReviewManager` on Android. The store decides whether
a prompt is shown and may suppress it for quota or policy reasons; a resolved
promise means the request completed, not that the user saw a dialog.

### `storeUrl(options?)`

```ts
const url = storeUrl({ appStoreId: '123456789' })
// iOS:   itms-apps://itunes.apple.com/app/id123456789?action=write-review
// macOS: macappstore://apps.apple.com/app/id123456789
// Android defaults to the host package:
// market://details?id=com.example.app&showAllReviews=true
```

`StorePageOptions` contains:

- `appStoreId?: string` — numeric App Store item identifier, required for
  `storeUrl()` and `openStorePage()` on iOS and macOS.
- `androidPackageName?: string` — Android application ID. Defaults to the host
  app's package name and is ignored on Apple platforms.

### `openStorePage(options?)`

```ts
await openStorePage({ appStoreId: '123456789' })
await openStorePage({ androidPackageName: 'com.example.app' })
```

Opens the App Store review URL on Apple platforms. On Android it prefers
`market://details?...&showAllReviews=true` in the Play Store app and falls back
to the `play.google.com` web listing. If no store identifier can be resolved it
rejects with `MissingStoreIdentifierError`
(`error.code === 'ERR_STORE_IDENTIFIER_MISSING'`).

### `hasAction(options?)`

```ts
const options = {
  appStoreId: '123456789',
  androidPackageName: 'com.example.app',
}

if (await isAvailableAsync()) {
  await requestReview()
} else if (await hasAction(options)) {
  await openStorePage(options)
}
```

Returns `true` when either a native review flow is available or a store review
URL can be resolved. It reports that *some* review action exists; use
`isAvailableAsync()` to decide whether `requestReview()` itself is the right
action, and `openStorePage()` as the explicit fallback.

## Notes

- The in-app review prompt is quota-limited by both stores. Always provide a
  visible "Rate this app" path that can fall back to `openStorePage()`.
- Android uses `ReviewManagerFactory` and requires Play services/the Play Store
  for the in-app flow; Play Console testing or Internal App Sharing is required
  for a reliable end-to-end prompt.
- iOS and macOS cannot infer the App Store ID from the bundle identifier. Pass
  your numeric App Store item ID to `storeUrl()` and `openStorePage()`.

## Porting baseline

- Upstream package: `expo-store-review@58.0.3`
- Includes the same native boundaries: `SKStoreReviewController` /
  `AppStore.requestReview` on Apple platforms and Play In-App Review on Android.
- Target platforms: iOS 16+, macOS 13+, and Android API 26+

## Testing

Host unit tests run with:

```sh
bun test
```

End-to-end device coverage lives in
`apps/example/__tests__/store-review.harness.ts` and exercises the real native
implementation's availability and store URL generation. Run it with:

```sh
bun run test:ios
bun run test:android
```

## Attribution

Substantial portions are adapted from Expo's MIT-licensed `expo-store-review`
package. Copyright notices are retained in the repository license and adapted
source files.
