package com.margelo.nitro.webbrowser

import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Browser
import androidx.browser.customtabs.CustomTabsSession
import androidx.core.net.toUri
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost

class HybridWebBrowser : HybridWebBrowserSpec() {
  companion object : HybridWebBrowserSpec.Companion {
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun initialize() {
      WebBrowserAndroidRuntime.reset()
    }

    override fun warmUpAsync(browserPackage: String?): Promise<NativeServiceActionResult> =
      mainPromise { generation ->
        val resolvedPackageName = givenOrPreferredPackageName(browserPackage)
        val didWarmUp = WebBrowserAndroidRuntime.connection(generation).warmUp(resolvedPackageName)
        WebBrowserAndroidRuntime.checkGeneration(generation)
        if (!didWarmUp) {
          throw CustomTabsServiceUnavailable(resolvedPackageName)
        }
        NativeServiceActionResult(resolvedPackageName)
      }

    override fun coolDownAsync(browserPackage: String?): Promise<NativeServiceActionResult> =
      mainPromise { generation ->
        val resolvedPackageName = givenOrPreferredPackageName(browserPackage)
        val didCoolDown = WebBrowserAndroidRuntime.connection(generation).coolDown(resolvedPackageName)
        WebBrowserAndroidRuntime.checkGeneration(generation)
        NativeServiceActionResult(if (didCoolDown) resolvedPackageName else null)
      }

    override fun mayInitWithUrlAsync(url: String, browserPackage: String?): Promise<NativeServiceActionResult> =
      mainPromise { generation ->
        val resolvedPackageName = givenOrPreferredPackageName(browserPackage)
        val didInit = WebBrowserAndroidRuntime.connection(generation).mayInitWithUrl(resolvedPackageName, url.toUri())
        WebBrowserAndroidRuntime.checkGeneration(generation)
        if (!didInit) {
          throw CustomTabsServiceUnavailable(resolvedPackageName)
        }
        NativeServiceActionResult(resolvedPackageName)
      }

    override fun getCustomTabsSupportingBrowsersAsync(): Promise<NativeWebBrowserCustomTabsResults> =
      mainPromise { _ ->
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
      val generation = WebBrowserAndroidRuntime.currentGeneration()
      mainHandler.post {
        try {
          WebBrowserAndroidRuntime.checkGeneration(generation)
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

            WebBrowserAndroidRuntime.checkGeneration(generation)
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
          WebBrowserAndroidRuntime.connection(generation).openWithHeaders(packageName, origin, promise) { session ->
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
      mainPromise { generation ->
        WebBrowserAndroidRuntime.connection(generation).cancelPendingBrowserOpen()
        Unit
      }

    override fun isRedirectUrlRegistered(url: String): Boolean {
      return try {
        val context = AndroidHost.context
        val intent = Intent(Intent.ACTION_VIEW, url.toUri()).apply {
          addCategory(Intent.CATEGORY_BROWSABLE)
          setPackage(context.packageName)
        }
        context.packageManager.queryIntentActivities(intent, 0).any { resolveInfo ->
          resolveInfo.activityInfo.name == BrowserRedirectActivity::class.java.name &&
            resolveInfo.activityInfo.exported
        }
      } catch (_: Throwable) {
        false
      }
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

    private fun <T> mainPromise(block: (Long) -> T): Promise<T> {
      val promise = Promise<T>()
      val generation = WebBrowserAndroidRuntime.currentGeneration()
      mainHandler.post {
        try {
          WebBrowserAndroidRuntime.checkGeneration(generation)
          promise.resolve(block(generation))
        } catch (error: Throwable) {
          promise.reject(error)
        }
      }
      return promise
    }
  }
}
