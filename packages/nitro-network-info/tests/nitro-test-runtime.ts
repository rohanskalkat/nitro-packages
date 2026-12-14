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

export interface TestNetworkState {
  type: string;
  isConnected: boolean;
  isInternetReachable: boolean;
}

export interface StateListenerEntry {
  listener: (state: TestNetworkState) => void;
}

export interface NetworkInfoHarness {
  initializeCalls: number;
  airplaneModeCalls: number;
  listenerRemoveCalls: number;
  networkState: TestNetworkState;
  networkStateError: Error | undefined;
  ipAddress: string;
  ipAddressError: Error | undefined;
  airplaneMode: boolean;
  airplaneModeError: Error | undefined;
  stateListeners: Set<StateListenerEntry>;
  native: {
    initialize: () => void;
    getNetworkState: () => Promise<TestNetworkState>;
    getIpAddress: () => Promise<string>;
    isAirplaneModeEnabled: () => Promise<boolean>;
    addOnNetworkStateChangedListener: (
      listener: (state: TestNetworkState) => void,
    ) => { remove: () => void };
  };
}

declare global {
  var __nitroTestNetworkInfoHarness: NetworkInfoHarness | undefined;
  var __nitroTestHybridRegistry: Map<string, object> | undefined;
}

export const networkInfoHarness: NetworkInfoHarness =
  (globalThis.__nitroTestNetworkInfoHarness ??= {
    initializeCalls: 0,
    airplaneModeCalls: 0,
    listenerRemoveCalls: 0,
    networkState: {
      type: "WIFI",
      isConnected: true,
      isInternetReachable: true,
    },
    networkStateError: undefined,
    ipAddress: "192.168.1.42",
    ipAddressError: undefined,
    airplaneMode: false,
    airplaneModeError: undefined,
    stateListeners: new Set<StateListenerEntry>(),
    native: {
      initialize() {
        networkInfoHarness.initializeCalls += 1;
        networkInfoHarness.stateListeners.clear();
      },
      async getNetworkState(): Promise<TestNetworkState> {
        if (networkInfoHarness.networkStateError !== undefined) {
          throw networkInfoHarness.networkStateError;
        }
        return networkInfoHarness.networkState;
      },
      async getIpAddress(): Promise<string> {
        if (networkInfoHarness.ipAddressError !== undefined) {
          throw networkInfoHarness.ipAddressError;
        }
        return networkInfoHarness.ipAddress;
      },
      async isAirplaneModeEnabled(): Promise<boolean> {
        networkInfoHarness.airplaneModeCalls += 1;
        if (networkInfoHarness.airplaneModeError !== undefined) {
          throw networkInfoHarness.airplaneModeError;
        }
        return networkInfoHarness.airplaneMode;
      },
      // Native code keys each registration by a unique subscription, so the same
      // callback registered twice yields two independent subscriptions.
      addOnNetworkStateChangedListener(
        listener: (state: TestNetworkState) => void,
      ) {
        const entry: StateListenerEntry = { listener };
        networkInfoHarness.stateListeners.add(entry);
        return {
          remove: () => {
            networkInfoHarness.listenerRemoveCalls += 1;
            networkInfoHarness.stateListeners.delete(entry);
          },
        };
      },
    },
  });

export function resetNetworkInfoHarness() {
  networkInfoHarness.initializeCalls = 0;
  networkInfoHarness.airplaneModeCalls = 0;
  networkInfoHarness.listenerRemoveCalls = 0;
  networkInfoHarness.networkState = {
    type: "WIFI",
    isConnected: true,
    isInternetReachable: true,
  };
  networkInfoHarness.networkStateError = undefined;
  networkInfoHarness.ipAddress = "192.168.1.42";
  networkInfoHarness.ipAddressError = undefined;
  networkInfoHarness.airplaneMode = false;
  networkInfoHarness.airplaneModeError = undefined;
  networkInfoHarness.stateListeners.clear();
}

// Platform.select reads the hybrid class named 'core.Platform'. Another
// package's preload may already have registered it (web-browser uses
// 'android') or may re-register it later, so the harness resolves the current
// registration on every access instead of capturing one object at import.
function isPlatformRegistration(
  value: object,
): value is { OS: "ios" | "android" } {
  return "OS" in value && (value.OS === "ios" || value.OS === "android");
}

function registeredPlatform(): { OS: "ios" | "android" } {
  const value = hybridRegistry.get("core.Platform");
  if (value === undefined || !isPlatformRegistration(value)) {
    throw new Error("test hybrid 'core.Platform' is not registered");
  }
  return value;
}

if (!hybridRegistry.has("core.Platform")) {
  registerHybridClassForTests("core.Platform", { OS: "ios" });
}

export const platformHarness = {
  get OS(): "ios" | "android" {
    return registeredPlatform().OS;
  },
  set OS(os: "ios" | "android") {
    registeredPlatform().OS = os;
  },
};
