import { beforeEach, describe, expect, test } from "bun:test";
import { WebView } from "../src/specs/WebView.nitro";
import { webViewPropSetters } from "../src/WebViewPropSetters";
import {
  resetWebViewHarness,
  webViewInstances,
  type TestNavigationState,
  type TestWebView,
} from "./nitro-test-runtime";

describe("@rohanskalkat/nitro-webview", () => {
  beforeEach(() => {
    resetWebViewHarness();
  });

  function mount(): { view: WebView; native: TestWebView } {
    const view = new WebView();
    const native = webViewInstances[0];
    if (native === undefined) throw new Error("view was not constructed");
    return { view, native };
  }

  test("constructs views through the webview.WebView hybrid class", () => {
    const { native } = mount();
    expect(native.javaScriptEnabled).toBe(true);
  });

  test("maps content props to the native view", () => {
    const { view, native } = mount();
    webViewPropSetters.uri?.(view, "https://example.com");
    webViewPropSetters.html?.(view, "<p>hi</p>");
    webViewPropSetters.baseUrl?.(view, "https://example.com/base");
    expect(native.uri).toBe("https://example.com");
    expect(native.html).toBe("<p>hi</p>");
    expect(native.baseUrl).toBe("https://example.com/base");
  });

  test("clears content props when they are removed", () => {
    const { view, native } = mount();
    webViewPropSetters.uri?.(view, "https://example.com");
    webViewPropSetters.html?.(view, "<p>hi</p>");
    webViewPropSetters.baseUrl?.(view, "https://example.com/base");
    webViewPropSetters.uri?.(view, undefined);
    webViewPropSetters.html?.(view, undefined);
    webViewPropSetters.baseUrl?.(view, undefined);
    expect(native.uri).toBeUndefined();
    expect(native.html).toBeUndefined();
    expect(native.baseUrl).toBeUndefined();
  });

  test("applies prop defaults when props are unset", () => {
    const { view, native } = mount();
    webViewPropSetters.javaScriptEnabled?.(view, false);
    webViewPropSetters.allowsBackForwardNavigationGestures?.(view, true);
    webViewPropSetters.javaScriptEnabled?.(view, undefined);
    webViewPropSetters.allowsBackForwardNavigationGestures?.(view, undefined);
    expect(native.javaScriptEnabled).toBe(true);
    expect(native.allowsBackForwardNavigationGestures).toBe(false);
  });

  test("forwards event props to the native callback setters", () => {
    const { view, native } = mount();
    const states: string[] = [];
    webViewPropSetters.onLoadStart?.(view, (state: TestNavigationState) => {
      states.push(`start:${state.url}`);
    });
    webViewPropSetters.onLoadEnd?.(view, (state: TestNavigationState) => {
      states.push(`end:${state.url}`);
    });
    webViewPropSetters.onNavigationStateChange?.(
      view,
      (state: TestNavigationState) => {
        states.push(`change:${state.url}`);
      },
    );
    native.emitNavigation({ url: "https://example.com", loading: true });
    native.emitNavigation({ url: "https://example.com", loading: false });
    expect(states).toEqual([
      "change:https://example.com",
      "start:https://example.com",
      "change:https://example.com",
      "end:https://example.com",
    ]);
  });

  test("delivers errors through the onError prop", () => {
    const { view, native } = mount();
    const errors: string[] = [];
    webViewPropSetters.onError?.(view, (error) => {
      errors.push(`${error.kind}:${error.url}`);
    });
    native.onError?.({
      url: "https://bad.example",
      description: "host not found",
      code: -1003,
      kind: "network",
    });
    expect(errors).toEqual(["network:https://bad.example"]);
  });

  test("clears event callbacks when props are removed", () => {
    const { view, native } = mount();
    const onError = () => {};
    const onLoadStart = () => {};
    const onLoadEnd = () => {};
    const onNavigationStateChange = () => {};
    webViewPropSetters.onError?.(view, onError);
    webViewPropSetters.onLoadStart?.(view, onLoadStart);
    webViewPropSetters.onLoadEnd?.(view, onLoadEnd);
    webViewPropSetters.onNavigationStateChange?.(view, onNavigationStateChange);
    webViewPropSetters.onError?.(view, undefined);
    webViewPropSetters.onLoadStart?.(view, undefined);
    webViewPropSetters.onLoadEnd?.(view, undefined);
    webViewPropSetters.onNavigationStateChange?.(view, undefined);
    expect(native.onError).toBeUndefined();
    expect(native.onLoadStart).toBeUndefined();
    expect(native.onLoadEnd).toBeUndefined();
    expect(native.onNavigationStateChange).toBeUndefined();
  });

  test("exposes the imperative navigation surface on the ref", async () => {
    const { view, native } = mount();
    view.goBack();
    view.goForward();
    view.reload();
    view.stopLoading();
    expect(native.goBackCalls).toBe(1);
    expect(native.goForwardCalls).toBe(1);
    expect(native.reloadCalls).toBe(1);
    expect(native.stopLoadingCalls).toBe(1);
  });

  test("evaluateJavaScript forwards the script and resolves its result", async () => {
    const { view, native } = mount();
    const scripts: string[] = [];
    native.evaluateJavaScriptHandler = (script) => {
      scripts.push(script);
      return Promise.resolve('{"a":1}');
    };
    await expect(view.evaluateJavaScript("({a: 1})")).resolves.toBe('{"a":1}');
    expect(scripts).toEqual(["({a: 1})"]);
  });

  test("evaluateJavaScript rejects when the native eval fails", async () => {
    const { view, native } = mount();
    native.evaluateJavaScriptHandler = () => Promise.reject(new Error("boom"));
    await expect(view.evaluateJavaScript("throw new Error()")).rejects.toThrow(
      "boom",
    );
  });

  test("exposes read-only navigation state on the ref", () => {
    const { view, native } = mount();
    native.url = "https://example.com";
    native.title = "Example";
    native.loading = true;
    native.canGoBack = true;
    native.canGoForward = false;
    expect(view.url).toBe("https://example.com");
    expect(view.title).toBe("Example");
    expect(view.loading).toBe(true);
    expect(view.canGoBack).toBe(true);
    expect(view.canGoForward).toBe(false);
  });
});
