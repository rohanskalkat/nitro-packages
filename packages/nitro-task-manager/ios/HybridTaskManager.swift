internal import Dispatch
internal import Foundation
public import NitroModules

#if os(iOS)
  internal import UIKit
#endif

/// Background task registry and execution dispatch for iOS and macOS, ported
/// from expo-task-manager. Registrations persist in `UserDefaults` so they
/// survive app restarts; executions hold a background assertion until
/// JavaScript calls `finishTask` or the assertion window expires.
public final class HybridTaskManager: HybridTaskManagerSpec {
  private struct ListenerEntry {
    let id: Foundation.UUID
    let callback: any Callback<(NativeTaskExecution), Void>
  }

  private struct RegisteredTask: Codable {
    let name: String
    let consumer: String
    /// Raw UTF-8 JSON text, matching `AnyJSON.stringRepresentation`.
    let optionsJSON: String?
  }

  private final class PendingExecution {
    let promise: any Promise<Void>
    let timeout: DispatchWorkItem
    // Guarded by stateLock: set when the execution is removed from
    // pendingExecutions, so a later background-assertion begin can end
    // immediately instead of leaking.
    var finished = false
    #if os(iOS)
      /// Guarded by stateLock; invalidated only when the task is ended.
      var backgroundTaskID: UIBackgroundTaskIdentifier = .invalid
    #elseif os(macOS)
      /// Guarded by stateLock.
      var activity: NSObjectProtocol?
    #endif

    init(promise: any Promise<Void>, timeout: DispatchWorkItem) {
      self.promise = promise
      self.timeout = timeout
    }
  }

  private static let stateLock = NSRecursiveLock()
  private static var listeners: [ListenerEntry] = []
  private static var registeredTasks: [RegisteredTask] = []
  private static var tasksLoaded = false
  private static var pendingExecutions: [Int: PendingExecution] = [:]
  private static var nextExecutionId = 0
  private static let registryDefaultsKey = "nitro_task_manager.registered_tasks"

  // Mirrors the ~30 second window iOS grants a background task assertion.
  private static let executionTimeout: TimeInterval = 30

  // MARK: - Lifecycle & Runtime Reset

  public static func initialize() throws {
    stateLock.lock()
    listeners.removeAll()
    // Mark every pending execution finished and detach them under the lock so a
    // queued dispatch or beginBackgroundTask block can never observe one as
    // live, then settle them outside the lock.
    let stale = Array(pendingExecutions.values)
    pendingExecutions.removeAll()
    stale.forEach { $0.finished = true }
    stateLock.unlock()
    stale.forEach { settleFinishedExecution($0) }
  }

  // MARK: - Registry

  public static func isAvailable() throws -> any Promise<Bool> {
    return .resolved(with: true)
  }

  public static func registerTask(name: String, consumer: String, options: AnyJSON) throws
    -> any Promise<Void>
  {
    guard !name.isEmpty else {
      return .rejected(with: RuntimeError("Task name must not be empty."))
    }
    // Native producers can hand in malformed AnyJSON; persisting it would
    // poison the whole registry at the JSI bridge on the next read.
    guard let optionsJSON = String(data: options.data, encoding: .utf8),
      (try? JSONSerialization.jsonObject(with: options.data, options: .fragmentsAllowed)) != nil
    else {
      return .rejected(with: RuntimeError("Task options must contain valid JSON."))
    }
    stateLock.lock()
    loadTasksLocked()
    let stored = optionsJSON == "null" ? nil : optionsJSON
    if let index = registeredTasks.firstIndex(where: { $0.name == name }) {
      registeredTasks[index] = RegisteredTask(name: name, consumer: consumer, optionsJSON: stored)
    } else {
      registeredTasks.append(RegisteredTask(name: name, consumer: consumer, optionsJSON: stored))
    }
    saveTasksLocked()
    stateLock.unlock()
    return .resolved()
  }

  public static func unregisterTask(name: String) throws -> any Promise<Void> {
    stateLock.lock()
    loadTasksLocked()
    registeredTasks.removeAll { $0.name == name }
    saveTasksLocked()
    stateLock.unlock()
    return .resolved()
  }

  public static func unregisterAllTasks() throws -> any Promise<Void> {
    stateLock.lock()
    loadTasksLocked()
    registeredTasks.removeAll()
    saveTasksLocked()
    stateLock.unlock()
    return .resolved()
  }

  public static func getRegisteredTasks() throws -> any Promise<[NativeTaskManagerTask]> {
    stateLock.lock()
    loadTasksLocked()
    let tasks = registeredTasks.map {
      NativeTaskManagerTask(
        name: $0.name,
        consumer: $0.consumer,
        options: AnyJSON(data: Data(($0.optionsJSON ?? "null").utf8))
      )
    }
    stateLock.unlock()
    return .resolved(with: tasks)
  }

  public static func getTaskOptions(name: String) throws -> any Promise<AnyJSON> {
    stateLock.lock()
    loadTasksLocked()
    let options = registeredTasks.first(where: { $0.name == name })?.optionsJSON
    stateLock.unlock()
    return .resolved(with: AnyJSON(data: Data((options ?? "null").utf8)))
  }

  public static func isTaskRegistered(name: String) throws -> any Promise<Bool> {
    stateLock.lock()
    loadTasksLocked()
    let registered = registeredTasks.contains { $0.name == name }
    stateLock.unlock()
    return .resolved(with: registered)
  }

  // MARK: - Execution

  public static func executeTask(name: String, data: AnyJSON, error: String?) throws
    -> any Promise<Void>
  {
    // AnyJSON stores raw JSON; malformed data would throw inside the JSI
    // conversion, leave the listener uncalled, and hang for the timeout.
    guard String(data: data.data, encoding: .utf8) != nil,
      (try? JSONSerialization.jsonObject(with: data.data, options: .fragmentsAllowed)) != nil
    else {
      return .rejected(with: RuntimeError("Task execution data must contain valid JSON."))
    }
    stateLock.lock()
    loadTasksLocked()
    guard let task = registeredTasks.first(where: { $0.name == name }) else {
      stateLock.unlock()
      return .rejected(with: RuntimeError("Task '\(name)' is not registered."))
    }
    if listeners.isEmpty {
      stateLock.unlock()
      return .resolved()
    }
    nextExecutionId += 1
    let executionId = nextExecutionId
    let promise: any Promise<Void> = .pending()
    let timeout = DispatchWorkItem { finishExecution(executionId) }
    let pending = PendingExecution(promise: promise, timeout: timeout)
    #if os(macOS)
      pending.activity = ProcessInfo.processInfo.beginActivity(
        options: .userInitiated,
        reason: "nitro-task-manager task \(name)"
      )
    #endif
    pendingExecutions[executionId] = pending
    stateLock.unlock()

    #if os(iOS)
      // `beginBackgroundTask` must run on the main queue. If the execution
      // finished before the block runs, no assertion is started at all; if it
      // finishes after begin but before the id is stored, it is ended inline.
      DispatchQueue.main.async {
        stateLock.lock()
        let alreadyFinished = pending.finished
        stateLock.unlock()
        guard !alreadyFinished else { return }

        let taskID = UIApplication.shared.beginBackgroundTask(
          withName: "nitro-task-manager.\(name)"
        ) {
          // UIKit requires the expiration handler to end the assertion
          // synchronously before returning, even if the execution already
          // finished on another thread.
          finishExecution(executionId)
          endBackgroundTaskOnMain(pending)
        }
        guard taskID != .invalid else { return }

        stateLock.lock()
        if pending.finished {
          stateLock.unlock()
          UIApplication.shared.endBackgroundTask(taskID)
        } else {
          pending.backgroundTaskID = taskID
          stateLock.unlock()
        }
      }
    #endif

    DispatchQueue.main.asyncAfter(deadline: .now() + executionTimeout, execute: timeout)
    DispatchQueue.main.async {
      stateLock.lock()
      // initialize() may have resolved and removed this execution between the
      // post and now; do not deliver stale executions to a new runtime.
      guard !pending.finished else {
        stateLock.unlock()
        return
      }
      let entries = listeners
      stateLock.unlock()
      if entries.isEmpty {
        finishExecution(executionId)
        return
      }
      let event = NativeTaskExecution(
        taskName: name,
        taskType: task.consumer,
        executionId: Double(executionId),
        data: data,
        error: error
      )
      entries.forEach { $0.callback.callAndForget(event) }
    }
    return promise
  }

  public static func addOnExecuteTaskListener(
    listener: any Callback<(NativeTaskExecution), Void>
  ) throws -> ListenerSubscription {
    let id = Foundation.UUID()
    stateLock.lock()
    listeners.append(ListenerEntry(id: id, callback: listener))
    stateLock.unlock()
    return ListenerSubscription(
      remove: .native {
        stateLock.lock()
        listeners.removeAll { $0.id == id }
        stateLock.unlock()
      })
  }

  public static func finishTask(executionId: Double) throws {
    // NaN, infinities, out-of-range, and fractional ids cannot map to an
    // execution; Int(exactly:) avoids the trap Int(_:) would raise.
    guard let id = Int(exactly: executionId) else { return }
    finishExecution(id)
  }

  private static func finishExecution(_ executionId: Int) {
    stateLock.lock()
    guard let pending = pendingExecutions.removeValue(forKey: executionId) else {
      stateLock.unlock()
      return
    }
    pending.finished = true
    stateLock.unlock()
    settleFinishedExecution(pending)
  }

  /// Runs the teardown that must happen outside `stateLock`: timeout
  /// cancellation, background assertion end, and promise resolution.
  private static func settleFinishedExecution(_ pending: PendingExecution) {
    #if os(macOS)
      let activity = pending.activity
      pending.activity = nil
    #endif
    pending.timeout.cancel()
    #if os(iOS)
      // The assertion is read-and-invalidated inside endBackgroundTaskOnMain
      // at end time, so the expiration handler can still end it synchronously
      // if it runs before this queued block.
      if Thread.isMainThread {
        endBackgroundTaskOnMain(pending)
      } else {
        DispatchQueue.main.async {
          endBackgroundTaskOnMain(pending)
        }
      }
    #elseif os(macOS)
      if let activity {
        ProcessInfo.processInfo.endActivity(activity)
      }
    #endif
    pending.promise.resolve(result: ())
  }

  #if os(iOS)
    /// Ends the pending execution's background assertion. Must run on the main
    /// thread; the read-and-invalidate under `stateLock` makes double-ends
    /// impossible.
    private static func endBackgroundTaskOnMain(_ pending: PendingExecution) {
      stateLock.lock()
      let taskID = pending.backgroundTaskID
      pending.backgroundTaskID = .invalid
      stateLock.unlock()
      if taskID != .invalid {
        UIApplication.shared.endBackgroundTask(taskID)
      }
    }
  #endif

  // MARK: - Persistence (UserDefaults, matching expo's durable registry)

  private static func loadTasksLocked() {
    guard !tasksLoaded else { return }
    tasksLoaded = true
    guard let json = UserDefaults.standard.string(forKey: registryDefaultsKey) else { return }
    guard let decoded = try? JSONDecoder().decode([RegisteredTask].self, from: Data(json.utf8))
    else {
      print("HybridTaskManager: discarding corrupted task registry.")
      return
    }
    // Drop entries whose stored options are not valid JSON so a corrupted
    // write cannot surface malformed AnyJSON at the bridge.
    registeredTasks = decoded.filter { task in
      guard let optionsJSON = task.optionsJSON else { return true }
      return
        (try? JSONSerialization.jsonObject(
          with: Data(optionsJSON.utf8), options: .fragmentsAllowed)) != nil
    }
  }

  private static func saveTasksLocked() {
    guard let data = try? JSONEncoder().encode(registeredTasks),
      let json = String(data: data, encoding: .utf8)
    else { return }
    UserDefaults.standard.set(json, forKey: registryDefaultsKey)
  }
}
