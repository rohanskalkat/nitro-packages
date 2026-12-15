# @rohanskalkat/nitro-webview

Native WebView component for NitroUI apps. Renders `WKWebView` on iOS
and `android.webkit.WebView` on Android through the NitroUI renderer.

## Installation

```sh
bun add @rohanskalkat/nitro-webview
```

The package autolinks with `nitro-ui prepare`. Android requires the
`INTERNET` permission for remote content; the example app already declares it.

## Usage

```tsx
import { WebView, type WebViewRef } from "@rohanskalkat/nitro-webview";

<WebView
  uri="https://example.com"
  layout={{ flex: 1 }}
  javaScriptEnabled
  onLoadEnd={(state) => console.log("loaded", state.url)}
  onError={(error) => console.warn(error.kind, error.description)}
/>;
```

```tsx
const ref = useRef<WebViewRef>(null)

<WebView ref={ref} html="<h1>Hello</h1>" layout={{ flex: 1 }} />

ref.current?.goBack()
ref.current?.reload()
// evaluateJavaScript resolves with a JSON string — parse it before use:
const result = await ref.current?.evaluateJavaScript('document.title')
const title = result === undefined ? undefined : JSON.parse(result)
```

## Props

| Prop                                  | Default | Description                                                                                                |
| ------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------- |
| `uri`                                 | —       | Loads this URL. Mutually exclusive with `html`; re-setting the same value does not reload.                 |
| `html`                                | —       | Loads this HTML document. Mutually exclusive with `uri`.                                                   |
| `baseUrl`                             | —       | Base URL used to resolve relative links in `html`. Applies to the next `html` load; changes do not reload. |
| `javaScriptEnabled`                   | `true`  | Whether web content can run JavaScript. `evaluateJavaScript` rejects when false.                           |
| `allowsBackForwardNavigationGestures` | `false` | Horizontal swipe history navigation. iOS only.                                                             |
| `onLoadStart`                         | —       | Called when a navigation begins.                                                                           |
| `onLoadEnd`                           | —       | Called when a navigation finishes, successfully or not.                                                    |
| `onError`                             | —       | Called with `{ url, description, code, kind }` when a navigation fails.                                    |
| `onNavigationStateChange`             | —       | Called whenever the navigation state changes (deduplicated).                                               |

All `SharedViewProps` (layout, style, gestures) are supported through the
renderer except `children` — the WebView is a leaf view. Give it a `layout`
(`{ flex: 1 }` or a fixed height); it does not report an intrinsic size.

### URL scheme restrictions

Only `http`, `https`, `data`, and `about` URLs can be loaded or navigated
to. `uri`, `baseUrl`, and in-page navigations to other schemes are blocked
and reported as `kind: 'invalid-url'` errors. File and content-provider
access are disabled on Android (`allowFileAccess`, `allowContentAccess`,
`allowFileAccessFromFileURLs`, `allowUniversalAccessFromFileURLs` all off,
matching react-native-webview defaults), and mixed content is never allowed.

### Error kinds

`onError`'s `kind` field is the portable discriminator (`code` mixes
`NSURLError`, `WebViewClient`, and HTTP status namespaces):

| kind             | Meaning                                                                                                   |
| ---------------- | --------------------------------------------------------------------------------------------------------- |
| `network`        | DNS/TLS/connection failure, including SSL errors.                                                         |
| `http`           | Main frame answered with a 4xx/5xx status. Non-terminal — `onLoadEnd` still fires when the page finishes. |
| `invalid-url`    | Malformed URL or disallowed scheme.                                                                       |
| `render-process` | The web renderer process crashed or was killed.                                                           |

## Ref methods

The component ref is the native `WebView` hybrid object:

- `goBack()` / `goForward()` — navigate history
- `reload()` / `stopLoading()`
- `evaluateJavaScript(script)` — resolves with the result encoded as a JSON
  string, or `"null"` when the result is not representable (`undefined`,
  `NaN`, `BigInt`, cyclic objects). Rejects when the script throws, when
  JavaScript is
  disabled, or after the view is disposed. `JSON.parse` the result before use.
  Pages whose CSP forbids `unsafe-eval` cannot be evaluated on either platform.
- Read-only state: `url`, `title`, `loading`, `canGoBack`, `canGoForward`

## Notes

- `onLoadStart`/`onLoadEnd` always pair: superseded or stopped navigations
  end quietly without `onError` (matching `NSURLErrorCancelled`,
  `WebKitErrorDomain` 102, `ERR_ABORTED` conventions), and redirect hops do
  not re-fire `onLoadStart`.
- The view stops loading, releases its native callbacks, and destroys the
  platform WebView on unmount — after unmount, calling a method on a retained
  ref throws a Nitro "disposed" error, while eval promises already in flight
  reject with "WebView is disposed." "
- There is no `injectedJavaScript`/messaging bridge yet; use
  `evaluateJavaScript` to push data into the page.
- Platforms: iOS 16+ and Android API 26+. macOS is not supported (the
  NitroUI renderer stack is UIKit-only).

## Testing

`bun test` runs the prop-setter unit tests with a test double for the
native view. `bun run test:ios` / `bun run test:android` run the on-device
harness, which mounts the real platform WebView and exercises remote loads
against the example app's shared test server (`apps/example/test-server` —
see its header comment; routes are shared across package harnesses).
