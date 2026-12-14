package com.margelo.nitro.taskmanager

import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

/**
 * Caches the application context for the persistent task registry, so
 * SharedPreferences access never depends on `AndroidHost.context` being
 * attached at call time.
 */
object TaskManagerActivityInitializer : NitroActivityInitializer {
  override fun onCreate(activity: NitroActivity) {
    HybridTaskManager.attachContext(activity)
  }
}
