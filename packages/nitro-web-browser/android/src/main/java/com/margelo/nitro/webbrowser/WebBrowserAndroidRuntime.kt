package com.margelo.nitro.webbrowser

import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.renderer.ActivityAttachment
import com.margelo.nitro.renderer.AndroidHost
import java.util.concurrent.atomic.AtomicLong

internal object WebBrowserAndroidRuntime : ActivityAttachment {
  private var connectionHelper: CustomTabsConnectionHelper? = null
  private val generation = AtomicLong(0)

  @Synchronized
  fun initialize() {
    AndroidHost.register(this)
  }

  fun currentGeneration(): Long = generation.get()

  fun checkGeneration(expected: Long) {
    if (generation.get() != expected) {
      throw IllegalStateException("The web browser runtime was reloaded.")
    }
  }

  @Synchronized
  fun reset() {
    generation.incrementAndGet()
    connectionHelper?.destroy()
    connectionHelper = null
  }

  @Synchronized
  fun connection(expectedGeneration: Long): CustomTabsConnectionHelper {
    checkGeneration(expectedGeneration)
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
