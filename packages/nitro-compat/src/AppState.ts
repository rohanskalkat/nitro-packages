import { NativeCompat, type NativeAppStateStatus } from './native'
import type { ListenerSubscription } from './ListenerSubscription'

export type AppStateStatus = NativeAppStateStatus

export type AppStateEvent = 'change' | 'memoryWarning' | 'blur' | 'focus'

/**
 * React Native `AppState` compatibility subset backed by native lifecycle
 * observation. Mirrors the react-native API shape so ecosystem code written
 * against it works unmodified.
 */
export const AppState = {
  get currentState(): AppStateStatus | null {
    return NativeCompat.getCurrentAppState() ?? null
  },

  addEventListener(
    type: 'change',
    listener: (state: AppStateStatus) => void,
  ): ListenerSubscription {
    if (type !== 'change') throw new TypeError(`Unsupported AppState event: ${type}`)
    return NativeCompat.addOnAppStateChangedListener(listener)
  },
}
