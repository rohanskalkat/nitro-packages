import type { WebView } from './specs/WebView.nitro'
import type { WebViewProps } from './WebView'

/**
 * React prop setters applied by the WebView host component. Kept separate from
 * `nitro-ui-renderer` imports so they can run in tests that have no native runtime.
 */
export const webViewPropSetters: {
  [Prop in keyof WebViewProps]?: (view: WebView, value: WebViewProps[Prop]) => void
} = {
  uri: (view, uri) => {
    view.uri = uri
  },
  html: (view, html) => {
    view.html = html
  },
  baseUrl: (view, baseUrl) => {
    view.baseUrl = baseUrl
  },
  javaScriptEnabled: (view, enabled) => {
    view.javaScriptEnabled = enabled ?? true
  },
  allowsBackForwardNavigationGestures: (view, enabled) => {
    view.allowsBackForwardNavigationGestures = enabled ?? false
  },
  onLoadStart: (view, callback) => {
    view.setOnLoadStart(callback)
  },
  onLoadEnd: (view, callback) => {
    view.setOnLoadEnd(callback)
  },
  onError: (view, callback) => {
    view.setOnError(callback)
  },
  onNavigationStateChange: (view, callback) => {
    view.setOnNavigationStateChange(callback)
  },
}
