package com.margelo.nitro.webbrowser

import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.renderer.ActivityAttachment
import com.margelo.nitro.renderer.AndroidHost

internal object WebBrowserAndroidRuntime : ActivityAttachment {
  private var connectionHelper: CustomTabsConnectionHelper? = null

  @Synchronized
  fun initialize() {
    AndroidHost.register(this)
  }

  @Synchronized
  fun connection(): CustomTabsConnectionHelper {
    initialize()
    return connectionHelper
      ?: CustomTabsConnectionHelper(AndroidHost.context.applicationContext).also {
        connectionHelper = it
      }
  }

  override fun onActivityAttached(activity: FragmentActivity) = Unit

  @Synchronized
  override fun onActivityDetached() {
    connectionHelper?.destroy()
    connectionHelper = null
  }
}
