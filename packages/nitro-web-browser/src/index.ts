import { NativeWebBrowser } from "./native";

export {
  openAuthSessionAsync,
  openBrowserAsync,
  coolDownAsync,
  dismissAuthSession,
  dismissBrowser,
  getCustomTabsSupportingBrowsersAsync,
  mayInitWithUrlAsync,
  maybeCompleteAuthSession,
  warmUpAsync,
} from "./WebBrowser";
export {
  type AuthSessionOpenOptions,
  type RedirectEvent,
  type ServiceActionResult,
  type WebBrowserAuthSessionResult,
  type WebBrowserCompleteAuthSessionOptions,
  type WebBrowserCompleteAuthSessionResult,
  type WebBrowserCoolDownResult,
  type WebBrowserCustomTabsResults,
  type WebBrowserMayInitWithUrlResult,
  type WebBrowserOpenOptions,
  WebBrowserPresentationStyle,
  type WebBrowserRedirectResult,
  type WebBrowserResult,
  WebBrowserResultType,
  type WebBrowserWarmUpResult,
  type WebBrowserWindowFeatures,
} from "./WebBrowser.types";

// Clears pending browser state when JavaScript reloads.
NativeWebBrowser.initialize();
