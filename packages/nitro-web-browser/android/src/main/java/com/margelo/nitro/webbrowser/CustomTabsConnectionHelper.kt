package com.margelo.nitro.webbrowser

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import androidx.browser.customtabs.CustomTabsCallback
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsService
import androidx.browser.customtabs.CustomTabsServiceConnection
import androidx.browser.customtabs.CustomTabsSession
import com.margelo.nitro.core.Promise

internal class CustomTabsConnectionHelper(
  private val context: Context
) : CustomTabsServiceConnection() {
  private var currentPackageName: String? = null
  private var destroyed = false
  private val clientActions = DeferredClientActionsQueue<CustomTabsClient>()
  private val sessionActions = DeferredClientActionsQueue<CustomTabsSession?>()
  private val handler = Handler(Looper.getMainLooper())
  private var pendingBrowserOpen: PendingBrowserOpen? = null

  private class PendingBrowserOpen(
    val promise: Promise<NativeWebBrowserResult>,
    var open: ((CustomTabsSession) -> NativeWebBrowserResult)?
  ) {
    var priorityConnection: ServiceConnection? = null
    var verificationStarted = false
  }

  @Synchronized
  fun destroy() {
    destroyed = true
    clearConnection()
  }

  @Synchronized
  fun warmUp(packageName: String): Boolean {
    if (destroyed || !ensureConnection(packageName)) {
      return false
    }
    clientActions.executeOrQueueAction { client -> client.warmup(0) }
    return true
  }

  @Synchronized
  fun mayInitWithUrl(packageName: String, uri: Uri): Boolean {
    if (destroyed || !ensureConnection(packageName)) {
      return false
    }
    sessionActions.executeOrQueueAction { session ->
      session?.mayLaunchUrl(uri, null, null)
    }
    ensureSession()
    return true
  }

  @Synchronized
  fun coolDown(packageName: String): Boolean {
    if (!destroyed && isConnectionStarted(packageName)) {
      clearConnection()
      return true
    }
    return false
  }

  @Synchronized
  fun openWithHeaders(
    packageName: String,
    origin: Uri,
    promise: Promise<NativeWebBrowserResult>,
    open: (CustomTabsSession) -> NativeWebBrowserResult
  ) {
    if (destroyed) {
      throw IllegalStateException("The web browser runtime was reloaded.")
    }
    if (pendingBrowserOpen != null) {
      throw BrowserHeadersException("A browser is awaiting origin verification. Wait for it to finish before opening another.")
    }
    if (!ensureConnection(packageName)) {
      throw BrowserHeadersException("Could not connect to the selected browser. Use a browser that supports Custom Tabs.")
    }

    val pending = PendingBrowserOpen(promise, open)
    pendingBrowserOpen = pending
    handler.postAtTime(
      {
        rejectPendingOpen(
          pending,
          BrowserHeadersException("Browser origin verification timed out. Check the browser's network access and Digital Asset Links configuration.")
        )
      },
      pending,
      SystemClock.uptimeMillis() + 30_000
    )
    val connection = object : ServiceConnection {
      override fun onServiceConnected(name: ComponentName, service: IBinder) {
        verifyOrigin(pending, origin)
      }

      override fun onServiceDisconnected(name: ComponentName) = Unit

      override fun onBindingDied(name: ComponentName) {
        onPriorityBindingFailed(pending, origin)
      }

      override fun onNullBinding(name: ComponentName) {
        onPriorityBindingFailed(pending, origin)
      }
    }
    pending.priorityConnection = connection
    val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      Context.BIND_AUTO_CREATE or Context.BIND_NOT_PERCEPTIBLE
    } else {
      Context.BIND_AUTO_CREATE
    }
    try {
      val intent = Intent(CustomTabsService.ACTION_CUSTOM_TABS_CONNECTION).setPackage(packageName)
      if (!context.bindService(intent, connection, flags)) {
        releasePriorityConnection(pending)
        verifyOrigin(pending, origin)
      }
    } catch (error: Exception) {
      rejectPendingOpen(pending, error)
    }
  }

  @Synchronized
  private fun onPriorityBindingFailed(pending: PendingBrowserOpen, origin: Uri) {
    if (destroyed || pendingBrowserOpen !== pending) {
      return
    }
    releasePriorityConnection(pending)
    verifyOrigin(pending, origin)
  }

  @Synchronized
  private fun verifyOrigin(pending: PendingBrowserOpen, origin: Uri) {
    if (destroyed || pendingBrowserOpen !== pending || pending.verificationStarted) {
      return
    }
    pending.verificationStarted = true
    clientActions.executeOrQueueAction { client ->
      if (destroyed || pendingBrowserOpen !== pending) {
        return@executeOrQueueAction
      }
      try {
        client.warmup(0)
        lateinit var session: CustomTabsSession
        val callback = object : CustomTabsCallback() {
          override fun onRelationshipValidationResult(
            relation: Int,
            requestedOrigin: Uri,
            result: Boolean,
            extras: Bundle?
          ) {
            if (relation != CustomTabsService.RELATION_USE_AS_ORIGIN || requestedOrigin != origin) {
              return
            }
            if (!result) {
              rejectPendingOpen(
                pending,
                BrowserHeadersException("The browser did not verify this app for the HTTPS origin. Check its Digital Asset Links configuration.")
              )
              return
            }
            openPendingBrowser(pending, session)
          }
        }
        session = client.newSession(callback)
          ?: throw BrowserHeadersException("The browser could not create a verification session. Use a browser that supports origin verification.")
        if (!session.validateRelationship(CustomTabsService.RELATION_USE_AS_ORIGIN, origin, null)) {
          rejectPendingOpen(
            pending,
            BrowserHeadersException("The browser rejected origin verification. Use a browser that supports Digital Asset Links.")
          )
        }
      } catch (error: Exception) {
        rejectPendingOpen(pending, error)
      }
    }
  }

  @Synchronized
  fun cancelPendingBrowserOpen() {
    pendingBrowserOpen?.let {
      rejectPendingOpen(it, BrowserHeadersException("The pending browser request was canceled. Open a new authentication session to try again."))
    }
  }

  @Synchronized
  override fun onBindingDied(componentName: ComponentName) {
    if (isConnectionStarted(componentName.packageName)) {
      clearConnection()
    }
  }

  @Synchronized
  override fun onCustomTabsServiceConnected(componentName: ComponentName, client: CustomTabsClient) {
    if (destroyed) {
      try {
        context.unbindService(this)
      } catch (_: IllegalArgumentException) {
      }
      return
    }
    if (isConnectionStarted(componentName.packageName)) {
      clientActions.setClient(client)
    }
  }

  @Synchronized
  override fun onServiceDisconnected(componentName: ComponentName) {
    if (isConnectionStarted(componentName.packageName)) {
      clearConnection()
    }
  }

  @Synchronized
  override fun onNullBinding(componentName: ComponentName) {
    if (isConnectionStarted(componentName.packageName)) {
      clearConnection()
    }
  }

  private fun openPendingBrowser(pending: PendingBrowserOpen, session: CustomTabsSession) {
    val open = synchronized(this) {
      if (destroyed || pendingBrowserOpen !== pending) {
        return
      }
      val callback = checkNotNull(pending.open)
      pending.open = null
      pendingBrowserOpen = null
      handler.removeCallbacksAndMessages(pending)
      callback
    }
    try {
      pending.promise.resolve(open(session))
    } catch (error: Throwable) {
      pending.promise.reject(error)
    } finally {
      synchronized(this) {
        releasePriorityConnection(pending)
      }
    }
  }

  private fun rejectPendingOpen(pending: PendingBrowserOpen, error: Throwable) {
    val shouldReject = synchronized(this) {
      if (pendingBrowserOpen !== pending) {
        false
      } else {
        pending.open = null
        pendingBrowserOpen = null
        handler.removeCallbacksAndMessages(pending)
        releasePriorityConnection(pending)
        true
      }
    }
    if (shouldReject) {
      pending.promise.reject(error)
    }
  }

  private fun releasePriorityConnection(pending: PendingBrowserOpen) {
    val connection = pending.priorityConnection ?: return
    pending.priorityConnection = null
    // Always call unbindService to release LoadedApk's ServiceDispatcher even
    // after bindService() returns false; catch IllegalArgumentException if the
    // system already tore down or never registered the binding.
    try {
      context.unbindService(connection)
    } catch (_: IllegalArgumentException) {
    }
  }

  private fun ensureSession() {
    if (sessionActions.hasClient()) {
      return
    }
    clientActions.executeOrQueueAction { client ->
      sessionActions.setClient(client.newSession(null))
    }
  }

  private fun ensureConnection(packageName: String): Boolean {
    if (destroyed) {
      return false
    }
    if (currentPackageName != null && currentPackageName != packageName) {
      clearConnection()
    }
    if (!isConnectionStarted(packageName)) {
      val bound = CustomTabsClient.bindCustomTabsService(context, packageName, this)
      if (bound) {
        currentPackageName = packageName
      } else {
        // Release LoadedApk's ServiceDispatcher even when bindService returns false.
        try {
          context.unbindService(this)
        } catch (_: IllegalArgumentException) {
        }
      }
      return bound
    }
    return true
  }

  private fun isConnectionStarted(packageName: String): Boolean {
    return packageName == currentPackageName
  }

  private fun clearConnection() {
    val pending = pendingBrowserOpen
    pendingBrowserOpen = null
    if (pending != null) {
      pending.open = null
      handler.removeCallbacksAndMessages(pending)
      releasePriorityConnection(pending)
    }
    if (currentPackageName != null) {
      // Unbind explicitly: onServiceDisconnected/onBindingDied do not release
      // the binding on their own. Catch IllegalArgumentException defensively in
      // case the system already tore down or never registered it.
      try {
        context.unbindService(this)
      } catch (_: IllegalArgumentException) {
      }
    }
    currentPackageName = null
    clientActions.clear()
    sessionActions.clear()
    pending?.promise?.reject(
      BrowserHeadersException("The browser disconnected before opening. Open a new authentication session to try again.")
    )
  }
}
