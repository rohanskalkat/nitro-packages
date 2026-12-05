import { expect, test } from 'bun:test'
import { nitroWebBrowserPlaceholder } from '../src/index'

test('placeholder package is resolvable', () => {
  expect(nitroWebBrowserPlaceholder).toBe('nitro-web-browser placeholder')
})
