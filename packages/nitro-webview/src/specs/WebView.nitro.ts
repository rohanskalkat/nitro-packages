import { Android, iOS } from "nitro-core";
import type { View } from "nitro-ui-renderer/hybrids";

export * from "#nitro/WebView";

/** A snapshot of the view's navigation state. */
export type WebViewNavigationState = {
  /** The URL the view is displaying or loading. Empty while nothing has loaded. */
  url: string;
  /** The loaded document's title. Empty when unavailable. */
  title: string;
  /** Whether a navigation is in progress. */
  loading: boolean;
  /** Whether {@linkcode WebView.goBack} can navigate to an earlier entry. */
  canGoBack: boolean;
  /** Whether {@linkcode WebView.goForward} can navigate to a later entry. */
  canGoForward: boolean;
};

/**
 * The category of a {@linkcode WebViewError}.
 * - `network`: a transport-level failure such as DNS, TLS, or a dropped connection.
 * - `http`: the server answered the main frame with a 4xx or 5xx status.
 * - `invalid-url`: the URL is malformed or its scheme is not allowed.
 *   Only `http`, `https`, `data`, and `about` URLs may be navigated to.
 * - `render-process`: the renderer process hosting the page crashed or was killed.
 */
export type WebViewErrorKind =
  "network" | "http" | "invalid-url" | "render-process";

/** A navigation or resource load failure. */
export type WebViewError = {
  /** The URL that failed to load. */
  url: string;
  /** A human-readable description of the failure. */
  description: string;
  /**
   * The platform error code, or 0 when unavailable. Codes come from different
   * namespaces (`NSURLError`/`WebKitErrorDomain` on iOS, `WebViewClient.ERROR_*` or
   * HTTP status codes on Android); use {@linkcode WebViewError.kind} for portable handling.
   */
  code: number;
  /** Which kind of failure this is. */
  kind: WebViewErrorKind;
};

/**
 * A native WebView backed by WKWebView on iOS and android.webkit.WebView on Android.
 * Mount it through the `WebView` React component exported from `@rohanskalkat/nitro-webview`.
 * The ref exposes the imperative navigation methods and read-only navigation state.
 */
@Android({
  language: "kotlin",
  implementation: { className: "HybridWebView" },
})
@iOS({
  language: "swift",
  implementation: { className: "HybridWebView" },
})
export declare class WebView extends View {
  public constructor();

  /**
   * Loads this URL. Loads are applied in `afterUpdate`, so `uri`, `html`,
   * `baseUrl`, and `javaScriptEnabled` from the same commit all take effect
   * together. Setting the same value twice does not reload, and clearing `uri`
   * while `html` is set falls back to the `html` load. Only `http`, `https`,
   * `data`, and `about` URLs are allowed; other schemes fail with an
   * `invalid-url` error. Mutually exclusive with `html`.
   */
  uri?: string;
  /**
   * Loads this HTML document with `baseUrl` as its base, applied in
   * `afterUpdate` alongside the other source props. Setting the same value
   * twice does not reload. Mutually exclusive with `uri`.
   */
  html?: string;
  /**
   * The base URL used to resolve relative links in `html`. Applies to the next
   * `html` load; changing it afterwards does not reload the document. The same
   * scheme restrictions as `uri` apply.
   */
  baseUrl?: string;
  /** Whether web content can run JavaScript. Defaults to true. */
  javaScriptEnabled: boolean;
  /**
   * Whether horizontal swipe gestures trigger back/forward navigation.
   * iOS only; ignored on Android. Defaults to false.
   */
  allowsBackForwardNavigationGestures: boolean;

  /** The URL the view is displaying or loading. Empty while nothing has loaded. */
  readonly url: string;
  /** The loaded document's title. Empty when unavailable. */
  readonly title: string;
  /** Whether a navigation is in progress. */
  readonly loading: boolean;
  /** Whether the view can navigate to an earlier entry. */
  readonly canGoBack: boolean;
  /** Whether the view can navigate to a later entry. */
  readonly canGoForward: boolean;

  /** Navigates to the previous history entry. Does nothing when {@linkcode canGoBack} is false. */
  goBack(): void;
  /** Navigates to the next history entry. Does nothing when {@linkcode canGoForward} is false. */
  goForward(): void;
  /** Reloads the current page. */
  reload(): void;
  /** Stops the in-progress navigation, if any. */
  stopLoading(): void;
  /**
   * Evaluates JavaScript in the page's main frame and resolves with the result
   * encoded as a JSON string, or "null" when the result is not representable.
   * Rejects when the script throws or JavaScript is disabled.
   */
  evaluateJavaScript(script: string): Promise<string>;

  /**
   * Replaces the callback fired when a navigation begins. Undefined removes it.
   * Fires on the main thread.
   */
  setOnLoadStart(
    callback: ((state: WebViewNavigationState) => void) | undefined,
  ): void;
  /**
   * Replaces the callback fired when a navigation finishes, successfully or not.
   * Undefined removes it. Fires on the main thread.
   */
  setOnLoadEnd(
    callback: ((state: WebViewNavigationState) => void) | undefined,
  ): void;
  /**
   * Replaces the callback fired when a navigation fails. Undefined removes it.
   * Fires on the main thread.
   */
  setOnError(callback: ((error: WebViewError) => void) | undefined): void;
  /**
   * Replaces the callback fired whenever the navigation state changes, including
   * committed navigations and progress of the current load. Undefined removes it.
   * Fires on the main thread.
   */
  setOnNavigationStateChange(
    callback: ((state: WebViewNavigationState) => void) | undefined,
  ): void;
}
