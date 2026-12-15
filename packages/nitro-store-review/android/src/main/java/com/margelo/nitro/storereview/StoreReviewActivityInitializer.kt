package com.margelo.nitro.storereview

import androidx.lifecycle.LifecycleEventObserver
import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

object StoreReviewActivityInitializer : NitroActivityInitializer {
  override fun onCreate(activity: NitroActivity) {
    HybridStoreReview.initialize(activity)
    HybridStoreReview.attachActivity(activity)
    activity.lifecycle.addObserver(
      LifecycleEventObserver { source, event ->
        val owner = source as? NitroActivity ?: return@LifecycleEventObserver
        HybridStoreReview.onActivityLifecycleEvent(owner, event)
      },
    )
  }
}
