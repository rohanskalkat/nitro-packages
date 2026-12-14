import { NativeNetworkInfo } from "./native";

export {
  addNetworkStateListener,
  getIpAddressAsync,
  getNetworkStateAsync,
  isAirplaneModeEnabledAsync,
  UnavailabilityError,
  useNetworkState,
  type NetworkState,
  type NetworkStateEvent,
  NetworkStateType,
  type NetworkSubscription,
} from "./Network";

// Clears stale listeners after a dev runtime reload when JavaScript evaluates
// this package, matching nitro-compat's initialize-on-import convention.
NativeNetworkInfo.initialize();
