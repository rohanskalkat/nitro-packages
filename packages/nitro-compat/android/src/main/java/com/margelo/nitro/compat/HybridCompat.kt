package com.margelo.nitro.compat

import android.content.ActivityNotFoundException
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.net.Uri
import android.nfc.NfcAdapter
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.net.toUri
import androidx.lifecycle.Lifecycle
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitroui.runtime.NitroActivity
import java.lang.ref.WeakReference
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicLong

class HybridCompat : HybridCompatSpec() {
  private class ListenerEntry<T>(val callback: T)

  companion object : HybridCompatSpec.Companion {
    private val appStateListeners =
      CopyOnWriteArrayList<ListenerEntry<Callback<(NativeAppStateStatus) -> Unit>>>()
    private val memoryWarningListeners =
      CopyOnWriteArrayList<ListenerEntry<Callback<() -> Unit>>>()
    private val urlListeners =
      CopyOnWriteArrayList<ListenerEntry<Callback<(NativeUrlEvent) -> Unit>>>()
    private val mainHandler = Handler(Looper.getMainLooper())
    @Volatile
    private var lifecycleActivity: WeakReference<NitroActivity>? = null
    private val memoryLock = Any()

    @Volatile
    private var applicationContext: Context? = null

    @Volatile
    private var memoryCallbacksRegistered = false

    @Volatile
    private var currentAppState: NativeAppStateStatus? = null

    @Volatile
    private var initialUrl: String? = null

    @Volatile
    private var initialUrlCaptured = false

    private val ownerTokenCounter = AtomicLong(0L)

    @Volatile
    private var activeOwnerToken = 0L

    // Every attached activity not yet destroyed, so a destroyed owner can hand
    // off to a survivor instead of locking out still-visible activities.
    private val liveActivities = ConcurrentHashMap<Long, WeakReference<NitroActivity>>()

    private val componentCallbacks = object : ComponentCallbacks2 {
      @Suppress("DEPRECATION")
      override fun onTrimMemory(level: Int) {
        // TRIM_MEMORY_UI_HIDDEN (20) fires when backgrounding; do not report it as memory pressure.
        if (
          level != ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN &&
            (level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND ||
              level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW ||
              level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL)
        ) {
          dispatchMemoryWarning()
        }
      }

      override fun onConfigurationChanged(newConfig: Configuration) = Unit

      @Suppress("OVERRIDE_DEPRECATION")
      override fun onLowMemory() {
        dispatchMemoryWarning()
      }
    }

    // MARK: - Lifecycle & Runtime Reset

    override fun initialize() {
      appStateListeners.clear()
      memoryWarningListeners.clear()
      urlListeners.clear()
      applicationContext?.let { ensureMemoryCallbacksRegistered(it) }
    }

    // MARK: - AppState

    override fun getCurrentAppState(): NativeAppStateStatus? = currentAppState

    override fun addOnAppStateChangedListener(
      listener: Callback<(NativeAppStateStatus) -> Unit>
    ): ListenerSubscription {
      val entry = ListenerEntry(listener)
      appStateListeners.add(entry)
      return ListenerSubscription(Callback.native {
        appStateListeners.remove(entry)
        Unit
      })
    }

    override fun addOnMemoryWarningListener(
      listener: Callback<() -> Unit>
    ): ListenerSubscription {
      ensureMemoryCallbacksRegistered()
      val entry = ListenerEntry(listener)
      memoryWarningListeners.add(entry)
      return ListenerSubscription(Callback.native {
        memoryWarningListeners.remove(entry)
        Unit
      })
    }

    // MARK: - Linking

    override fun getInitialURL(): Promise<String?> = runOnMainPromise {
      initialUrl
    }

    override fun addOnUrlListener(
      listener: Callback<(NativeUrlEvent) -> Unit>
    ): ListenerSubscription {
      val entry = ListenerEntry(listener)
      urlListeners.add(entry)
      return ListenerSubscription(Callback.native {
        urlListeners.remove(entry)
        Unit
      })
    }

    override fun openURL(url: String): Promise<Unit> = runOnMainPromise {
      val uri = parseValidatedUri(url)
        ?: throw IllegalArgumentException("The provided URL is not valid: $url")
      val appContext = requireApplicationContext()
      val activeActivity =
        lifecycleActivity?.get()?.takeIf { !it.isFinishing && !it.isDestroyed }
      val launchContext: Context = activeActivity ?: appContext
      val intent = Intent(Intent.ACTION_VIEW, uri).apply {
        val resolvedPackage = resolveActivity(appContext.packageManager)?.packageName
        if (activeActivity == null || resolvedPackage != appContext.packageName) {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
      }
      startExternalIntent(launchContext, intent, url)
      Unit
    }

    override fun canOpenURL(url: String): Promise<Boolean> = runOnMainPromise {
      val uri = parseValidatedUri(url) ?: return@runOnMainPromise false
      val intent = Intent(Intent.ACTION_VIEW, uri)
      intent.resolveActivity(requireApplicationContext().packageManager) != null
    }

    override fun openSettings(): Promise<Unit> = runOnMainPromise {
      val appContext = requireApplicationContext()
      val activeActivity =
        lifecycleActivity?.get()?.takeIf { !it.isFinishing && !it.isDestroyed }
      val launchContext: Context = activeActivity ?: appContext
      val intent = Intent(
        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
        "package:${appContext.packageName}".toUri(),
      ).apply {
        addCategory(Intent.CATEGORY_DEFAULT)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        addFlags(Intent.FLAG_ACTIVITY_NO_HISTORY)
        addFlags(Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS)
      }
      startExternalIntent(launchContext, intent, "app settings")
      Unit
    }

    // MARK: - Activity wiring (invoked by CompatActivityInitializer)

    internal fun initialize(context: Context) {
      applicationContext = context.applicationContext
      ensureMemoryCallbacksRegistered(applicationContext)
    }

    internal fun attachActivity(activity: NitroActivity): Long {
      initialize(activity)
      val ownerToken = ownerTokenCounter.incrementAndGet()
      liveActivities[ownerToken] = WeakReference(activity)
      // Do not steal ownership from an already-resumed live activity (e.g.
      // multi-window or trampoline launch); ON_RESUME transfers ownership once
      // this activity actually becomes foreground.
      val existingResumedOwner = lifecycleActivity?.get()?.takeIf {
        !it.isDestroyed && it.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
      }
      if (existingResumedOwner == null) {
        activeOwnerToken = ownerToken
        lifecycleActivity = WeakReference(activity)
      }
      if (currentAppState == null) {
        currentAppState = appStateForLifecycleState(activity.lifecycle.currentState)
      }
      captureInitialIntent(activity.intent)
      // Warm deep links reach a singleTask activity through onNewIntent; ComponentActivity
      // dispatches them to these listeners without a NitroActivity override.
      activity.addOnNewIntentListener { intent -> captureNewIntent(intent) }
      return ownerToken
    }

    internal fun onActivityLifecycleEvent(
      activity: NitroActivity,
      event: Lifecycle.Event,
      ownerToken: Long,
    ) {
      if (event == Lifecycle.Event.ON_DESTROY) {
        liveActivities.remove(ownerToken)
      }
      if (event == Lifecycle.Event.ON_RESUME) {
        activeOwnerToken = ownerToken
        lifecycleActivity = WeakReference(activity)
      } else if (ownerToken != activeOwnerToken) {
        // Lifecycle callbacks from a superseded activity instance must not
        // touch the current owner's state.
        return
      }

      if (event == Lifecycle.Event.ON_DESTROY) {
        if (lifecycleActivity?.get() === activity) {
          lifecycleActivity = null
        }
        // Prune dead references and find the furthest-along live survivor so
        // a stopped back-stack entry does not win over a resumed one and a
        // destroying activity is never elected.
        var survivor: Pair<Long, NitroActivity>? = null
        val iterator = liveActivities.entries.iterator()
        while (iterator.hasNext()) {
          val entry = iterator.next()
          val candidate = entry.value.get()
          if (
            candidate == null ||
              candidate.isDestroyed ||
              candidate.lifecycle.currentState == Lifecycle.State.DESTROYED
          ) {
            iterator.remove()
            continue
          }
          if (
            survivor == null ||
              candidate.lifecycle.currentState > survivor.second.lifecycle.currentState
          ) {
            survivor = entry.key to candidate
          }
        }
        if (survivor != null) {
          val (survivorToken, survivorActivity) = survivor
          activeOwnerToken = survivorToken
          lifecycleActivity = WeakReference(survivorActivity)
          if (!activity.isChangingConfigurations) {
            val next = appStateForLifecycleState(survivorActivity.lifecycle.currentState)
            val changed = currentAppState != next
            currentAppState = next
            if (changed) emitAppState(next)
          }
        } else if (!activity.isChangingConfigurations) {
          activeOwnerToken = 0
          currentAppState = null
          initialUrlCaptured = false
          initialUrl = null
        }
        return
      }

      // Matching React Native Android (AppStateModule), "inactive" is iOS/macOS-only;
      // pause and stop both map to "background".
      val nextState = when (event) {
        Lifecycle.Event.ON_RESUME -> NativeAppStateStatus.ACTIVE
        Lifecycle.Event.ON_PAUSE,
        Lifecycle.Event.ON_STOP -> NativeAppStateStatus.BACKGROUND
        else -> return
      }
      val changed = currentAppState != nextState
      currentAppState = nextState
      if (changed) {
        emitAppState(nextState)
      }
    }

    private fun ensureMemoryCallbacksRegistered(context: Context? = null) {
      if (memoryCallbacksRegistered) return
      synchronized(memoryLock) {
        if (memoryCallbacksRegistered) return
        val resolvedContext =
          context ?: applicationContext ?: lifecycleActivity?.get() ?: try {
            AndroidHost.context
          } catch (_: RuntimeException) {
            return
          }
        resolvedContext.applicationContext.registerComponentCallbacks(componentCallbacks)
        memoryCallbacksRegistered = true
      }
    }

    private fun requireApplicationContext(): Context =
      applicationContext ?: AndroidHost.context.applicationContext

    private fun captureInitialIntent(intent: Intent?) {
      if (initialUrlCaptured) return
      initialUrlCaptured = true
      if (intent == null || (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return
      if (!isSupportedLinkAction(intent.action)) return
      val url = intent.dataString?.takeIf { it.isNotBlank() } ?: return
      initialUrl = url
    }

    private fun captureNewIntent(intent: Intent?) {
      if (!isSupportedLinkAction(intent?.action)) return
      val url = intent?.dataString?.takeIf { it.isNotBlank() } ?: return
      // Matching React Native, links delivered to a running app emit a url
      // event, while the cold-start link is consumed through getInitialURL.
      emitUrl(url)
    }

    private fun isSupportedLinkAction(action: String?): Boolean =
      action == Intent.ACTION_VIEW || action == NfcAdapter.ACTION_NDEF_DISCOVERED

    private fun parseValidatedUri(raw: String): Uri? {
      val trimmed = raw.trim()
      if (trimmed.isEmpty()) return null
      val uri = trimmed.toUri().normalizeScheme()
      val scheme = uri.scheme
      if (scheme.isNullOrBlank() || scheme.any { it.isWhitespace() }) return null
      return uri
    }

    private fun startExternalIntent(context: Context, intent: Intent, targetDescription: String) {
      try {
        context.startActivity(intent)
      } catch (error: ActivityNotFoundException) {
        throw RuntimeException("No activity found to open $targetDescription.", error)
      } catch (error: SecurityException) {
        throw RuntimeException("Permission denied opening $targetDescription.", error)
      }
    }

    private fun emitUrl(url: String) {
      val event = NativeUrlEvent(url)
      for (entry in urlListeners) {
        entry.callback.callAndForget(event)
      }
    }

    private fun emitAppState(state: NativeAppStateStatus) {
      for (entry in appStateListeners) {
        entry.callback.callAndForget(state)
      }
    }

    private fun dispatchMemoryWarning() {
      val emit = {
        for (entry in memoryWarningListeners) {
          entry.callback.callAndForget()
        }
      }
      if (Looper.myLooper() === Looper.getMainLooper()) {
        emit()
      } else {
        mainHandler.post(emit)
      }
    }

    private fun appStateForLifecycleState(state: Lifecycle.State): NativeAppStateStatus =
      when (state) {
        Lifecycle.State.RESUMED -> NativeAppStateStatus.ACTIVE
        Lifecycle.State.DESTROYED -> NativeAppStateStatus.UNKNOWN
        Lifecycle.State.STARTED,
        Lifecycle.State.CREATED,
        Lifecycle.State.INITIALIZED -> NativeAppStateStatus.BACKGROUND
      }

    private fun <T> runOnMainPromise(block: () -> T): Promise<T> {
      if (Looper.myLooper() === Looper.getMainLooper()) {
        return try {
          Promise.resolved(block())
        } catch (error: Throwable) {
          Promise.rejected(error)
        }
      }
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
