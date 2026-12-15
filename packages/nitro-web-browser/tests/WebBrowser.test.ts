import { describe, expect, it } from "bun:test";
import { webBrowserEventHarness } from "./nitro-test-runtime";
import type { WebBrowserNativeBoundary } from "../src/WebBrowser";
import type { NativeWebBrowserOpenOptions } from "../src/native";
import { WebBrowserResultType } from "../src/WebBrowser.types";

type AppStateListener = (
  state: "active" | "background" | "inactive" | "unknown" | "extension",
) => void;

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

function emitAppState(state: Parameters<AppStateListener>[0]) {
  for (const entry of [...webBrowserEventHarness.appStateListeners])
    entry.listener(state);
}

function emitRedirect(url: string) {
  for (const entry of [...webBrowserEventHarness.redirectListeners])
    entry.listener({ url });
}

describe("WebBrowser facade", () => {
  it("processes color options and maps native browser results", async () => {
    let receivedOptions: NativeWebBrowserOpenOptions | undefined;
    const facade = await loadFacade(
      createNative({
        openBrowserAsync: async (_url, options) => {
          receivedOptions = options;
          return { type: "locked" };
        },
      }),
    );

    const result = await facade.openBrowserAsync("https://example.com", {
      toolbarColor: "red",
      controlsColor: "blue",
    });

    expect(result).toEqual({ type: WebBrowserResultType.LOCKED });
    expect(receivedOptions?.toolbarColor).toBe(0xff0000ff);
    expect(receivedOptions?.controlsColor).toBe(0x0000ffff);
  });

  it("returns the web compatibility failure for maybeCompleteAuthSession", async () => {
    const facade = await loadFacade(createNative());
    expect(facade.maybeCompleteAuthSession()).toEqual({
      type: "failed",
      message: "Not supported on this platform",
    });
  });

  it("throws when dismissing an auth session is unavailable on Android", async () => {
    const facade = await loadFacade(createNative());
    expect(() => facade.dismissAuthSession()).toThrow(
      "WebBrowser.dismissAuthSession is not available on this platform",
    );
  });

  it("resolves Android auth sessions when a matching redirect arrives", async () => {
    const facade = await loadFacade(
      createNative({
        openBrowserAsync: async () => ({ type: "opened" }),
      }),
    );

    const authPromise = facade.openAuthSessionAsync(
      "https://provider.example/auth",
      "nitroexample://auth",
    );
    await Bun.sleep(0);
    expect(webBrowserEventHarness.redirectListeners.size).toBe(1);

    emitAppState("background");
    emitAppState("active");
    emitRedirect("nitroexample://auth?code=test-code");
    await expect(authPromise).resolves.toEqual({
      type: "success",
      url: "nitroexample://auth?code=test-code",
    });
    expect(webBrowserEventHarness.redirectListeners.size).toBe(0);
  });

  it("allows an immediate consecutive Android auth session after redirect success", async () => {
    const facade = await loadFacade(
      createNative({
        openBrowserAsync: async () => ({ type: "opened" }),
      }),
    );

    const first = facade.openAuthSessionAsync(
      "https://provider.example/auth",
      "nitroexample://auth",
    );
    await Bun.sleep(0);
    emitRedirect("nitroexample://auth?code=first");
    await expect(first).resolves.toEqual({
      type: "success",
      url: "nitroexample://auth?code=first",
    });
    expect(webBrowserEventHarness.redirectListeners.size).toBe(0);
    expect(webBrowserEventHarness.appStateListeners.size).toBe(0);

    const second = facade.openAuthSessionAsync(
      "https://provider.example/auth",
      "nitroexample://auth",
    );
    await Bun.sleep(0);
    emitRedirect("nitroexample://auth?code=second");
    await expect(second).resolves.toEqual({
      type: "success",
      url: "nitroexample://auth?code=second",
    });
    expect(webBrowserEventHarness.redirectListeners.size).toBe(0);
    expect(webBrowserEventHarness.appStateListeners.size).toBe(0);
  });

  it("rejects Android auth before opening when the redirect activity is unregistered", async () => {
    let didOpenBrowser = false;
    const facade = await loadFacade(
      createNative({
        isRedirectUrlRegistered: () => false,
        openBrowserAsync: async () => {
          didOpenBrowser = true;
          return { type: "opened" };
        },
      }),
    );

    await expect(
      facade.openAuthSessionAsync(
        "https://provider.example/auth",
        "nitroexample://auth",
      ),
    ).rejects.toThrow("BrowserRedirectActivity");

    expect(didOpenBrowser).toBe(false);
    expect(webBrowserEventHarness.redirectListeners.size).toBe(0);
  });

  it("rejects concurrent Android auth sessions", async () => {
    const facade = await loadFacade(createNative());
    const first = facade.openAuthSessionAsync(
      "https://provider.example/auth",
      "nitroexample://auth",
    );
    await Bun.sleep(0);

    await expect(
      facade.openAuthSessionAsync(
        "https://provider.example/auth",
        "nitroexample://auth",
      ),
    ).rejects.toThrow("invalid state with a redirect handler");

    emitAppState("background");
    emitAppState("active");
    await expect(first).resolves.toEqual({
      type: WebBrowserResultType.DISMISS,
    });
  });

  it("cleans up Android auth state when the browser fails to open", async () => {
    let shouldFail = true;
    const facade = await loadFacade(
      createNative({
        openBrowserAsync: async () => {
          if (shouldFail) throw new Error("No browser is available");
          return { type: "opened" };
        },
      }),
    );

    await expect(
      facade.openAuthSessionAsync(
        "https://provider.example/auth",
        "nitroexample://auth",
      ),
    ).rejects.toThrow("No browser is available");
    expect(webBrowserEventHarness.redirectListeners.size).toBe(0);
    expect(webBrowserEventHarness.appStateListeners.size).toBe(0);

    shouldFail = false;
    const retry = facade.openAuthSessionAsync(
      "https://provider.example/auth",
      "nitroexample://auth",
    );
    await Bun.sleep(0);
    emitRedirect("nitroexample://auth?code=retry");
    await expect(retry).resolves.toEqual({
      type: "success",
      url: "nitroexample://auth?code=retry",
    });

    emitAppState("background");
    emitAppState("active");
    await Bun.sleep(0);
  });

  it("supports repeated Android auth sessions after cancellation", async () => {
    const facade = await loadFacade(createNative());
    const first = facade.openAuthSessionAsync(
      "https://provider.example/auth",
      "nitroexample://auth",
    );
    await Bun.sleep(0);
    emitAppState("background");
    emitAppState("active");
    await expect(first).resolves.toEqual({
      type: WebBrowserResultType.DISMISS,
    });

    const second = facade.openAuthSessionAsync(
      "https://provider.example/auth",
      "nitroexample://auth",
    );
    await Bun.sleep(0);
    emitRedirect("nitroexample://auth?code=second");
    await expect(second).resolves.toEqual({
      type: "success",
      url: "nitroexample://auth?code=second",
    });

    emitAppState("background");
    emitAppState("active");
    await Bun.sleep(0);
  });

  it("prefers a matching redirect immediately following browser dismissal", async () => {
    const facade = await loadFacade(
      createNative({
        openBrowserAsync: async () => ({ type: "opened" }),
      }),
    );

    const authPromise = facade.openAuthSessionAsync(
      "https://provider.example/auth",
      "nitroexample://auth",
    );
    await Bun.sleep(0);
    emitAppState("background");
    emitAppState("active");
    emitRedirect("nitroexample://auth?code=redirect-won");

    await expect(authPromise).resolves.toEqual({
      type: "success",
      url: "nitroexample://auth?code=redirect-won",
    });
    expect(webBrowserEventHarness.redirectListeners.size).toBe(0);
    expect(webBrowserEventHarness.appStateListeners.size).toBe(0);
  });

  it("ignores non-matching redirects while waiting", async () => {
    const facade = await loadFacade(
      createNative({
        openBrowserAsync: async () => ({ type: "opened" }),
      }),
    );

    const authPromise = facade.openAuthSessionAsync(
      "https://provider.example/auth",
      "nitroexample://auth",
    );
    await Bun.sleep(0);
    emitRedirect("other://auth?code=wrong");
    emitAppState("background");
    emitAppState("active");

    const result = await authPromise;
    expect(result).toEqual({ type: WebBrowserResultType.DISMISS });
  });
});
