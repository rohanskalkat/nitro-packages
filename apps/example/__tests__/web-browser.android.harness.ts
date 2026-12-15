import { describe, expect, it } from "nitro-ui-harness";
import {
  coolDownAsync,
  dismissBrowser,
  getCustomTabsSupportingBrowsersAsync,
  mayInitWithUrlAsync,
  openAuthSessionAsync,
  openBrowserAsync,
  warmUpAsync,
  type AuthSessionOpenOptions,
} from "nitro-web-browser";

const server = "http://10.0.2.2:9876";
const redirect = "nitroexample://auth";

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

describe("web browser Android integration", () => {
  it("enumerates Custom Tabs browsers and a preferred package", async () => {
    const result = await getCustomTabsSupportingBrowsersAsync();
    expect(Array.isArray(result.browserPackages)).toBe(true);
    expect(Array.isArray(result.servicePackages)).toBe(true);
    expect(typeof result.preferredBrowserPackage).toBe("string");
  });

  it("warms up, preconnects, and cools down the preferred Custom Tabs service", async () => {
    const browsers = await getCustomTabsSupportingBrowsersAsync();
    const browserPackage = browsers.preferredBrowserPackage;
    expect(typeof browserPackage).toBe("string");
    if (browserPackage === undefined)
      throw new Error("No preferred Custom Tabs browser");

    await expect(warmUpAsync(browserPackage)).resolves.toEqual({
      servicePackage: browserPackage,
    });
    await expect(
      mayInitWithUrlAsync(`${server}/browser`, browserPackage),
    ).resolves.toEqual({ servicePackage: browserPackage });
    await expect(coolDownAsync(browserPackage)).resolves.toEqual({
      servicePackage: browserPackage,
    });
    expect(
      (await coolDownAsync(browserPackage)).servicePackage,
    ).toBeUndefined();
  });

  it("rejects Custom Tabs service operations for a missing browser package", async () => {
    await expect(warmUpAsync("com.example.missing-browser")).rejects.toThrow();
  });

  it("rejects an invalid browser URL and a missing explicit browser package", async () => {
    await expect(openBrowserAsync("not a valid url")).rejects.toThrow();
    await expect(
      openBrowserAsync(`${server}/browser`, {
        browserPackage: "com.example.missing-browser",
      }),
    ).rejects.toThrow();
  });

  it("rejects auth redirects that are not registered in the app manifest", async () => {
    await expect(
      openAuthSessionAsync(
        "https://example.com",
        "unregistered-example://auth",
      ),
    ).rejects.toThrow(/BrowserRedirectActivity/);
  });

  it("rejects dismissing a Custom Tab because Android cannot close it programmatically", async () => {
    await expect(dismissBrowser()).rejects.toThrow();
  });

  it("rejects authentication headers for a non-HTTPS URL before opening a browser", async () => {
    await expect(
      openAuthSessionAsync(`${server}/browser`, redirect, {
        additionalHeaderFields: { "x-nitro-web-browser-test": "present" },
      }),
    ).rejects.toThrow(/HTTPS/);
    await expect(
      openAuthSessionAsync("https://user:password@example.com", redirect, {
        additionalHeaderFields: { "x-nitro-web-browser-test": "present" },
      }),
    ).rejects.toThrow(/credentials/);
  });

  it("completes an auth session through the controlled redirect server with browser options", async () => {
    const browsers = await getCustomTabsSupportingBrowsersAsync();
    const callbackUrl = `${redirect}?code=redirect-success`;
    const result = await openAuthSessionAsync(
      `${server}/auth?redirect=${encodeURIComponent(callbackUrl)}`,
      redirect,
      {
        browserPackage: browsers.preferredBrowserPackage,
        toolbarColor: "#334455",
        secondaryToolbarColor: "#667788",
        showTitle: true,
        enableDefaultShareMenuItem: true,
        enableBarCollapsing: true,
        createTask: true,
        useProxyActivity: true,
        showInRecents: true,
      },
    );
    expect(result).toEqual({ type: "success", url: callbackUrl });
  }, 20000);

  it("completes auth sessions across the major Android launch-mode branches", async () => {
    await sleep(500);
    const cases = [
      { createTask: false },
      { createTask: true, useProxyActivity: false, showInRecents: false },
      { createTask: true, useProxyActivity: false, showInRecents: true },
    ] satisfies AuthSessionOpenOptions[];

    for (const [index, options] of cases.entries()) {
      const callbackUrl = `${redirect}?code=launch-mode-${index}`;
      const result = await openAuthSessionAsync(
        `${server}/auth?redirect=${encodeURIComponent(callbackUrl)}`,
        redirect,
        options,
      );
      expect(result).toEqual({ type: "success", url: callbackUrl });
      await sleep(500);
    }
  }, 30000);
});
