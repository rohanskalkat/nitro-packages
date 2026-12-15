import { Platform } from "nitro-ui-core";
import { processColor } from "nitro-ui-renderer";
import { AppState, Linking, type AppStateStatus } from "nitro-compat";
import { NativeWebBrowser as NitroWebBrowser } from "./native";
import type {
  NativeServiceActionResult,
  NativeWebBrowserAuthSessionResult,
  NativeWebBrowserCustomTabsResults,
  NativeWebBrowserOpenOptions,
  NativeWebBrowserResult,
} from "./native";
import {
  type AuthSessionOpenOptions,
  type RedirectEvent,
  type WebBrowserAuthSessionResult,
  type WebBrowserCompleteAuthSessionOptions,
  type WebBrowserCompleteAuthSessionResult,
  type WebBrowserCoolDownResult,
  type WebBrowserCustomTabsResults,
  type WebBrowserMayInitWithUrlResult,
  type WebBrowserOpenOptions,
  type WebBrowserRedirectResult,
  type WebBrowserResult,
  WebBrowserResultType,
  type WebBrowserWarmUpResult,
} from "./WebBrowser.types";

export interface WebBrowserNativeBoundary {
  warmUpAsync(browserPackage?: string): Promise<NativeServiceActionResult>;
  coolDownAsync(browserPackage?: string): Promise<NativeServiceActionResult>;
  mayInitWithUrlAsync(
    url: string,
    browserPackage?: string,
  ): Promise<NativeServiceActionResult>;
  getCustomTabsSupportingBrowsersAsync(): Promise<NativeWebBrowserCustomTabsResults>;
  openBrowserAsync(
    url: string,
    options?: NativeWebBrowserOpenOptions,
  ): Promise<NativeWebBrowserResult>;
  dismissBrowser(): Promise<NativeWebBrowserResult>;
  openAuthSessionAsync(
    authUrl: string,
    redirectUrl?: string,
    options?: NativeWebBrowserOpenOptions,
  ): Promise<NativeWebBrowserAuthSessionResult>;
  dismissAuthSession(): void;
  cancelPendingBrowserOpen(): Promise<void>;
  isRedirectUrlRegistered(url: string): boolean;
}

let nativeWebBrowser: WebBrowserNativeBoundary = NitroWebBrowser;

/** Test-only replacement seam. Not exported from the package entry point. */
export function setWebBrowserNativeForTests(
  native: WebBrowserNativeBoundary,
): void {
  nativeWebBrowser = native;
}

const emptyCustomTabsPackages: WebBrowserCustomTabsResults = {
  defaultBrowserPackage: undefined,
  preferredBrowserPackage: undefined,
  browserPackages: [],
  servicePackages: [],
};

export async function getCustomTabsSupportingBrowsersAsync(): Promise<WebBrowserCustomTabsResults> {
  if (Platform.OS !== "android") return emptyCustomTabsPackages;
  return nativeWebBrowser.getCustomTabsSupportingBrowsersAsync();
}

export async function warmUpAsync(
  browserPackage?: string,
): Promise<WebBrowserWarmUpResult> {
  if (Platform.OS !== "android") return {};
  return nativeWebBrowser.warmUpAsync(browserPackage);
}

export async function mayInitWithUrlAsync(
  url: string,
  browserPackage?: string,
): Promise<WebBrowserMayInitWithUrlResult> {
  if (Platform.OS !== "android") return {};
  return nativeWebBrowser.mayInitWithUrlAsync(url, browserPackage);
}

export async function coolDownAsync(
  browserPackage?: string,
): Promise<WebBrowserCoolDownResult> {
  if (Platform.OS !== "android") return {};
  return nativeWebBrowser.coolDownAsync(browserPackage);
}

export async function openBrowserAsync(
  url: string,
  browserParams: WebBrowserOpenOptions = {},
): Promise<WebBrowserResult> {
  const result = await nativeWebBrowser.openBrowserAsync(
    url,
    processOptions(browserParams),
  );
  return { type: publicResultType(result.type) };
}

export function dismissBrowser(): Promise<{
  type: WebBrowserResultType.DISMISS;
}> {
  return nativeWebBrowser
    .dismissBrowser()
    .then(() => ({ type: WebBrowserResultType.DISMISS }));
}

export async function openAuthSessionAsync(
  url: string,
  redirectUrl?: string | null,
  options: AuthSessionOpenOptions = {},
): Promise<WebBrowserAuthSessionResult> {
  if (authSessionIsNativelySupported()) {
    const result = await nativeWebBrowser.openAuthSessionAsync(
      url,
      redirectUrl ?? undefined,
      processOptions(options),
    );
    return authSessionResult(result);
  }
  if (
    Platform.OS === "android" &&
    redirectUrl != null &&
    !nativeWebBrowser.isRedirectUrlRegistered(redirectUrl)
  ) {
    throw new Error(
      `The redirect URL "${redirectUrl}" is not registered for nitro-web-browser. ` +
        "Register com.margelo.nitro.webbrowser.BrowserRedirectActivity with an exported " +
        "android.intent.action.VIEW and android.intent.category.BROWSABLE intent filter for this URL in AndroidManifest.xml.",
    );
  }
  return openAuthSessionPolyfillAsync(url, redirectUrl, options);
}

export function dismissAuthSession(): void {
  if (authSessionIsNativelySupported()) {
    nativeWebBrowser.dismissAuthSession();
    return;
  }
  throw new Error(
    "WebBrowser.dismissBrowser is not available on this platform",
  );
}

export function maybeCompleteAuthSession(
  options: WebBrowserCompleteAuthSessionOptions = {},
): WebBrowserCompleteAuthSessionResult {
  void options;
  return { type: "failed", message: "Not supported on this platform" };
}

function processOptions(
  options: WebBrowserOpenOptions,
): NativeWebBrowserOpenOptions {
  return {
    ...options,
    controlsColor: processOptionalColor(options.controlsColor),
    toolbarColor: processOptionalColor(options.toolbarColor),
    secondaryToolbarColor: processOptionalColor(options.secondaryToolbarColor),
  };
}

function processOptionalColor(color: string | undefined): number | undefined {
  return color === undefined ? undefined : processColor(color);
}

function publicResultType(
  type: NativeWebBrowserResult["type"],
): WebBrowserResultType {
  switch (type) {
    case "cancel":
      return WebBrowserResultType.CANCEL;
    case "dismiss":
      return WebBrowserResultType.DISMISS;
    case "opened":
      return WebBrowserResultType.OPENED;
    case "locked":
      return WebBrowserResultType.LOCKED;
  }
}

function authSessionResult(
  result: NativeWebBrowserAuthSessionResult,
): WebBrowserAuthSessionResult {
  if (result.type === "success") {
    if (typeof result.url !== "string") {
      throw new Error(
        "The native auth session succeeded without a redirect URL.",
      );
    }
    return { type: "success", url: result.url };
  }
  return { type: publicResultType(result.type) };
}

/* Android polyfill for ASWebAuthenticationSession flow, adapted from upstream. */

function authSessionIsNativelySupported(): boolean {
  return Platform.OS !== "android";
}

type Subscription = { remove: () => void };

let redirectSubscription: Subscription | null = null;
let onWebBrowserCloseAndroid: null | (() => void) = null;
let isAppStateAvailable: boolean = AppState.currentState !== null;

function notifyWebBrowserClosedAndroid() {
  onWebBrowserCloseAndroid?.();
}

function onAppStateChangeAndroid(
  state: AppStateStatus,
  canDismissBrowser: boolean,
) {
  if (!isAppStateAvailable) {
    isAppStateAvailable = true;
    return;
  }
  if (state === "active" && canDismissBrowser && onWebBrowserCloseAndroid) {
    onWebBrowserCloseAndroid();
  }
}

async function openBrowserAndWaitAndroidAsync(
  startUrl: string,
  browserParams: AuthSessionOpenOptions = {},
): Promise<WebBrowserResult> {
  let browserOpened = false;
  const appStateChangedToActive = new Promise<void>((resolve) => {
    onWebBrowserCloseAndroid = resolve;
  });
  const stateChangeSubscription = AppState.addEventListener("change", (state) =>
    onAppStateChangeAndroid(
      state,
      browserParams.additionalHeaderFields == null || browserOpened,
    ),
  );

  let result: WebBrowserResult = { type: WebBrowserResultType.CANCEL };
  let type: WebBrowserResultType | null = null;

  try {
    ({ type } = await openBrowserAsync(startUrl, browserParams));
    browserOpened = type === WebBrowserResultType.OPENED;
  } catch (error) {
    stateChangeSubscription.remove();
    onWebBrowserCloseAndroid = null;
    throw error;
  }

  if (type === WebBrowserResultType.OPENED) {
    await appStateChangedToActive;
    result = { type: WebBrowserResultType.DISMISS };
  }

  stateChangeSubscription.remove();
  onWebBrowserCloseAndroid = null;
  return result;
}

async function openAuthSessionPolyfillAsync(
  startUrl: string,
  returnUrl?: string | null,
  browserParams: AuthSessionOpenOptions = {},
): Promise<WebBrowserAuthSessionResult> {
  if (redirectSubscription) {
    throw new Error(
      "The WebBrowser's auth session is in an invalid state with a redirect handler set when it should not be",
    );
  }
  if (onWebBrowserCloseAndroid) {
    throw new Error(
      "WebBrowser is already open, only one can be open at a time",
    );
  }

  let browserPromise: Promise<WebBrowserResult> | undefined;
  try {
    if (Platform.OS === "android") {
      browserPromise = openBrowserAndWaitAndroidAsync(startUrl, browserParams);
      const redirectPromise = waitForRedirectAsync(returnUrl);
      const browserResult = await Promise.race([
        browserPromise,
        redirectPromise,
      ]);
      if (browserResult.type === "success") {
        return browserResult;
      }
      const redirectResult = await Promise.race([
        redirectPromise,
        sleep(100).then((): null => null),
      ]);
      return redirectResult ?? browserResult;
    }
    return await Promise.race([
      openBrowserAsync(startUrl, browserParams),
      waitForRedirectAsync(returnUrl),
    ]);
  } finally {
    if (Platform.OS === "android") {
      if (browserParams.additionalHeaderFields != null) {
        await Promise.resolve(
          nativeWebBrowser.cancelPendingBrowserOpen(),
        ).catch(() => {});
      }
      notifyWebBrowserClosedAndroid();
      await browserPromise?.catch(() => {});
    }
    void nativeWebBrowser.dismissBrowser().catch(() => {});
    stopWaitingForRedirect();
  }
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function stopWaitingForRedirect() {
  if (!redirectSubscription) {
    throw new Error(
      "The WebBrowser auth session is in an invalid state with no redirect handler when one should be set",
    );
  }
  redirectSubscription.remove();
  redirectSubscription = null;
}

function waitForRedirectAsync(
  returnUrl?: string | null,
): Promise<WebBrowserRedirectResult> {
  return new Promise((resolve) => {
    const redirectHandler = (event: RedirectEvent) => {
      if (returnUrl && event.url.startsWith(returnUrl)) {
        resolve({ url: event.url, type: "success" });
      }
    };
    redirectSubscription = Linking.addEventListener("url", redirectHandler);
  });
}
