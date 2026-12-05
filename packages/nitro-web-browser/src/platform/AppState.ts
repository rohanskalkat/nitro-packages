import { NativeWebBrowser, type NativeAppStateStatus } from '../native'

export type AppStateStatus = NativeAppStateStatus

export interface AppStateEventSubscription {
  remove: () => void
}

/**
 * Replaceable compatibility seam for the small React Native AppState subset used by upstream.
 * Prefer future first-class NitroUI lifecycle APIs here when they become available.
 */
export const AppState = {
  get currentState(): AppStateStatus | null {
    return NativeWebBrowser.getCurrentAppState() ?? null
  },

  addEventListener(type: 'change', listener: (state: AppStateStatus) => void): AppStateEventSubscription {
    if (type !== 'change') throw new TypeError(`Unsupported AppState event: ${type}`)
    return NativeWebBrowser.addOnAppStateChangedListener(listener)
  },
}
