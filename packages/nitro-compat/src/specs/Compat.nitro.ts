import { Android, iOS, type HybridObject } from "nitro-core";
import type { ListenerSubscription } from "../ListenerSubscription";

export * from "#nitro/Compat";

export type NativeAppStateStatus =
  "active" | "background" | "inactive" | "unknown" | "extension";

export interface NativeUrlEvent {
  url: string;
}

/** Native boundary for React Native core primitives NitroUI does not provide. */
@Android({
  language: "kotlin",
  implementation: { className: "HybridCompat" },
})
@iOS({
  language: "swift",
  implementation: { className: "HybridCompat" },
})
export declare class Compat extends HybridObject {
  static initialize(): void;
  static getCurrentAppState(): NativeAppStateStatus | undefined;
  static addOnAppStateChangedListener(
    listener: (state: NativeAppStateStatus) => void,
  ): ListenerSubscription;
  static addOnMemoryWarningListener(listener: () => void): ListenerSubscription;
  static getInitialURL(): Promise<string | undefined>;
  static addOnUrlListener(
    listener: (event: NativeUrlEvent) => void,
  ): ListenerSubscription;
  static openURL(url: string): Promise<void>;
  static canOpenURL(url: string): Promise<boolean>;
  static openSettings(): Promise<void>;
}
