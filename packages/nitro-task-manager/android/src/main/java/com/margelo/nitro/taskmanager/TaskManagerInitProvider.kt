package com.margelo.nitro.taskmanager

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri

/// Declared in the consuming app's manifest so `HybridTaskManager` gets an
/// application context at process creation — before any Activity, Service,
/// Worker, or BroadcastReceiver exists. NitroUI's runtime does not merge
/// per-module library manifests, so apps must declare this provider
/// themselves (see the package README). Activity-driven attachment through
/// `TaskManagerActivityInitializer` still applies for foreground flows.
class TaskManagerInitProvider : ContentProvider() {
  override fun onCreate(): Boolean {
    context?.applicationContext?.let { HybridTaskManager.attachContext(it) }
    return true
  }

  override fun query(
    uri: Uri,
    projection: Array<out String>?,
    selection: String?,
    selectionArgs: Array<out String>?,
    sortOrder: String?,
  ): Cursor? = null

  override fun getType(uri: Uri): String? = null

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null

  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0

  override fun update(
    uri: Uri,
    values: ContentValues?,
    selection: String?,
    selectionArgs: Array<out String>?,
  ): Int = 0
}
