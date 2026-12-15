import type { AnyJSON } from "nitro-core";

import { NativeTaskManager } from "./native";
import type {
  TaskManagerTask,
  TaskManagerTaskExecutor,
  TaskManagerTaskExecutorBody,
  TaskOptions,
} from "./TaskManager.types";
import { TaskManagerError } from "./TaskManager.types";

export {
  TaskManagerError,
  type TaskManagerTask,
  type TaskManagerTaskExecutor,
  type TaskManagerTaskExecutorBody,
  type TaskManagerTaskExecutorBodyExecutionInfo,
  type TaskOptions,
} from "./TaskManager.types";

/**
 * Event name matching expo-task-manager, exported for parity. Executions are
 * dispatched through the listener installed by this module rather than a
 * JavaScript event emitter.
 */
export const EVENT_NAME = "TaskManager.executeTask";

const executors = new Map<string, TaskManagerTaskExecutor>();

/**
 * Defines a task function, executed when a producer runs the task. It must be
 * called in the global scope of the JavaScript bundle, not inside a component —
 * matching expo-task-manager's `TaskManager.defineTask`.
 */
export function defineTask(
  taskName: string,
  taskExecutor: TaskManagerTaskExecutor,
): void {
  if (!taskName || typeof taskName !== "string") {
    throw new TypeError("`taskName` must be a non-empty string.");
  }
  if (!taskExecutor || typeof taskExecutor !== "function") {
    throw new TypeError("`taskExecutor` must be a function.");
  }
  executors.set(taskName, taskExecutor);
}

/** Returns `true` if a task executor is defined for `taskName`. */
export function isTaskDefined(taskName: string): boolean {
  return executors.has(taskName);
}

/** Determine if the `TaskManager` API can be used in this app. */
export function isAvailableAsync(): Promise<boolean> {
  return NativeTaskManager.isAvailable();
}

/** Determine whether `taskName` is registered in the persistent registry. */
export function isTaskRegisteredAsync(taskName: string): Promise<boolean> {
  return NativeTaskManager.isTaskRegistered(taskName);
}

/** Resolves the options `taskName` was registered with, or `null`. */
export function getTaskOptionsAsync(taskName: string): Promise<AnyJSON> {
  return NativeTaskManager.getTaskOptions(taskName);
}

/** Returns all tasks stored in the persistent registry. */
export async function getRegisteredTasksAsync(): Promise<TaskManagerTask[]> {
  const tasks = await NativeTaskManager.getRegisteredTasks();
  return tasks.map((task) => ({
    taskName: task.name,
    taskType: task.consumer,
    // The bridge marshals a native absent value as undefined; the declared
    // contract is AnyJSON, where absence is null.
    options: task.options ?? null,
  }));
}

/** Removes `taskName` from the persistent registry. */
export function unregisterTaskAsync(taskName: string): Promise<void> {
  return NativeTaskManager.unregisterTask(taskName);
}

/** Removes every task from the persistent registry. */
export function unregisterAllTasksAsync(): Promise<void> {
  return NativeTaskManager.unregisterAllTasks();
}

// MARK: - Producer API

/**
 * Registers a task in the persistent registry. Producers (other packages or
 * app-local modules) call this so `taskName` can be executed later; JavaScript
 * callers should also `defineTask` an executor for it.
 */
export function registerTaskAsync(
  taskName: string,
  taskType: string,
  options?: TaskOptions | null,
): Promise<void> {
  return NativeTaskManager.registerTask(taskName, taskType, options ?? null);
}

/**
 * Executes a registered task: delivers the execution to the defined executor
 * and resolves after it finishes (or the execution times out). Rejects when
 * `taskName` is not registered.
 */
export function executeTaskAsync(
  taskName: string,
  data?: AnyJSON,
  error?: string,
): Promise<void> {
  return NativeTaskManager.executeTask(taskName, data ?? null, error);
}

// Clears stale listeners and pending executions after a dev runtime reload
// when JavaScript evaluates this package, matching the other packages'
// initialize-on-import convention. Runs before the dispatch listener below is
// installed so it is not immediately cleared again. Task registrations persist.
NativeTaskManager.initialize();

NativeTaskManager.addOnExecuteTaskListener((execution) => {
  const executor = executors.get(execution.taskName);
  const finish = () => NativeTaskManager.finishTask(execution.executionId);
  if (!executor) {
    console.warn(
      `Task '${execution.taskName}' was executed but no executor is defined for it.`,
    );
    finish();
    return;
  }
  const body: TaskManagerTaskExecutorBody = {
    data: execution.data ?? null,
    error:
      execution.error === undefined
        ? null
        : new TaskManagerError(execution.error),
    executionInfo: {
      taskName: execution.taskName,
      taskType: execution.taskType,
      executionId: execution.executionId,
    },
  };
  try {
    Promise.resolve(executor(body)).then(finish, (executorError) => {
      console.error(
        `Task '${execution.taskName}' executor rejected:`,
        executorError,
      );
      finish();
    });
  } catch (executorError) {
    console.error(
      `Task '${execution.taskName}' executor threw:`,
      executorError,
    );
    finish();
  }
});
