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

declare global {
  var __nitroTestHybridRegistry: HybridClassRegistry | undefined;
  var __nitroTestCompatHarness: CompatEventHarness | undefined;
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

export const compatEventHarness: CompatEventHarness =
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
        compatEventHarness.initializeCalls += 1;
        compatEventHarness.appStateListeners.clear();
        compatEventHarness.memoryWarningListeners.clear();
        compatEventHarness.urlListeners.clear();
      },
      getCurrentAppState: (): TestAppState | undefined =>
        compatEventHarness.currentAppState,
      addOnAppStateChangedListener(listener: (state: TestAppState) => void) {
        const entry: AppStateListenerEntry = { listener };
        compatEventHarness.appStateListeners.add(entry);
        return {
          remove: () => {
            compatEventHarness.appStateListeners.delete(entry);
          },
        };
      },
      addOnMemoryWarningListener(listener: () => void) {
        const entry: MemoryWarningListenerEntry = { listener };
        compatEventHarness.memoryWarningListeners.add(entry);
        return {
          remove: () => {
            compatEventHarness.memoryWarningListeners.delete(entry);
          },
        };
      },
      async getInitialURL(): Promise<string | undefined> {
        if (compatEventHarness.initialUrlError !== undefined) {
          throw compatEventHarness.initialUrlError;
        }
        return compatEventHarness.initialUrl;
      },
      addOnUrlListener(listener: (event: { url: string }) => void) {
        const entry: UrlListenerEntry = { listener };
        compatEventHarness.urlListeners.add(entry);
        return {
          remove: () => {
            compatEventHarness.urlListeners.delete(entry);
          },
        };
      },
      async openURL(url: string): Promise<void> {
        if (compatEventHarness.openUrlError !== undefined) {
          throw compatEventHarness.openUrlError;
        }
        compatEventHarness.openedUrls.push(url);
      },
      async canOpenURL(url: string): Promise<boolean> {
        return compatEventHarness.canOpenUrlHandler(url);
      },
      async openSettings(): Promise<void> {
        if (compatEventHarness.openSettingsError !== undefined) {
          throw compatEventHarness.openSettingsError;
        }
        compatEventHarness.openSettingsCalls += 1;
      },
    },
  });

export function resetCompatHarness() {
  compatEventHarness.initializeCalls = 0;
  compatEventHarness.currentAppState = "active";
  compatEventHarness.initialUrl = undefined;
  compatEventHarness.initialUrlError = undefined;
  compatEventHarness.openedUrls.length = 0;
  compatEventHarness.openUrlError = undefined;
  compatEventHarness.openSettingsCalls = 0;
  compatEventHarness.openSettingsError = undefined;
  compatEventHarness.canOpenUrlHandler = () => true;
  compatEventHarness.urlListeners.clear();
  compatEventHarness.appStateListeners.clear();
  compatEventHarness.memoryWarningListeners.clear();
}

export function installNitroModulesProxyForTests() {
  if ("NitroModulesProxy" in globalThis) return;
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

installNitroModulesProxyForTests();
