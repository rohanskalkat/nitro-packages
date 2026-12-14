import { afterEach, describe, expect, it } from "bun:test";
import { Platform } from "nitro-ui-core";
import { NativeWebBrowser } from "../src/native";
import type { WebBrowserNativeBoundary } from "../src/WebBrowser";
import type { NativeWebBrowserOpenOptions } from "../src/native";
import { WebBrowserResultType } from "../src/WebBrowser.types";
import { webBrowserEventHarness } from "./nitro-test-runtime";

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

const originalPlatformOSDescriptor = Object.getOwnPropertyDescriptor(
  Platform,
  "OS",
);

async function loadFacade(native: WebBrowserNativeBoundary) {
  const facade = await import("../src/WebBrowser");
  facade.setWebBrowserNativeForTests(native);
  webBrowserEventHarness.redirectListeners.clear();
  webBrowserEventHarness.appStateListeners.clear();
  webBrowserEventHarness.currentAppState = "active";
  return facade;
}

function setTestPlatform(os: "macos") {
  Object.defineProperty(Platform, "OS", {
    value: os,
    configurable: true,
    writable: true,
    enumerable: true,
  });
}

afterEach(async () => {
  if (originalPlatformOSDescriptor !== undefined) {
    Object.defineProperty(Platform, "OS", originalPlatformOSDescriptor);
  }
  const facade = await import("../src/WebBrowser");
  facade.setWebBrowserNativeForTests(NativeWebBrowser);
  webBrowserEventHarness.redirectListeners.clear();
  webBrowserEventHarness.appStateListeners.clear();
});

describe("WebBrowser macOS facade", () => {
  it("forwards browser URL and default options and maps opened results", async () => {
    setTestPlatform("macos");
    let receivedUrl: string | undefined;
    let receivedOptions: NativeWebBrowserOpenOptions | undefined;
    const facade = await loadFacade(
      createNative({
        openBrowserAsync: async (url, options) => {
          receivedUrl = url;
          receivedOptions = options;
          return { type: "opened" };
        },
      }),
    );

    await expect(
      facade.openBrowserAsync("https://nitro-ui.com"),
    ).resolves.toEqual({
      type: WebBrowserResultType.OPENED,
    });
    expect(receivedUrl).toBe("https://nitro-ui.com");
    expect(receivedOptions).toEqual({
      controlsColor: undefined,
      toolbarColor: undefined,
      secondaryToolbarColor: undefined,
    });
  });

  it("normalizes color options passed to openBrowserAsync", async () => {
    setTestPlatform("macos");
    let receivedOptions: NativeWebBrowserOpenOptions | undefined;
    const facade = await loadFacade(
      createNative({
        openBrowserAsync: async (_url, options) => {
          receivedOptions = options;
          return { type: "opened" };
        },
      }),
    );

    await facade.openBrowserAsync("https://nitro-ui.com", {
      toolbarColor: "red",
      controlsColor: "blue",
      secondaryToolbarColor: "green",
    });
    expect(receivedOptions?.toolbarColor).toBe(0xff0000ff);
    expect(receivedOptions?.controlsColor).toBe(0x0000ffff);
    expect(receivedOptions?.secondaryToolbarColor).toBe(0x008000ff);
  });

  it("propagates native openBrowserAsync rejections", async () => {
    setTestPlatform("macos");
    const nativeError = new Error("native-open-failure");
    const facade = await loadFacade(
      createNative({
        openBrowserAsync: async () => {
          throw nativeError;
        },
      }),
    );

    await expect(facade.openBrowserAsync("https://nitro-ui.com")).rejects.toBe(
      nativeError,
    );
  });

  it("delegates dismissBrowser and propagates native rejections on macOS", async () => {
    setTestPlatform("macos");
    const nativeError = new Error("native-dismiss-failure");
    let calls = 0;
    const facade = await loadFacade(
      createNative({
        dismissBrowser: async () => {
          calls += 1;
          throw nativeError;
        },
      }),
    );

    await expect(facade.dismissBrowser()).rejects.toBe(nativeError);
    expect(calls).toBe(1);
  });

  it("delegates auth sessions natively with string redirect URLs and processes options", async () => {
    setTestPlatform("macos");
    let receivedAuthUrl: string | undefined;
    let receivedRedirectUrl: string | undefined;
    let receivedOptions: NativeWebBrowserOpenOptions | undefined;
    let redirectRegisteredChecked = false;
    let cancelPendingCalls = 0;
    const facade = await loadFacade(
      createNative({
        isRedirectUrlRegistered: () => {
          redirectRegisteredChecked = true;
          return false;
        },
        cancelPendingBrowserOpen: async () => {
          cancelPendingCalls += 1;
        },
        openAuthSessionAsync: async (authUrl, redirectUrl, options) => {
          receivedAuthUrl = authUrl;
          receivedRedirectUrl = redirectUrl;
          receivedOptions = options;
          expect(webBrowserEventHarness.redirectListeners.size).toBe(0);
          expect(webBrowserEventHarness.appStateListeners.size).toBe(0);
          return {
            type: "success",
            url: "nitroexample://auth?code=macos-code",
          };
        },
      }),
    );

    await expect(
      facade.openAuthSessionAsync(
        "https://provider.example/auth",
        "nitroexample://auth",
        {
          preferEphemeralSession: true,
          preferUniversalLinks: true,
          additionalHeaderFields: { "X-Test-Header": "macos" },
          controlsColor: "red",
        },
      ),
    ).resolves.toEqual({
      type: "success",
      url: "nitroexample://auth?code=macos-code",
    });

    expect(receivedAuthUrl).toBe("https://provider.example/auth");
    expect(receivedRedirectUrl).toBe("nitroexample://auth");
    expect(receivedOptions?.preferEphemeralSession).toBe(true);
    expect(receivedOptions?.preferUniversalLinks).toBe(true);
    expect(receivedOptions?.additionalHeaderFields).toEqual({
      "X-Test-Header": "macos",
    });
    expect(receivedOptions?.controlsColor).toBe(0xff0000ff);
    expect(redirectRegisteredChecked).toBe(false);
    expect(cancelPendingCalls).toBe(0);
    expect(webBrowserEventHarness.redirectListeners.size).toBe(0);
    expect(webBrowserEventHarness.appStateListeners.size).toBe(0);
  });

  it("converts a null redirect URL to undefined for native auth sessions", async () => {
    setTestPlatform("macos");
    let receivedRedirectUrl: string | undefined = "uninitialized";
    const facade = await loadFacade(
      createNative({
        openAuthSessionAsync: async (_authUrl, redirectUrl) => {
          receivedRedirectUrl = redirectUrl;
          return { type: "cancel" };
        },
      }),
    );

    await expect(
      facade.openAuthSessionAsync("https://provider.example/auth", null),
    ).resolves.toEqual({ type: WebBrowserResultType.CANCEL });
    expect(receivedRedirectUrl).toBeUndefined();
  });

  it("rejects a malformed native auth success without a URL", async () => {
    setTestPlatform("macos");
    const facade = await loadFacade(
      createNative({
        openAuthSessionAsync: async () => ({ type: "success" }),
      }),
    );

    await expect(
      facade.openAuthSessionAsync(
        "https://provider.example/auth",
        "nitroexample://auth",
      ),
    ).rejects.toThrow("without a redirect URL");
  });

  it("maps dismiss auth results on macOS", async () => {
    setTestPlatform("macos");
    const facade = await loadFacade(
      createNative({
        openAuthSessionAsync: async () => ({ type: "dismiss" }),
      }),
    );

    await expect(
      facade.openAuthSessionAsync(
        "https://provider.example/auth",
        "nitroexample://auth",
      ),
    ).resolves.toEqual({ type: WebBrowserResultType.DISMISS });
  });

  it("propagates native auth rejections without touching Android cleanup seams", async () => {
    setTestPlatform("macos");
    const nativeError = new Error("native-auth-error");
    let cancelPendingCalls = 0;
    let redirectRegisteredChecked = false;
    const facade = await loadFacade(
      createNative({
        isRedirectUrlRegistered: () => {
          redirectRegisteredChecked = true;
          return true;
        },
        cancelPendingBrowserOpen: async () => {
          cancelPendingCalls += 1;
        },
        openAuthSessionAsync: async () => {
          throw nativeError;
        },
      }),
    );

    await expect(
      facade.openAuthSessionAsync(
        "https://provider.example/auth",
        "nitroexample://auth",
        { additionalHeaderFields: { "X-Test": "1" } },
      ),
    ).rejects.toBe(nativeError);
    expect(redirectRegisteredChecked).toBe(false);
    expect(cancelPendingCalls).toBe(0);
    expect(webBrowserEventHarness.redirectListeners.size).toBe(0);
    expect(webBrowserEventHarness.appStateListeners.size).toBe(0);
  });

  it("delegates dismissAuthSession to the native implementation without throwing", async () => {
    setTestPlatform("macos");
    let dismissed = false;
    const facade = await loadFacade(
      createNative({
        dismissAuthSession: () => {
          dismissed = true;
        },
      }),
    );

    expect(() => facade.dismissAuthSession()).not.toThrow();
    expect(dismissed).toBe(true);
  });

  it("returns empty Custom Tabs results without calling native on macOS", async () => {
    setTestPlatform("macos");
    let nativeCalled = false;
    const facade = await loadFacade(
      createNative({
        getCustomTabsSupportingBrowsersAsync: async () => {
          nativeCalled = true;
          return {
            defaultBrowserPackage: "com.android.chrome",
            preferredBrowserPackage: "com.android.chrome",
            browserPackages: ["com.android.chrome"],
            servicePackages: ["com.android.chrome"],
          };
        },
        warmUpAsync: async () => {
          nativeCalled = true;
          return { servicePackage: "com.android.chrome" };
        },
        mayInitWithUrlAsync: async () => {
          nativeCalled = true;
          return { servicePackage: "com.android.chrome" };
        },
        coolDownAsync: async () => {
          nativeCalled = true;
          return { servicePackage: "com.android.chrome" };
        },
      }),
    );

    await expect(
      facade.getCustomTabsSupportingBrowsersAsync(),
    ).resolves.toEqual({
      defaultBrowserPackage: undefined,
      preferredBrowserPackage: undefined,
      browserPackages: [],
      servicePackages: [],
    });
    await expect(facade.warmUpAsync("com.android.chrome")).resolves.toEqual({});
    await expect(
      facade.mayInitWithUrlAsync("https://nitro-ui.com", "com.android.chrome"),
    ).resolves.toEqual({});
    await expect(facade.coolDownAsync("com.android.chrome")).resolves.toEqual(
      {},
    );
    expect(nativeCalled).toBe(false);
  });

  it("returns the web compatibility failure for maybeCompleteAuthSession on macOS", async () => {
    setTestPlatform("macos");
    const facade = await loadFacade(createNative());

    expect(facade.maybeCompleteAuthSession()).toEqual({
      type: "failed",
      message: "Not supported on this platform",
    });
  });
});
