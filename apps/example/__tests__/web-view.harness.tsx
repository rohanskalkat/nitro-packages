import { createRef } from 'react'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { Platform } from 'nitro-ui-core'
import { WebView, type WebViewNavigationState, type WebViewRef } from 'nitro-web-view'

const server = Platform.OS === 'android' ? 'http://10.0.2.2:9876' : 'http://127.0.0.1:9876'

describe('web view native integration', () => {
  it('mounts a WebView and loads inline HTML', async () => {
    const ref = createRef<WebViewRef>()
    const states: WebViewNavigationState[] = []
    await render(
      <WebView
        ref={ref}
        html="<html><head><title>nitro harness</title></head><body>hi</body></html>"
        onLoadEnd={(state) => states.push(state)}
      />,
    )
    expect(ref.current).toBeDefined()

    await waitFor(() => expect(states.length).toBeGreaterThan(0), { timeout: 10000 })
    await waitFor(() => expect(ref.current?.loading).toBe(false), { timeout: 10000 })
    await waitFor(() => expect(ref.current?.title).toBe('nitro harness'), { timeout: 10000 })
  })

  it('loads a remote URL and reports navigation state', async () => {
    const ref = createRef<WebViewRef>()
    const started: WebViewNavigationState[] = []
    const ended: WebViewNavigationState[] = []
    await render(
      <WebView
        ref={ref}
        uri={`${server}/browser`}
        onLoadStart={(state) => started.push(state)}
        onLoadEnd={(state) => ended.push(state)}
      />,
    )

    await waitFor(() => expect(started.length).toBeGreaterThan(0), { timeout: 10000 })
    await waitFor(() => expect(ended.length).toBeGreaterThan(0), { timeout: 10000 })
    expect(ended[ended.length - 1]?.url).toContain('/browser')
    await waitFor(() => expect(ref.current?.title).toBe('browser harness target'), { timeout: 10000 })
    expect(ref.current?.canGoBack).toBe(false)
  })

  it('evaluates JavaScript and resolves the JSON-encoded result', async () => {
    const ref = createRef<WebViewRef>()
    const done: WebViewNavigationState[] = []
    await render(
      <WebView ref={ref} html="<body>42</body>" onLoadEnd={(state) => done.push(state)} />,
    )
    await waitFor(() => expect(done.length).toBeGreaterThan(0), { timeout: 10000 })
    expect(ref.current).toBeDefined()

    await expect(ref.current?.evaluateJavaScript('1 + 1')).resolves.toBe('2')
    await expect(ref.current?.evaluateJavaScript('document.body.textContent')).resolves.toBe('"42"')
    await expect(ref.current?.evaluateJavaScript('({ a: 1 })')).resolves.toBe('{"a":1}')
  })

  it('rejects evaluateJavaScript when the script throws', async () => {
    const ref = createRef<WebViewRef>()
    const done: WebViewNavigationState[] = []
    await render(<WebView ref={ref} html="<body>x</body>" onLoadEnd={(state) => done.push(state)} />)
    await waitFor(() => expect(done.length).toBeGreaterThan(0), { timeout: 10000 })
    expect(ref.current).toBeDefined()

    await expect(ref.current?.evaluateJavaScript('throw new Error("boom")')).rejects.toBeDefined()
  })

  it('reports onError for unreachable hosts', async () => {
    const errors: string[] = []
    await render(
      <WebView
        uri="http://127.0.0.1:1/unreachable"
        onError={(error) => errors.push(`${error.code}: ${error.description}`)}
      />,
    )
    await waitFor(() => expect(errors.length).toBeGreaterThan(0), { timeout: 15000 })
  })

  it('navigates history with goBack after a second load', async () => {
    const ref = createRef<WebViewRef>()
    const ended: WebViewNavigationState[] = []
    const result = await render(
      <WebView
        ref={ref}
        uri={`${server}/browser`}
        onLoadEnd={(state) => ended.push(state)}
      />,
    )
    await waitFor(() => expect(ended.length).toBeGreaterThan(0), { timeout: 10000 })

    await result.rerender(
      <WebView
        ref={ref}
        uri={`${server}/ping`}
        onLoadEnd={(state) => ended.push(state)}
      />,
    )
    await waitFor(() => expect(ended.length).toBeGreaterThanOrEqual(2), { timeout: 10000 })
    await waitFor(() => expect(ref.current?.canGoBack).toBe(true), { timeout: 10000 })
    expect(ref.current).toBeDefined()

    ref.current?.goBack()
    await waitFor(() => expect(ref.current?.url).toContain('/browser'), { timeout: 10000 })
  })
})
