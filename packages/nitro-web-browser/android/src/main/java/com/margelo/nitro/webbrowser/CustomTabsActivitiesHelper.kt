package com.margelo.nitro.webbrowser

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ResolveInfo
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsIntent
import androidx.browser.customtabs.CustomTabsService
import androidx.core.net.toUri
import com.margelo.nitro.renderer.AndroidHost

private const val DUMMY_URL = "https://expo.dev"

internal class CustomTabsActivitiesHelper {
  fun canResolveIntent(customTabsIntent: CustomTabsIntent): Boolean =
    getResolvingActivities(customTabsIntent).isNotEmpty()

  val customTabsResolvingActivities: ArrayList<String>
    get() = getResolvingActivities(createDefaultCustomTabsIntent())
      .mapToDistinctArrayList { resolveInfo -> resolveInfo.activityInfo.packageName }

  val customTabsResolvingServices: ArrayList<String>
    get() = packageManager.queryIntentServices(createDefaultCustomTabsServiceIntent(), 0)
      .mapToDistinctArrayList { resolveInfo -> resolveInfo.serviceInfo.packageName }

  fun getPreferredCustomTabsResolvingActivity(packages: List<String?>?): String? {
    val resolvedPackages = packages ?: customTabsResolvingActivities
    return CustomTabsClient.getPackageName(appContext, resolvedPackages)
  }

  val defaultCustomTabsResolvingActivity: String?
    get() {
      val info = packageManager.resolveActivity(createDefaultCustomTabsIntent().intent, 0)
      return info?.activityInfo?.packageName
    }

  fun startCustomTabs(tabsIntent: CustomTabsIntent, options: NativeWebBrowserOpenOptions?) {
    val url = tabsIntent.intent.data ?: throw NoUrlProvidedException()
    val shouldCreateTask = options?.createTask ?: true
    val useProxyActivity = options?.useProxyActivity ?: true
    val showInRecents = options?.showInRecents ?: false

    if (!shouldCreateTask) {
      tabsIntent.launchUrl(currentActivity, url)
      return
    }

    if (useProxyActivity) {
      val proxyIntent = Intent(currentActivity, BrowserProxyActivity::class.java).apply {
        putExtra(BrowserProxyActivity.EXTRA_URL, url.toString())
        putExtra(BrowserProxyActivity.EXTRA_CUSTOM_TABS_INTENT_DATA, tabsIntent.intent)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      currentActivity.startActivity(proxyIntent)
      return
    }

    tabsIntent.intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (!showInRecents) {
      tabsIntent.intent.addFlags(Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS)
      tabsIntent.intent.addFlags(Intent.FLAG_ACTIVITY_NO_HISTORY)
    }
    tabsIntent.launchUrl(currentActivity, url)
  }

  private fun getResolvingActivities(customTabsIntent: CustomTabsIntent): List<ResolveInfo> {
    return packageManager.queryIntentActivities(customTabsIntent.intent, 0)
  }

  private val packageManager: PackageManager
    get() = appContext.packageManager ?: throw PackageManagerNotFoundException()

  private val appContext: Context
    get() = AndroidHost.context.applicationContext

  private val currentActivity: Activity
    get() = AndroidHost.activity
}

private inline fun <T, R> Collection<T>.mapToDistinctArrayList(mapper: (T) -> R): ArrayList<R> {
  val resultSet = LinkedHashSet<R>()
  for (element in this) {
    resultSet.add(mapper.invoke(element))
  }
  return ArrayList(resultSet)
}

private fun createDefaultCustomTabsIntent(): CustomTabsIntent {
  return CustomTabsIntent.Builder().build().apply {
    intent.data = DUMMY_URL.toUri()
  }
}

private fun createDefaultCustomTabsServiceIntent() = Intent().apply {
  action = CustomTabsService.ACTION_CUSTOM_TABS_CONNECTION
}
