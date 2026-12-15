package com.margelo.nitro.taskmanager

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.JsonToken
import android.util.Log
import androidx.core.os.HandlerCompat
import com.margelo.nitro.core.AnyJSON
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong
import org.json.JSONArray
import org.json.JSONObject

class HybridTaskManager : HybridTaskManagerSpec() {
  private class ListenerEntry(val id: Long, val callback: Callback<(NativeTaskExecution) -> Unit>)

  private class RegisteredTask(val name: String, val consumer: String, val optionsJson: String?)

  private class PendingExecution(val promise: Promise<Unit>, val timeout: Runnable)

  companion object : HybridTaskManagerSpec.Companion {
    private const val TAG = "NitroTaskManager"
    private const val PREFS_NAME = "nitro_task_manager"
    private const val TASKS_KEY = "registered_tasks"

    // Mirrors the ~30 second window iOS grants a background task assertion.
    private const val EXECUTION_TIMEOUT_MS = 30_000L

    private val mainHandler = Handler(Looper.getMainLooper())
    // Guarded by pendingLock so initialize(), executeTask, and dispatch see
    // listener mutations and pending mutations in one critical section.
    private val executeListeners = ArrayList<ListenerEntry>()
    private val executionCounter = AtomicLong(0L)
    private val listenerCounter = AtomicLong(0L)

    private val tasksLock = Any()
    private val registeredTasks = LinkedHashMap<String, RegisteredTask>()
    private var tasksLoaded = false

    private val pendingLock = Any()
    private val pendingExecutions = HashMap<Long, PendingExecution>()
    private val dispatchToken = Any()
    // Bumped by initialize() under pendingLock; a queued executeTask captured
    // under the old runtime resolves without dispatching to new listeners.
    private var runtimeGeneration = 0L

    @Volatile
    private var applicationContext: Context? = null

    fun attachContext(context: Context) {
      applicationContext = context.applicationContext
    }

    private fun registryContext(): Context =
      applicationContext ?: AndroidHost.context.applicationContext

    // All registry work (SharedPreferences I/O + executeTask lookups) runs on
    // one FIFO thread so consecutive calls cannot reorder on a pool or race
    // each other's read-modify-write; also keeps disk I/O off caller threads.
    private val registryExecutor = Executors.newSingleThreadExecutor()

    private fun <T> registryOp(block: () -> T): Promise<T> {
      val promise = Promise<T>()
      registryExecutor.execute {
        try {
          promise.resolve(block())
        } catch (exception: Throwable) {
          promise.reject(exception)
        }
      }
      return promise
    }

    override fun initialize() {
      val stale = synchronized(pendingLock) {
        runtimeGeneration++
        executeListeners.clear()
        mainHandler.removeCallbacksAndMessages(dispatchToken)
        pendingExecutions.values.toList().also { pendingExecutions.clear() }
      }
      stale.forEach { it.promise.resolve(Unit) }
      // Warm the registry off the caller's thread (SharedPreferences is disk
      // I/O); first use still loads lazily if the context is not attached yet.
      registryExecutor.execute {
        try {
          synchronized(tasksLock) { loadTasksLocked() }
        } catch (_: RuntimeException) {
          // The host context is not attached yet; load lazily on first use.
        }
      }
    }

    override fun isAvailable(): Promise<Boolean> = Promise.resolved(true)

    override fun registerTask(name: String, consumer: String, options: AnyJSON): Promise<Unit> =
      registryOp {
        if (name.isEmpty()) {
          throw IllegalArgumentException("Task name must not be empty.")
        }
        // Native producers can hand in malformed AnyJSON; persisting it would
        // poison the whole registry at the JSI bridge on the next read.
        val optionsJson = options.stringRepresentation.takeUnless { it == "null" }
        if (optionsJson != null && !isStrictJson(optionsJson)) {
          throw IllegalArgumentException("Task options must contain valid JSON.")
        }
        synchronized(tasksLock) {
          loadTasksLocked()
          val previous = registeredTasks[name]
          registeredTasks[name] = RegisteredTask(name, consumer, optionsJson)
          if (!saveTasksLocked()) {
            if (previous == null) registeredTasks.remove(name) else registeredTasks[name] = previous
            throw IOException("Failed to persist the task registry.")
          }
        }
      }

    override fun unregisterTask(name: String): Promise<Unit> = registryOp {
      synchronized(tasksLock) {
        loadTasksLocked()
        val removed = registeredTasks.remove(name)
        if (!saveTasksLocked()) {
          if (removed != null) registeredTasks[name] = removed
          throw IOException("Failed to persist the task registry.")
        }
      }
    }

    override fun unregisterAllTasks(): Promise<Unit> = registryOp {
      synchronized(tasksLock) {
        loadTasksLocked()
        val snapshot = LinkedHashMap(registeredTasks)
        registeredTasks.clear()
        if (!saveTasksLocked()) {
          registeredTasks.putAll(snapshot)
          throw IOException("Failed to persist the task registry.")
        }
      }
    }

    override fun getRegisteredTasks(): Promise<Array<NativeTaskManagerTask>> = registryOp {
      synchronized(tasksLock) {
        loadTasksLocked()
        registeredTasks.values
          .map { NativeTaskManagerTask(it.name, it.consumer, AnyJSON(it.optionsJson ?: "null")) }
          .toTypedArray()
      }
    }

    override fun getTaskOptions(name: String): Promise<AnyJSON> = registryOp {
      val task = synchronized(tasksLock) {
        loadTasksLocked()
        registeredTasks[name]
      }
      AnyJSON(task?.optionsJson ?: "null")
    }

    override fun isTaskRegistered(name: String): Promise<Boolean> = registryOp {
      synchronized(tasksLock) {
        loadTasksLocked()
        registeredTasks.containsKey(name)
      }
    }

    override fun executeTask(name: String, data: AnyJSON, error: String?): Promise<Unit> {
      // AnyJSON stores raw JSON; malformed data would throw inside the JSI
      // conversion, leave the listener uncalled, and hang for the timeout.
      val dataJson = data.stringRepresentation
      if (!isStrictJson(dataJson)) {
        return Promise.rejected(
          IllegalArgumentException("Task execution data must contain valid JSON.")
        )
      }
      val promise = Promise<Unit>()
      val generation = synchronized(pendingLock) { runtimeGeneration }
      // Registry lookups share the FIFO executor with registry ops so an
      // executeTask issued right after registerTask sees the registration,
      // and SharedPreferences I/O stays off the caller's thread.
      registryExecutor.execute {
        val task = try {
          synchronized(tasksLock) {
            loadTasksLocked()
            registeredTasks[name]
          }
        } catch (exception: Throwable) {
          promise.reject(exception)
          return@execute
        }
        if (task == null) {
          promise.reject(IllegalArgumentException("Task '$name' is not registered."))
          return@execute
        }
        dispatchExecution(name, task.consumer, data, error, generation, promise)
      }
      return promise
    }

    private fun dispatchExecution(
      name: String,
      consumer: String,
      data: AnyJSON,
      error: String?,
      generation: Long,
      promise: Promise<Unit>,
    ) {
      val executionId = executionCounter.incrementAndGet()
      val timeout = Runnable { finishExecution(executionId) }
      val dispatch = Runnable {
        // The pending check and the listener snapshot are one critical section:
        // an execution cleared by initialize() is never delivered to a new
        // runtime's listeners, and a listener added after initialize() never
        // receives a pre-reload execution.
        val listeners = synchronized(pendingLock) {
          if (!pendingExecutions.containsKey(executionId)) null else executeListeners.toList()
        } ?: return@Runnable
        if (listeners.isEmpty()) {
          // The last listener was removed before the dispatch ran; resolve
          // instead of waiting for the timeout.
          finishExecution(executionId)
          return@Runnable
        }
        val event = NativeTaskExecution(name, consumer, executionId.toDouble(), data, error)
        listeners.forEach { it.callback.callAndForget(event) }
      }
      // The listener check and the pending insert share one critical section so
      // initialize()'s clear cannot leave this execution reachable by a new
      // runtime. Token-scoped posts let initialize() cancel both together.
      val dispatched = synchronized(pendingLock) {
        // An execution queued before a runtime reload resolves without
        // dispatching: the new runtime's listeners never see it.
        if (generation != runtimeGeneration || executeListeners.isEmpty()) {
          false
        } else {
          pendingExecutions[executionId] = PendingExecution(promise, timeout)
          HandlerCompat.postDelayed(mainHandler, timeout, dispatchToken, EXECUTION_TIMEOUT_MS)
          HandlerCompat.postDelayed(mainHandler, dispatch, dispatchToken, 0)
          true
        }
      }
      if (!dispatched) {
        promise.resolve(Unit)
      }
    }

    override fun addOnExecuteTaskListener(
      listener: Callback<(NativeTaskExecution) -> Unit>
    ): ListenerSubscription {
      val entry = ListenerEntry(listenerCounter.incrementAndGet(), listener)
      synchronized(pendingLock) { executeListeners.add(entry) }
      return ListenerSubscription(Callback.native {
        synchronized(pendingLock) { executeListeners.remove(entry) }
      })
    }

    override fun finishTask(executionId: Double) {
      if (!executionId.isFinite() || executionId % 1.0 != 0.0) return
      finishExecution(executionId.toLong())
    }

    private fun finishExecution(executionId: Long) {
      val pending = synchronized(pendingLock) { pendingExecutions.remove(executionId) } ?: return
      mainHandler.removeCallbacks(pending.timeout)
      pending.promise.resolve(Unit)
    }

    // MARK: - Persistence (SharedPreferences, matching expo's durable registry)

    private fun loadTasksLocked() {
      if (tasksLoaded) return
      val prefs = registryContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val json = prefs.getString(TASKS_KEY, null)
      tasksLoaded = true
      if (json == null) return
      try {
        val array = JSONArray(json)
        for (index in 0 until array.length()) {
          val entry = array.getJSONObject(index)
          val name = entry.getString("name")
          val consumer = entry.getString("consumer")
          val options = if (entry.isNull("options")) null else entry.getString("options")
          if (options != null && !isStrictJson(options)) {
            Log.w(TAG, "Skipping task '$name' with invalid stored options JSON.")
            continue
          }
          registeredTasks[name] = RegisteredTask(name, consumer, options)
        }
      } catch (exception: Exception) {
        Log.w(TAG, "Discarding corrupted task registry.", exception)
        registeredTasks.clear()
      }
    }

    private fun isStrictJson(value: String): Boolean = StrictJson.isValid(value)

    private fun saveTasksLocked(): Boolean {
      val array = JSONArray()
      registeredTasks.values.forEach { task ->
        array.put(
          JSONObject()
            .put("name", task.name)
            .put("consumer", task.consumer)
            .put("options", task.optionsJson ?: JSONObject.NULL)
        )
      }
      return registryContext()
        .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        .edit()
        .putString(TASKS_KEY, array.toString())
        .commit()
    }
  }
}

/// Strict RFC 8259 JSON validation. `JSONTokener`/`JsonReader` are lenient:
/// they accept case-insensitive literals, trailing decimal points, `;`
/// separators, raw control characters, and invalid backslash escapes that
/// `jsi::Value::createFromJsonUtf8` then rejects at the bridge.
private object StrictJson {
  private const val MAX_DEPTH = 512

  fun isValid(raw: String): Boolean {
    val parser = Parser(raw)
    return parser.run()
  }

  private class Parser(private val input: String) {
    private var pos = 0
    private var depth = 0

    fun run(): Boolean {
      skipWhitespace()
      if (!value()) return false
      skipWhitespace()
      return pos == input.length
    }

    private fun skipWhitespace() {
      while (pos < input.length) {
        when (input[pos]) {
          ' ', '\t', '\n', '\r' -> pos++
          else -> return
        }
      }
    }

    private fun value(): Boolean {
      if (pos >= input.length) return false
      return when (input[pos]) {
        '{' -> aggregate { objectBody() }
        '[' -> aggregate { arrayBody() }
        '"' -> string()
        't' -> literal("true")
        'f' -> literal("false")
        'n' -> literal("null")
        else -> number()
      }
    }

    private inline fun aggregate(body: () -> Boolean): Boolean {
      if (++depth > MAX_DEPTH) return false
      pos++
      val ok = body()
      depth--
      return ok
    }

    private fun literal(expected: String): Boolean {
      if (!input.startsWith(expected, pos)) return false
      pos += expected.length
      return true
    }

    private fun string(): Boolean {
      if (pos >= input.length || input[pos] != '"') return false
      pos++ // opening quote
      while (pos < input.length) {
        when (val c = input[pos]) {
          '"' -> {
            pos++
            return true
          }
          '\\' -> {
            pos++
            if (pos >= input.length) return false
            when (input[pos]) {
              '"', '\\', '/', 'b', 'f', 'n', 'r', 't' -> pos++
              'u' -> {
                pos++
                repeat(4) {
                  if (pos >= input.length || !input[pos].isHexDigit()) return false
                  pos++
                }
              }
              else -> return false
            }
          }
          else -> {
            if (c < ' ') return false // raw control characters are invalid
            pos++
          }
        }
      }
      return false
    }

    private fun number(): Boolean {
      if (pos < input.length && input[pos] == '-') pos++
      if (pos >= input.length) return false
      if (input[pos] == '0') {
        pos++
      } else if (input[pos] in '1'..'9') {
        while (pos < input.length && input[pos].isAsciiDigit()) pos++
      } else {
        return false
      }
      if (pos < input.length && input[pos] == '.') {
        pos++
        if (pos >= input.length || !input[pos].isAsciiDigit()) return false
        while (pos < input.length && input[pos].isAsciiDigit()) pos++
      }
      if (pos < input.length && (input[pos] == 'e' || input[pos] == 'E')) {
        pos++
        if (pos < input.length && (input[pos] == '+' || input[pos] == '-')) pos++
        if (pos >= input.length || !input[pos].isAsciiDigit()) return false
        while (pos < input.length && input[pos].isAsciiDigit()) pos++
      }
      return true
    }

    private fun objectBody(): Boolean {
      skipWhitespace()
      if (pos < input.length && input[pos] == '}') {
        pos++
        return true
      }
      while (true) {
        skipWhitespace()
        if (!string()) return false
        skipWhitespace()
        if (pos >= input.length || input[pos] != ':') return false
        pos++
        skipWhitespace()
        if (!value()) return false
        skipWhitespace()
        if (pos >= input.length) return false
        when (input[pos]) {
          ',' -> pos++
          '}' -> {
            pos++
            return true
          }
          else -> return false
        }
      }
    }

    private fun arrayBody(): Boolean {
      skipWhitespace()
      if (pos < input.length && input[pos] == ']') {
        pos++
        return true
      }
      while (true) {
        skipWhitespace()
        if (!value()) return false
        skipWhitespace()
        if (pos >= input.length) return false
        when (input[pos]) {
          ',' -> pos++
          ']' -> {
            pos++
            return true
          }
          else -> return false
        }
      }
    }

    private fun Char.isHexDigit(): Boolean =
      this in '0'..'9' || this in 'a'..'f' || this in 'A'..'F'

    // RFC 8259 digits are ASCII only; Char.isDigit() also matches other
    // Unicode Nd characters (Arabic-Indic, fullwidth, ...).
    private fun Char.isAsciiDigit(): Boolean = this in '0'..'9'
  }
}
