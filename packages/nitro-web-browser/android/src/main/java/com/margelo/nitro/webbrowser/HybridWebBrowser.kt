package com.margelo.nitro.webbrowser

import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Browser
import androidx.browser.customtabs.CustomTabsSession
import androidx.core.net.toUri
import androidx.lifecycle.Lifecycle
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callAndForget
import com.margelo.nitroui.runtime.NitroActivity
import java.lang.ref.WeakReference
import java.util.concurrent.CopyOnWriteArraySet
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost

class HybridWebBrowser : HybridWebBrowserSpec() {
  companion object : HybridWebBrowserSpec.Companion {
    private val appStateListeners = CopyOnWriteArraySet<Callback<(NativeAppStateStatus) -> Unit>>()
    private val redirectListeners = CopyOnWriteArraySet<Callback<(NativeRedirectEvent) -> Unit>>()
    private val mainHandler = Handler(Looper.getMainLooper())
    private var lifecycleActivity: WeakReference<NitroActivity>? = null
    @Volatile
    private var currentAppState: NativeAppStateStatus? = null

    override fun warmUpAsync(browserPackage: String?): Promise<NativeServiceActionResult> =
      mainPromise {
        val resolvedPackageName = givenOrPreferredPackageName(browserPackage)
        if (!WebBrowserAndroidRuntime.connection().warmUp(resolvedPackageName)) {
          throw CustomTabsServiceUnavailable(resolvedPackageName)
        }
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
        if (!WebBrowserAndroidRuntime.connection().mayInitWithUrl(resolvedPackageName, url.toUri())) {
          throw CustomTabsServiceUnavailable(resolvedPackageName)
        }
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

    override fun getCurrentAppState(): NativeAppStateStatus? = currentAppState

    override fun addOnAppStateChangedListener(
      listener: Callback<(NativeAppStateStatus) -> Unit>
    ): ListenerSubscription {
      appStateListeners.add(listener)
      return ListenerSubscription(Callback.native {
        appStateListeners.remove(listener)
        Unit
      })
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

    override fun addOnRedirectUrlListener(
      listener: Callback<(NativeRedirectEvent) -> Unit>
    ): ListenerSubscription {
      redirectListeners.add(listener)
      return ListenerSubscription(Callback.native {
        redirectListeners.remove(listener)
        Unit
      })
    }


    internal fun attachActivity(activity: NitroActivity) {
      lifecycleActivity = WeakReference(activity)
      currentAppState = appStateForLifecycleState(activity.lifecycle.currentState)
    }

    internal fun onActivityLifecycleEvent(activity: NitroActivity, event: Lifecycle.Event) {
      if (lifecycleActivity?.get() !== activity) {
        lifecycleActivity = WeakReference(activity)
      }
      val nextState = when (event) {
        Lifecycle.Event.ON_RESUME -> NativeAppStateStatus.ACTIVE
        Lifecycle.Event.ON_PAUSE -> NativeAppStateStatus.INACTIVE
        Lifecycle.Event.ON_STOP -> NativeAppStateStatus.BACKGROUND
        Lifecycle.Event.ON_DESTROY -> NativeAppStateStatus.BACKGROUND
        else -> return
      }
      val changed = currentAppState != nextState
      currentAppState = nextState
      if (changed) {
        emitAppState(nextState)
      }
      if (event == Lifecycle.Event.ON_DESTROY && lifecycleActivity?.get() === activity) {
        lifecycleActivity = null
      }
    }

    internal fun emitRedirectUrl(url: String) {
      val event = NativeRedirectEvent(url)
      for (listener in redirectListeners) {
        listener.callAndForget(event)
      }
    }

    private fun emitAppState(state: NativeAppStateStatus) {
      for (listener in appStateListeners) {
        listener.callAndForget(state)
      }
    }

    private fun appStateForLifecycleState(state: Lifecycle.State): NativeAppStateStatus =
      when (state) {
        Lifecycle.State.RESUMED -> NativeAppStateStatus.ACTIVE
        Lifecycle.State.STARTED -> NativeAppStateStatus.INACTIVE
        Lifecycle.State.CREATED,
        Lifecycle.State.INITIALIZED -> NativeAppStateStatus.BACKGROUND
        Lifecycle.State.DESTROYED -> NativeAppStateStatus.UNKNOWN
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
