package com.margelo.nitro.webbrowser

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle

class BrowserRedirectActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (savedInstanceState == null) {
      val launchedFromHistory = (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0
      returnToMainApp(if (launchedFromHistory) null else intent.data)
    }
    finish()
  }

  private fun returnToMainApp(redirectUri: Uri?) {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName) ?: return
    val component = if (redirectUri != null) launchIntent.component else null
    val targetIntent = if (redirectUri != null && component != null) {
      Intent(Intent.ACTION_VIEW, redirectUri).apply {
        setComponent(component)
        addFlags(
          Intent.FLAG_ACTIVITY_NEW_TASK or
            Intent.FLAG_ACTIVITY_CLEAR_TOP or
            Intent.FLAG_ACTIVITY_SINGLE_TOP
        )
      }
    } else {
      launchIntent.apply {
        addFlags(
          Intent.FLAG_ACTIVITY_NEW_TASK or
            Intent.FLAG_ACTIVITY_CLEAR_TOP or
            Intent.FLAG_ACTIVITY_SINGLE_TOP
        )
      }
    }
    startActivity(targetIntent)
  }
}
