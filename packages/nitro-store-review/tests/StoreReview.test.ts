import { describe, expect, it } from 'bun:test'

import { resetStoreReviewHarness, storeReviewHarness } from './nitro-test-runtime'

const OPTIONS = { appStoreId: '123456789', androidPackageName: 'com.example.app' }

describe('StoreReview facade', () => {
  it('resolves native availability through isAvailableAsync', async () => {
    resetStoreReviewHarness()
    const { isAvailableAsync } = await import('../src/StoreReview')
    await expect(isAvailableAsync()).resolves.toBe(true)
    storeReviewHarness.available = false
    await expect(isAvailableAsync()).resolves.toBe(false)
    expect(storeReviewHarness.availabilityCalls).toBe(2)
  })

  it('propagates native availability errors', async () => {
    resetStoreReviewHarness()
    storeReviewHarness.availableError = new Error('no store services')
    const { isAvailableAsync } = await import('../src/StoreReview')
    await expect(isAvailableAsync()).rejects.toThrow('no store services')
  })

  it('delegates requestReview to the native flow and propagates failures', async () => {
    resetStoreReviewHarness()
    const { requestReview } = await import('../src/StoreReview')
    await expect(requestReview()).resolves.toBeUndefined()
    storeReviewHarness.requestReviewError = new Error('review quota exhausted')
    await expect(requestReview()).rejects.toThrow('review quota exhausted')
    expect(storeReviewHarness.requestReviewCalls).toBe(2)
  })

  it('returns the native store URL and null when unavailable', async () => {
    resetStoreReviewHarness()
    const { storeUrl } = await import('../src/StoreReview')
    expect(storeUrl(OPTIONS)).toBe('market://details?id=com.example.app&showAllReviews=true')
    storeReviewHarness.storeUrlValue = undefined
    expect(storeUrl(OPTIONS)).toBeNull()
    expect(storeReviewHarness.storeUrlCalls).toEqual([OPTIONS, OPTIONS])
  })

  it('reports an action when either a store URL or the native flow is available', async () => {
    resetStoreReviewHarness()
    const { hasAction } = await import('../src/StoreReview')
    await expect(hasAction(OPTIONS)).resolves.toBe(true)
    expect(storeReviewHarness.availabilityCalls).toBe(0)

    storeReviewHarness.storeUrlValue = undefined
    await expect(hasAction(OPTIONS)).resolves.toBe(true)
    storeReviewHarness.available = false
    await expect(hasAction(OPTIONS)).resolves.toBe(false)
    expect(storeReviewHarness.availabilityCalls).toBe(2)
  })

  it('opens a resolvable store page with the requested identifiers', async () => {
    resetStoreReviewHarness()
    const { openStorePage } = await import('../src/StoreReview')
    await expect(openStorePage(OPTIONS)).resolves.toBeUndefined()
    expect(storeReviewHarness.storeUrlCalls).toEqual([OPTIONS])
    expect(storeReviewHarness.openStorePageCalls).toEqual([OPTIONS])
  })

  it('rejects openStorePage without calling native when no identifier resolves', async () => {
    resetStoreReviewHarness()
    storeReviewHarness.storeUrlValue = undefined
    const { MissingStoreIdentifierError, openStorePage } = await import('../src/StoreReview')
    const failure = await openStorePage(OPTIONS).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(MissingStoreIdentifierError)
    if (!(failure instanceof MissingStoreIdentifierError)) {
      throw new Error('expected a MissingStoreIdentifierError')
    }
    expect(failure.name).toBe('MissingStoreIdentifierError')
    expect(failure.code).toBe('ERR_STORE_IDENTIFIER_MISSING')
    expect(failure.message).toContain('options.appStoreId')
    expect(storeReviewHarness.openStorePageCalls).toEqual([])
  })

  it('propagates native store page failures', async () => {
    resetStoreReviewHarness()
    storeReviewHarness.openStorePageError = new Error('no store activity')
    const { openStorePage } = await import('../src/StoreReview')
    await expect(openStorePage(OPTIONS)).rejects.toThrow('no store activity')
  })
})
