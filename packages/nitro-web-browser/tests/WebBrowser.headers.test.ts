import { describe, expect, it } from "bun:test";
import { webBrowserEventHarness } from "./nitro-test-runtime";
import type { WebBrowserNativeBoundary } from "../src/WebBrowser";
import { WebBrowserResultType } from "../src/WebBrowser.types";

function createNative(
  overrides: Partial<WebBrowserNativeBoundary> = {},
): WebBrowserNativeBoundary {
  return {
    warmUpAsync: async () => ({ servicePackage: undefined }),
    coolDownAsync: async () => ({ servicePackage: undefined }),
    mayInitWithUrlAsync: async () => ({ servicePackage: undefined }),
    getCustomTabsSupportingBrowsersAsync: async () => ({
      defaultBrowserPackage: undefined,
      preferredBrowserPackage: undefined,
      browserPackages: [],
      servicePackages: [],
    }),
    openBrowserAsync: async () => ({ type: "opened" }),
    dismissBrowser: async () => ({ type: "dismiss" }),
    openAuthSessionAsync: async () => ({
      type: "cancel",
      url: undefined,
      error: undefined,
    }),
    dismissAuthSession: () => {},
    cancelPendingBrowserOpen: async () => {},
    isRedirectUrlRegistered: () => true,
    ...overrides,
  };
}

async function loadFacade(native: WebBrowserNativeBoundary) {
  const facade = await import("../src/WebBrowser");
  facade.setWebBrowserNativeForTests(native);
  webBrowserEventHarness.redirectListeners.clear();
  webBrowserEventHarness.appStateListeners.clear();
  webBrowserEventHarness.currentAppState = "active";
  return facade;
}

function emitAppState(
  state: "active" | "background" | "inactive" | "unknown" | "extension",
) {
  for (const entry of [...webBrowserEventHarness.appStateListeners])
    entry.listener(state);
}

function emitRedirect(url: string) {
  for (const entry of [...webBrowserEventHarness.redirectListeners])
    entry.listener({ url });
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, resolve, reject };
}

const startUrl = "https://auth.example/start";
const returnUrl = "nitroexample://callback";
const options = { additionalHeaderFields: { "X-Test": "example" } };

describe("WebBrowser Android authentication headers", () => {
  it("cancels pending validation before allowing another authentication session", async () => {
    const pendingOpen = deferred<{ type: "opened" }>();
    pendingOpen.promise.catch(() => {});
    const cancellation = deferred<void>();
    let cancelCalls = 0;
    let openCalls = 0;
    const facade = await loadFacade(
      createNative({
        openBrowserAsync: async () => {
          openCalls += 1;
          if (openCalls === 1) return pendingOpen.promise;
          return { type: "opened" };
        },
        cancelPendingBrowserOpen: () => {
          cancelCalls += 1;
          pendingOpen.reject(new Error("Browser opening canceled"));
          return cancellation.promise;
        },
      }),
    );

    const first = facade.openAuthSessionAsync(startUrl, returnUrl, options);
    await Bun.sleep(0);
    emitRedirect(returnUrl);
    await Bun.sleep(0);

    await expect(
      facade.openAuthSessionAsync(startUrl, returnUrl, options),
    ).rejects.toThrow();
    expect(cancelCalls).toBe(1);
    expect(webBrowserEventHarness.redirectListeners.size).toBe(1);

    cancellation.resolve();
    await expect(first).resolves.toEqual({ type: "success", url: returnUrl });
    expect(webBrowserEventHarness.redirectListeners.size).toBe(0);
    expect(webBrowserEventHarness.appStateListeners.size).toBe(0);

    const retry = facade.openAuthSessionAsync(startUrl, returnUrl, options);
    await Bun.sleep(0);
    emitRedirect(returnUrl);
    await expect(retry).resolves.toEqual({ type: "success", url: returnUrl });
  });

  it("cleans up a rejected cancellation and allows another authentication session", async () => {
    let cancelCalls = 0;
    const facade = await loadFacade(
      createNative({
        cancelPendingBrowserOpen: async () => {
          cancelCalls += 1;
          throw new Error("Cancellation failed");
        },
      }),
    );

    const first = facade.openAuthSessionAsync(startUrl, returnUrl, options);
    await Bun.sleep(0);
    emitRedirect(returnUrl);
    await expect(first).resolves.toEqual({ type: "success", url: returnUrl });
    expect(cancelCalls).toBe(1);
    expect(webBrowserEventHarness.redirectListeners.size).toBe(0);
    expect(webBrowserEventHarness.appStateListeners.size).toBe(0);

    const retry = facade.openAuthSessionAsync(startUrl, returnUrl, options);
    await Bun.sleep(0);
    emitRedirect(returnUrl);
    await expect(retry).resolves.toEqual({ type: "success", url: returnUrl });
  });

  it("ignores foregrounding before verification finishes and dismisses after opening", async () => {
    const pendingOpen = deferred<{ type: "opened" }>();
    let openCalls = 0;
    const facade = await loadFacade(
      createNative({
        openBrowserAsync: async () => {
          openCalls += 1;
          if (openCalls === 1) return pendingOpen.promise;
          return { type: "opened" };
        },
      }),
    );

    const auth = facade.openAuthSessionAsync(startUrl, returnUrl, options);
    await Bun.sleep(0);
    emitAppState("background");
    emitAppState("active");
    await Bun.sleep(0);
    expect(webBrowserEventHarness.appStateListeners.size).toBe(1);

    pendingOpen.resolve({ type: "opened" });
    await Bun.sleep(0);
    emitRedirect(returnUrl);
    await expect(auth).resolves.toEqual({ type: "success", url: returnUrl });

    const retry = facade.openAuthSessionAsync(startUrl, returnUrl, options);
    await Bun.sleep(0);
    emitAppState("active");
    await expect(retry).resolves.toEqual({
      type: WebBrowserResultType.DISMISS,
    });
    expect(webBrowserEventHarness.redirectListeners.size).toBe(0);
    expect(webBrowserEventHarness.appStateListeners.size).toBe(0);
  });
});
