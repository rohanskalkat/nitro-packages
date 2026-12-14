import { Android, iOS, type HybridObject } from "nitro-core";
import type { ListenerSubscription } from "../ListenerSubscription";

export * from "#nitro/NetworkInfo";

export type NativeNetworkStateType =
  | "NONE"
  | "UNKNOWN"
  | "CELLULAR"
  | "WIFI"
  | "BLUETOOTH"
  | "ETHERNET"
  | "WIMAX"
  | "VPN"
  | "OTHER";

export interface NativeNetworkState {
  type: NativeNetworkStateType;
  isConnected: boolean;
  isInternetReachable: boolean;
}

/** Native boundary for network connectivity state, ported from expo-network. */
@Android({
  language: "kotlin",
  implementation: { className: "HybridNetworkInfo" },
})
@iOS({
  language: "swift",
  implementation: { className: "HybridNetworkInfo" },
})
export declare class NetworkInfo extends HybridObject {
  static initialize(): void;
  static getNetworkState(): Promise<NativeNetworkState>;
  static getIpAddress(): Promise<string>;
  static isAirplaneModeEnabled(): Promise<boolean>;
  static addOnNetworkStateChangedListener(
    listener: (state: NativeNetworkState) => void,
  ): ListenerSubscription;
}
