import { describe, expect, it } from 'nitro-ui-harness'
import { Platform } from 'nitro-ui-core'
import {
  addNetworkStateListener,
  getIpAddressAsync,
  getNetworkStateAsync,
  isAirplaneModeEnabledAsync,
  useNetworkState,
  NetworkStateType,
} from 'nitro-network-info'

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

const VALID_TYPES = new Set<string>([
  NetworkStateType.NONE,
  NetworkStateType.UNKNOWN,
  NetworkStateType.CELLULAR,
  NetworkStateType.WIFI,
  NetworkStateType.BLUETOOTH,
  NetworkStateType.ETHERNET,
  NetworkStateType.WIMAX,
  NetworkStateType.VPN,
  NetworkStateType.OTHER,
])

describe('nitro-network-info native integration', () => {
  it('resolves a valid network state', async () => {
    const state = await getNetworkStateAsync()
    expect(VALID_TYPES.has(state.type ?? '')).toBe(true)
    expect(typeof state.isConnected).toBe('boolean')
    expect(typeof state.isInternetReachable).toBe('boolean')
    // Simulators and emulators ship with connectivity.
    expect(state.isConnected).toBe(true)
  })

  it('resolves an IPv4 address or the 0.0.0.0 fallback', async () => {
    const ip = await getIpAddressAsync()
    expect(ip).toMatch(/^(\d{1,3}\.){3}\d{1,3}$/)
  })

  it('returns a dual-shape subscription and registers listeners without crashing', async () => {
    const events: string[] = []
    const subscription = addNetworkStateListener((state) => {
      events.push(state.type ?? 'undefined')
    })
    // The subscription is both the unsubscribe function TanStack's
    // onlineManager consumes and an expo-style { remove() } handle.
    expect(typeof subscription).toBe('function')
    expect(typeof subscription.remove).toBe('function')
    // Registration itself does not emit; only changes do. Register and
    // remove must both succeed without crashing the native monitor.
    await sleep(250)
    subscription()
  })

  it('supports subscription.remove() and is idempotent on repeat removal', async () => {
    const subscription = addNetworkStateListener(() => {})
    subscription.remove()
    subscription.remove()
    subscription()
  })

  it('resolves isAirplaneModeEnabledAsync on Android only', async () => {
    if (Platform.OS === 'android') {
      await expect(isAirplaneModeEnabledAsync()).resolves.toBe(false)
    } else {
      await expect(isAirplaneModeEnabledAsync()).rejects.toThrow(/available/)
    }
  })

  it('exposes the useNetworkState hook', () => {
    expect(typeof useNetworkState).toBe('function')
  })
})
