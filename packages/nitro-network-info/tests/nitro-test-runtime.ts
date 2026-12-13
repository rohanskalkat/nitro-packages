// Preloads for every package run in the same process during repository-wide
// test runs, so shared state lives on globalThis exactly once. The hybrid
// registry itself is created by nitro-compat's runtime; this module reuses it.
import { registerHybridClassForTests } from '../../nitro-compat/tests/nitro-test-runtime'

export { registerHybridClassForTests }

export interface TestNetworkState {
  type: string
  isConnected: boolean
  isInternetReachable: boolean
}

export interface NetworkInfoHarness {
  initializeCalls: number
  networkState: TestNetworkState
  networkStateError: Error | undefined
  ipAddress: string
  ipAddressError: Error | undefined
  airplaneMode: boolean
  airplaneModeError: Error | undefined
  stateListeners: Set<(state: TestNetworkState) => void>
  native: {
    initialize: () => void
    getNetworkState: () => Promise<TestNetworkState>
    getIpAddress: () => Promise<string>
    isAirplaneModeEnabled: () => Promise<boolean>
    addOnNetworkStateChangedListener: (
      listener: (state: TestNetworkState) => void,
    ) => { remove: () => boolean }
  }
}

declare global {
  var __nitroTestNetworkInfoHarness: NetworkInfoHarness | undefined
  var __nitroTestHybridRegistry: Map<string, object> | undefined
}

export const networkInfoHarness: NetworkInfoHarness = (globalThis.__nitroTestNetworkInfoHarness ??= {
  initializeCalls: 0,
  networkState: { type: 'WIFI', isConnected: true, isInternetReachable: true },
  networkStateError: undefined,
  ipAddress: '192.168.1.42',
  ipAddressError: undefined,
  airplaneMode: false,
  airplaneModeError: undefined,
  stateListeners: new Set<(state: TestNetworkState) => void>(),
  native: {
    initialize() {
      networkInfoHarness.initializeCalls += 1
      networkInfoHarness.stateListeners.clear()
    },
    async getNetworkState(): Promise<TestNetworkState> {
      if (networkInfoHarness.networkStateError !== undefined) {
        throw networkInfoHarness.networkStateError
      }
      return networkInfoHarness.networkState
    },
    async getIpAddress(): Promise<string> {
      if (networkInfoHarness.ipAddressError !== undefined) {
        throw networkInfoHarness.ipAddressError
      }
      return networkInfoHarness.ipAddress
    },
    async isAirplaneModeEnabled(): Promise<boolean> {
      if (networkInfoHarness.airplaneModeError !== undefined) {
        throw networkInfoHarness.airplaneModeError
      }
      return networkInfoHarness.airplaneMode
    },
    addOnNetworkStateChangedListener(listener: (state: TestNetworkState) => void) {
      networkInfoHarness.stateListeners.add(listener)
      return { remove: () => networkInfoHarness.stateListeners.delete(listener) }
    },
  },
})

export function resetNetworkInfoHarness() {
  networkInfoHarness.initializeCalls = 0
  networkInfoHarness.networkState = { type: 'WIFI', isConnected: true, isInternetReachable: true }
  networkInfoHarness.networkStateError = undefined
  networkInfoHarness.ipAddress = '192.168.1.42'
  networkInfoHarness.ipAddressError = undefined
  networkInfoHarness.airplaneMode = false
  networkInfoHarness.airplaneModeError = undefined
  networkInfoHarness.stateListeners.clear()
}

// Platform.OS reads the hybrid class named 'core.Platform'. Another package's
// preload may already have registered it (web-browser uses 'android'), so this
// reuses the existing object instead of clobbering the registration. Tests
// mutate `OS` and must restore the previous value afterwards.
const hybridRegistry = (globalThis.__nitroTestHybridRegistry ??= new Map<string, object>())
const registeredPlatform = hybridRegistry.get('core.Platform')
export const platformHarness: { OS: 'ios' | 'android' } =
  registeredPlatform !== undefined
    ? (registeredPlatform as { OS: 'ios' | 'android' })
    : registerHybridClassForTests('core.Platform', { OS: 'ios' })
