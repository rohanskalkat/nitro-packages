type HybridClassRegistry = Map<string, object>;

export type TestAppState =
  "active" | "background" | "inactive" | "unknown" | "extension";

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
  urlListeners: Set<(event: { url: string }) => void>;
  appStateListeners: Set<(state: TestAppState) => void>;
  memoryWarningListeners: Set<() => void>;
  native: {
    initialize: () => void;
    getCurrentAppState: () => TestAppState | undefined;
    addOnAppStateChangedListener: (listener: (state: TestAppState) => void) => {
      remove: () => boolean;
    };
    addOnMemoryWarningListener: (listener: () => void) => {
      remove: () => boolean;
    };
    getInitialURL: () => Promise<string | undefined>;
    addOnUrlListener: (listener: (event: { url: string }) => void) => {
      remove: () => boolean;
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
    urlListeners: new Set<(event: { url: string }) => void>(),
    appStateListeners: new Set<(state: TestAppState) => void>(),
    memoryWarningListeners: new Set<() => void>(),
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
        sharedCompatHarness.appStateListeners.add(listener);
        return {
          remove: () => sharedCompatHarness.appStateListeners.delete(listener),
        };
      },
      addOnMemoryWarningListener(listener: () => void) {
        sharedCompatHarness.memoryWarningListeners.add(listener);
        return {
          remove: () =>
            sharedCompatHarness.memoryWarningListeners.delete(listener),
        };
      },
      async getInitialURL(): Promise<string | undefined> {
        if (sharedCompatHarness.initialUrlError !== undefined) {
          throw sharedCompatHarness.initialUrlError;
        }
        return sharedCompatHarness.initialUrl;
      },
      addOnUrlListener(listener: (event: { url: string }) => void) {
        sharedCompatHarness.urlListeners.add(listener);
        return {
          remove: () => sharedCompatHarness.urlListeners.delete(listener),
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
  currentAppState: TestAppState | undefined;
  readonly redirectListeners: Set<(event: { url: string }) => void>;
  readonly appStateListeners: Set<(state: TestAppState) => void>;
  native: Record<string, never>;
}

export const webBrowserEventHarness: WebBrowserEventHarness = {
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
  native: {},
};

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
