package com.margelo.nitro.webbrowser

import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

object WebBrowserActivityInitializer : NitroActivityInitializer {
  override fun onCreate(activity: NitroActivity) {
    HybridWebBrowser.attachActivity(activity)
    activity.lifecycle.addObserver(
      LifecycleEventObserver { source, event ->
        val owner = source as? NitroActivity ?: return@LifecycleEventObserver
        HybridWebBrowser.onActivityLifecycleEvent(owner, event)
      }
    )
  }
}
