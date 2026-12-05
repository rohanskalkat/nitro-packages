import { NativeWebBrowser } from '../native'
import type { RedirectEvent } from '../WebBrowser.types'

export interface LinkingEventSubscription {
  remove: () => void
}

/**
 * Replaceable compatibility seam for the small React Native Linking subset used by upstream.
 * Prefer future first-class NitroUI linking APIs here when they become available.
 */
export const Linking = {
  addEventListener(type: 'url', listener: (event: RedirectEvent) => void): LinkingEventSubscription {
    if (type !== 'url') throw new TypeError(`Unsupported Linking event: ${type}`)
    return NativeWebBrowser.addOnRedirectUrlListener(listener)
  },
}
