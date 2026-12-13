import { expect, test } from 'bun:test'
import { webBrowserEventHarness } from './nitro-test-runtime'
import {
  WebBrowserPresentationStyle,
  WebBrowserResultType,
  type WebBrowserRedirectResult,
  type WebBrowserResult,
} from '../src/index'

test('initializes native state on package import', () => {
  expect(webBrowserEventHarness.initializeCalls).toBeGreaterThan(0)
})

test('exports upstream-compatible runtime enums', () => {
  const resultType: string = WebBrowserResultType.CANCEL
  const presentationStyle: string = WebBrowserPresentationStyle.OVER_FULL_SCREEN

  expect(resultType).toBe('cancel')
  expect(presentationStyle).toBe('overFullScreen')
})

test('supports upstream-compatible result types at compile time', () => {
  const result: WebBrowserResult = { type: WebBrowserResultType.CANCEL }
  const redirect: WebBrowserRedirectResult = { type: 'success', url: 'nitroexample://auth?code=example' }

  expect(result.type).toBe(WebBrowserResultType.CANCEL)
  expect(redirect.url).toContain('code=example')
})
