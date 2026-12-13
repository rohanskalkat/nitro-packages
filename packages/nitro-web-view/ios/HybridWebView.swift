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

  override init() throws {
    let webView = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
    view = webView
    navigationDelegate = NavigationDelegate()
    try super.init()
    navigationDelegate.owner = self
    webView.navigationDelegate = navigationDelegate
    observations = [
      webView.observe(\.url, options: .new) { [weak self] _, _ in self?.emitNavigationState() },
      webView.observe(\.title, options: .new) { [weak self] _, _ in self?.emitNavigationState() },
      webView.observe(\.isLoading, options: .new) { [weak self] _, _ in self?.emitNavigationState()
      },
      webView.observe(\.canGoBack, options: .new) { [weak self] _, _ in self?.emitNavigationState()
      },
      webView.observe(\.canGoForward, options: .new) { [weak self] _, _ in
        self?.emitNavigationState()
      },
    ]
  }

  var uri: String? {
    didSet {
      guard uri != oldValue, let uri else { return }
      html = nil
      if let url = URL(string: uri) {
        view.load(URLRequest(url: url))
      } else {
        emitError(WebViewError(url: uri, description: "Invalid URL", code: 0))
      }
    }
  }

  var html: String? {
    didSet {
      guard html != oldValue, let html else { return }
      uri = nil
      view.loadHTMLString(html, baseURL: baseUrl.flatMap(URL.init(string:)))
    }
  }

  /// Must be set before `html`; changing it does not reload loaded content.
  var baseUrl: String?

  var javaScriptEnabled: Bool {
    get { view.configuration.defaultWebpagePreferences?.allowsContentJavaScript ?? true }
    set {
      if view.configuration.defaultWebpagePreferences == nil {
        view.configuration.defaultWebpagePreferences = WKWebpagePreferences()
      }
      view.configuration.defaultWebpagePreferences?.allowsContentJavaScript = newValue
    }
  }

  var allowsBackForwardNavigationGestures: Bool {
    get { view.allowsBackForwardNavigationGestures }
    set { view.allowsBackForwardNavigationGestures = newValue }
  }

  var url: String {
    view.url?.absoluteString ?? ""
  }

  var title: String {
    view.title ?? ""
  }

  var loading: Bool {
    view.isLoading
  }

  var canGoBack: Bool {
    view.canGoBack
  }

  var canGoForward: Bool {
    view.canGoForward
  }

  func goBack() throws {
    view.goBack()
  }

  func goForward() throws {
    view.goForward()
  }

  func reload() throws {
    view.reload()
  }

  func stopLoading() throws {
    view.stopLoading()
  }

  func evaluateJavaScript(script: String) throws -> any Promise<String> {
    let promise: any Promise<String> = .pending()
    view.evaluateJavaScript(script) { result, error in
      if let error {
        promise.reject(error: error)
        return
      }
      promise.resolve(result: HybridWebView.serialize(result))
    }
    return promise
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

  private var navigationState: WebViewNavigationState {
    WebViewNavigationState(
      url: url,
      title: title,
      loading: loading,
      canGoBack: canGoBack,
      canGoForward: canGoForward)
  }

  fileprivate func emitLoadStart() {
    onLoadStart?.callAndForget(navigationState)
    emitNavigationState()
  }

  fileprivate func emitLoadEnd() {
    onLoadEnd?.callAndForget(navigationState)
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
    onNavigationStateChange?.callAndForget(navigationState)
  }

  private static func serialize(_ result: Any?) -> String {
    guard let result, !(result is NSNull),
      let data = try? JSONSerialization.data(withJSONObject: result, options: .fragmentsAllowed),
      let string = String(data: data, encoding: .utf8)
    else {
      return "null"
    }
    return string
  }

  fileprivate func isCancelledError(_ error: any Error) -> Bool {
    let nsError = error as NSError
    if nsError.domain == NSURLErrorDomain && nsError.code == NSURLErrorCancelled { return true }
    // A superseded or policy-interrupted load is reported as WebKitErrorDomain 102.
    if nsError.domain == "WebKitErrorDomain" && nsError.code == 102 { return true }
    return false
  }
}

private final class NavigationDelegate: NSObject, WKNavigationDelegate {
  weak var owner: HybridWebView?

  func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
    owner?.emitLoadStart()
  }

  func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
    owner?.emitNavigationState()
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    owner?.emitLoadEnd()
  }

  func webView(
    _ webView: WKWebView,
    didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: any Error
  ) {
    guard let owner, !owner.isCancelledError(error) else { return }
    owner.emitFailure(
      WebViewError(
        url: webView.url?.absoluteString ?? "",
        description: error.localizedDescription,
        code: Double((error as NSError).code)))
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error)
  {
    guard let owner, !owner.isCancelledError(error) else { return }
    owner.emitFailure(
      WebViewError(
        url: webView.url?.absoluteString ?? "",
        description: error.localizedDescription,
        code: Double((error as NSError).code)))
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
        code: Double(response.statusCode)))
  }
}
