import { NativeCompat } from './native'

export { AppState, type AppStateEvent, type AppStateStatus } from './AppState'
export { Linking, type LinkingUrlEvent } from './Linking'
export type { ListenerSubscription } from './ListenerSubscription'

// Touching the bridge at module evaluation installs the native lifecycle and
// scene-delegate URL capture hooks. JavaScript evaluates during app launch,
// before the first scene connects, so static imports of this package capture
// cold-start links reliably.
NativeCompat.getCurrentAppState()
