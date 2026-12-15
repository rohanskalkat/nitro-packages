import { NativeStoreReview } from './native'
import type { NativeStorePageOptions } from './specs/StoreReview.nitro'

/** Options used to locate the app's store listing. */
export type StorePageOptions = NativeStorePageOptions

/** Thrown when a store page cannot be located for the current platform. */
export class MissingStoreIdentifierError extends Error {
  readonly code = 'ERR_STORE_IDENTIFIER_MISSING'

  constructor() {
    super(
      'nitro-store-review could not locate a store page. Provide options.appStoreId on iOS and macOS, or options.androidPackageName on Android when overriding the host package.'
    )
    this.name = 'MissingStoreIdentifierError'
  }
}

/**
 * Determines whether the platform's native in-app review flow is available.
 *
 * On iOS and macOS this reports `false` for TestFlight builds, matching
 * expo-store-review. On Android it performs the Play In-App Review
 * availability request.
 */
export async function isAvailableAsync(): Promise<boolean> {
  return NativeStoreReview.isAvailable()
}

/**
 * Requests the platform's native in-app review prompt.
 *
 * Apple and Google decide when the prompt is actually shown and may suppress it
 * based on quota, distribution channel, or store availability. Check
 * `isAvailableAsync()` first and use `openStorePage()` as the explicit store
 * fallback when needed.
 */
export async function requestReview(): Promise<void> {
  return NativeStoreReview.requestReview()
}

/**
 * Returns the platform's store review URL, or `null` when it cannot be
 * determined. Android defaults to the host application's package name; Apple
 * platforms require `options.appStoreId`.
 */
export function storeUrl(options: StorePageOptions = {}): string | null {
  return NativeStoreReview.storeUrl(options) ?? null
}

/**
 * Reports whether `requestReview()` can show a native flow or `openStorePage()`
 * can locate a store review page.
 */
export async function hasAction(options: StorePageOptions = {}): Promise<boolean> {
  return storeUrl(options) !== null || (await isAvailableAsync())
}

/**
 * Opens the platform's store review page. Android prefers the Play Store app
 * and falls back to the web listing; Apple platforms open the App Store page
 * identified by `options.appStoreId`.
 */
export async function openStorePage(options: StorePageOptions = {}): Promise<void> {
  if (storeUrl(options) === null) {
    throw new MissingStoreIdentifierError()
  }
  return NativeStoreReview.openStorePage(options)
}
