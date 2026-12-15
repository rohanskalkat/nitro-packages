import { createRef } from "react";
import { describe, expect, it, render, waitFor } from "nitro-ui-harness";
import {
  WebView,
  type WebViewNavigationState,
  type WebViewRef,
} from "@rohanskalkat/nitro-webview";

// adb reverse tcp:9876 makes 127.0.0.1 work on emulator and physical devices.
const server = "http://127.0.0.1:9876";
const T = 20000; // nitro-ui test default timeout is 5s; WebView loads need more

describe("web view native integration", () => {
  it(
    "mounts a WebView and loads inline HTML",
    async () => {
      const ref = createRef<WebViewRef>();
      const states: WebViewNavigationState[] = [];
      await render(
        <WebView
          ref={ref}
          layout={{ flex: 1 }}
          html="<html><head><title>nitro harness</title></head><body>hi</body></html>"
          onLoadEnd={(state) => states.push(state)}
        />,
      );
      expect(ref.current).not.toBeNull();

      await waitFor(() => expect(states.length).toBeGreaterThan(0), {
        timeout: 10000,
      });
      await waitFor(() => expect(ref.current?.loading).toBe(false), {
        timeout: 10000,
      });
      await waitFor(() => expect(ref.current?.title).toBe("nitro harness"), {
        timeout: 10000,
      });
    },
    T,
  );

  it(
    "loads a remote URL and reports navigation state",
    async () => {
      const ref = createRef<WebViewRef>();
      const started: WebViewNavigationState[] = [];
      const ended: WebViewNavigationState[] = [];
      const changes: WebViewNavigationState[] = [];
      await render(
        <WebView
          ref={ref}
          layout={{ flex: 1 }}
          uri={`${server}/browser`}
          onLoadStart={(state) => started.push(state)}
          onLoadEnd={(state) => ended.push(state)}
          onNavigationStateChange={(state) => changes.push(state)}
        />,
      );

      await waitFor(() => expect(started.length).toBeGreaterThan(0), {
        timeout: 10000,
      });
      await waitFor(() => expect(ended.length).toBeGreaterThan(0), {
        timeout: 10000,
      });
      await waitFor(
        () => expect(ended.some((s) => s.url.includes("/browser"))).toBe(true),
        { timeout: 10000 },
      );
      await waitFor(
        () => expect(ref.current?.title).toBe("browser harness target"),
        { timeout: 10000 },
      );
      expect(changes.length).toBeGreaterThan(0);
      expect(ref.current?.canGoBack).toBe(false);
    },
    T,
  );

  it(
    "evaluates JavaScript and resolves the JSON-encoded result",
    async () => {
      const ref = createRef<WebViewRef>();
      const done: WebViewNavigationState[] = [];
      await render(
        <WebView
          ref={ref}
          layout={{ flex: 1 }}
          html="<body>42</body>"
          onLoadEnd={(state) => done.push(state)}
        />,
      );
      await waitFor(() => expect(done.length).toBeGreaterThan(0), {
        timeout: 10000,
      });
      expect(ref.current).not.toBeNull();

      await expect(ref.current?.evaluateJavaScript("1 + 1")).resolves.toBe("2");
      await expect(
        ref.current?.evaluateJavaScript("document.body.textContent"),
      ).resolves.toBe('"42"');
      await expect(ref.current?.evaluateJavaScript("({ a: 1 })")).resolves.toBe(
        '{"a":1}',
      );
    },
    T,
  );

  it(
    "rejects evaluateJavaScript when the script throws",
    async () => {
      const ref = createRef<WebViewRef>();
      const done: WebViewNavigationState[] = [];
      await render(
        <WebView
          ref={ref}
          layout={{ flex: 1 }}
          html="<body>x</body>"
          onLoadEnd={(state) => done.push(state)}
        />,
      );
      await waitFor(() => expect(done.length).toBeGreaterThan(0), {
        timeout: 10000,
      });
      expect(ref.current).not.toBeNull();

      await expect(
        ref.current?.evaluateJavaScript('throw new Error("boom")'),
      ).rejects.toThrow(/boom/i);
    },
    T,
  );

  it(
    "rejects evaluateJavaScript when JavaScript is disabled",
    async () => {
      const ref = createRef<WebViewRef>();
      const done: WebViewNavigationState[] = [];
      await render(
        <WebView
          ref={ref}
          layout={{ flex: 1 }}
          html="<body>x</body>"
          javaScriptEnabled={false}
          onLoadEnd={(state) => done.push(state)}
        />,
      );
      await waitFor(() => expect(done.length).toBeGreaterThan(0), {
        timeout: 10000,
      });
      expect(ref.current).not.toBeNull();

      await expect(ref.current?.evaluateJavaScript("1 + 1")).rejects.toThrow(
        /disabled/i,
      );
    },
    T,
  );

  it(
    "reports onError for unreachable hosts",
    async () => {
      const errors: string[] = [];
      await render(
        <WebView
          layout={{ flex: 1 }}
          uri="http://127.0.0.1:1/unreachable"
          onError={(error) => errors.push(`${error.kind}:${error.code}`)}
        />,
      );
      await waitFor(() => expect(errors.length).toBeGreaterThan(0), {
        timeout: 15000,
      });
      expect(errors[0]).toContain("network");
    },
    T,
  );

  it(
    "reports invalid-url errors for disallowed schemes",
    async () => {
      const errors: string[] = [];
      await render(
        <WebView
          layout={{ flex: 1 }}
          uri="file:///etc/passwd"
          onError={(error) => errors.push(error.kind)}
        />,
      );
      await waitFor(() => expect(errors.length).toBeGreaterThan(0), {
        timeout: 5000,
      });
      expect(errors[0]).toBe("invalid-url");
    },
    T,
  );

  it(
    "navigates history with goBack after a second load",
    async () => {
      const ref = createRef<WebViewRef>();
      const ended: WebViewNavigationState[] = [];
      const result = await render(
        <WebView
          ref={ref}
          layout={{ flex: 1 }}
          uri={`${server}/browser`}
          onLoadEnd={(state) => ended.push(state)}
        />,
      );
      await waitFor(() => expect(ended.length).toBeGreaterThan(0), {
        timeout: 10000,
      });

      await result.rerender(
        <WebView
          ref={ref}
          layout={{ flex: 1 }}
          uri={`${server}/ping`}
          onLoadEnd={(state) => ended.push(state)}
        />,
      );
      await waitFor(
        () => expect(ended.some((s) => s.url.includes("/ping"))).toBe(true),
        { timeout: 10000 },
      );
      await waitFor(() => expect(ref.current?.canGoBack).toBe(true), {
        timeout: 10000,
      });
      expect(ref.current).not.toBeNull();

      ref.current?.goBack();
      await waitFor(() => expect(ref.current?.url).toContain("/browser"), {
        timeout: 10000,
      });
    },
    T,
  );

  it(
    "clears callbacks and disposes on unmount without errors",
    async () => {
      const ref = createRef<WebViewRef>();
      const result = await render(
        <WebView
          ref={ref}
          layout={{ flex: 1 }}
          html="<body>x</body>"
          onError={() => {}}
          onNavigationStateChange={() => {}}
        />,
      );
      await waitFor(() => expect(ref.current).not.toBeNull(), {
        timeout: 5000,
      });
      // An eval issued at unmount must always settle rather than hang on a
      // destroyed native view. Note the wrapper evaluates 'new Promise(()=>{})'
      // synchronously (neither platform awaits JS promise results), so this
      // mostly exercises the dispose path's eval bookkeeping.
      const inFlight = ref.current?.evaluateJavaScript("new Promise(() => {})");
      await result.unmount();
      const outcome =
        inFlight == null
          ? "resolved"
          : await inFlight.then(
              () => "resolved",
              (error: Error) => error.message,
            );
      // A mid-teardown eval can also settle with the nil-result rejection.
      expect(
        outcome === "resolved" || /disposed|produced no result/i.test(outcome),
      ).toBe(true);
      // unmount cleanup must not throw; a second mount creates a fresh view
      const ref2 = createRef<WebViewRef>();
      await render(
        <WebView ref={ref2} layout={{ flex: 1 }} html="<body>y</body>" />,
      );
      await waitFor(() => expect(ref2.current).not.toBeNull(), {
        timeout: 5000,
      });
    },
    T,
  );
});
