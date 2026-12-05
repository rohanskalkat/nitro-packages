import { describe, expect, it } from 'nitro-ui-harness'
import { nitroWebBrowserPlaceholder } from 'nitro-web-browser'

describe('package workspace', () => {
  it('resolves nitro-web-browser in the app runtime', () => {
    expect(nitroWebBrowserPlaceholder).toBe('nitro-web-browser placeholder')
  })
})
