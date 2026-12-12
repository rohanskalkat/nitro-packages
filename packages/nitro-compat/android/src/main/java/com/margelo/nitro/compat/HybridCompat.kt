package com.margelo.nitro.compat

import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import androidx.core.net.toUri
import androidx.lifecycle.Lifecycle
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitroui.runtime.NitroActivity
import java.lang.ref.WeakReference
import java.util.concurrent.CopyOnWriteArraySet

class HybridCompat : HybridCompatSpec() {
  companion object : HybridCompatSpec.Companion {
    private val appStateListeners = CopyOnWriteArraySet<Callback<(NativeAppStateStatus) -> Unit>>()
    private val urlListeners = CopyOnWriteArraySet<Callback<(NativeUrlEvent) -> Unit>>()
    private val mainHandler = Handler(Looper.getMainLooper())
    private var lifecycleActivity: WeakReference<NitroActivity>? = null

    @Volatile
    private var currentAppState: NativeAppStateStatus? = null

    @Volatile
    private var initialUrl: String? = null

    @Volatile
    private var initialUrlCaptured = false

    // MARK: - AppState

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

    // MARK: - Linking

    override fun getInitialURL(): Promise<String?> = mainPromise {
      initialUrl
    }

    override fun addOnUrlListener(
      listener: Callback<(NativeUrlEvent) -> Unit>
    ): ListenerSubscription {
      urlListeners.add(listener)
      return ListenerSubscription(Callback.native {
        urlListeners.remove(listener)
        Unit
      })
    }

    override fun openURL(url: String): Promise<Unit> = mainPromise {
      val context = lifecycleActivity?.get() ?: AndroidHost.context
      val intent = Intent(Intent.ACTION_VIEW, url.toUri()).apply {
        if (context !is NitroActivity) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      try {
        context.startActivity(intent)
        Unit
      } catch (error: ActivityNotFoundException) {
        throw RuntimeException("No activity found to open URL: $url", error)
      }
    }

    override fun canOpenURL(url: String): Promise<Boolean> = mainPromise {
      val context = AndroidHost.context
      val intent = Intent(Intent.ACTION_VIEW, url.toUri())
      context.packageManager.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
        .isNotEmpty()
    }

    // MARK: - Activity wiring (invoked by CompatActivityInitializer)

    internal fun attachActivity(activity: NitroActivity) {
      lifecycleActivity = WeakReference(activity)
      currentAppState = appStateForLifecycleState(activity.lifecycle.currentState)
      captureInitialIntent(activity.intent)
      // Warm deep links reach a singleTask activity through onNewIntent; ComponentActivity
      // dispatches them to these listeners without a NitroActivity override.
      activity.addOnNewIntentListener { intent -> captureNewIntent(intent) }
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
        if (!activity.isChangingConfigurations) {
          initialUrlCaptured = false
          initialUrl = null
        }
      }
    }

    private fun captureInitialIntent(intent: Intent?) {
      if (initialUrlCaptured) return
      if (intent?.action != Intent.ACTION_VIEW) return
      val url = intent.dataString ?: return
      initialUrl = url
      initialUrlCaptured = true
    }

    private fun captureNewIntent(intent: Intent?) {
      if (intent?.action != Intent.ACTION_VIEW) return
      val url = intent.dataString ?: return
      // Matching React Native, links delivered to a running app emit a url
      // event, while the cold-start link is consumed through getInitialURL.
      emitUrl(url)
    }

    private fun emitUrl(url: String) {
      val event = NativeUrlEvent(url)
      for (listener in urlListeners) {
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
