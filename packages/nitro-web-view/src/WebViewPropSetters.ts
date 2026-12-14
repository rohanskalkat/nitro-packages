import type { SharedViewProps } from "nitro-ui-renderer";
import type { WebView } from "./specs/WebView.nitro";
import type { WebViewProps } from "./WebView";

/** Props owned by WebView itself (not shared view props or React's `ref`/`key`). */
type WebViewOwnProps = Omit<
  WebViewProps,
  keyof SharedViewProps | "ref" | "key"
>;

/**
 * React prop setters applied by the WebView host component. Kept separate from
 * `nitro-ui-renderer` imports so they can run in tests that have no native runtime.
 * Every declared WebView prop must have a setter (`-?`), so a new prop cannot be
 * added without one.
 */
export const webViewPropSetters: {
  [Prop in keyof WebViewOwnProps]-?: (
    view: WebView,
    value: WebViewOwnProps[Prop],
  ) => void;
} = {
  uri: (view, uri) => {
    view.uri = uri;
  },
  html: (view, html) => {
    view.html = html;
  },
  baseUrl: (view, baseUrl) => {
    view.baseUrl = baseUrl;
  },
  javaScriptEnabled: (view, enabled) => {
    view.javaScriptEnabled = enabled ?? true;
  },
  allowsBackForwardNavigationGestures: (view, enabled) => {
    view.allowsBackForwardNavigationGestures = enabled ?? false;
  },
  onLoadStart: (view, callback) => {
    view.setOnLoadStart(callback);
  },
  onLoadEnd: (view, callback) => {
    view.setOnLoadEnd(callback);
  },
  onError: (view, callback) => {
    view.setOnError(callback);
  },
  onNavigationStateChange: (view, callback) => {
    view.setOnNavigationStateChange(callback);
  },
};
