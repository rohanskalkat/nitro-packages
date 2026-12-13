package com.margelo.nitro.taskmanager

import android.content.Context
import android.os.Handler
import android.os.Looper
import com.margelo.nitro.core.AnyJSON
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicLong
import org.json.JSONArray
import org.json.JSONObject

class HybridTaskManager : HybridTaskManagerSpec() {
  private data class ListenerEntry(val callback: Callback<(NativeTaskExecution) -> Unit>)

  private data class RegisteredTask(val name: String, val consumer: String, val optionsJson: String?)

  private class PendingExecution(val promise: Promise<Unit>, val timeout: Runnable)

  companion object : HybridTaskManagerSpec.Companion {
    private const val PREFS_NAME = "nitro_task_manager"
    private const val TASKS_KEY = "registered_tasks"

    // Mirrors the ~30 second window iOS grants a background task assertion.
    private const val EXECUTION_TIMEOUT_MS = 30_000L

    private val mainHandler = Handler(Looper.getMainLooper())
    private val executeListeners = CopyOnWriteArrayList<ListenerEntry>()
    private val executionCounter = AtomicLong(0L)

    private val tasksLock = Any()
    private val registeredTasks = LinkedHashMap<String, RegisteredTask>()
    private var tasksLoaded = false

    private val pendingLock = Any()
    private val pendingExecutions = HashMap<Long, PendingExecution>()

    override fun initialize() {
      executeListeners.clear()
      synchronized(pendingLock) {
        pendingExecutions.values.forEach {
          mainHandler.removeCallbacks(it.timeout)
          it.promise.resolve(Unit)
        }
        pendingExecutions.clear()
      }
    }

    override fun isAvailable(): Promise<Boolean> = Promise.resolved(true)

    override fun registerTask(name: String, consumer: String, options: AnyJSON): Promise<Unit> =
      Promise.async {
        if (name.isEmpty()) {
          throw IllegalArgumentException("Task name must not be empty.")
        }
        loadTasks()
        synchronized(tasksLock) {
          registeredTasks[name] = RegisteredTask(
            name,
            consumer,
            options.stringRepresentation.takeUnless { it == "null" }
          )
          saveTasks()
        }
      }

    override fun unregisterTask(name: String): Promise<Unit> = Promise.async {
      loadTasks()
      synchronized(tasksLock) {
        registeredTasks.remove(name)
        saveTasks()
      }
    }

    override fun unregisterAllTasks(): Promise<Unit> = Promise.async {
      loadTasks()
      synchronized(tasksLock) {
        registeredTasks.clear()
        saveTasks()
      }
    }

    override fun getRegisteredTasks(): Promise<Array<NativeTaskManagerTask>> = Promise.async {
      loadTasks()
      synchronized(tasksLock) {
        registeredTasks.values
          .map { NativeTaskManagerTask(it.name, it.consumer, it.optionsJson?.let(::AnyJSON)) }
          .toTypedArray()
      }
    }

    override fun getTaskOptions(name: String): Promise<AnyJSON> = Promise.async {
      loadTasks()
      val task = synchronized(tasksLock) { registeredTasks[name] }
      AnyJSON(task?.optionsJson ?: "null")
    }

    override fun isTaskRegistered(name: String): Promise<Boolean> = Promise.async {
      loadTasks()
      synchronized(tasksLock) { registeredTasks.containsKey(name) }
    }

    override fun executeTask(name: String, data: AnyJSON, error: String?): Promise<Unit> {
      try {
        loadTasks()
      } catch (exception: RuntimeException) {
        return Promise.rejected(exception)
      }
      val task = synchronized(tasksLock) { registeredTasks[name] }
        ?: return Promise.rejected(IllegalArgumentException("Task '$name' is not registered."))
      if (executeListeners.isEmpty()) return Promise.resolved(Unit)

      val promise = Promise<Unit>()
      val executionId = executionCounter.incrementAndGet()
      val timeout = Runnable { finishExecution(executionId) }
      synchronized(pendingLock) { pendingExecutions[executionId] = PendingExecution(promise, timeout) }
      mainHandler.postDelayed(timeout, EXECUTION_TIMEOUT_MS)
      mainHandler.post {
        if (executeListeners.isEmpty()) {
          // The last listener was removed (or the runtime reloaded) before the
          // dispatch ran; resolve instead of waiting for the timeout.
          finishExecution(executionId)
          return@post
        }
        val event = NativeTaskExecution(name, task.consumer, executionId.toDouble(), data, error)
        executeListeners.forEach { it.callback.callAndForget(event) }
      }
      return promise
    }

    override fun addOnExecuteTaskListener(
      listener: Callback<(NativeTaskExecution) -> Unit>
    ): ListenerSubscription {
      val entry = ListenerEntry(listener)
      executeListeners.add(entry)
      return ListenerSubscription(Callback.native {
        executeListeners.remove(entry)
      })
    }

    override fun finishTask(executionId: Double) {
      finishExecution(executionId.toLong())
    }

    private fun finishExecution(executionId: Long) {
      val pending = synchronized(pendingLock) { pendingExecutions.remove(executionId) } ?: return
      mainHandler.removeCallbacks(pending.timeout)
      pending.promise.resolve(Unit)
    }

    // MARK: - Persistence (SharedPreferences, matching expo's durable registry)

    private fun loadTasks() {
      synchronized(tasksLock) {
        if (tasksLoaded) return
        val prefs = AndroidHost.context.applicationContext
          .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val json = prefs.getString(TASKS_KEY, null)
        tasksLoaded = true
        if (json == null) return
        try {
          val array = JSONArray(json)
          for (index in 0 until array.length()) {
            val entry = array.getJSONObject(index)
            val name = entry.getString("name")
            registeredTasks[name] = RegisteredTask(
              name,
              entry.getString("consumer"),
              if (entry.isNull("options")) null else entry.getString("options")
            )
          }
        } catch (_: Exception) {
          registeredTasks.clear()
        }
      }
    }

    private fun saveTasks() {
      val array = JSONArray()
      registeredTasks.values.forEach { task ->
        array.put(
          JSONObject()
            .put("name", task.name)
            .put("consumer", task.consumer)
            .put("options", task.optionsJson ?: JSONObject.NULL)
        )
      }
      AndroidHost.context.applicationContext
        .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        .edit()
        .putString(TASKS_KEY, array.toString())
        .apply()
    }
  }
}
