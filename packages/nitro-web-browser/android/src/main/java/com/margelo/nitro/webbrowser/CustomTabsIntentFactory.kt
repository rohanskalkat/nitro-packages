package com.margelo.nitro.webbrowser

import android.text.TextUtils
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.browser.customtabs.CustomTabsSession

internal fun createWebBrowserCustomTabsIntent(
  options: NativeWebBrowserOpenOptions?,
  session: CustomTabsSession?
): CustomTabsIntent {
  val builder = CustomTabsIntent.Builder(session)

  val toolbarColor = options?.toolbarColor
  val secondaryToolbarColor = options?.secondaryToolbarColor
  if (toolbarColor != null || secondaryToolbarColor != null) {
    val params = CustomTabColorSchemeParams.Builder()
      .apply {
        toolbarColor?.let { setToolbarColor(packedColorToArgb(it)) }
        secondaryToolbarColor?.let { setSecondaryToolbarColor(packedColorToArgb(it)) }
      }
      .build()
    builder.setDefaultColorSchemeParams(params)
  }

  builder.setShowTitle(options?.showTitle ?: false)
  if (options?.enableDefaultShareMenuItem == true) {
    builder.setShareState(CustomTabsIntent.SHARE_STATE_ON)
  }
  builder.setUrlBarHidingEnabled(options?.enableBarCollapsing ?: false)

  return builder.build().apply {
    val packageName = options?.browserPackage
    if (session == null && !TextUtils.isEmpty(packageName)) {
      intent.setPackage(packageName)
    }
  }
}

internal fun packedColorToArgb(color: Double): Int {
  require(color.isFinite() && color >= 0 && color <= 0xffffffffL && color % 1 == 0.0) {
    "Expected a 0xRRGGBBAA color between 0 and 0xffffffff."
  }
  val rgba = color.toLong()
  return ((rgba ushr 8) or ((rgba and 255) shl 24)).toInt()
}
