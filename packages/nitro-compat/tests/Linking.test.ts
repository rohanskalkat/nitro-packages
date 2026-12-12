import { describe, expect, it } from 'bun:test'
import { compatEventHarness, resetCompatHarness } from './nitro-test-runtime'

function emitUrl(url: string) {
  for (const listener of [...compatEventHarness.urlListeners]) listener({ url })
}

describe('Linking facade', () => {
  it('resolves the initial URL or null', async () => {
    resetCompatHarness()
    const { Linking } = await import('../src/Linking')
    expect(await Linking.getInitialURL()).toBeNull()
    compatEventHarness.initialUrl = 'example://auth?token=1'
    expect(await Linking.getInitialURL()).toBe('example://auth?token=1')
  })

  it('forwards url events until removal', async () => {
    resetCompatHarness()
    const { Linking } = await import('../src/Linking')
    const urls: string[] = []
    const subscription = Linking.addEventListener('url', (event) => urls.push(event.url))
    emitUrl('example://a')
    expect(urls).toEqual(['example://a'])
    subscription.remove()
    emitUrl('example://b')
    expect(urls).toEqual(['example://a'])
  })

  it('opens URLs through the native boundary', async () => {
    resetCompatHarness()
    const { Linking } = await import('../src/Linking')
    await Linking.openURL('https://example.com')
    expect(compatEventHarness.openedUrls).toEqual(['https://example.com'])
    expect(await Linking.canOpenURL('https://example.com')).toBe(true)
  })

  it('rejects unsupported event types', async () => {
    const { Linking } = await import('../src/Linking')
    expect(() => Linking.addEventListener('deepLink' as never, () => {})).toThrow(TypeError)
  })
})
