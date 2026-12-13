package com.margelo.nitro.webview

import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState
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
  private var isLoading = false
  // A main-frame failure already delivered onLoadEnd; onPageFinished must not send a second one.
  private var loadEnded = true
  private var disposed = false

  init {
    webView.webViewClient = NitroWebViewClient()
    webView.webChromeClient = NitroWebChromeClient()
    webView.settings.javaScriptEnabled = true
    nativeState.bind(this)
  }

  override var uri: String? = null
    set(value) {
      if (field == value) return
      field = value
      if (value != null) {
        html = null
        webView.loadUrl(value)
      }
    }

  override var html: String? = null
    set(value) {
      if (field == value) return
      field = value
      if (value != null) {
        uri = null
        webView.loadDataWithBaseURL(baseUrl, value, "text/html", "utf-8", null)
      }
    }

  /** Must be set before `html`; changing it does not reload loaded content. */
  override var baseUrl: String? = null

  override var javaScriptEnabled: Boolean
    get() = webView.settings.javaScriptEnabled
    set(value) {
      webView.settings.javaScriptEnabled = value
    }

  // Apple platforms only; no Android equivalent on WebView.
  override var allowsBackForwardNavigationGestures: Boolean = false

  override val url: String
    get() = webView.url.orEmpty()

  override val title: String
    get() = webView.title.orEmpty()

  override val loading: Boolean
    get() = isLoading

  override val canGoBack: Boolean
    get() = webView.canGoBack()

  override val canGoForward: Boolean
    get() = webView.canGoForward()

  override fun goBack() {
    webView.goBack()
  }

  override fun goForward() {
    webView.goForward()
  }

  override fun reload() {
    webView.reload()
  }

  override fun stopLoading() {
    webView.stopLoading()
  }

  override fun evaluateJavaScript(script: String): Promise<String> {
    val promise = Promise<String>()
    val evaluate = {
      if (disposed) {
        promise.reject(Error("WebView is disposed."))
      } else {
        // evaluateJavascript swallows script errors, so the script runs inside
        // a try/catch wrapper that reports {ok, result|error} back.
        val wrapped =
          "(function(){try{var r=eval(" + JSONObject.quote(script) + ");" +
            "var s=JSON.stringify(r===undefined?null:r);" +
            "return JSON.stringify({ok:true,result:s===undefined?'null':s})" +
            "}catch(e){return JSON.stringify({ok:false,error:String(e&&e.message||e)})}})()"
        webView.evaluateJavascript(wrapped) { value ->
          try {
            val outcome = value?.let { JSONObject(it) }
            if (outcome == null) {
              promise.resolve("null")
            } else if (outcome.optBoolean("ok")) {
              promise.resolve(outcome.optString("result", "null"))
            } else {
              promise.reject(Error(outcome.optString("error", "JavaScript evaluation failed")))
            }
          } catch (exception: Exception) {
            promise.reject(exception)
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

  override fun dispose() {
    disposed = true
    mainHandler.removeCallbacksAndMessages(null)
    webView.stopLoading()
    webView.webViewClient = WebViewClient()
    webView.webChromeClient = WebChromeClient()
    onLoadStart = null
    onLoadEnd = null
    onError = null
    onNavigationStateChange = null
    (webView.parent as? ViewGroup)?.removeView(webView)
    webView.destroy()
    super.dispose()
  }

  private fun navigationState(): WebViewNavigationState =
    WebViewNavigationState(
      url = url,
      title = title,
      loading = loading,
      canGoBack = canGoBack,
      canGoForward = canGoForward,
    )

  private fun emitNavigationState() {
    onNavigationStateChange?.callAndForget(navigationState())
  }

  /** Non-terminal failure: the page may still finish loading. */
  private fun emitError(failingUrl: String?, description: String, code: Int) {
    onError?.callAndForget(
      WebViewError(url = failingUrl ?: url, description = description, code = code.toDouble()),
    )
    emitNavigationState()
  }

  private inner class NitroWebViewClient : WebViewClient() {
    override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
      isLoading = true
      loadEnded = false
      onLoadStart?.callAndForget(navigationState())
      emitNavigationState()
    }

    override fun onPageFinished(view: WebView, url: String?) {
      isLoading = false
      if (!loadEnded) {
        loadEnded = true
        onLoadEnd?.callAndForget(navigationState())
      }
      emitNavigationState()
    }

    override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
      emitNavigationState()
    }

    override fun onReceivedError(view: WebView, request: WebResourceRequest?, error: WebResourceError?) {
      if (request?.isForMainFrame != true) return
      // A new load supersedes an in-progress one; WebView reports the abort as an error.
      if (error?.description?.toString()?.contains("ERR_ABORTED") == true) return
      isLoading = false
      loadEnded = true
      emitError(request.url?.toString(), error?.description?.toString().orEmpty(), error?.errorCode ?: 0)
      onLoadEnd?.callAndForget(navigationState())
    }

    override fun onReceivedHttpError(
      view: WebView,
      request: WebResourceRequest?,
      errorResponse: WebResourceResponse?,
    ) {
      if (request?.isForMainFrame != true) return
      emitError(request.url?.toString(), errorResponse?.reasonPhrase.orEmpty(), errorResponse?.statusCode ?: 0)
    }
  }

  private inner class NitroWebChromeClient : WebChromeClient() {
    override fun onReceivedTitle(view: WebView, title: String?) {
      emitNavigationState()
    }
  }

  companion object : HybridWebViewSpec.Companion {
    override fun constructor(): HybridWebView {
      val webView = WebView(AndroidHost.context)
      val state = ViewState(webView)
      return HybridWebView(webView, state)
    }
  }
}
