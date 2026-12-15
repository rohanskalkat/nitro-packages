import { NativeCompat, type NativeAppStateStatus } from "./native";
import type { ListenerSubscription } from "./ListenerSubscription";

export type AppStateStatus = NativeAppStateStatus;

export type AppStateEvent = "change" | "memoryWarning" | "blur" | "focus";

type ChangeListener = (state: AppStateStatus) => void;
type MemoryWarningListener = () => void;
type UnsupportedAppStateEvent = Exclude<
  AppStateEvent,
  "change" | "memoryWarning"
>;
type AppStateListenerArgs =
  | [type: "change", listener: ChangeListener]
  | [type: "memoryWarning", listener: MemoryWarningListener]
  | [type: UnsupportedAppStateEvent, listener: () => void];

function addEventListener(
  type: "change",
  listener: ChangeListener,
): ListenerSubscription;
function addEventListener(
  type: "memoryWarning",
  listener: MemoryWarningListener,
): ListenerSubscription;
function addEventListener(...args: AppStateListenerArgs): ListenerSubscription {
  if (args[0] === "change") {
    return NativeCompat.addOnAppStateChangedListener(args[1]);
  }
  if (args[0] === "memoryWarning") {
    return NativeCompat.addOnMemoryWarningListener(args[1]);
  }
  throw new TypeError(`Unsupported AppState event: ${args[0]}`);
}

/**
 * React Native `AppState` compatibility subset backed by native lifecycle
 * observation. Mirrors the react-native API shape so ecosystem code written
 * against it works unmodified.
 *
 * Only `'change'` and `'memoryWarning'` events are supported; `'blur'` and
 * `'focus'` (Windows-only in upstream React Native) throw `TypeError`.
 * `currentState` may be `null` before Android's initial activity attaches and
 * again after the last live activity is destroyed outside of a configuration
 * change.
 */
export const AppState = {
  isAvailable: true,

  get currentState(): AppStateStatus | null {
    return NativeCompat.getCurrentAppState() ?? null;
  },

  addEventListener,
};
