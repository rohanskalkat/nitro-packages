package com.margelo.nitro.webbrowser

import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Browser
import androidx.browser.customtabs.CustomTabsSession
import androidx.core.net.toUri
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise

class HybridWebBrowser : HybridWebBrowserSpec() {
  companion object : HybridWebBrowserSpec.Companion {
    private val appStateListeners = mutableSetOf<Callback<(NativeAppStateStatus) -> Unit>>()
    private val redirectListeners = mutableSetOf<Callback<(NativeRedirectEvent) -> Unit>>()
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun warmUpAsync(browserPackage: String?): Promise<NativeServiceActionResult> =
      mainPromise {
        val resolvedPackageName = givenOrPreferredPackageName(browserPackage)
        WebBrowserAndroidRuntime.connection().warmUp(resolvedPackageName)
        NativeServiceActionResult(resolvedPackageName)
      }

    override fun coolDownAsync(browserPackage: String?): Promise<NativeServiceActionResult> =
      mainPromise {
        val resolvedPackageName = givenOrPreferredPackageName(browserPackage)
        val didCoolDown = WebBrowserAndroidRuntime.connection().coolDown(resolvedPackageName)
        NativeServiceActionResult(if (didCoolDown) resolvedPackageName else null)
      }

    override fun mayInitWithUrlAsync(url: String, browserPackage: String?): Promise<NativeServiceActionResult> =
      mainPromise {
        val resolvedPackageName = givenOrPreferredPackageName(browserPackage)
        WebBrowserAndroidRuntime.connection().mayInitWithUrl(resolvedPackageName, url.toUri())
        NativeServiceActionResult(resolvedPackageName)
      }

    override fun getCustomTabsSupportingBrowsersAsync(): Promise<NativeWebBrowserCustomTabsResults> =
      mainPromise {
        val resolver = CustomTabsActivitiesHelper()
        val activities = resolver.customTabsResolvingActivities
        val services = resolver.customTabsResolvingServices
        val preferredPackage = resolver.getPreferredCustomTabsResolvingActivity(activities)
        val defaultPackage = resolver.defaultCustomTabsResolvingActivity
        val defaultCustomTabsPackage = defaultPackage?.takeIf { activities.contains(it) }
        NativeWebBrowserCustomTabsResults(
          defaultCustomTabsPackage,
          preferredPackage,
          activities.toTypedArray(),
          services.toTypedArray()
        )
      }

    override fun openBrowserAsync(url: String, options: NativeWebBrowserOpenOptions?): Promise<NativeWebBrowserResult> {
      val promise = Promise<NativeWebBrowserResult>()
      mainHandler.post {
        try {
          val uri = url.toUri()
          val headers = options?.additionalHeaderFields
          val resolver = CustomTabsActivitiesHelper()
          val open = { session: CustomTabsSession? ->
            val tabsIntent = createWebBrowserCustomTabsIntent(options, session).apply {
              intent.data = uri
              if (headers != null) {
                intent.putExtra(
                  Browser.EXTRA_HEADERS,
                  Bundle().apply {
                    headers.forEach { (name, value) -> putString(name, value) }
                  }
                )
              }
            }

            if (!resolver.canResolveIntent(tabsIntent)) {
              throw NoMatchingActivityException()
            }
            if (options?.browserPackage.isNullOrEmpty() && tabsIntent.intent.`package` == null) {
              resolver.getPreferredCustomTabsResolvingActivity(null)?.let {
                tabsIntent.intent.setPackage(it)
              }
            }

            resolver.startCustomTabs(tabsIntent, options)
            NativeWebBrowserResult(NativeWebBrowserResultType.OPENED)
          }

          if (headers == null) {
            promise.resolve(open(null))
            return@post
          }
          if (!"https".equals(uri.scheme, ignoreCase = true) || uri.host.isNullOrEmpty() || uri.userInfo != null) {
            throw BrowserHeadersException("Authentication headers require an HTTPS URL without URL credentials. Update the authentication URL.")
          }
          val packageName = givenOrPreferredPackageName(options?.browserPackage)
          val origin = uri.buildUpon().scheme("https").path(null).query(null).fragment(null).build()
          WebBrowserAndroidRuntime.connection().openWithHeaders(packageName, origin, promise) { session ->
            open(session)
          }
        } catch (error: Throwable) {
          promise.reject(error)
        }
      }
      return promise
    }

    override fun dismissBrowser(): Promise<NativeWebBrowserResult> =
      Promise.rejected(IllegalStateException("Custom Tabs cannot be dismissed programmatically."))

    override fun openAuthSessionAsync(
      authUrl: String,
      redirectUrl: String?,
      options: NativeWebBrowserOpenOptions?
    ): Promise<NativeWebBrowserAuthSessionResult> =
      Promise.rejected(UnsupportedOperationException("Android auth sessions use the TypeScript browser polyfill."))

    override fun dismissAuthSession() = Unit

    override fun cancelPendingBrowserOpen(): Promise<Unit> =
      mainPromise {
        WebBrowserAndroidRuntime.connection().cancelPendingBrowserOpen()
        Unit
      }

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

    private fun givenOrPreferredPackageName(packageName: String?): String {
      val resolver = CustomTabsActivitiesHelper()
      val resolvedPackageName = try {
        packageName?.takeIf { it.isNotEmpty() }
          ?: resolver.getPreferredCustomTabsResolvingActivity(null)
      } catch (_: PackageManagerNotFoundException) {
        throw NoPreferredPackageFound()
      }
      return resolvedPackageName?.takeIf { it.isNotEmpty() }
        ?: throw NoPreferredPackageFound()
    }

    private fun <T> mainPromise(block: () -> T): Promise<T> {
      val promise = Promise<T>()
      mainHandler.post {
        try {
          promise.resolve(block())
        } catch (error: Throwable) {
          promise.reject(error)
        }
      }
      return promise
    }
  }
}
