package com.margelo.nitro.storereview

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import androidx.core.net.toUri
import androidx.lifecycle.Lifecycle
import com.google.android.play.core.review.ReviewManagerFactory
import com.margelo.nitro.core.Promise
import com.margelo.nitroui.runtime.NitroActivity
import java.lang.ref.WeakReference

class HybridStoreReview : HybridStoreReviewSpec() {
  companion object : HybridStoreReviewSpec.Companion {
    private const val PLAY_STORE_PACKAGE = "com.android.vending"
    private const val SHOW_ALL_REVIEWS_QUERY = "showAllReviews=true"
    private val androidPackageNamePattern =
      Regex("^[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+$")

    private val mainHandler = Handler(Looper.getMainLooper())
    private val activityLock = Any()
    private lateinit var context: Context
    private var lifecycleActivity: WeakReference<NitroActivity>? = null

    internal fun initialize(context: Context) {
      this.context = context.applicationContext
    }

    override fun isAvailable(): Promise<Boolean> = promiseOnMain { promise ->
      try {
        val manager = ReviewManagerFactory.create(context)
        manager.requestReviewFlow().addOnCompleteListener { requestTask ->
          promise.resolve(requestTask.isSuccessful && requestTask.result != null)
        }
      } catch (_: Throwable) {
        promise.resolve(false)
      }
    }

    override fun requestReview(): Promise<Unit> = promiseOnMain { promise ->
      val manager = ReviewManagerFactory.create(context)
      manager.requestReviewFlow().addOnCompleteListener { requestTask ->
        if (!requestTask.isSuccessful) {
          promise.reject(
            requestTask.exception
              ?: IllegalStateException("Google Play rejected the in-app review request."),
          )
          return@addOnCompleteListener
        }
        val reviewInfo = requestTask.result
        if (reviewInfo == null) {
          promise.reject(IllegalStateException("Google Play returned no in-app review information."))
          return@addOnCompleteListener
        }
        val activity = foregroundActivity()
        if (activity == null) {
          promise.reject(IllegalStateException("No foreground NitroActivity is available."))
          return@addOnCompleteListener
        }
        manager.launchReviewFlow(activity, reviewInfo).addOnCompleteListener { launchTask ->
          if (launchTask.isSuccessful) {
            promise.resolve(Unit)
          } else {
            promise.reject(
              launchTask.exception
                ?: IllegalStateException("Google Play could not launch the in-app review flow."),
            )
          }
        }
      }
    }

    override fun storeUrl(options: NativeStorePageOptions?): String? {
      val packageName = androidPackageName(options) ?: return null
      return "market://details?id=$packageName&$SHOW_ALL_REVIEWS_QUERY"
    }

    override fun openStorePage(options: NativeStorePageOptions?): Promise<Unit> = mainPromise {
      val packageName = androidPackageName(options)
        ?: throw IllegalArgumentException("An Android package name is required.")
      val activity = foregroundActivity()
      val marketIntent = Intent(
        Intent.ACTION_VIEW,
        "market://details?id=$packageName&$SHOW_ALL_REVIEWS_QUERY".toUri(),
      ).apply {
        setPackage(PLAY_STORE_PACKAGE)
      }
      val webIntent = Intent(
        Intent.ACTION_VIEW,
        "https://play.google.com/store/apps/details?id=$packageName&$SHOW_ALL_REVIEWS_QUERY".toUri(),
      )
      fun start(intent: Intent) {
        if (activity == null) {
          intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        (activity ?: context).startActivity(intent)
      }
      try {
        start(marketIntent)
      } catch (_: ActivityNotFoundException) {
        try {
          start(webIntent)
        } catch (_: ActivityNotFoundException) {
          throw ActivityNotFoundException("No Play Store or browser can open the store page for $packageName.")
        } catch (error: SecurityException) {
          throw SecurityException("No browser is allowed to open the store page for $packageName.", error)
        }
      } catch (error: SecurityException) {
        throw SecurityException("The Play Store is not allowed to open the store page for $packageName.", error)
      }
      Unit
    }

    internal fun attachActivity(activity: NitroActivity) {
      synchronized(activityLock) {
        lifecycleActivity = WeakReference(activity)
      }
    }

    internal fun onActivityLifecycleEvent(activity: NitroActivity, event: Lifecycle.Event) {
      synchronized(activityLock) {
        if (event == Lifecycle.Event.ON_RESUME) {
          lifecycleActivity = WeakReference(activity)
        } else {
          val activeActivity = lifecycleActivity?.get()
          if (activeActivity != null && activeActivity !== activity) {
            return
          }
          if (activeActivity == null && event != Lifecycle.Event.ON_DESTROY) {
            lifecycleActivity = WeakReference(activity)
          }
        }
        if (event == Lifecycle.Event.ON_DESTROY && lifecycleActivity?.get() === activity) {
          lifecycleActivity = null
        }
      }
    }

    private fun foregroundActivity(): NitroActivity? {
      synchronized(activityLock) {
        return lifecycleActivity?.get()?.takeIf { !it.isFinishing && !it.isDestroyed }
      }
    }

    private fun androidPackageName(options: NativeStorePageOptions?): String? {
      val requested = options?.androidPackageName?.trim()?.takeIf { it.isNotEmpty() }
      return (requested ?: context.packageName)
        .takeIf { androidPackageNamePattern.matches(it) }
    }

    private fun <T> promiseOnMain(block: (Promise<T>) -> Unit): Promise<T> {
      val promise = Promise<T>()
      mainHandler.post {
        try {
          block(promise)
        } catch (error: Throwable) {
          promise.reject(error)
        }
      }
      return promise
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
