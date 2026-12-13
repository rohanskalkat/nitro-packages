import { useEffect, useState } from 'react'
import { Platform } from 'nitro-ui-core'

import { NativeNetworkInfo } from './native'
import type { NetworkState, NetworkStateEvent } from './Network.types'

export { type NetworkState, type NetworkStateEvent, NetworkStateType } from './Network.types'

/**
 * Subscription returned by `addNetworkStateListener`. It is both callable
 * (unsubscribes, matching `@react-native-community/netinfo`'s return value) and
 * has a `remove()` method (matching expo-network's `EventSubscription`), so it
 * drops straight into TanStack Query's `onlineManager.setEventListener`, which
 * expects an unsubscribe function.
 */
export type NetworkSubscription = (() => void) & { remove: () => void }

/**
 * Thrown when a `nitro-network-info` API is not available on the current
 * platform, matching expo-network's `UnavailabilityError` semantics.
 */
export class UnavailabilityError extends Error {
  readonly code = 'ERR_UNAVAILABLE'

  constructor(methodName: string) {
    super(`The method or property nitro-network-info.${methodName} is not available on ${Platform.OS}.`)
    this.name = 'UnavailabilityError'
  }
}

/**
 * Gets the device's current network connection state.
 *
 * @example
 * ```ts
 * await Network.getNetworkStateAsync();
 * // {
 * //   type: NetworkStateType.WIFI,
 * //   isConnected: true,
 * //   isInternetReachable: true,
 * // }
 * ```
 */
export async function getNetworkStateAsync(): Promise<NetworkState> {
  return await NativeNetworkInfo.getNetworkState()
}

/**
 * Gets the device's current IPv4 address. Returns `"0.0.0.0"` if the IP
 * address could not be retrieved.
 *
 * @example
 * ```ts
 * await Network.getIpAddressAsync();
 * // "192.168.32.44"
 * ```
 */
export async function getIpAddressAsync(): Promise<string> {
  return await NativeNetworkInfo.getIpAddress()
}

/**
 * Tells if the device is in airplane mode.
 * @platform android
 *
 * @example
 * ```ts
 * await Network.isAirplaneModeEnabledAsync();
 * // false
 * ```
 */
export async function isAirplaneModeEnabledAsync(): Promise<boolean> {
  // `select` evaluates the platform at call time (rather than the
  // module-cached `Platform.OS`) so the Android branch is reachable when the
  // test harness mutates the registered `core.Platform` hybrid.
  if (Platform.select({ ios: false, android: true }) !== true) {
    throw new UnavailabilityError('isAirplaneModeEnabledAsync')
  }
  return await NativeNetworkInfo.isAirplaneModeEnabled()
}

/**
 * Adds a listener that fires whenever the network state changes. The native
 * monitor runs only while at least one listener is registered.
 *
 * The returned subscription is a callable unsubscribe function that also has
 * a `remove()` method, so it works with both expo-network-style consumers
 * (`subscription.remove()`) and NetInfo/TanStack Query-style consumers that
 * expect a plain unsubscribe function.
 *
 * @example
 * ```ts
 * import { onlineManager } from '@tanstack/react-query'
 *
 * onlineManager.setEventListener((setOnline) =>
 *   addNetworkStateListener((state) => setOnline(!!state.isConnected))
 * )
 * ```
 */
export function addNetworkStateListener(
  listener: (event: NetworkStateEvent) => void,
): NetworkSubscription {
  const subscription = NativeNetworkInfo.addOnNetworkStateChangedListener(listener)
  const remove = () => subscription.remove()
  return Object.assign(remove, { remove })
}

/**
 * Returns the current network state of the device and keeps it updated by
 * subscribing to network state changes while mounted.
 *
 * @example
 * ```ts
 * const networkState = useNetworkState();
 * console.log(`Current network type: ${networkState.type}`);
 * ```
 */
export function useNetworkState(): NetworkState {
  const [networkState, setNetworkState] = useState<NetworkState>({})

  useEffect(() => {
    let mounted = true
    getNetworkStateAsync().then((state) => {
      if (mounted) setNetworkState(state)
    })
    const unsubscribe = addNetworkStateListener((state) => setNetworkState(state))
    return () => {
      mounted = false
      unsubscribe()
    }
  }, [])

  return networkState
}
