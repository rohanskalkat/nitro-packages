// Preloads for every package run in the same process during repository-wide
// test runs, so shared state lives on globalThis exactly once. The hybrid
// registry itself is created by nitro-compat's preload; this module only uses
// the global map so it stays correct regardless of preload order.
const hybridRegistry: Map<string, object> =
  (globalThis.__nitroTestHybridRegistry ??= new Map());

export function registerHybridClassForTests<T extends object>(
  name: string,
  value: T,
): T {
  hybridRegistry.set(name, value);
  return value;
}

declare global {
  var __nitroTestHybridRegistry: Map<string, object> | undefined;
  var __nitroTestWebViewInstances: TestWebView[] | undefined;
}

/**
 * Installs the `nitro-core` proxy expected by generated `.cjs` modules. Without
 * it, importing a spec (or `src/index.ts`) in a standalone test run fails with
 * "Nitro Modules must be installed before importing nitro-core". Idempotent so
 * preloads stay correct regardless of bunfig.toml preload order.
 */
export function installNitroModulesProxyForTests() {
  if ("NitroModulesProxy" in globalThis) return;
  const proxy = {
    version: "1.0.0-alpha.nightly.137.gd4793c40b8b8",
    buildType: "debug",
    getHybridClass<T extends object>(name: string): T {
      const value = hybridRegistry.get(name);
      if (value === undefined) {
        class UnimplementedTestHybridObject {}
        hybridRegistry.set(name, UnimplementedTestHybridObject);
        return UnimplementedTestHybridObject as T;
      }
      return value as T;
    },
    hasHybridClass(name: string): boolean {
      return hybridRegistry.has(name);
    },
    isHybridObject(object: object): boolean {
      return object != null;
    },
    getAllHybridClassNames(): string[] {
      return [...hybridRegistry.keys()];
    },
    box<T>(value: T): T {
      return value;
    },
    hasNativeState(): boolean {
      return false;
    },
    updateMemorySize<T>(value: T): T {
      return value;
    },
    createNativeArrayBuffer(size: number): ArrayBuffer {
      return new ArrayBuffer(size);
    },
    debug_getTotalAllocatedHybridObjects(): number {
      return 0;
    },
  };

  Object.defineProperty(globalThis, "NitroModulesProxy", {
    value: proxy,
    configurable: true,
  });
}

installNitroModulesProxyForTests();

export interface TestNavigationState {
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
}

/**
 * Test double for the native `webview.WebView` hybrid class. It records the
 * imperative calls the component makes and lets tests drive navigation events
 * the way the platform WebView clients do.
 */
export class TestWebView {
  uri?: string;
  html?: string;
  baseUrl?: string;
  javaScriptEnabled = true;
  allowsBackForwardNavigationGestures = false;

  url = "";
  title = "";
  loading = false;
  canGoBack = false;
  canGoForward = false;

  goBackCalls = 0;
  goForwardCalls = 0;
  reloadCalls = 0;
  stopLoadingCalls = 0;
  disposeCalls = 0;
  afterUpdateCalls = 0;
  onLoadStart?: (state: TestNavigationState) => void;
  onLoadEnd?: (state: TestNavigationState) => void;
  onError?: (error: {
    url: string;
    description: string;
    code: number;
    kind: string;
  }) => void;
  onNavigationStateChange?: (state: TestNavigationState) => void;
  evaluateJavaScriptHandler: (script: string) => Promise<string> = () =>
    Promise.resolve("null");

  goBack() {
    this.goBackCalls += 1;
  }
  goForward() {
    this.goForwardCalls += 1;
  }
  reload() {
    this.reloadCalls += 1;
  }
  stopLoading() {
    this.stopLoadingCalls += 1;
  }
  afterUpdate() {
    this.afterUpdateCalls += 1;
  }
  dispose() {
    this.disposeCalls += 1;
    this.stopLoading();
  }
  evaluateJavaScript(script: string): Promise<string> {
    return this.evaluateJavaScriptHandler(script);
  }
  setOnLoadStart(callback?: (state: TestNavigationState) => void) {
    this.onLoadStart = callback;
  }
  setOnLoadEnd(callback?: (state: TestNavigationState) => void) {
    this.onLoadEnd = callback;
  }
  setOnError(
    callback?: (error: {
      url: string;
      description: string;
      code: number;
      kind: string;
    }) => void,
  ) {
    this.onError = callback;
  }
  setOnNavigationStateChange(callback?: (state: TestNavigationState) => void) {
    this.onNavigationStateChange = callback;
  }

  /** Simulates the native navigation lifecycle for a test. */
  emitNavigation(state: Partial<TestNavigationState>) {
    Object.assign(this, state);
    const snapshot: TestNavigationState = {
      url: this.url,
      title: this.title,
      loading: this.loading,
      canGoBack: this.canGoBack,
      canGoForward: this.canGoForward,
    };
    this.onNavigationStateChange?.(snapshot);
    if (this.loading) this.onLoadStart?.(snapshot);
    else this.onLoadEnd?.(snapshot);
  }

  constructor() {
    webViewInstances.push(this);
  }
}

export const webViewInstances: TestWebView[] =
  (globalThis.__nitroTestWebViewInstances ??= []);

export function resetWebViewHarness(): void {
  webViewInstances.length = 0;
}
