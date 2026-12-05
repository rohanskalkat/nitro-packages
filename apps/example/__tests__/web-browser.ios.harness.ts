import { describe, expect, it } from 'nitro-ui-harness'
import {
  dismissAuthSession,
  dismissBrowser,
  openAuthSessionAsync,
  openBrowserAsync,
  WebBrowserResultType,
} from 'nitro-web-browser'

const server = 'http://127.0.0.1:9876'
const redirect = 'nitroexample://auth'

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

function browserHitCount(value: unknown): number {
  if (typeof value !== 'object' || value === null || !('browser' in value)) return 0
  return typeof value.browser === 'number' ? value.browser : 0
}

async function getBrowserHitCount(): Promise<number> {
  const response = await fetch(`${server}/hits`)
  return browserHitCount(await response.json())
}

async function waitForBrowserHitCount(minimum: number): Promise<void> {
  const deadline = Date.now() + 10000
  while (Date.now() < deadline) {
    if ((await getBrowserHitCount()) >= minimum) return
    await sleep(100)
  }
  throw new Error(`Timed out waiting for browser hit count ${minimum}`)
}

describe('web browser iOS sessions', () => {
  it('rejects an invalid browser URL', async () => {
    await expect(openBrowserAsync('not a valid url')).rejects.toThrow()
  })

  it('rejects dismissing a browser when none is open', async () => {
    await expect(dismissBrowser()).rejects.toThrow()
  })

  it('resolves as dismissed when the presented browser is dismissed', async () => {
    const initialHits = await getBrowserHitCount()
    const open = openBrowserAsync(`${server}/browser?case=${Date.now()}`)
    await waitForBrowserHitCount(initialHits + 1)
    await dismissBrowser()
    await expect(open).resolves.toEqual({ type: WebBrowserResultType.DISMISS })
  }, 20000)

  it('resolves auth dismissal when dismissed programmatically', async () => {
    const open = openAuthSessionAsync(`${server}/browser`, redirect)
    dismissAuthSession()
    await expect(open).resolves.toEqual({ type: WebBrowserResultType.DISMISS })
  }, 20000)
})
