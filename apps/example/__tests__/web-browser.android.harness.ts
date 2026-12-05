import { describe, expect, it } from 'nitro-ui-harness'
import {
  dismissBrowser,
  getCustomTabsSupportingBrowsersAsync,
  openAuthSessionAsync,
} from 'nitro-web-browser'

const server = 'http://10.0.2.2:9876'
const redirect = 'nitroexample://auth'

describe('web browser Android integration', () => {
  it('enumerates Custom Tabs browsers and a preferred package', async () => {
    const result = await getCustomTabsSupportingBrowsersAsync()
    expect(Array.isArray(result.browserPackages)).toBe(true)
    expect(Array.isArray(result.servicePackages)).toBe(true)
    expect(typeof result.preferredBrowserPackage).toBe('string')
  })

  it('rejects auth redirects that are not registered in the app manifest', async () => {
    await expect(
      openAuthSessionAsync('https://example.com', 'unregistered-example://auth')
    ).rejects.toThrow(/BrowserRedirectActivity/)
  })

  it('rejects dismissing a Custom Tab because Android cannot close it programmatically', async () => {
    await expect(dismissBrowser()).rejects.toThrow()
  })

  it('completes an auth session through the controlled redirect server', async () => {
    const callbackUrl = `${redirect}?code=redirect-success`
    const result = await openAuthSessionAsync(
      `${server}/auth?redirect=${encodeURIComponent(callbackUrl)}`,
      redirect
    )
    expect(result).toEqual({ type: 'success', url: callbackUrl })
  }, 20000)
})
