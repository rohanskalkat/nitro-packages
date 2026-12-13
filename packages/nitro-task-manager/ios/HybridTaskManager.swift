internal import Dispatch
internal import Foundation
internal import NitroModules

#if os(iOS)
  internal import UIKit
#endif

/// Background task registry and execution dispatch for iOS and macOS, ported
/// from expo-task-manager. Registrations persist in `UserDefaults` so they
/// survive app restarts; executions hold a background assertion until
/// JavaScript calls `finishTask` or the assertion window expires.
final class HybridTaskManager: HybridTaskManagerSpec {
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
    var timeout: DispatchWorkItem?
    // Guarded by stateLock: set when the execution is removed from
    // pendingExecutions, so a later background-assertion begin can end
    // immediately instead of leaking.
    var finished = false
    #if os(iOS)
      /// Guarded by stateLock.
      var backgroundTaskID: UIBackgroundTaskIdentifier = .invalid
    #elseif os(macOS)
      /// Guarded by stateLock.
      var activity: NSObjectProtocol?
    #endif

    init(promise: any Promise<Void>) {
      self.promise = promise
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

  static func initialize() throws {
    stateLock.lock()
    listeners.removeAll()
    let executionIds = Array(pendingExecutions.keys)
    stateLock.unlock()
    // finishExecution removes the entry, marks it finished, releases the
    // background assertion, and resolves the stale-runtime promise.
    executionIds.forEach { finishExecution($0) }
  }

  // MARK: - Registry

  static func isAvailable() throws -> any Promise<Bool> {
    return .resolved(with: true)
  }

  static func registerTask(name: String, consumer: String, options: AnyJSON) throws
    -> any Promise<Void>
  {
    guard !name.isEmpty else {
      return .rejected(with: RuntimeError("Task name must not be empty."))
    }
    stateLock.lock()
    loadTasksLocked()
    let optionsJSON = String(decoding: options.data, as: UTF8.self)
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

  static func unregisterTask(name: String) throws -> any Promise<Void> {
    stateLock.lock()
    loadTasksLocked()
    registeredTasks.removeAll { $0.name == name }
    saveTasksLocked()
    stateLock.unlock()
    return .resolved()
  }

  static func unregisterAllTasks() throws -> any Promise<Void> {
    stateLock.lock()
    loadTasksLocked()
    registeredTasks.removeAll()
    saveTasksLocked()
    stateLock.unlock()
    return .resolved()
  }

  static func getRegisteredTasks() throws -> any Promise<[NativeTaskManagerTask]> {
    stateLock.lock()
    loadTasksLocked()
    let tasks = registeredTasks.map {
      NativeTaskManagerTask(
        name: $0.name,
        consumer: $0.consumer,
        options: $0.optionsJSON.map { AnyJSON(data: Data($0.utf8)) }
      )
    }
    stateLock.unlock()
    return .resolved(with: tasks)
  }

  static func getTaskOptions(name: String) throws -> any Promise<AnyJSON> {
    stateLock.lock()
    loadTasksLocked()
    let options = registeredTasks.first(where: { $0.name == name })?.optionsJSON
    stateLock.unlock()
    return .resolved(with: AnyJSON(data: Data((options ?? "null").utf8)))
  }

  static func isTaskRegistered(name: String) throws -> any Promise<Bool> {
    stateLock.lock()
    loadTasksLocked()
    let registered = registeredTasks.contains { $0.name == name }
    stateLock.unlock()
    return .resolved(with: registered)
  }

  // MARK: - Execution

  static func executeTask(name: String, data: AnyJSON, error: String?) throws
    -> any Promise<Void>
  {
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
    let pending = PendingExecution(promise: promise)
    #if os(macOS)
      pending.activity = ProcessInfo.processInfo.beginActivity(
        options: .userInitiated,
        reason: "nitro-task-manager task \(name)"
      )
    #endif
    let timeout = DispatchWorkItem { finishExecution(executionId) }
    pending.timeout = timeout
    pendingExecutions[executionId] = pending
    stateLock.unlock()

    #if os(iOS)
      // `beginBackgroundTask` must run on the main queue. If the execution
      // finished before the block runs, end the task immediately so the
      // assertion cannot leak.
      DispatchQueue.main.async {
        let taskID = UIApplication.shared.beginBackgroundTask(
          withName: "nitro-task-manager.\(name)"
        ) {
          finishExecution(executionId)
        }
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

  static func addOnExecuteTaskListener(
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

  static func finishTask(executionId: Double) throws {
    finishExecution(Int(executionId))
  }

  private static func finishExecution(_ executionId: Int) {
    stateLock.lock()
    guard let pending = pendingExecutions.removeValue(forKey: executionId) else {
      stateLock.unlock()
      return
    }
    finishLocked(pending)
  }

  // Callers must hold stateLock and have already removed the execution from
  // pendingExecutions. Releases the timeout and the background assertion, then
  // resolves the producer's promise.
  private static func finishLocked(_ pending: PendingExecution) {
    pending.finished = true
    #if os(iOS)
      let backgroundTaskID = pending.backgroundTaskID
      pending.backgroundTaskID = .invalid
    #elseif os(macOS)
      let activity = pending.activity
      pending.activity = nil
    #endif
    stateLock.unlock()

    pending.timeout?.cancel()
    #if os(iOS)
      if backgroundTaskID != .invalid {
        // The expiration handler must end the task synchronously; end on the
        // main queue immediately when we are already there.
        if Thread.isMainThread {
          UIApplication.shared.endBackgroundTask(backgroundTaskID)
        } else {
          DispatchQueue.main.async {
            UIApplication.shared.endBackgroundTask(backgroundTaskID)
          }
        }
      }
    #elseif os(macOS)
      if let activity {
        ProcessInfo.processInfo.endActivity(activity)
      }
    #endif
    pending.promise.resolve(result: ())
  }

  // MARK: - Persistence (UserDefaults, matching expo's durable registry)

  private static func loadTasksLocked() {
    guard !tasksLoaded else { return }
    tasksLoaded = true
    guard let json = UserDefaults.standard.string(forKey: registryDefaultsKey),
      let decoded = try? JSONDecoder().decode([RegisteredTask].self, from: Data(json.utf8))
    else {
      if UserDefaults.standard.string(forKey: registryDefaultsKey) != nil {
        print("HybridTaskManager: discarding corrupted task registry.")
      }
      return
    }
    registeredTasks = decoded
  }

  private static func saveTasksLocked() {
    guard let data = try? JSONEncoder().encode(registeredTasks),
      let json = String(data: data, encoding: .utf8)
    else { return }
    UserDefaults.standard.set(json, forKey: registryDefaultsKey)
  }
}
