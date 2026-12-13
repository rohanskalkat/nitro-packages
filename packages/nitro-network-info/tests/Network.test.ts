import { describe, expect, it } from 'bun:test'
import { networkInfoHarness, platformHarness, resetNetworkInfoHarness } from './nitro-test-runtime'
import type { TestNetworkState } from './nitro-test-runtime'

function emitNetworkState(state: TestNetworkState) {
  for (const listener of [...networkInfoHarness.stateListeners]) listener(state)
}

// platformHarness is shared across packages (web-browser registers 'android'),
// so restore the previous OS even when an assertion fails.
async function withPlatformOS<T>(os: 'ios' | 'android', run: () => Promise<T>): Promise<T> {
  const previous = platformHarness.OS
  platformHarness.OS = os
  try {
    return await run()
  } finally {
    platformHarness.OS = previous
  }
}

describe('Network facade', () => {
  it('initializes native hooks on package entrypoint import and clears stale listeners on re-init', async () => {
    const { addNetworkStateListener } = await import('../src/index')
    expect(networkInfoHarness.initializeCalls).toBeGreaterThanOrEqual(1)

    resetNetworkInfoHarness()
    const states: (string | undefined)[] = []
    addNetworkStateListener((state) => states.push(state.type))
    networkInfoHarness.native.initialize()
    expect(networkInfoHarness.initializeCalls).toBe(1)
    emitNetworkState({ type: 'CELLULAR', isConnected: true, isInternetReachable: true })
    expect(states).toEqual([])
  })

  it('resolves the current network state through getNetworkStateAsync', async () => {
    resetNetworkInfoHarness()
    networkInfoHarness.networkState = {
      type: 'ETHERNET',
      isConnected: true,
      isInternetReachable: true,
    }
    const { getNetworkStateAsync, NetworkStateType } = await import('../src/Network')
    const state = await getNetworkStateAsync()
    expect(state.type).toBe(NetworkStateType.ETHERNET)
    expect(state.isConnected).toBe(true)
    expect(state.isInternetReachable).toBe(true)
  })

  it('propagates native errors from getNetworkStateAsync', async () => {
    resetNetworkInfoHarness()
    networkInfoHarness.networkStateError = new Error('no connectivity')
    const { getNetworkStateAsync } = await import('../src/Network')
    await expect(getNetworkStateAsync()).rejects.toThrow('no connectivity')
  })

  it('resolves the IPv4 address through getIpAddressAsync', async () => {
    resetNetworkInfoHarness()
    const { getIpAddressAsync } = await import('../src/Network')
    await expect(getIpAddressAsync()).resolves.toBe('192.168.1.42')
  })

  it('forwards native state changes in registration order and supports idempotent removal', async () => {
    resetNetworkInfoHarness()
    const { addNetworkStateListener } = await import('../src/Network')
    const events: string[] = []
    const first = addNetworkStateListener((state) => events.push(`1:${state.type}`))
    const second = addNetworkStateListener((state) => events.push(`2:${state.type}`))
    emitNetworkState({ type: 'WIFI', isConnected: true, isInternetReachable: true })
    expect(events).toEqual(['1:WIFI', '2:WIFI'])
    first.remove()
    first.remove()
    emitNetworkState({ type: 'NONE', isConnected: false, isInternetReachable: false })
    expect(events).toEqual(['1:WIFI', '2:WIFI', '2:NONE'])
    second.remove()
    emitNetworkState({ type: 'CELLULAR', isConnected: true, isInternetReachable: true })
    expect(events).toEqual(['1:WIFI', '2:WIFI', '2:NONE'])
  })

  it('returns a subscription that is both callable and has remove()', async () => {
    resetNetworkInfoHarness()
    const { addNetworkStateListener } = await import('../src/Network')
    const events: string[] = []
    const callable = addNetworkStateListener((state) => events.push(`c:${state.type}`))
    const removable = addNetworkStateListener((state) => events.push(`r:${state.type}`))
    // TanStack Query's onlineManager consumes the subscription as an
    // unsubscribe function; expo-network consumers call .remove().
    callable()
    emitNetworkState({ type: 'WIFI', isConnected: true, isInternetReachable: true })
    expect(events).toEqual(['r:WIFI'])
    removable.remove()
    emitNetworkState({ type: 'NONE', isConnected: false, isInternetReachable: false })
    expect(events).toEqual(['r:WIFI'])
  })

  it('throws UnavailabilityError for isAirplaneModeEnabledAsync on non-Android platforms', async () => {
    await withPlatformOS('ios', async () => {
      resetNetworkInfoHarness()
      const { isAirplaneModeEnabledAsync, UnavailabilityError } = await import('../src/Network')
      await expect(isAirplaneModeEnabledAsync()).rejects.toThrow(UnavailabilityError)
      await expect(isAirplaneModeEnabledAsync()).rejects.toThrow('isAirplaneModeEnabledAsync')
    })
  })

  it('resolves isAirplaneModeEnabledAsync on Android', async () => {
    await withPlatformOS('android', async () => {
      resetNetworkInfoHarness()
      const { isAirplaneModeEnabledAsync } = await import('../src/Network')
      await expect(isAirplaneModeEnabledAsync()).resolves.toBe(false)
      networkInfoHarness.airplaneMode = true
      await expect(isAirplaneModeEnabledAsync()).resolves.toBe(true)
    })
  })
})
