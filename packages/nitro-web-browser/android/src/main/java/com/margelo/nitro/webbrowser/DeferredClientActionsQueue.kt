package com.margelo.nitro.webbrowser

import java.util.LinkedList
import java.util.Queue

internal class DeferredClientActionsQueue<T> {
  private val actions: Queue<(T) -> Unit> = LinkedList()
  private var client: T? = null

  fun setClient(client: T) {
    this.client = client
    executeQueuedActions()
  }

  fun hasClient(): Boolean = client != null

  fun executeOrQueueAction(action: (T) -> Unit) {
    val current = client
    if (current != null) {
      action(current)
    } else {
      actions.add(action)
    }
  }

  fun clear() {
    client = null
    actions.clear()
  }

  private fun executeQueuedActions() {
    val current = client ?: return
    while (true) {
      val action = actions.poll() ?: break
      action(current)
    }
  }
}
