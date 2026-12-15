import { NativeCompat } from "./native";

export { AppState, type AppStateEvent, type AppStateStatus } from "./AppState";
export { Linking, type LinkingUrlEvent } from "./Linking";
export type { ListenerSubscription } from "./ListenerSubscription";

// Installs native hooks (or resets stale listeners after a dev runtime reload)
// when JavaScript evaluates this package.
NativeCompat.initialize();
