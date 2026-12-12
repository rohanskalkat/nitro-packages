import { describe, expect, it } from 'nitro-ui-harness'
import { AppState, Linking } from 'nitro-compat'

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

describe('nitro-compat native integration', () => {
  it('reports the foregrounded app as active', () => {
    expect(AppState.currentState).toBe('active')
  })

  it('keeps change subscriptions registered without crashing', async () => {
    const states: string[] = []
    const subscription = AppState.addEventListener('change', (state) => states.push(state))
    await sleep(100)
    subscription.remove()
    expect(Array.isArray(states)).toBe(true)
  })

  it('resolves no initial URL when launched normally', async () => {
    await expect(Linking.getInitialURL()).resolves.toBeNull()
  })

  it('answers canOpenURL for http and custom schemes', async () => {
    await expect(Linking.canOpenURL('https://example.com')).resolves.toBe(true)
    await expect(Linking.canOpenURL('definitely-not-a-real-scheme-xyz://')).resolves.toBe(false)
  })

  it('rejects malformed URLs in openURL', async () => {
    await expect(Linking.openURL('')).rejects.toThrow()
  })

  it('keeps url subscriptions registered without crashing', async () => {
    const urls: string[] = []
    const subscription = Linking.addEventListener('url', ({ url }) => urls.push(url))
    await sleep(100)
    subscription.remove()
    expect(Array.isArray(urls)).toBe(true)
  })
})
