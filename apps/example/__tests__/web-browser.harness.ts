import { describe, expect, it } from 'nitro-ui-harness'
import { WebBrowserResultType } from 'nitro-web-browser'

describe('package workspace', () => {
  it('resolves nitro-web-browser in the app runtime', () => {
    expect(WebBrowserResultType.CANCEL).toBe('cancel')
  })
})
