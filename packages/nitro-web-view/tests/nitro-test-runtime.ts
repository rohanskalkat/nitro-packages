// Preloads for every package run in the same process during repository-wide
// test runs, so shared state lives on globalThis exactly once. The hybrid
// registry itself is created by nitro-compat's preload; this module only uses
// the global map so it stays correct regardless of preload order.
const hybridRegistry: Map<string, object> = (globalThis.__nitroTestHybridRegistry ??= new Map())

export function registerHybridClassForTests<T extends object>(name: string, value: T): T {
  hybridRegistry.set(name, value)
  return value
}

declare global {
  var __nitroTestHybridRegistry: Map<string, object> | undefined
  var __nitroTestWebViewInstances: TestWebView[] | undefined
}

export interface TestNavigationState {
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
}

/**
 * Test double for the native `webview.WebView` hybrid class. It records the
 * imperative calls the component makes and lets tests drive navigation events
 * the way the platform WebView clients do.
 */
export class TestWebView {
  uri?: string
  html?: string
  baseUrl?: string
  javaScriptEnabled = true
  allowsBackForwardNavigationGestures = false

  url = ''
  title = ''
  loading = false
  canGoBack = false
  canGoForward = false

  goBackCalls = 0
  goForwardCalls = 0
  reloadCalls = 0
  stopLoadingCalls = 0
  onLoadStart?: (state: TestNavigationState) => void
  onLoadEnd?: (state: TestNavigationState) => void
  onError?: (error: { url: string; description: string; code: number }) => void
  onNavigationStateChange?: (state: TestNavigationState) => void
  evaluateJavaScriptHandler: (script: string) => Promise<string> = () => Promise.resolve('null')

  goBack() {
    this.goBackCalls += 1
  }
  goForward() {
    this.goForwardCalls += 1
  }
  reload() {
    this.reloadCalls += 1
  }
  stopLoading() {
    this.stopLoadingCalls += 1
  }
  evaluateJavaScript(script: string): Promise<string> {
    return this.evaluateJavaScriptHandler(script)
  }
  setOnLoadStart(callback?: (state: TestNavigationState) => void) {
    this.onLoadStart = callback
  }
  setOnLoadEnd(callback?: (state: TestNavigationState) => void) {
    this.onLoadEnd = callback
  }
  setOnError(callback?: (error: { url: string; description: string; code: number }) => void) {
    this.onError = callback
  }
  setOnNavigationStateChange(callback?: (state: TestNavigationState) => void) {
    this.onNavigationStateChange = callback
  }

  /** Simulates the native navigation lifecycle for a test. */
  emitNavigation(state: Partial<TestNavigationState>) {
    Object.assign(this, state)
    const snapshot: TestNavigationState = {
      url: this.url,
      title: this.title,
      loading: this.loading,
      canGoBack: this.canGoBack,
      canGoForward: this.canGoForward,
    }
    this.onNavigationStateChange?.(snapshot)
    if (this.loading) this.onLoadStart?.(snapshot)
    else this.onLoadEnd?.(snapshot)
  }

  constructor() {
    webViewInstances.push(this)
  }
}

export const webViewInstances: TestWebView[] = (globalThis.__nitroTestWebViewInstances ??= [])

export function resetWebViewHarness(): void {
  webViewInstances.length = 0
}
