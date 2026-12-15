import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/StoreReview'

export interface NativeStorePageOptions {
  /** Numeric App Store item identifier used on iOS and macOS. */
  appStoreId?: string
  /** Android application ID; defaults to the host app's package name. */
  androidPackageName?: string
}

/** Native boundary for in-app review requests and store review pages. */
@Android({
  language: 'kotlin',
  implementation: { className: 'HybridStoreReview' },
})
@iOS({
  language: 'swift',
  implementation: { className: 'HybridStoreReview' },
})
export declare class StoreReview extends HybridObject {
  static isAvailable(): Promise<boolean>
  static requestReview(): Promise<void>
  static storeUrl(options?: NativeStorePageOptions): string | undefined
  static openStorePage(options?: NativeStorePageOptions): Promise<void>
}
