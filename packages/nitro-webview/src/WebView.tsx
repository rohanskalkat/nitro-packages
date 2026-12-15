import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  type RefAttributes,
} from "react";
import {
  registerView,
  viewPropsSetters,
  type SharedViewProps,
} from "nitro-ui-renderer";
import { WebView as WebViewSpec } from "./specs/WebView.nitro";
import type {
  WebViewError,
  WebViewNavigationState,
} from "./specs/WebView.nitro";
import { webViewPropSetters } from "./WebViewPropSetters";

/** The imperative handle exposed by the {@linkcode WebView} ref. */
export type WebViewRef = WebViewSpec;

/**
 * The content source for {@linkcode WebView}. `uri` and `html` are mutually
 * exclusive; `baseUrl` applies to `html` loads.
 */
export type WebViewSourceProps =
  | { uri: string; html?: undefined; baseUrl?: string }
  | { html: string; uri?: undefined; baseUrl?: string }
  | { uri?: undefined; html?: undefined; baseUrl?: string };

/** Props for a {@linkcode WebView} component. */
export type WebViewProps = Omit<SharedViewProps, "children"> &
  WebViewSourceProps &
  RefAttributes<WebViewRef> & {
    /** Whether web content can run JavaScript. Defaults to true. */
    javaScriptEnabled?: boolean;
    /** Whether horizontal swipe gestures navigate history. iOS only. Defaults to false. */
    allowsBackForwardNavigationGestures?: boolean;
    /** Called when a navigation begins. */
    onLoadStart?: (state: WebViewNavigationState) => void;
    /** Called when a navigation finishes, successfully or not. */
    onLoadEnd?: (state: WebViewNavigationState) => void;
    /** Called when a navigation fails. */
    onError?: (error: WebViewError) => void;
    /** Called whenever the navigation state changes. */
    onNavigationStateChange?: (state: WebViewNavigationState) => void;
  };

declare module "nitro-ui-renderer" {
  interface ViewDefinitionMap {
    NitroWebView: { view: WebViewSpec; props: WebViewProps };
  }
}

const WebViewHost = registerView("NitroWebView", () => new WebViewSpec(), {
  ...viewPropsSetters,
  ...webViewPropSetters,
});

// Suspense and <Activity mode="hidden"> call setHidden on the host instance;
// a WeakSet tracks hidden views without polluting or retaining them.
const hiddenViews = new WeakSet<object>();
// Marks views whose setHidden was already wrapped, so the effect never
// patches twice or mistakes a partially failed patch for hidden state.
const PATCHED_FLAG = "__nitroWebViewSetHiddenPatched" as const;

/**
 * A native web view backed by WKWebView on iOS and
 * android.webkit.WebView on Android. The ref exposes imperative navigation
 * methods such as `goBack`, `reload`, and `evaluateJavaScript`.
 *
 * Callback props are wrapped in stable references so re-renders never
 * re-register native callbacks, and unmounting clears them and disposes the
 * native view to break callback retain cycles.
 */
export function WebView({
  onLoadStart,
  onLoadEnd,
  onError,
  onNavigationStateChange,
  ref,
  ...props
}: WebViewProps) {
  const viewRef = useRef<WebViewSpec>(null);
  const mountGeneration = useRef(0);
  // Cleanups disarm the wrappers so events from a detached subtree cannot
  // fire into torn-down JS state; mount re-arms them (StrictMode, unhide).
  const callbacksEnabled = useRef(true);

  const handlers = useRef({
    onLoadStart,
    onLoadEnd,
    onError,
    onNavigationStateChange,
  });
  handlers.current = {
    onLoadStart,
    onLoadEnd,
    onError,
    onNavigationStateChange,
  };

  // Stable wrappers keep the native callback registrations constant across renders.
  const handleLoadStart = useCallback((state: WebViewNavigationState) => {
    if (callbacksEnabled.current) handlers.current.onLoadStart?.(state);
  }, []);
  const handleLoadEnd = useCallback((state: WebViewNavigationState) => {
    if (callbacksEnabled.current) handlers.current.onLoadEnd?.(state);
  }, []);
  const handleError = useCallback((error: WebViewError) => {
    if (callbacksEnabled.current) handlers.current.onError?.(error);
  }, []);
  const handleNavigationStateChange = useCallback(
    (state: WebViewNavigationState) => {
      if (callbacksEnabled.current)
        handlers.current.onNavigationStateChange?.(state);
    },
    [],
  );

  useImperativeHandle(ref, () => {
    const view = viewRef.current;
    if (view == null) throw new Error("WebView native view is not mounted.");
    return view;
  }, []);

  useEffect(() => {
    const generation = ++mountGeneration.current;
    const view = viewRef.current;
    callbacksEnabled.current = true;
    // Suspense and <Activity mode="hidden"> detach refs and run passive
    // cleanups without deleting the host instance; the renderer later calls
    // setHidden(false) on the same view. Observe setHidden so dispose() only
    // runs for real deletions, never for hidden trees. The wrapped setter is
    // installed before the patched marker so a partial failure cannot poison
    // remounts with stale hidden state.
    let mayReappear = false;
    if (view != null && typeof view.setHidden === "function") {
      try {
        if (!(PATCHED_FLAG in view)) {
          const setHidden = view.setHidden.bind(view);
          Object.defineProperty(view, "setHidden", {
            configurable: true,
            writable: true,
            value: (next: boolean) => {
              if (next) hiddenViews.add(view);
              else hiddenViews.delete(view);
              setHidden(next);
            },
          });
          Object.defineProperty(view, PATCHED_FLAG, {
            configurable: true,
            writable: true,
            value: true,
          });
        }
      } catch {
        // Non-extensible host objects cannot be observed; never dispose a view
        // that may only be hidden.
        mayReappear = true;
      }
      // Re-attach on (re)mount: the hidden-unmount path clears these, and
      // StrictMode remounts reuse the same native view without re-applying
      // unchanged props.
      view.setOnLoadStart(handleLoadStart);
      view.setOnLoadEnd(handleLoadEnd);
      view.setOnError(handleError);
      view.setOnNavigationStateChange(handleNavigationStateChange);
    }
    return () => {
      callbacksEnabled.current = false;
      // Refs detach before passive cleanups run on a real unmount, so
      // viewRef.current is already gone here. StrictMode's simulated unmount
      // re-runs this effect synchronously, which bumps the generation — only
      // dispose when no remount followed and the view is truly detached.
      void Promise.resolve().then(() => {
        if (view == null || mountGeneration.current !== generation) return;
        if (viewRef.current === view) return;
        if (mayReappear || hiddenViews.has(view)) {
          // Hidden under Suspense/Activity and deleted without unhiding (or a
          // view whose setHidden could not be observed): the renderer keeps
          // the native view alive so dispose() must not run, but the native
          // callbacks still strongly retain the JS wrappers. Clear them to
          // break the native -> Callback -> closure retain cycle; the effect
          // body re-attaches them if the view ever remounts.
          try {
            view.setOnLoadStart(undefined);
            view.setOnLoadEnd(undefined);
            view.setOnError(undefined);
            view.setOnNavigationStateChange(undefined);
          } catch {
            // Non-critical: GC pressure only.
          }
          return;
        }
        // dispose() detaches delegates, clears callbacks (breaking the
        // native -> Callback -> JS closure retain cycle), stops loading, and
        // drains pending evals in the correct order on both platforms.
        try {
          view.dispose();
        } catch {
          // The view may already have been disposed through its imperative ref.
        }
      });
    };
  }, []);

  return (
    <WebViewHost
      ref={viewRef}
      onLoadStart={handleLoadStart}
      onLoadEnd={handleLoadEnd}
      onError={handleError}
      onNavigationStateChange={handleNavigationStateChange}
      {...props}
    />
  );
}
