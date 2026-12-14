import { Android, iOS, type AnyJSON, type HybridObject } from "nitro-core";
import type { ListenerSubscription } from "../ListenerSubscription";

export * from "#nitro/TaskManager";

/** A task stored in the persistent native registry, ported from expo-task-manager. */
export interface NativeTaskManagerTask {
  name: string;
  /** Task type reported to JavaScript, usually the registering package name. */
  consumer: string;
  /** `null` when the task was registered without options. */
  options: AnyJSON;
}

/** A single task execution delivered from native producers to JavaScript. */
export interface NativeTaskExecution {
  taskName: string;
  taskType: string;
  executionId: number;
  /** `null` when the producer did not attach a payload. */
  data: AnyJSON;
  error?: string;
}

/**
 * Native boundary for background task registration and execution, ported from
 * expo-task-manager. Registrations persist across sessions; producers call
 * `executeTask` to deliver work to JavaScript executors.
 */
@Android({
  language: "kotlin",
  implementation: { className: "HybridTaskManager" },
})
@iOS({
  language: "swift",
  implementation: { className: "HybridTaskManager" },
})
export declare class TaskManager extends HybridObject {
  static initialize(): void;
  static isAvailable(): Promise<boolean>;
  /** `options` accepts `null` when the task needs no options. */
  static registerTask(
    name: string,
    consumer: string,
    options: AnyJSON,
  ): Promise<void>;
  static unregisterTask(name: string): Promise<void>;
  static unregisterAllTasks(): Promise<void>;
  static getRegisteredTasks(): Promise<NativeTaskManagerTask[]>;
  /** Resolves `null` when the task is unregistered or has no options. */
  static getTaskOptions(name: string): Promise<AnyJSON>;
  static isTaskRegistered(name: string): Promise<boolean>;
  /**
   * Executes a registered task: delivers the execution to the JavaScript
   * listener and resolves after the executor calls `finishTask` (or the
   * execution times out). Intended for native task producers. `data` accepts
   * `null` when there is no payload.
   */
  static executeTask(
    name: string,
    data: AnyJSON,
    error?: string,
  ): Promise<void>;
  static addOnExecuteTaskListener(
    listener: (execution: NativeTaskExecution) => void,
  ): ListenerSubscription;
  /** Called by JavaScript when the executor for `executionId` has settled. */
  static finishTask(executionId: number): void;
}
