# nitro-web-view

Native WebView component for NitroUI apps. Renders `WKWebView` on iOS
and `android.webkit.WebView` on Android through the NitroUI renderer.

## Installation

```sh
bun add nitro-web-view
```

The package autolinks with `nitro-ui prepare`. Android requires the
`INTERNET` permission for remote content; the example app already declares it.

## Usage

```tsx
import { WebView, type WebViewRef } from 'nitro-web-view'

<WebView
  uri="https://example.com"
  javaScriptEnabled
  onLoadEnd={(state) => console.log('loaded', state.url)}
  onError={(error) => console.warn(error.description)}
/>
```

```tsx
const ref = useRef<WebViewRef>(null)

<WebView ref={ref} html="<h1>Hello</h1>" />

ref.current?.goBack()
ref.current?.reload()
const result = await ref.current?.evaluateJavaScript('document.title')
```

## Props

| Prop | Default | Description |
| --- | --- | --- |
| `uri` | — | Loads this URL. Clears `html`. Re-setting the same value does not reload. |
| `html` | — | Loads this HTML document. Clears `uri`. Re-setting the same value does not reload. |
| `baseUrl` | — | Base URL used to resolve relative links in `html`. Set before `html`; changes do not reload. |
| `javaScriptEnabled` | `true` | Whether web content can run JavaScript. |
| `allowsBackForwardNavigationGestures` | `false` | Horizontal swipe history navigation. Apple platforms only. |
| `onLoadStart` | — | Called when a navigation begins. |
| `onLoadEnd` | — | Called when a navigation finishes, successfully or not. |
| `onError` | — | Called with `{ url, description, code }` when a navigation fails. |
| `onNavigationStateChange` | — | Called whenever the navigation state changes. |

All `SharedViewProps` (layout, style, gestures) are supported through the
renderer. The view fills its frame; it does not report an intrinsic size.

## Ref methods

The component ref is the native `WebView` hybrid object:

- `goBack()` / `goForward()` — navigate history
- `reload()` / `stopLoading()`
- `evaluateJavaScript(script)` — resolves with the result encoded as a JSON
  string, or `"null"` when the result is not representable. Rejects when the
  script throws.
- Read-only state: `url`, `title`, `loading`, `canGoBack`, `canGoForward`

## Notes

- Cancelled navigations are not reported through `onError` on either
  platform, matching platform conventions (`NSURLErrorCancelled`,
  `WebKitErrorDomain` 102, `ERR_ABORTED`).
- `onError` reports main-frame transport failures and HTTP error responses
  (status 400+) on both platforms. `onLoadEnd` fires after a terminal
  failure; an HTTP error still ends with `onLoadEnd` once the page finishes.
- There is no `injectedJavaScript`/messaging bridge yet; use
  `evaluateJavaScript` to push data into the page.
