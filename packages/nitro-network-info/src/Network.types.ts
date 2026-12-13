import type { NativeNetworkStateType } from './specs/NetworkInfo.nitro'

/**
 * The device's current network connection state, matching expo-network's
 * `NetworkState` (and `@react-native-community/netinfo`'s field names) so
 * integrations like TanStack Query's `onlineManager` work unchanged.
 */
export type NetworkState = {
  /**
   * A [`NetworkStateType`](#networkstatetype) value representing the current
   * network connection type.
   */
  type?: NetworkStateType
  /**
   * If there is an active network connection. Note that this does not mean
   * that internet is reachable.
   */
  isConnected?: boolean
  /**
   * If the internet is reachable with the currently active network connection.
   * On Android this requires `NET_CAPABILITY_INTERNET` plus
   * `NET_CAPABILITY_VALIDATED`. On iOS and macOS this always equals
   * `isConnected`, matching expo-network.
   */
  isInternetReachable?: boolean
}

/**
 * An enum of the different network connection types, matching expo-network's
 * `NetworkStateType` string values.
 */
export const NetworkStateType = {
  /** No active network connection detected. */
  NONE: 'NONE',
  /** The connection type could not be determined. */
  UNKNOWN: 'UNKNOWN',
  /** Active network connection over mobile data. */
  CELLULAR: 'CELLULAR',
  /** Active network connection over Wi-Fi. */
  WIFI: 'WIFI',
  /** Active network connection over Bluetooth. @platform android */
  BLUETOOTH: 'BLUETOOTH',
  /** Active network connection over Ethernet. */
  ETHERNET: 'ETHERNET',
  /** Active network connection over WiMAX. @platform android */
  WIMAX: 'WIMAX',
  /** Active network connection over VPN. @platform android */
  VPN: 'VPN',
  /** Active network connection over another transport. */
  OTHER: 'OTHER',
} as const

export type NetworkStateType = (typeof NetworkStateType)[keyof typeof NetworkStateType]

/**
 * The event delivered to listeners registered with
 * `addNetworkStateListener`, matching expo-network's `NetworkStateEvent`.
 */
export type NetworkStateEvent = NetworkState

/** @hidden — maps the native state type union to the public enum values. */
export type { NativeNetworkStateType }
