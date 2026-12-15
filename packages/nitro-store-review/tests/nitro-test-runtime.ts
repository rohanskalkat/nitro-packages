// Preloads for every package run in the same process during repository-wide
// test runs, so shared state lives on globalThis exactly once. The hybrid
// registry itself is created by nitro-compat's preload; this module only uses
// the global map so it stays correct regardless of preload order.
const hybridRegistry: Map<string, object> = (globalThis.__nitroTestHybridRegistry ??= new Map())

export function registerHybridClassForTests<T extends object>(name: string, value: T): T {
  hybridRegistry.set(name, value)
  return value
}

export interface TestStorePageOptions {
  appStoreId?: string
  androidPackageName?: string
}

export interface StoreReviewHarness {
  available: boolean
  availableError: Error | undefined
  availabilityCalls: number
  requestReviewCalls: number
  requestReviewError: Error | undefined
  storeUrlValue: string | undefined
  storeUrlCalls: TestStorePageOptions[]
  openStorePageCalls: TestStorePageOptions[]
  openStorePageError: Error | undefined
  native: {
    isAvailable: () => Promise<boolean>
    requestReview: () => Promise<void>
    storeUrl: (options?: TestStorePageOptions) => string | undefined
    openStorePage: (options?: TestStorePageOptions) => Promise<void>
  }
}

declare global {
  var __nitroTestStoreReviewHarness: StoreReviewHarness | undefined
  var __nitroTestHybridRegistry: Map<string, object> | undefined
}

export const storeReviewHarness: StoreReviewHarness = (globalThis.__nitroTestStoreReviewHarness ??= {
  available: true,
  availableError: undefined,
  availabilityCalls: 0,
  requestReviewCalls: 0,
  requestReviewError: undefined,
  storeUrlValue: 'market://details?id=com.example.app&showAllReviews=true',
  storeUrlCalls: [],
  openStorePageCalls: [],
  openStorePageError: undefined,
  native: {
    async isAvailable(): Promise<boolean> {
      storeReviewHarness.availabilityCalls += 1
      if (storeReviewHarness.availableError !== undefined) {
        throw storeReviewHarness.availableError
      }
      return storeReviewHarness.available
    },
    async requestReview(): Promise<void> {
      storeReviewHarness.requestReviewCalls += 1
      if (storeReviewHarness.requestReviewError !== undefined) {
        throw storeReviewHarness.requestReviewError
      }
    },
    storeUrl(options?: TestStorePageOptions): string | undefined {
      storeReviewHarness.storeUrlCalls.push({ ...options })
      return storeReviewHarness.storeUrlValue
    },
    async openStorePage(options?: TestStorePageOptions): Promise<void> {
      storeReviewHarness.openStorePageCalls.push({ ...options })
      if (storeReviewHarness.openStorePageError !== undefined) {
        throw storeReviewHarness.openStorePageError
      }
    },
  },
})

export function resetStoreReviewHarness() {
  storeReviewHarness.available = true
  storeReviewHarness.availableError = undefined
  storeReviewHarness.availabilityCalls = 0
  storeReviewHarness.requestReviewCalls = 0
  storeReviewHarness.requestReviewError = undefined
  storeReviewHarness.storeUrlValue = 'market://details?id=com.example.app&showAllReviews=true'
  storeReviewHarness.storeUrlCalls.length = 0
  storeReviewHarness.openStorePageCalls.length = 0
  storeReviewHarness.openStorePageError = undefined
}
