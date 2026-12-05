package com.margelo.nitro.webbrowser

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise

class HybridWebBrowser : HybridWebBrowserSpec() {
  companion object : HybridWebBrowserSpec.Companion {
    private val appStateListeners = mutableSetOf<Callback<(NativeAppStateStatus) -> Unit>>()
    private val redirectListeners = mutableSetOf<Callback<(NativeRedirectEvent) -> Unit>>()

    override fun warmUpAsync(browserPackage: String?): Promise<NativeServiceActionResult> =
      Promise.rejected(UnsupportedOperationException("The Android browser implementation has not been installed yet."))

    override fun coolDownAsync(browserPackage: String?): Promise<NativeServiceActionResult> =
      Promise.rejected(UnsupportedOperationException("The Android browser implementation has not been installed yet."))

    override fun mayInitWithUrlAsync(url: String, browserPackage: String?): Promise<NativeServiceActionResult> =
      Promise.rejected(UnsupportedOperationException("The Android browser implementation has not been installed yet."))

    override fun getCustomTabsSupportingBrowsersAsync(): Promise<NativeWebBrowserCustomTabsResults> =
      Promise.rejected(UnsupportedOperationException("The Android browser implementation has not been installed yet."))

    override fun openBrowserAsync(url: String, options: NativeWebBrowserOpenOptions?): Promise<NativeWebBrowserResult> =
      Promise.rejected(UnsupportedOperationException("The Android browser implementation has not been installed yet."))

    override fun dismissBrowser(): Promise<NativeWebBrowserResult> =
      Promise.rejected(UnsupportedOperationException("Custom Tabs cannot be dismissed programmatically."))

    override fun openAuthSessionAsync(
      authUrl: String,
      redirectUrl: String?,
      options: NativeWebBrowserOpenOptions?
    ): Promise<NativeWebBrowserAuthSessionResult> =
      Promise.rejected(UnsupportedOperationException("Android auth sessions use the TypeScript browser polyfill."))

    override fun dismissAuthSession() = Unit

    override fun cancelPendingBrowserOpen(): Promise<Unit> = Promise.resolved(Unit)

    override fun getCurrentAppState(): NativeAppStateStatus? = null

    override fun addOnAppStateChangedListener(
      listener: Callback<(NativeAppStateStatus) -> Unit>
    ): ListenerSubscription {
      appStateListeners.add(listener)
      return ListenerSubscription(Callback.native {
        appStateListeners.remove(listener)
        Unit
      })
    }

    override fun addOnRedirectUrlListener(
      listener: Callback<(NativeRedirectEvent) -> Unit>
    ): ListenerSubscription {
      redirectListeners.add(listener)
      return ListenerSubscription(Callback.native {
        redirectListeners.remove(listener)
        Unit
      })
    }
  }
}
