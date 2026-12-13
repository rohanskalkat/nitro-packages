import { describe, expect, it } from 'nitro-ui-harness'
import { Platform } from 'nitro-ui-core'
import {
  hasAction,
  isAvailableAsync,
  MissingStoreIdentifierError,
  openStorePage,
  storeUrl,
} from 'nitro-store-review'

describe('nitro-store-review native integration', () => {
  it('resolves native review-flow availability', async () => {
    const available = await isAvailableAsync()
    expect(typeof available).toBe('boolean')
  })

  it('builds platform store URLs from native state', () => {
    if (Platform.OS === 'android') {
      expect(storeUrl()).toMatch(/^market:\/\/details\?id=.+&showAllReviews=true$/)
      expect(storeUrl({ androidPackageName: 'com.example.app' })).toBe(
        'market://details?id=com.example.app&showAllReviews=true',
      )
      expect(storeUrl({ androidPackageName: 'not a package' })).toBeNull()
    } else {
      expect(storeUrl()).toBeNull()
      expect(storeUrl({ appStoreId: '123456789' })).toBe(
        'itms-apps://itunes.apple.com/app/id123456789?action=write-review',
      )
      expect(storeUrl({ appStoreId: 'not-an-id' })).toBeNull()
      expect(storeUrl({ appStoreId: '١٢٣' })).toBeNull()
    }
  })

  it('reports an available review or store action', async () => {
    await expect(
      hasAction({ appStoreId: '123456789', androidPackageName: 'com.example.app' }),
    ).resolves.toBe(true)
  })

  it('rejects a missing Apple store identifier before opening a page', async () => {
    if (Platform.OS !== 'android') {
      expect(storeUrl()).toBeNull()
      await expect(openStorePage()).rejects.toBeInstanceOf(MissingStoreIdentifierError)
    }
  })
})
