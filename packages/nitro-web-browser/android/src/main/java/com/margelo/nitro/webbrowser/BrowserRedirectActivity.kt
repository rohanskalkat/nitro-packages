package com.margelo.nitro.webbrowser

import android.app.Activity
import android.content.Intent
import android.os.Bundle

class BrowserRedirectActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (savedInstanceState == null) {
      intent.dataString?.let { HybridWebBrowser.emitRedirectUrl(it) }
      if (isTaskRoot) {
        returnToMainApp()
      }
    }
    finish()
  }

  private fun returnToMainApp() {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName) ?: return
    launchIntent.addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    startActivity(launchIntent)
  }
}
