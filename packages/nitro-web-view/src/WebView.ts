import { registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import { WebView as WebViewSpec } from './specs/WebView.nitro'
import type { WebViewError, WebViewNavigationState } from './specs/WebView.nitro'
import { webViewPropSetters } from './WebViewPropSetters'

/** Props for a {@linkcode WebView} component. */
export interface WebViewProps extends Omit<SharedViewProps, 'children'> {
  /** Loads this URL. Changing it starts a new navigation and clears `html`. */
  uri?: string
  /** Loads this HTML document with `baseUrl` as its base. Changing it starts a new navigation and clears `uri`. */
  html?: string
  /** The base URL used to resolve relative links in `html`. Defaults to about:blank. */
  baseUrl?: string
  /** Whether web content can run JavaScript. Defaults to true. */
  javaScriptEnabled?: boolean
  /** Whether horizontal swipe gestures navigate history. Apple platforms only. Defaults to false. */
  allowsBackForwardNavigationGestures?: boolean
  /** Called when a navigation begins. */
  onLoadStart?: (state: WebViewNavigationState) => void
  /** Called when a navigation finishes, successfully or not. */
  onLoadEnd?: (state: WebViewNavigationState) => void
  /** Called when a navigation fails. */
  onError?: (error: WebViewError) => void
  /** Called whenever the navigation state changes. */
  onNavigationStateChange?: (state: WebViewNavigationState) => void
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    NitroWebView: { view: WebViewSpec; props: WebViewProps }
  }
}

/**
 * A native web view backed by WKWebView on iOS and
 * android.webkit.WebView on Android. The ref exposes imperative navigation
 * methods such as `goBack`, `reload`, and `evaluateJavaScript`.
 */
export const WebView = registerView('NitroWebView', () => new WebViewSpec(), {
  ...viewPropsSetters,
  ...webViewPropSetters,
})
