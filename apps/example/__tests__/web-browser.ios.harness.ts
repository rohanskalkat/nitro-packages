import { describe, expect, it } from "nitro-ui-harness";
import {
  coolDownAsync,
  dismissAuthSession,
  dismissBrowser,
  getCustomTabsSupportingBrowsersAsync,
  mayInitWithUrlAsync,
  openAuthSessionAsync,
  openBrowserAsync,
  warmUpAsync,
  WebBrowserPresentationStyle,
  WebBrowserResultType,
  type AuthSessionOpenOptions,
  type WebBrowserOpenOptions,
} from "nitro-web-browser";

const server = "http://127.0.0.1:9876";
const redirect = "nitroexample://auth";

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function browserHitCount(value: unknown): number {
  if (typeof value !== "object" || value === null || !("browser" in value))
    return 0;
  return typeof value.browser === "number" ? value.browser : 0;
}

async function getBrowserHitCount(): Promise<number> {
  const response = await fetch(`${server}/hits`);
  return browserHitCount(await response.json());
}

async function waitForBrowserHitCount(minimum: number): Promise<void> {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if ((await getBrowserHitCount()) >= minimum) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for browser hit count ${minimum}`);
}

async function openAndDismissBrowser(
  options: WebBrowserOpenOptions = {},
): Promise<void> {
  const initialHits = await getBrowserHitCount();
  const open = openBrowserAsync(
    `${server}/browser?case=${Date.now()}-${Math.random()}`,
    options,
  );
  await waitForBrowserHitCount(initialHits + 1);
  await expect(dismissBrowser()).resolves.toEqual({
    type: WebBrowserResultType.DISMISS,
  });
  await expect(open).resolves.toEqual({ type: WebBrowserResultType.DISMISS });
}

describe("web browser iOS sessions", () => {
  it("returns iOS-compatible empty results for Android Custom Tabs service APIs", async () => {
    await expect(warmUpAsync()).resolves.toEqual({});
    await expect(mayInitWithUrlAsync(`${server}/browser`)).resolves.toEqual({});
    await expect(coolDownAsync()).resolves.toEqual({});
    await expect(getCustomTabsSupportingBrowsersAsync()).resolves.toEqual({
      defaultBrowserPackage: undefined,
      preferredBrowserPackage: undefined,
      browserPackages: [],
      servicePackages: [],
    });
  });

  it("rejects an invalid browser URL", async () => {
    await expect(openBrowserAsync("not a valid url")).rejects.toThrow();
  });

  it("rejects dismissing a browser when none is open", async () => {
    await expect(dismissBrowser()).rejects.toThrow();
  });

  it("resolves as dismissed when the presented browser is dismissed", async () => {
    await openAndDismissBrowser();
  }, 20000);

  it("can dismiss a browser immediately after opening it", async () => {
    const open = openBrowserAsync(
      `${server}/browser?case=immediate-${Date.now()}`,
    );
    await expect(dismissBrowser()).resolves.toEqual({
      type: WebBrowserResultType.DISMISS,
    });
    await expect(open).resolves.toEqual({ type: WebBrowserResultType.DISMISS });
  }, 20000);

  it("locks concurrent ordinary browser presentations", async () => {
    const initialHits = await getBrowserHitCount();
    const first = openBrowserAsync(
      `${server}/browser?case=locked-${Date.now()}`,
    );
    await waitForBrowserHitCount(initialHits + 1);
    await expect(
      openBrowserAsync(`${server}/browser?case=locked-second`),
    ).resolves.toEqual({
      type: WebBrowserResultType.LOCKED,
    });
    await expect(dismissBrowser()).resolves.toEqual({
      type: WebBrowserResultType.DISMISS,
    });
    await expect(first).resolves.toEqual({
      type: WebBrowserResultType.DISMISS,
    });
  }, 20000);

  it("opens and dismisses every supported presentation style", async () => {
    for (const presentationStyle of [
      WebBrowserPresentationStyle.FULL_SCREEN,
      WebBrowserPresentationStyle.PAGE_SHEET,
      WebBrowserPresentationStyle.FORM_SHEET,
      WebBrowserPresentationStyle.CURRENT_CONTEXT,
      WebBrowserPresentationStyle.OVER_FULL_SCREEN,
      WebBrowserPresentationStyle.OVER_CURRENT_CONTEXT,
      WebBrowserPresentationStyle.POPOVER,
      WebBrowserPresentationStyle.AUTOMATIC,
    ]) {
      await openAndDismissBrowser({ presentationStyle });
    }
  }, 60000);

  it("accepts every dismiss button style and browser presentation options", async () => {
    for (const dismissButtonStyle of ["done", "close", "cancel"] as const) {
      await openAndDismissBrowser({
        toolbarColor: "#334455",
        controlsColor: "#ff8800",
        dismissButtonStyle,
        enableBarCollapsing: true,
        readerMode: dismissButtonStyle === "cancel",
      });
    }
  }, 40000);

  it("rejects invalid authentication and redirect URLs", async () => {
    await expect(
      openAuthSessionAsync("not a valid url", redirect),
    ).rejects.toThrow();
    await expect(
      openAuthSessionAsync(`${server}/browser`, "not a valid url"),
    ).rejects.toThrow();
  });

  it("resolves auth dismissal when dismissed programmatically", async () => {
    const open = openAuthSessionAsync(`${server}/browser`, redirect);
    dismissAuthSession();
    await expect(open).resolves.toEqual({ type: WebBrowserResultType.DISMISS });
  }, 20000);

  it("rejects concurrent authentication sessions", async () => {
    const first = openAuthSessionAsync(`${server}/browser`, redirect);
    await expect(
      openAuthSessionAsync(`${server}/browser`, redirect),
    ).rejects.toThrow(/already open/);
    dismissAuthSession();
    await expect(first).resolves.toEqual({
      type: WebBrowserResultType.DISMISS,
    });
  }, 20000);

  it("sends authentication header fields on the initial request", async () => {
    const initialHits = await getBrowserHitCount();
    const open = openAuthSessionAsync(
      `${server}/browser?case=auth-headers-${Date.now()}`,
      redirect,
      {
        additionalHeaderFields: { "x-nitro-web-browser-test": "present" },
        preferEphemeralSession: true,
      },
    );
    await waitForBrowserHitCount(initialHits + 1);
    dismissAuthSession();
    await expect(open).resolves.toEqual({ type: WebBrowserResultType.DISMISS });

    const response = await fetch(`${server}/hits`);
    const hits = await response.json();
    if (
      typeof hits !== "object" ||
      hits === null ||
      !("lastBrowserHeaders" in hits)
    ) {
      throw new Error("Controlled server did not record browser headers");
    }
    const headers = hits.lastBrowserHeaders;
    if (typeof headers !== "object" || headers === null) {
      throw new Error("Controlled server recorded invalid browser headers");
    }
    expect(Reflect.get(headers, "x-nitro-web-browser-test")).toBe("present");
  }, 20000);

  it("accepts ephemeral and universal-link fallback authentication options", async () => {
    for (const options of [
      { preferEphemeralSession: true },
      { preferUniversalLinks: true },
    ] satisfies AuthSessionOpenOptions[]) {
      const open = openAuthSessionAsync(`${server}/browser`, redirect, options);
      dismissAuthSession();
      await expect(open).resolves.toEqual({
        type: WebBrowserResultType.DISMISS,
      });
    }
  }, 30000);
});
