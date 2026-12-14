package com.margelo.nitro.compat

import androidx.lifecycle.LifecycleEventObserver
import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

object CompatActivityInitializer : NitroActivityInitializer {
  override fun onCreate(activity: NitroActivity) {
    val ownerToken = HybridCompat.attachActivity(activity)
    activity.lifecycle.addObserver(
      LifecycleEventObserver { source, event ->
        val owner = source as? NitroActivity ?: return@LifecycleEventObserver
        HybridCompat.onActivityLifecycleEvent(owner, event, ownerToken)
      }
    )
  }
}
