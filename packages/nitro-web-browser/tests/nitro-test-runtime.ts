type HybridClassRegistry = Map<string, object>

const registry: HybridClassRegistry = new Map()

export function registerHybridClassForTests<T extends object>(name: string, value: T): T {
  registry.set(name, value)
  return value
}


export type TestAppState = 'active' | 'background' | 'inactive' | 'unknown' | 'extension'

interface WebBrowserEventHarness {
  currentAppState: TestAppState | undefined
  redirectListeners: Set<(event: { url: string }) => void>
  appStateListeners: Set<(state: TestAppState) => void>
  native: {
    getCurrentAppState: () => TestAppState | undefined
    addOnAppStateChangedListener: (listener: (state: TestAppState) => void) => { remove: () => boolean }
    addOnRedirectUrlListener: (listener: (event: { url: string }) => void) => { remove: () => boolean }
  }
}

export const webBrowserEventHarness: WebBrowserEventHarness = {
  currentAppState: 'active',
  redirectListeners: new Set<(event: { url: string }) => void>(),
  appStateListeners: new Set<(state: TestAppState) => void>(),
  native: {
    getCurrentAppState: (): TestAppState | undefined => webBrowserEventHarness.currentAppState,
    addOnAppStateChangedListener(listener: (state: TestAppState) => void) {
      webBrowserEventHarness.appStateListeners.add(listener)
      return { remove: () => webBrowserEventHarness.appStateListeners.delete(listener) }
    },
    addOnRedirectUrlListener(listener: (event: { url: string }) => void) {
      webBrowserEventHarness.redirectListeners.add(listener)
      return { remove: () => webBrowserEventHarness.redirectListeners.delete(listener) }
    },
  },
}

const proxy = {
  version: '1.0.0-alpha.nightly.137.gd4793c40b8b8',
  buildType: 'debug',
  getHybridClass<T extends object>(name: string): T {
    const value = registry.get(name)
    if (value === undefined) {
      class UnimplementedTestHybridObject {}
      registry.set(name, UnimplementedTestHybridObject)
      return UnimplementedTestHybridObject as T
    }
    return value as T
  },
  hasHybridClass(name: string): boolean {
    return registry.has(name)
  },
  isHybridObject(object: object): boolean {
    return object != null
  },
  getAllHybridClassNames(): string[] {
    return [...registry.keys()]
  },
  box<T>(value: T): T {
    return value
  },
  hasNativeState(): boolean {
    return false
  },
  updateMemorySize<T>(value: T): T {
    return value
  },
  createNativeArrayBuffer(size: number): ArrayBuffer {
    return new ArrayBuffer(size)
  },
  debug_getTotalAllocatedHybridObjects(): number {
    return 0
  },
}

Object.defineProperty(globalThis, 'NitroModulesProxy', {
  value: proxy,
  configurable: true,
})
