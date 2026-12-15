import type { AnyJSON } from "nitro-core";

/** Options accepted by `registerTaskAsync`, passed through to the consumer. */
export type TaskOptions = { [key: string]: AnyJSON };

/** A task stored in the persistent registry, matching expo-task-manager's `TaskManagerTask`. */
export interface TaskManagerTask {
  taskName: string;
  /** Usually the registering package's name, e.g. `location` for expo-location. */
  taskType: string;
  /** `null` when the task was registered without options. */
  options: AnyJSON;
}

export interface TaskManagerTaskExecutorBodyExecutionInfo {
  taskName: string;
  taskType: string;
  /** Unique id of this execution, correlating with the native `finishTask` call. */
  executionId: number;
}

/** Error delivered to a task executor, matching expo-task-manager's `TaskManagerError`. */
export class TaskManagerError extends Error {
  readonly code = "ERR_TASK_EXECUTION_FAILED";

  constructor(message: string) {
    super(message);
    this.name = "TaskManagerError";
  }
}

export interface TaskManagerTaskExecutorBody {
  /** The payload the producer attached, `null` when absent. Narrow before use. */
  data: AnyJSON;
  error: TaskManagerError | null;
  executionInfo: TaskManagerTaskExecutorBodyExecutionInfo;
}

/**
 * Function invoked when a registered task is executed by a producer.
 * May return a value or a promise (matching expo-task-manager, whose
 * executors can return e.g. a background-fetch result); the execution
 * finishes when it settles and the return value is discarded.
 */
export type TaskManagerTaskExecutor = (
  body: TaskManagerTaskExecutorBody,
) => unknown | Promise<unknown>;
