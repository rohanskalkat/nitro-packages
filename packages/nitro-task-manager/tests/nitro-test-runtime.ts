// Preloads for every package run in the same process during repository-wide
// test runs, so shared state lives on globalThis exactly once. The hybrid
// registry itself is created by nitro-compat's preload; this module only uses
// the global map so it stays correct regardless of preload order.
const hybridRegistry: Map<string, object> =
  (globalThis.__nitroTestHybridRegistry ??= new Map());

export function registerHybridClassForTests<T extends object>(
  name: string,
  value: T,
): T {
  hybridRegistry.set(name, value);
  return value;
}

export interface TestRegisteredTask {
  name: string;
  consumer: string;
  options: unknown;
}

export interface TestTaskExecution {
  taskName: string;
  taskType: string;
  executionId: number;
  data: unknown;
  error?: string;
}

/** Per-registration entry (like native `ListenerEntry`): registering the same
 * callback twice yields two entries, and `remove()` detaches only its own. */
export interface TaskExecuteListenerEntry {
  callback: (execution: TestTaskExecution) => void;
}

export interface TaskManagerHarness {
  initializeCalls: number;
  finishedExecutions: number[];
  registeredTasks: Map<string, TestRegisteredTask>;
  executeListeners: Set<TaskExecuteListenerEntry>;
  native: {
    initialize: () => void;
    isAvailable: () => Promise<boolean>;
    registerTask: (
      name: string,
      consumer: string,
      options: unknown,
    ) => Promise<void>;
    unregisterTask: (name: string) => Promise<void>;
    unregisterAllTasks: () => Promise<void>;
    getRegisteredTasks: () => Promise<TestRegisteredTask[]>;
    getTaskOptions: (name: string) => Promise<unknown>;
    isTaskRegistered: (name: string) => Promise<boolean>;
    executeTask: (name: string, data: unknown, error?: string) => Promise<void>;
    addOnExecuteTaskListener: (
      listener: (execution: TestTaskExecution) => void,
    ) => { remove: () => void };
    finishTask: (executionId: number) => void;
  };
}

declare global {
  var __nitroTestTaskManagerHarness: TaskManagerHarness | undefined;
  var __nitroTestHybridRegistry: Map<string, object> | undefined;
  var __nitroTestTaskManagerState:
    | { nextExecutionId: number; pendingExecutions: Map<number, () => void> }
    | undefined;
}

const taskManagerState = (globalThis.__nitroTestTaskManagerState ??= {
  nextExecutionId: 0,
  pendingExecutions: new Map<number, () => void>(),
});
const pendingExecutions = taskManagerState.pendingExecutions;

// Mirrors native `finishExecution` (not `finishTask`): resolves the pending
// promise without recording a JS-side finish on the harness.
function finishExecutionInternal(executionId: number): void {
  pendingExecutions.get(executionId)?.();
  pendingExecutions.delete(executionId);
}

/**
 * Clears per-test state: the registry, recorded finishes, and pending
 * executions (resolved like native `initialize()`). The execute listeners are
 * intentionally kept — the module installs its dispatch listener once at
 * import time, matching real listeners which live until runtime reload.
 */
export function resetTaskManagerHarness(): void {
  taskManagerHarness.registeredTasks.clear();
  taskManagerHarness.finishedExecutions.length = 0;
  for (const finish of pendingExecutions.values()) {
    finish();
  }
  pendingExecutions.clear();
}

export const taskManagerHarness: TaskManagerHarness =
  (globalThis.__nitroTestTaskManagerHarness ??= {
    initializeCalls: 0,
    finishedExecutions: [],
    registeredTasks: new Map<string, TestRegisteredTask>(),
    executeListeners: new Set<TaskExecuteListenerEntry>(),
    native: {
      initialize() {
        taskManagerHarness.initializeCalls += 1;
        taskManagerHarness.executeListeners.clear();
        for (const finish of pendingExecutions.values()) {
          finish();
        }
        pendingExecutions.clear();
      },
      async isAvailable(): Promise<boolean> {
        return true;
      },
      async registerTask(
        name: string,
        consumer: string,
        options: unknown,
      ): Promise<void> {
        if (name.length === 0) {
          throw new Error("Task name must not be empty.");
        }
        taskManagerHarness.registeredTasks.set(name, {
          name: name,
          consumer: consumer,
          options: options,
        });
      },
      async unregisterTask(name: string): Promise<void> {
        taskManagerHarness.registeredTasks.delete(name);
      },
      async unregisterAllTasks(): Promise<void> {
        taskManagerHarness.registeredTasks.clear();
      },
      async getRegisteredTasks(): Promise<TestRegisteredTask[]> {
        return [...taskManagerHarness.registeredTasks.values()];
      },
      async getTaskOptions(name: string): Promise<unknown> {
        return taskManagerHarness.registeredTasks.get(name)?.options ?? null;
      },
      async isTaskRegistered(name: string): Promise<boolean> {
        return taskManagerHarness.registeredTasks.has(name);
      },
      executeTask(name: string, data: unknown, error?: string): Promise<void> {
        const task = taskManagerHarness.registeredTasks.get(name);
        if (task === undefined) {
          return Promise.reject(new Error(`Task '${name}' is not registered.`));
        }
        if (taskManagerHarness.executeListeners.size === 0) {
          return Promise.resolve();
        }
        taskManagerState.nextExecutionId += 1;
        const executionId = taskManagerState.nextExecutionId;
        const promise = new Promise<void>((resolve) => {
          pendingExecutions.set(executionId, resolve);
        });
        queueMicrotask(() => {
          // Mirror the native guards: initialize() clears pending executions so a
          // stale dispatch is dropped, and an execution with no listeners left
          // resolves instead of waiting for the native timeout.
          if (!pendingExecutions.has(executionId)) return;
          const listeners = [...taskManagerHarness.executeListeners];
          if (listeners.length === 0) {
            finishExecutionInternal(executionId);
            return;
          }
          const execution: TestTaskExecution = {
            taskName: name,
            taskType: task.consumer,
            executionId: executionId,
            data: data,
            error: error,
          };
          for (const entry of listeners) {
            try {
              entry.callback(execution);
            } catch {
              // callAndForget semantics: a throwing listener never aborts
              // delivery to the rest, and the execution stays pending until JS
              // calls finishTask or the native timeout fires.
            }
          }
        });
        return promise;
      },
      addOnExecuteTaskListener(
        listener: (execution: TestTaskExecution) => void,
      ) {
        const entry: TaskExecuteListenerEntry = { callback: listener };
        taskManagerHarness.executeListeners.add(entry);
        return {
          remove: () => taskManagerHarness.executeListeners.delete(entry),
        };
      },
      finishTask(executionId: number) {
        // Native ignores unknown ids; only record resolvable finishes.
        if (!pendingExecutions.has(executionId)) return;
        taskManagerHarness.finishedExecutions.push(executionId);
        pendingExecutions.get(executionId)?.();
        pendingExecutions.delete(executionId);
      },
    },
  });
