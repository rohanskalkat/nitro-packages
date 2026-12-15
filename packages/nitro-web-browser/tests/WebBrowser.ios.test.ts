import { afterEach, describe, expect, it } from "bun:test";
import { Platform } from "nitro-ui-core";
import type { WebBrowserNativeBoundary } from "../src/WebBrowser";
import {
  NativeWebBrowser,
  type NativeWebBrowserOpenOptions,
} from "../src/native";

const originalPlatformOSDescriptor = Object.getOwnPropertyDescriptor(
  Platform,
  "OS",
);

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
  return facade;
}

function setTestPlatform(os: "ios" | "android") {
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
});

describe("WebBrowser iOS facade", () => {
  it("uses the native auth session and converts a null redirect URL", async () => {
    setTestPlatform("ios");
    let receivedRedirectUrl: string | undefined | null = "uninitialized";
    let receivedOptions: NativeWebBrowserOpenOptions | undefined;
    const facade = await loadFacade(
      createNative({
        openAuthSessionAsync: async (_url, redirectUrl, options) => {
          receivedRedirectUrl = redirectUrl ?? null;
          receivedOptions = options;
          return { type: "success", url: "nitroexample://auth?code=test-code" };
        },
      }),
    );

    await expect(
      facade.openAuthSessionAsync("https://provider.example/auth", null, {
        preferEphemeralSession: true,
        controlsColor: "red",
      }),
    ).resolves.toEqual({
      type: "success",
      url: "nitroexample://auth?code=test-code",
    });
    expect(receivedRedirectUrl).toBeNull();
    expect(receivedOptions?.preferEphemeralSession).toBe(true);
    expect(receivedOptions?.controlsColor).toBe(0xff0000ff);
  });

  it("rejects a malformed native auth success without a URL", async () => {
    setTestPlatform("ios");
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

  it("delegates auth session dismissal to the native implementation", async () => {
    setTestPlatform("ios");
    let dismissed = false;
    const facade = await loadFacade(
      createNative({
        dismissAuthSession: () => {
          dismissed = true;
        },
      }),
    );

    facade.dismissAuthSession();
    expect(dismissed).toBe(true);
  });
});

describe("non-Android platform fallbacks", () => {
  it("returns a fresh result object from getCustomTabsSupportingBrowsersAsync", async () => {
    setTestPlatform("ios");
    const facade = await loadFacade(createNative());
    const first = await facade.getCustomTabsSupportingBrowsersAsync();
    first.browserPackages.push("mutated");
    first.servicePackages.push("mutated");
    const second = await facade.getCustomTabsSupportingBrowsersAsync();
    expect(second.browserPackages).toEqual([]);
    expect(second.servicePackages).toEqual([]);
    expect(second).not.toBe(first);
  });
});
