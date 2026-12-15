internal import Foundation
internal import NitroModules
internal import NitroUIRenderer
internal import WebKit

final class HybridWebView: HybridWebViewSpec {
  typealias AllowedChildrenType = Never

  let view: WKWebView
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  private var onLoadStart: (any Callback<(WebViewNavigationState), Void>)?
  private var onLoadEnd: (any Callback<(WebViewNavigationState), Void>)?
  private var onError: (any Callback<(WebViewError), Void>)?
  private var onNavigationStateChange: (any Callback<(WebViewNavigationState), Void>)?
  private var observations: [NSKeyValueObservation] = []
  private let navigationDelegate: NavigationDelegate
  /// The navigation reported by didStartProvisionalNavigation that owns all callbacks.
  private var activeNavigation: WKNavigation?
  /// Whether a navigation is awaiting its terminal didFinish/didFail callback.
  private var hasActiveLoad = false
  // Source values from the last afterUpdate(); loads are deferred to afterUpdate()
  // so prop order (uri/html/baseUrl/javaScriptEnabled) cannot affect the result.
  private var appliedUri: String?
  private var appliedHtml: String?
  private var appliedBaseUrl: String?
  private var disposed = false
  private var pendingEvals: [UUID: any Promise<String>] = [:]
  private var lastNavigationState: WebViewNavigationState?

  fileprivate static let allowedSchemes: Set<String> = ["http", "https", "data", "about"]

  override init() throws {
    let webView = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
    view = webView
    navigationDelegate = NavigationDelegate()
    try super.init()
    navigationDelegate.owner = self
    webView.navigationDelegate = navigationDelegate
    observations = [
      webView.observe(\.url, options: .new) { [weak self] _, _ in self?.emitNavigationState() },
      webView.observe(\.title, options: .new) { [weak self] _, _ in self?.emitNavigationState()
      },
      webView.observe(\.isLoading, options: .new) { [weak self] _, _ in self?.emitNavigationState()
      },
      webView.observe(\.canGoBack, options: .new) { [weak self] _, _ in self?.emitNavigationState()
      },
      webView.observe(\.canGoForward, options: .new) { [weak self] _, _ in
        self?.emitNavigationState()
      },
    ]
  }

  var uri: String?
  var html: String?
  var baseUrl: String?

  func afterUpdate() throws {
    guard !disposed else { return }
    let nextUri = uri
    let nextHtml = html
    // baseUrl applies to the next html load; changing it alone never reloads.
    appliedBaseUrl = baseUrl
    guard nextUri != appliedUri || nextHtml != appliedHtml else { return }
    appliedUri = nextUri
    appliedHtml = nextHtml
    if let nextUri {
      loadUri(nextUri)
    } else if let nextHtml {
      loadHtml(nextHtml, base: appliedBaseUrl)
    } else if let blank = URL(string: "about:blank") {
      // Navigation tracking starts in navigationStarted(); assigning here
      // would orphan a still-active load when this one supersedes it.
      _ = view.load(URLRequest(url: blank))
    }
  }

  private static func validatedUrl(_ value: String) -> URL? {
    guard let scheme = URLComponents(string: value)?.scheme?.lowercased(),
      allowedSchemes.contains(scheme),
      let url = URL(string: value)
    else { return nil }
    return url
  }

  private func loadUri(_ value: String) {
    guard let url = HybridWebView.validatedUrl(value) else {
      emitError(
        WebViewError(
          url: value,
          description: "Only http, https, data, and about URLs can be loaded.",
          code: 0,
          kind: .invalidUrl))
      return
    }
    // Navigation tracking starts in navigationStarted(); assigning here would
    // orphan a still-active load when this one supersedes it.
    _ = view.load(URLRequest(url: url))
  }

  private func loadHtml(_ html: String, base: String?) {
    var baseURL: URL?
    if let base {
      guard let url = HybridWebView.validatedUrl(base) else {
        emitError(
          WebViewError(
            url: base,
            description: "Only http, https, data, and about base URLs are allowed.",
            code: 0,
            kind: .invalidUrl))
        return
      }
      baseURL = url
    }
    _ = view.loadHTMLString(html, baseURL: baseURL)
  }

  var javaScriptEnabled: Bool {
    get { view.configuration.defaultWebpagePreferences?.allowsContentJavaScript ?? true }
    set {
      guard !disposed else { return }
      if view.configuration.defaultWebpagePreferences == nil {
        view.configuration.defaultWebpagePreferences = WKWebpagePreferences()
      }
      view.configuration.defaultWebpagePreferences?.allowsContentJavaScript = newValue
    }
  }

  var allowsBackForwardNavigationGestures: Bool {
    get { view.allowsBackForwardNavigationGestures }
    set {
      guard !disposed else { return }
      view.allowsBackForwardNavigationGestures = newValue
    }
  }

  var url: String {
    disposed ? "" : view.url?.absoluteString ?? ""
  }

  var title: String {
    disposed ? "" : view.title ?? ""
  }

  var loading: Bool {
    !disposed && view.isLoading
  }

  var canGoBack: Bool {
    !disposed && view.canGoBack
  }

  var canGoForward: Bool {
    !disposed && view.canGoForward
  }

  func goBack() throws {
    guard !disposed else { return }
    _ = view.goBack()
  }

  func goForward() throws {
    guard !disposed else { return }
    _ = view.goForward()
  }

  func reload() throws {
    guard !disposed else { return }
    _ = view.reload()
  }

  func stopLoading() throws {
    guard !disposed else { return }
    view.stopLoading()
  }

  func evaluateJavaScript(script: String) throws -> any Promise<String> {
    let promise: any Promise<String> = .pending()
    guard Thread.isMainThread else {
      DispatchQueue.main.async { [weak self] in
        guard let self else {
          promise.reject(error: RuntimeError("WebView is disposed."))
          return
        }
        self.evaluateJavaScriptOnMain(script: script, promise: promise)
      }
      return promise
    }
    evaluateJavaScriptOnMain(script: script, promise: promise)
    return promise
  }

  private func evaluateJavaScriptOnMain(script: String, promise: any Promise<String>) {
    if disposed {
      promise.reject(error: RuntimeError("WebView is disposed."))
      return
    }
    // Per the spec, evaluation rejects when JavaScript is disabled.
    guard javaScriptEnabled else {
      promise.reject(error: RuntimeError("JavaScript is disabled."))
      return
    }
    let token = UUID()
    pendingEvals[token] = promise
    // The script runs inside a try/catch wrapper that reports {ok, json|error};
    // JSON.stringify runs in-page so cyclic values, BigInt, and DOM nodes
    // degrade to 'null' exactly like on Android. (0, eval) keeps global-scope
    // eval semantics. Pages whose CSP disallows 'unsafe-eval' fail the eval.
    let wrapped =
      "(function(){var r;try{r=(0,eval)(\(HybridWebView.quoteScript(script)))}"
      + "catch(e){var m;try{m=String(e&&e.message||e)}catch(_){m='JavaScript evaluation failed.'}return{ok:false,error:m}}"
      + "var s;try{s=JSON.stringify(r===undefined?null:r)}catch(_){s='null'}"
      + "return{ok:true,json:s===undefined?'null':s}})()"
    view.evaluateJavaScript(wrapped) { [weak self] result, error in
      guard let self else { return }
      // dispose() or a dead content process may have already rejected this promise.
      guard let promise = self.pendingEvals.removeValue(forKey: token) else { return }
      if let error {
        promise.reject(error: error)
        return
      }
      self.settleEvalOutcome(result, promise: promise)
    }
  }

  private func settleEvalOutcome(_ result: Any?, promise: any Promise<String>) {
    guard let outcome = result as? [String: Any], let ok = outcome["ok"] as? Bool else {
      // The wrapper always returns an object; nil means the eval never ran.
      promise.reject(error: RuntimeError("JavaScript evaluation produced no result."))
      return
    }
    if ok {
      promise.resolve(result: (outcome["json"] as? String) ?? "null")
    } else {
      promise.reject(
        error: RuntimeError((outcome["error"] as? String) ?? "JavaScript evaluation failed."))
    }
  }

  private static func quoteScript(_ script: String) -> String {
    guard let data = try? JSONSerialization.data(withJSONObject: [script]),
      var quoted = String(data: data, encoding: .utf8), quoted.count >= 2
    else { return "\"\"" }
    quoted.removeFirst()
    quoted.removeLast()
    // U+2028/U+2029 are invalid bare characters in string literals on older engines.
    return
      quoted
      .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
      .replacingOccurrences(of: "\u{2029}", with: "\\u2029")
  }

  func setOnLoadStart(callback: (any Callback<(WebViewNavigationState), Void>)?) throws {
    onLoadStart = callback
  }

  func setOnLoadEnd(callback: (any Callback<(WebViewNavigationState), Void>)?) throws {
    onLoadEnd = callback
  }

  func setOnError(callback: (any Callback<(WebViewError), Void>)?) throws {
    onError = callback
  }

  func setOnNavigationStateChange(callback: (any Callback<(WebViewNavigationState), Void>)?) throws
  {
    onNavigationStateChange = callback
  }

  deinit {
    // A view released without dispose() still settles in-flight evals.
    for (_, promise) in pendingEvals {
      promise.reject(error: RuntimeError("WebView is disposed."))
    }
  }

  /// Releases the WKWebView, its delegate and KVO observations, pending eval
  /// promises, and all JS callbacks so unmount cannot leak the native view.
  func dispose() {
    guard Thread.isMainThread else {
      // Strong self: HybridObject::disposeRaw clears the JS native-state
      // immediately, so a weak capture would deallocate self (and WKWebView)
      // on the calling thread before the main-queue block runs.
      DispatchQueue.main.async { self.dispose() }
      return
    }
    guard !disposed else { return }
    disposed = true
    observations.forEach { $0.invalidate() }
    observations.removeAll()
    // Detach the delegate and callbacks before stopLoading so abort callbacks
    // cannot fire into already-released JS callbacks.
    view.navigationDelegate = nil
    navigationDelegate.owner = nil
    onLoadStart = nil
    onLoadEnd = nil
    onError = nil
    onNavigationStateChange = nil
    view.stopLoading()
    let pending = pendingEvals
    pendingEvals.removeAll()
    for (_, promise) in pending {
      promise.reject(error: RuntimeError("WebView is disposed."))
    }
    view.pauseAllMediaPlayback(completionHandler: nil)
    view.removeFromSuperview()
  }

  private func navigationState(loadingOverride: Bool? = nil) -> WebViewNavigationState {
    WebViewNavigationState(
      url: url,
      title: title,
      loading: loadingOverride ?? loading,
      canGoBack: canGoBack,
      canGoForward: canGoForward)
  }

  fileprivate func emitLoadStart() {
    onLoadStart?.callAndForget(navigationState())
    emitNavigationState()
  }

  fileprivate func emitLoadEnd() {
    // The finished load is never loading; when it was superseded, live
    // isLoading already tracks the replacement navigation. Matches Android's
    // isLoading = false before onLoadEnd.
    onLoadEnd?.callAndForget(navigationState(loadingOverride: false))
    emitNavigationState()
  }

  /// Non-terminal failure: the page may still finish loading.
  fileprivate func emitError(_ error: WebViewError) {
    onError?.callAndForget(error)
    emitNavigationState()
  }

  /// Terminal failure: the navigation ended, so load-end fires after the error.
  fileprivate func emitFailure(_ error: WebViewError) {
    emitError(error)
    emitLoadEnd()
  }

  fileprivate func emitNavigationState() {
    let state = navigationState()
    if let last = lastNavigationState,
      last.url == state.url, last.title == state.title, last.loading == state.loading,
      last.canGoBack == state.canGoBack, last.canGoForward == state.canGoForward
    {
      return
    }
    lastNavigationState = state
    onNavigationStateChange?.callAndForget(state)
  }

  fileprivate func isCancelledError(_ error: any Error) -> Bool {
    let nsError = error as NSError
    if nsError.domain == NSURLErrorDomain && nsError.code == NSURLErrorCancelled { return true }
    // A superseded or policy-interrupted load is reported as WebKitErrorDomain 102.
    if nsError.domain == "WebKitErrorDomain" && nsError.code == 102 { return true }
    return false
  }

  // MARK: - Navigation state machine (called by NavigationDelegate)

  fileprivate func navigationStarted(_ navigation: WKNavigation?) {
    guard let navigation else { return }
    if hasActiveLoad && activeNavigation !== navigation {
      // A superseded load's cancellation is dropped by the identity check in
      // navigationFailed; close it here so onLoadStart/onLoadEnd stay paired
      // and events match Android ordering (onLoadEnd(A) before onLoadStart(B)).
      emitLoadEnd()
      hasActiveLoad = false
    }
    activeNavigation = navigation
    if !hasActiveLoad {
      hasActiveLoad = true
      emitLoadStart()
    }
    emitNavigationState()
  }

  fileprivate func navigationFinished(_ navigation: WKNavigation?) {
    // Stale finishes from superseded navigations are ignored.
    guard let navigation, navigation === activeNavigation else { return }
    // A navigation tracked before didStartProvisionalNavigation must not emit
    // an unpaired onLoadEnd when cancelled before committing.
    let hadActiveLoad = hasActiveLoad
    activeNavigation = nil
    hasActiveLoad = false
    guard hadActiveLoad else { return }
    emitLoadEnd()
  }

  fileprivate func navigationFailed(_ navigation: WKNavigation?, error: any Error) {
    guard let navigation, navigation === activeNavigation else { return }
    let hadActiveLoad = hasActiveLoad
    activeNavigation = nil
    hasActiveLoad = false
    if isCancelledError(error) {
      // Cancelled navigations (stopLoading, superseded loads) end quietly so
      // onLoadStart/onLoadEnd stay paired without a spurious onError.
      if hadActiveLoad {
        emitLoadEnd()
      }
      return
    }
    let nsError = error as NSError
    let failingUrl =
      (nsError.userInfo[NSURLErrorFailingURLStringErrorKey] as? String)
      ?? (nsError.userInfo[NSURLErrorFailingURLErrorKey] as? URL)?.absoluteString
      ?? url
    let webViewError = WebViewError(
      url: failingUrl,
      description: error.localizedDescription,
      code: Double(nsError.code),
      kind: .network)
    if hadActiveLoad {
      emitFailure(webViewError)
    } else {
      emitError(webViewError)
    }
  }

  fileprivate func contentProcessTerminated() {
    let hadActiveLoad = hasActiveLoad
    activeNavigation = nil
    hasActiveLoad = false
    let error = WebViewError(
      url: url,
      description: "The web content process was terminated.",
      code: 0,
      kind: .renderProcess)
    if hadActiveLoad {
      emitFailure(error)
    } else {
      emitError(error)
    }
    // A dead content process never invokes pending eval completions.
    let pending = pendingEvals
    pendingEvals.removeAll()
    for (_, promise) in pending {
      promise.reject(error: RuntimeError(error.description))
    }
  }

  fileprivate func navigationBlocked(url: URL?, scheme: String) {
    emitError(
      WebViewError(
        url: url?.absoluteString ?? "",
        description: "Navigation to '\(scheme)' URLs is not allowed.",
        code: 0,
        kind: .invalidUrl))
  }
}

private final class NavigationDelegate: NSObject, WKNavigationDelegate {
  weak var owner: HybridWebView?

  func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
    owner?.navigationStarted(navigation)
  }

  func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
    owner?.emitNavigationState()
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    owner?.navigationFinished(navigation)
  }

  func webView(
    _ webView: WKWebView,
    didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: any Error
  ) {
    owner?.navigationFailed(navigation, error: error)
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error)
  {
    owner?.navigationFailed(navigation, error: error)
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    owner?.contentProcessTerminated()
  }

  func webView(
    _ webView: WKWebView,
    decidePolicyFor navigationAction: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    // Navigations to disallowed or scheme-less URLs are blocked in every frame
    // (main frame, iframes, and target=_blank); only top-level blocks surface
    // as errors.
    let url = navigationAction.request.url
    let scheme = url?.scheme?.lowercased()
    if scheme == nil || !HybridWebView.allowedSchemes.contains(scheme!) {
      decisionHandler(.cancel)
      if navigationAction.targetFrame?.isMainFrame ?? true {
        owner?.navigationBlocked(url: url, scheme: scheme ?? "unknown")
      }
      return
    }
    decisionHandler(.allow)
  }

  func webView(
    _ webView: WKWebView,
    decidePolicyFor navigationResponse: WKNavigationResponse,
    decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
  ) {
    decisionHandler(.allow)
    guard let owner, navigationResponse.isForMainFrame,
      let response = navigationResponse.response as? HTTPURLResponse,
      response.statusCode >= 400
    else { return }
    owner.emitError(
      WebViewError(
        url: response.url?.absoluteString ?? "",
        description: HTTPURLResponse.localizedString(forStatusCode: response.statusCode),
        code: Double(response.statusCode),
        kind: .http))
  }
}
