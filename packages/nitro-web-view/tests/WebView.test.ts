import { beforeEach, describe, expect, test } from 'bun:test'
import { WebView } from '../src/specs/WebView.nitro'
import { webViewPropSetters } from '../src/WebViewPropSetters'
import {
  resetWebViewHarness,
  webViewInstances,
  type TestNavigationState,
  type TestWebView,
} from './nitro-test-runtime'

describe('nitro-web-view', () => {
  beforeEach(() => {
    resetWebViewHarness()
  })

  function mount(): { view: WebView; native: TestWebView } {
    const view = new WebView()
    const native = webViewInstances[0]
    if (native === undefined) throw new Error('view was not constructed')
    return { view, native }
  }

  test('constructs views through the webview.WebView hybrid class', () => {
    const { native } = mount()
    expect(native.javaScriptEnabled).toBe(true)
  })

  test('maps content props to the native view', () => {
    const { view, native } = mount()
    webViewPropSetters.uri?.(view, 'https://example.com')
    webViewPropSetters.html?.(view, '<p>hi</p>')
    webViewPropSetters.baseUrl?.(view, 'https://example.com/base')
    expect(native.uri).toBe('https://example.com')
    expect(native.html).toBe('<p>hi</p>')
    expect(native.baseUrl).toBe('https://example.com/base')
  })

  test('applies prop defaults when props are unset', () => {
    const { view, native } = mount()
    webViewPropSetters.javaScriptEnabled?.(view, undefined)
    webViewPropSetters.allowsBackForwardNavigationGestures?.(view, undefined)
    expect(native.javaScriptEnabled).toBe(true)
    expect(native.allowsBackForwardNavigationGestures).toBe(false)
  })

  test('forwards event props to the native callback setters', () => {
    const { view, native } = mount()
    const states: string[] = []
    webViewPropSetters.onLoadStart?.(view, (state: TestNavigationState) => {
      states.push(`start:${state.url}`)
    })
    webViewPropSetters.onLoadEnd?.(view, (state: TestNavigationState) => {
      states.push(`end:${state.url}`)
    })
    native.emitNavigation({ url: 'https://example.com', loading: true })
    native.emitNavigation({ url: 'https://example.com', loading: false })
    expect(states).toEqual(['start:https://example.com', 'end:https://example.com'])
  })

  test('clears event callbacks when props are removed', () => {
    const { view, native } = mount()
    const onError = () => {}
    webViewPropSetters.onError?.(view, onError)
    expect(native.onError).toBe(onError)
    webViewPropSetters.onError?.(view, undefined)
    expect(native.onError).toBeUndefined()
  })

  test('exposes the imperative navigation surface on the ref', async () => {
    const { view, native } = mount()
    view.goBack()
    view.goForward()
    view.reload()
    view.stopLoading()
    expect(native.goBackCalls).toBe(1)
    expect(native.goForwardCalls).toBe(1)
    expect(native.reloadCalls).toBe(1)
    expect(native.stopLoadingCalls).toBe(1)
    await expect(view.evaluateJavaScript('1 + 1')).resolves.toBe('null')
  })
})
