type HybridClassRegistry = Map<string, object>;

export type TestAppState =
  "active" | "background" | "inactive" | "unknown" | "extension";

// Native code keys each registration by a unique subscription entry, so the
// same callback registered twice yields two independent subscriptions.
export interface AppStateListenerEntry {
  listener: (state: TestAppState) => void;
}
export interface MemoryWarningListenerEntry {
  listener: () => void;
}
export interface UrlListenerEntry {
  listener: (event: { url: string }) => void;
}

export interface CompatEventHarness {
  initializeCalls: number;
  currentAppState: TestAppState | undefined;
  initialUrl: string | undefined;
  initialUrlError: Error | undefined;
  openedUrls: string[];
  openUrlError: Error | undefined;
  openSettingsCalls: number;
  openSettingsError: Error | undefined;
  canOpenUrlHandler: (url: string) => boolean;
  urlListeners: Set<UrlListenerEntry>;
  appStateListeners: Set<AppStateListenerEntry>;
  memoryWarningListeners: Set<MemoryWarningListenerEntry>;
  native: {
    initialize: () => void;
    getCurrentAppState: () => TestAppState | undefined;
    addOnAppStateChangedListener: (listener: (state: TestAppState) => void) => {
      remove: () => void;
    };
    addOnMemoryWarningListener: (listener: () => void) => {
      remove: () => void;
    };
    getInitialURL: () => Promise<string | undefined>;
    addOnUrlListener: (listener: (event: { url: string }) => void) => {
      remove: () => void;
    };
    openURL: (url: string) => Promise<void>;
    canOpenURL: (url: string) => Promise<boolean>;
    openSettings: () => Promise<void>;
  };
}

export interface RegisteredTestView {
  type: string;
  factory: unknown;
  propSetters: unknown;
}

declare global {
  var __nitroTestHybridRegistry: HybridClassRegistry | undefined;
  var __nitroTestCompatHarness: CompatEventHarness | undefined;
  var __nitroTestWebBrowserHarness: WebBrowserEventHarness | undefined;
  var __nitroTestViewRegistry: Map<string, RegisteredTestView> | undefined;
}

// Preloads for every package run in the same process during repository-wide
// test runs, so the registry and compat harness are shared through globalThis and
// installed once regardless of preload order.
const registry: HybridClassRegistry = (globalThis.__nitroTestHybridRegistry ??=
  new Map());

export function registerHybridClassForTests<T extends object>(
  name: string,
  value: T,
): T {
  registry.set(name, value);
  return value;
}

export function hasHybridClassForTests(name: string): boolean {
  return registry.has(name);
}

export const sharedCompatHarness: CompatEventHarness =
  (globalThis.__nitroTestCompatHarness ??= {
    initializeCalls: 0,
    currentAppState: "active",
    initialUrl: undefined,
    initialUrlError: undefined,
    openedUrls: [],
    openUrlError: undefined,
    openSettingsCalls: 0,
    openSettingsError: undefined,
    canOpenUrlHandler: () => true,
    urlListeners: new Set<UrlListenerEntry>(),
    appStateListeners: new Set<AppStateListenerEntry>(),
    memoryWarningListeners: new Set<MemoryWarningListenerEntry>(),
    native: {
      initialize() {
        sharedCompatHarness.initializeCalls += 1;
        sharedCompatHarness.appStateListeners.clear();
        sharedCompatHarness.memoryWarningListeners.clear();
        sharedCompatHarness.urlListeners.clear();
      },
      getCurrentAppState: (): TestAppState | undefined =>
        sharedCompatHarness.currentAppState,
      addOnAppStateChangedListener(listener: (state: TestAppState) => void) {
        const entry: AppStateListenerEntry = { listener };
        sharedCompatHarness.appStateListeners.add(entry);
        return {
          remove: () => {
            sharedCompatHarness.appStateListeners.delete(entry);
          },
        };
      },
      addOnMemoryWarningListener(listener: () => void) {
        const entry: MemoryWarningListenerEntry = { listener };
        sharedCompatHarness.memoryWarningListeners.add(entry);
        return {
          remove: () => {
            sharedCompatHarness.memoryWarningListeners.delete(entry);
          },
        };
      },
      async getInitialURL(): Promise<string | undefined> {
        if (sharedCompatHarness.initialUrlError !== undefined) {
          throw sharedCompatHarness.initialUrlError;
        }
        return sharedCompatHarness.initialUrl;
      },
      addOnUrlListener(listener: (event: { url: string }) => void) {
        const entry: UrlListenerEntry = { listener };
        sharedCompatHarness.urlListeners.add(entry);
        return {
          remove: () => {
            sharedCompatHarness.urlListeners.delete(entry);
          },
        };
      },
      async openURL(url: string): Promise<void> {
        if (sharedCompatHarness.openUrlError !== undefined) {
          throw sharedCompatHarness.openUrlError;
        }
        sharedCompatHarness.openedUrls.push(url);
      },
      async canOpenURL(url: string): Promise<boolean> {
        return sharedCompatHarness.canOpenUrlHandler(url);
      },
      async openSettings(): Promise<void> {
        if (sharedCompatHarness.openSettingsError !== undefined) {
          throw sharedCompatHarness.openSettingsError;
        }
        sharedCompatHarness.openSettingsCalls += 1;
      },
    },
  });

interface WebBrowserEventHarness {
  initializeCalls: number;
  currentAppState: TestAppState | undefined;
  readonly redirectListeners: Set<UrlListenerEntry>;
  readonly appStateListeners: Set<AppStateListenerEntry>;
  native: {
    initialize: () => void;
  };
}

export const webBrowserEventHarness: WebBrowserEventHarness =
  (globalThis.__nitroTestWebBrowserHarness ??= {
    initializeCalls: 0,
    get currentAppState(): TestAppState | undefined {
      return sharedCompatHarness.currentAppState;
    },
    set currentAppState(value: TestAppState | undefined) {
      sharedCompatHarness.currentAppState = value;
    },
    get redirectListeners() {
      return sharedCompatHarness.urlListeners;
    },
    get appStateListeners() {
      return sharedCompatHarness.appStateListeners;
    },
    native: {
      initialize() {
        webBrowserEventHarness.initializeCalls += 1;
      },
    },
  });

if (!("NitroModulesProxy" in globalThis)) installProxy();

function installProxy() {
  const proxy = {
    version: "1.0.0-alpha.nightly.137.gd4793c40b8b8",
    buildType: "debug",
    getHybridClass<T extends object>(name: string): T {
      const value = registry.get(name);
      if (value === undefined) {
        class UnimplementedTestHybridObject {}
        registry.set(name, UnimplementedTestHybridObject);
        return UnimplementedTestHybridObject as T;
      }
      return value as T;
    },
    hasHybridClass(name: string): boolean {
      return registry.has(name);
    },
    isHybridObject(object: object): boolean {
      return object != null;
    },
    getAllHybridClassNames(): string[] {
      return [...registry.keys()];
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
