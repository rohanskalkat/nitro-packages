import { Android, iOS, type HybridObject } from "nitro-core";

export * from "#nitro/WebBrowser";

export type NativeWebBrowserResultType =
  "cancel" | "dismiss" | "opened" | "locked";
export type NativeWebBrowserAuthSessionResultType =
  "success" | "cancel" | "dismiss";
export type NativeWebBrowserPresentationStyle =
  | "fullScreen"
  | "pageSheet"
  | "formSheet"
  | "currentContext"
  | "overFullScreen"
  | "overCurrentContext"
  | "popover"
  | "automatic";
export type NativeWebBrowserDismissButtonStyle = "done" | "close" | "cancel";

export interface NativeWebBrowserOpenOptions {
  additionalHeaderFields?: Record<string, string>;
  toolbarColor?: number;
  secondaryToolbarColor?: number;
  browserPackage?: string;
  showTitle?: boolean;
  enableDefaultShareMenuItem?: boolean;
  enableBarCollapsing?: boolean;
  showInRecents?: boolean;
  createTask?: boolean;
  useProxyActivity?: boolean;
  controlsColor?: number;
  dismissButtonStyle?: NativeWebBrowserDismissButtonStyle;
  readerMode?: boolean;
  presentationStyle?: NativeWebBrowserPresentationStyle;
  preferEphemeralSession?: boolean;
  preferUniversalLinks?: boolean;
}

export interface NativeWebBrowserResult {
  type: NativeWebBrowserResultType;
}

export interface NativeWebBrowserAuthSessionResult {
  type: NativeWebBrowserAuthSessionResultType;
  url?: string;
  error?: string;
}

export interface NativeWebBrowserCustomTabsResults {
  defaultBrowserPackage?: string;
  preferredBrowserPackage?: string;
  browserPackages: string[];
  servicePackages: string[];
}

export interface NativeServiceActionResult {
  servicePackage?: string;
}

/** Native browser boundary used by the public TypeScript facade. */
@Android({
  language: "kotlin",
  implementation: { className: "HybridWebBrowser" },
})
@iOS({
  language: "swift",
  implementation: { className: "HybridWebBrowser" },
})
export declare class WebBrowser extends HybridObject {
  static initialize(): void;
  static warmUpAsync(
    browserPackage?: string,
  ): Promise<NativeServiceActionResult>;
  static coolDownAsync(
    browserPackage?: string,
  ): Promise<NativeServiceActionResult>;
  static mayInitWithUrlAsync(
    url: string,
    browserPackage?: string,
  ): Promise<NativeServiceActionResult>;
  static getCustomTabsSupportingBrowsersAsync(): Promise<NativeWebBrowserCustomTabsResults>;
  static openBrowserAsync(
    url: string,
    options?: NativeWebBrowserOpenOptions,
  ): Promise<NativeWebBrowserResult>;
  static dismissBrowser(): Promise<NativeWebBrowserResult>;
  static openAuthSessionAsync(
    authUrl: string,
    redirectUrl?: string,
    options?: NativeWebBrowserOpenOptions,
  ): Promise<NativeWebBrowserAuthSessionResult>;
  static dismissAuthSession(): void;
  static cancelPendingBrowserOpen(): Promise<void>;
  static isRedirectUrlRegistered(url: string): boolean;
}
