package com.margelo.nitro.webview

import android.graphics.Bitmap
import android.net.Uri
import android.net.http.SslError
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState
import java.util.concurrent.atomic.AtomicBoolean
import org.json.JSONObject

class HybridWebView
private constructor(
  private val webView: WebView,
  override val nativeState: ViewState,
) : HybridWebViewSpec(), NativeView, ViewOperations by nativeState {
  private val mainHandler = Handler(Looper.getMainLooper())
  private var onLoadStart: Callback<(state: WebViewNavigationState) -> Unit>? = null
  private var onLoadEnd: Callback<(state: WebViewNavigationState) -> Unit>? = null
  private var onError: Callback<(error: WebViewError) -> Unit>? = null
  private var onNavigationStateChange: Callback<(state: WebViewNavigationState) -> Unit>? = null
  private val disposed = AtomicBoolean(false)
  private var isLoading = false
  // A navigation reported by onPageStarted that has not reached a terminal outcome yet.
  private var hasActiveLoad = false
  // The active load already delivered its terminal onLoadEnd (via failure); onPageFinished must not send a second one.
  private var loadEndEmitted = true
  // The URL the active load reported in onPageStarted; redirects update it.
  private var activeLoadUrl: String? = null
  // A main-frame target that was allowed but has not committed yet (no
  // onPageStarted): 204 responses, downloads, and cancelled navigations never
  // reach onPageStarted, so it is tracked separately from activeLoadUrl.
  private var pendingLoadUrl: String? = null
  // SSL failures are followed by an onReceivedError for the cancelled request;
  // that follow-up must not emit a duplicate onError.
  private var suppressedErrorUrl: String? = null
  // Set by onRenderProcessGone; the WebView can never execute JS again.
  private var renderProcessGone = false
  // Source values from the last afterUpdate(); loads are deferred to afterUpdate()
  // so prop order (uri/html/baseUrl/javaScriptEnabled) cannot affect the result.
  private var appliedUri: String? = null
  private var appliedHtml: String? = null
  private var appliedBaseUrl: String? = null
  private val pendingEvals = mutableListOf<Promise<String>>()
  private var lastNavigationState: WebViewNavigationState? = null

  init {
    webView.webViewClient = NitroWebViewClient()
    webView.webChromeClient = NitroWebChromeClient()
    webView.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      // Locked down to match react-native-webview defaults: file/content access stays off.
      allowFileAccess = false
      allowContentAccess = false
      allowFileAccessFromFileURLs = false
      allowUniversalAccessFromFileURLs = false
      mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
    }
    nativeState.bind(this)
  }

  override var uri: String? = null
  override var html: String? = null
  override var baseUrl: String? = null

  override fun afterUpdate() {
    nativeState.afterUpdate()
    if (disposed.get()) return
    val nextUri = uri
    val nextHtml = html
    // baseUrl applies to the next html load; changing it alone never reloads.
    appliedBaseUrl = baseUrl
    if (nextUri == appliedUri && nextHtml == appliedHtml) return
    appliedUri = nextUri
    appliedHtml = nextHtml
    when {
      nextUri != null -> loadUri(nextUri)
      nextHtml != null -> loadHtml(nextHtml, appliedBaseUrl)
      else -> {
        pendingLoadUrl = "about:blank"
        suppressedErrorUrl = null
        webView.loadUrl("about:blank")
      }
    }
  }

  private fun loadUri(value: String) {
    val parsed = runCatching { Uri.parse(value) }.getOrNull()
    val scheme = parsed?.scheme?.lowercase()
    if (scheme !in ALLOWED_SCHEMES) {
      emitError(value, "Only http, https, data, and about URLs can be loaded.", 0, WebViewErrorKind.INVALID_URL)
      return
    }
    pendingLoadUrl = value
    suppressedErrorUrl = null
    webView.loadUrl(value)
  }

  private fun loadHtml(html: String, base: String?) {
    if (base != null) {
      val scheme = runCatching { Uri.parse(base) }.getOrNull()?.scheme?.lowercase()
      if (scheme !in ALLOWED_SCHEMES) {
        emitError(base, "Only http, https, data, and about base URLs are allowed.", 0, WebViewErrorKind.INVALID_URL)
        return
      }
    }
    pendingLoadUrl = base
    suppressedErrorUrl = null
    webView.loadDataWithBaseURL(base, html, "text/html", "utf-8", null)
  }

  override var javaScriptEnabled: Boolean
    get() = if (disposed.get()) false else webView.settings.javaScriptEnabled
    set(value) {
      if (!disposed.get()) webView.settings.javaScriptEnabled = value
    }

  // iOS only; no Android equivalent on WebView.
  override var allowsBackForwardNavigationGestures: Boolean = false

  override val url: String
    get() = if (disposed.get()) "" else webView.url.orEmpty()

  override val title: String
    get() = if (disposed.get()) "" else webView.title.orEmpty()

  override val loading: Boolean
    get() = !disposed.get() && isLoading

  override val canGoBack: Boolean
    get() = !disposed.get() && webView.canGoBack()

  override val canGoForward: Boolean
    get() = !disposed.get() && webView.canGoForward()

  // History traversals and reloads bypass shouldOverrideUrlLoading, so the
  // target is recorded up front for pre-commit error reporting (matching iOS).
  override fun goBack() {
    if (disposed.get()) return
    val list = webView.copyBackForwardList()
    if (list.currentIndex > 0) {
      pendingLoadUrl = list.getItemAtIndex(list.currentIndex - 1)?.url
      suppressedErrorUrl = null
    }
    webView.goBack()
  }

  override fun goForward() {
    if (disposed.get()) return
    val list = webView.copyBackForwardList()
    if (list.currentIndex + 1 < list.size) {
      pendingLoadUrl = list.getItemAtIndex(list.currentIndex + 1)?.url
      suppressedErrorUrl = null
    }
    webView.goForward()
  }

  override fun reload() {
    if (disposed.get()) return
    pendingLoadUrl = webView.url
    suppressedErrorUrl = null
    webView.reload()
  }

  override fun stopLoading() {
    if (!disposed.get()) webView.stopLoading()
  }

  override fun evaluateJavaScript(script: String): Promise<String> {
    val promise = Promise<String>()
    val evaluate = {
      when {
        disposed.get() -> promise.reject(Error("WebView is disposed."))
        renderProcessGone -> promise.reject(Error("The WebView render process is gone."))
        !webView.settings.javaScriptEnabled ->
          promise.reject(Error("JavaScript is disabled."))
        else -> {
          pendingEvals.add(promise)
          // evaluateJavascript never reports script errors, so the script runs inside a
          // try/catch wrapper that reports {ok, json|error} back as a JSON object.
          // The result is JSON.stringify'd inside the wrapper so cyclic values, BigInt,
          // and DOM nodes degrade to 'null' instead of failing envelope serialization.
          // (0, eval) keeps global-scope eval semantics so `var` decls and function
          // statements behave like a top-level program, matching iOS. Note that pages
          // whose CSP disallows 'unsafe-eval' will always fail the eval call.
          val wrapped =
            "(function(){var r;try{r=(0,eval)(" + quoteScript(script) + ")}" +
              "catch(e){var m;try{m=String(e&&e.message||e)}catch(_){m='JavaScript evaluation failed.'}return{ok:false,error:m}}" +
              "var s;try{s=JSON.stringify(r===undefined?null:r)}catch(_){s='null'}" +
              "return{ok:true,json:s===undefined?'null':s}})()"
          webView.evaluateJavascript(wrapped) { value ->
            // dispose() or a dead renderer may have already rejected this promise.
            if (!pendingEvals.remove(promise)) return@evaluateJavascript
            try {
              if (value == null || value == "null") {
                // The wrapper always returns an object; null means the WebView
                // never ran it (destroyed or navigated away mid-eval).
                promise.reject(Error("JavaScript evaluation produced no result."))
              } else {
                val outcome = JSONObject(value)
                if (outcome.optBoolean("ok")) {
                  promise.resolve(outcome.optString("json", "null"))
                } else {
                  promise.reject(Error(outcome.optString("error", "JavaScript evaluation failed.")))
                }
              }
            } catch (exception: Exception) {
              promise.reject(exception)
            }
          }
        }
      }
    }
    if (Looper.myLooper() == Looper.getMainLooper()) {
      evaluate()
    } else {
      mainHandler.post(evaluate)
    }
    return promise
  }

  override fun setOnLoadStart(callback: Callback<(state: WebViewNavigationState) -> Unit>?) {
    onLoadStart = callback
  }

  override fun setOnLoadEnd(callback: Callback<(state: WebViewNavigationState) -> Unit>?) {
    onLoadEnd = callback
  }

  override fun setOnError(callback: Callback<(error: WebViewError) -> Unit>?) {
    onError = callback
  }

  override fun setOnNavigationStateChange(callback: Callback<(state: WebViewNavigationState) -> Unit>?) {
    onNavigationStateChange = callback
  }

  // Like WKWebView on iOS, a WebView is a leaf: children are rejected rather than
  // silently added to the WebView's internal ViewGroup.
  override fun appendChild(child: com.margelo.nitro.renderer.HybridViewSpec) {
    throw IllegalStateException("HybridWebView does not support children.")
  }

  override fun insertBefore(child: com.margelo.nitro.renderer.HybridViewSpec, beforeChild: com.margelo.nitro.renderer.HybridViewSpec) {
    throw IllegalStateException("HybridWebView does not support children.")
  }

  override fun removeChild(child: com.margelo.nitro.renderer.HybridViewSpec) {
    throw IllegalStateException("HybridWebView does not support children.")
  }

  override fun dispose() {
    if (!disposed.compareAndSet(false, true)) return
    val cleanup = {
      // Detach the client and callbacks before stopLoading so abort callbacks
      // cannot fire into already-released JS callbacks.
      webView.webViewClient = WebViewClient()
      webView.webChromeClient = WebChromeClient()
      onLoadStart = null
      onLoadEnd = null
      onError = null
      onNavigationStateChange = null
      webView.stopLoading()
      // pendingEvals is only touched on the main thread; drain it here.
      val pending = pendingEvals.toList()
      pendingEvals.clear()
      val disposedError = Error("WebView is disposed.")
      for (promise in pending) {
        promise.reject(disposedError)
      }
      (webView.parent as? ViewGroup)?.removeView(webView)
      webView.destroy()
      // Release the hybrid only after the clients are detached so no client
      // callback can fire into a released JS object.
      super.dispose()
    }
    if (Looper.myLooper() == Looper.getMainLooper()) {
      cleanup()
    } else {
      mainHandler.post(cleanup)
    }
  }

  private fun navigationState(urlOverride: String? = null): WebViewNavigationState =
    WebViewNavigationState(
      url = urlOverride ?: url,
      title = title,
      loading = loading,
      canGoBack = canGoBack,
      canGoForward = canGoForward,
    )

  private fun emitNavigationState(urlOverride: String? = null) {
    val state = navigationState(urlOverride)
    if (state == lastNavigationState) return
    lastNavigationState = state
    onNavigationStateChange?.callAndForget(state)
  }

  // Chromium canonicalizes URLs across callbacks: trailing slashes on origins,
  // stripped fragments, and normalized ports must not make a live callback
  // look stale.
  private fun normalizeUrl(raw: String): String =
    try {
      val uri = Uri.parse(raw)
      if (uri.isOpaque) {
        // Opaque URIs (data:, about:) have no host/path; compare scheme+SSP.
        "${uri.scheme?.lowercase().orEmpty()}:${uri.schemeSpecificPart.orEmpty()}"
      } else {
        val scheme = uri.scheme?.lowercase().orEmpty()
        val host = uri.host?.lowercase().orEmpty()
        val port = uri.port
        val defaultPort = (scheme == "http" && port == 80) || (scheme == "https" && port == 443)
        val portPart = if (port < 0 || defaultPort) "" else ":$port"
        val path = uri.path.orEmpty().removeSuffix("/")
        val query = uri.query?.let { "?$it" }.orEmpty()
        "$scheme://$host$portPart$path$query"
      }
    } catch (_: Exception) {
      raw
    }

  private fun urlsMatch(a: String?, b: String?): Boolean =
    a != null && b != null && (a == b || normalizeUrl(a) == normalizeUrl(b))

  /** Non-terminal failure: the page may still finish loading. */
  private fun emitError(failingUrl: String?, description: String, code: Int, kind: WebViewErrorKind) {
    onError?.callAndForget(
      WebViewError(url = failingUrl ?: url, description = description, code = code.toDouble(), kind = kind),
    )
    emitNavigationState()
  }

  /** Terminal failure: ends the active load, emitting onError then onLoadEnd. */
  private fun emitFailure(failingUrl: String?, description: String, code: Int, kind: WebViewErrorKind) {
    isLoading = false
    hasActiveLoad = false
    loadEndEmitted = true
    activeLoadUrl = null
    emitError(failingUrl, description, code, kind)
    onLoadEnd?.callAndForget(navigationState(failingUrl))
  }

  /** Ends the active load without an error (superseded or stopped navigations). */
  private fun emitLoadEndQuietly(failingUrl: String? = null) {
    isLoading = false
    hasActiveLoad = false
    loadEndEmitted = true
    activeLoadUrl = null
    onLoadEnd?.callAndForget(navigationState(failingUrl))
    emitNavigationState(failingUrl)
  }

  private inner class NitroWebViewClient : WebViewClient() {
    override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
      if (disposed.get()) return
      isLoading = true
      if (!hasActiveLoad) {
        hasActiveLoad = true
        loadEndEmitted = false
        onLoadStart?.callAndForget(navigationState(url))
      }
      // Redirect hops inside one navigation re-enter here without a new load.
      activeLoadUrl = url
      pendingLoadUrl = null
      suppressedErrorUrl = null
      emitNavigationState(url)
    }

    override fun onPageFinished(view: WebView, url: String?) {
      if (disposed.get()) return
      if (hasActiveLoad && url != null &&
        !urlsMatch(url, activeLoadUrl) && !urlsMatch(url, pendingLoadUrl)
      ) {
        // A stale finish for a superseded load; the active load is still running.
        return
      }
      isLoading = false
      if (hasActiveLoad && !loadEndEmitted) {
        loadEndEmitted = true
        hasActiveLoad = false
        activeLoadUrl = null
        // Only a finish for the pending target consumes it; a finish matching
        // the active load can still arrive after a superseding load set a new
        // pending target, and wiping it would drop its pre-commit failures.
        if (url == null || urlsMatch(url, pendingLoadUrl)) {
          pendingLoadUrl = null
        }
        onLoadEnd?.callAndForget(navigationState(url))
      }
      emitNavigationState(url)
    }

    override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
      if (disposed.get()) return
      // SPA pushState/replaceState changes the page URL without a new load;
      // keep the active URL current so later callbacks are not dropped as stale.
      if (hasActiveLoad) {
        activeLoadUrl = url
      }
      emitNavigationState(url)
    }

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest?): Boolean {
      if (disposed.get()) return false
      val target = request?.url ?: return false
      val scheme = target.scheme?.lowercase()
      if (scheme in ALLOWED_SCHEMES) {
        // Renderer-initiated main-frame navigations are allowed; record the
        // target so failures arriving before onPageStarted are not dropped.
        // 204 responses, downloads, and cancelled navigations never commit, so
        // this stays pending instead of clobbering the still-active load.
        if (request.isForMainFrame) {
          pendingLoadUrl = target.toString()
          suppressedErrorUrl = null
        }
        return false
      }
      // In-page navigations to disallowed schemes are blocked in every frame;
      // only main-frame blocks surface as errors.
      if (request.isForMainFrame) {
        val description = "Navigation to '${scheme ?: "unknown"}' URLs is not allowed."
        if (request.isRedirect) {
          // Blocking a server redirect cancels the whole navigation without an
          // onReceivedError or onPageFinished, so close it out here: a pending
          // target is consumed and an in-flight load must not stay loading.
          pendingLoadUrl = null
          if (hasActiveLoad && !loadEndEmitted) {
            emitFailure(target.toString(), description, 0, WebViewErrorKind.INVALID_URL)
          } else {
            emitError(target.toString(), description, 0, WebViewErrorKind.INVALID_URL)
          }
        } else {
          emitError(target.toString(), description, 0, WebViewErrorKind.INVALID_URL)
        }
      }
      return true
    }

    override fun onReceivedError(view: WebView, request: WebResourceRequest?, error: WebResourceError?) {
      if (disposed.get()) return
      if (request?.isForMainFrame != true) return
      val requestUrl = request.url?.toString()
      if (suppressedErrorUrl != null && urlsMatch(requestUrl, suppressedErrorUrl)) {
        // Chromium reports a second error for the request an SSL cancel
        // aborted; the failure was already emitted.
        suppressedErrorUrl = null
        return
      }
      val matchesActive = urlsMatch(requestUrl, activeLoadUrl)
      val matchesPending = urlsMatch(requestUrl, pendingLoadUrl)
      if (hasActiveLoad) {
        if (requestUrl != null && !matchesActive && !matchesPending) {
          // The error belongs to a load that is neither active nor pending.
          return
        }
      } else if (!matchesPending) {
        // No load in flight and no pending target: a late error from a load
        // that already terminated.
        return
      }
      // The error consumed the pending target either way.
      if (matchesPending) {
        pendingLoadUrl = null
      }
      val description = error?.description?.toString().orEmpty()
      // A new load or stopLoading() aborts the in-progress one; Chromium reports it as
      // ERROR_UNKNOWN/"net::ERR_ABORTED". When the active load was superseded by a
      // pending target that then aborted, the pending error is the sequence's
      // terminal event: close the load without an error.
      if (error?.errorCode == WebViewClient.ERROR_UNKNOWN && description.contains("ERR_ABORTED")) {
        if (hasActiveLoad && !loadEndEmitted) {
          emitLoadEndQuietly(request.url?.toString())
        }
        return
      }
      if (hasActiveLoad && !loadEndEmitted) {
        emitFailure(
          request.url?.toString(),
          description,
          error?.errorCode ?: 0,
          WebViewErrorKind.NETWORK,
        )
      } else {
        // A load that never reached onPageStarted (or already ended) fails
        // without an onLoadEnd pairing.
        emitError(
          request.url?.toString(),
          description,
          error?.errorCode ?: 0,
          WebViewErrorKind.NETWORK,
        )
      }
    }

    override fun onReceivedSslError(view: WebView, handler: SslErrorHandler?, error: SslError?) {
      if (disposed.get()) return
      handler?.cancel()
      val failingUrl = error?.url ?: return
      // Top-level failures are navigation failures; subresource failures only
      // matter while a load is in flight. Chromium keeps view.url on the
      // previously committed page until the failing navigation commits, so the
      // in-flight targets (active and pending) are compared too.
      val isTopLevel =
        (hasActiveLoad && (urlsMatch(failingUrl, view.url) || urlsMatch(failingUrl, activeLoadUrl))) ||
          urlsMatch(failingUrl, pendingLoadUrl)
      if (!isTopLevel) return
      if (urlsMatch(failingUrl, pendingLoadUrl)) {
        pendingLoadUrl = null
      }
      // The cancel triggers an onReceivedError for the same request; remember
      // it so the follow-up does not emit a duplicate onError.
      suppressedErrorUrl = failingUrl
      if (hasActiveLoad && !loadEndEmitted) {
        emitFailure(
          failingUrl,
          "SSL error: ${sslDescription(error.primaryError)}",
          error.primaryError,
          WebViewErrorKind.NETWORK,
        )
      } else {
        emitError(
          failingUrl,
          "SSL error: ${sslDescription(error.primaryError)}",
          error.primaryError,
          WebViewErrorKind.NETWORK,
        )
      }
    }

    override fun onReceivedHttpError(
      view: WebView,
      request: WebResourceRequest?,
      errorResponse: WebResourceResponse?,
    ) {
      if (disposed.get()) return
      if (request?.isForMainFrame != true) return
      val response = errorResponse ?: return
      // HTTP/2 and HTTP/3 responses carry no reason phrase.
      val description = response.reasonPhrase?.takeUnless { it.isBlank() } ?: "HTTP ${response.statusCode}"
      emitError(request.url?.toString(), description, response.statusCode, WebViewErrorKind.HTTP)
    }

    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
      if (disposed.get()) return true
      renderProcessGone = true
      pendingLoadUrl = null
      suppressedErrorUrl = null
      val description = if (detail.didCrash()) {
        "The WebView render process crashed."
      } else {
        "The WebView render process was killed by the system."
      }
      if (hasActiveLoad && !loadEndEmitted) {
        emitFailure(webView.url, description, 0, WebViewErrorKind.RENDER_PROCESS)
      } else {
        activeLoadUrl = null
        emitError(webView.url, description, 0, WebViewErrorKind.RENDER_PROCESS)
      }
      // A dead renderer never invokes eval ValueCallbacks.
      val pending = pendingEvals.toList()
      pendingEvals.clear()
      val renderError = Error(description)
      for (promise in pending) {
        promise.reject(renderError)
      }
      // Returning false would let the system kill the entire application.
      return true
    }
  }

  private inner class NitroWebChromeClient : WebChromeClient() {
    override fun onReceivedTitle(view: WebView, title: String?) {
      if (disposed.get()) return
      emitNavigationState()
    }
  }

  companion object : HybridWebViewSpec.Companion {
    private val ALLOWED_SCHEMES = setOf("http", "https", "data", "about")

    override fun constructor(): HybridWebView {
      val webView = WebView(AndroidHost.context)
      val state = ViewState(webView)
      return HybridWebView(webView, state)
    }

    private fun sslDescription(primaryError: Int): String =
      when (primaryError) {
        SslError.SSL_DATE_INVALID -> "The date of the certificate is invalid"
        SslError.SSL_EXPIRED -> "The certificate has expired"
        SslError.SSL_IDMISMATCH -> "Hostname mismatch"
        SslError.SSL_INVALID -> "A generic error occurred"
        SslError.SSL_NOTYETVALID -> "The certificate is not yet valid"
        SslError.SSL_UNTRUSTED -> "The certificate authority is not trusted"
        else -> "Unknown SSL error"
      }

    private fun quoteScript(script: String): String =
      JSONObject.quote(script)
        // U+2028/U+2029 are invalid bare characters in string literals on older engines.
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
  }
}
