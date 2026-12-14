import { describe, expect, it } from "nitro-ui-harness";
import {
  defineTask,
  executeTaskAsync,
  getRegisteredTasksAsync,
  getTaskOptionsAsync,
  isAvailableAsync,
  isTaskDefined,
  isTaskRegisteredAsync,
  registerTaskAsync,
  TaskManagerError,
  unregisterAllTasksAsync,
  unregisterTaskAsync,
} from "nitro-task-manager";

// Unique per run: registrations persist in UserDefaults/SharedPreferences and
// defineTask has no undefine, so shared names would make reruns and test
// reordering non-deterministic.
const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
const DEFINE_TASK = `harness-define-${RUN_ID}`;
const HARNESS_TASK = `harness-task-${RUN_ID}`;

describe("nitro-task-manager native integration", () => {
  it("reports the API as available and supports defineTask", async () => {
    expect(await isAvailableAsync()).toBe(true);
    expect(isTaskDefined(DEFINE_TASK)).toBe(false);
    defineTask(DEFINE_TASK, () => {});
    expect(isTaskDefined(DEFINE_TASK)).toBe(true);
  });

  it("registers, reads, and unregisters tasks in the persistent registry", async () => {
    try {
      await registerTaskAsync(HARNESS_TASK, "harness", { interval: 30 });
      expect(await isTaskRegisteredAsync(HARNESS_TASK)).toBe(true);
      expect(await getTaskOptionsAsync(HARNESS_TASK)).toEqual({ interval: 30 });

      const tasks = await getRegisteredTasksAsync();
      const entry = tasks.find((task) => task.taskName === HARNESS_TASK);
      expect(entry?.taskType).toBe("harness");
      expect(entry?.options).toEqual({ interval: 30 });
    } finally {
      await unregisterTaskAsync(HARNESS_TASK);
    }
    expect(await isTaskRegisteredAsync(HARNESS_TASK)).toBe(false);
    expect(await getTaskOptionsAsync(HARNESS_TASK)).toBeNull();
  });

  it("reports options as null for tasks registered without options", async () => {
    try {
      await registerTaskAsync(HARNESS_TASK, "harness");
      const entry = (await getRegisteredTasksAsync()).find(
        (task) => task.taskName === HARNESS_TASK,
      );
      expect(entry?.options).toBeNull();
    } finally {
      await unregisterTaskAsync(HARNESS_TASK);
    }
  });

  it("executes a registered task and resolves after the executor finishes", async () => {
    const bodies: { data: unknown; taskType: string }[] = [];
    defineTask(HARNESS_TASK, (body) => {
      bodies.push({ data: body.data, taskType: body.executionInfo.taskType });
    });
    try {
      await registerTaskAsync(HARNESS_TASK, "harness-producer", null);

      await executeTaskAsync(HARNESS_TASK, { ping: "native" });

      const body = bodies[0];
      if (body === undefined) throw new Error("executor was not called");
      expect(body.data).toEqual({ ping: "native" });
      expect(body.taskType).toBe("harness-producer");
    } finally {
      await unregisterTaskAsync(HARNESS_TASK);
    }
  });

  it("delivers producer errors as TaskManagerError", async () => {
    const errors: (TaskManagerError | null)[] = [];
    defineTask(HARNESS_TASK, (body) => {
      errors.push(body.error);
    });
    try {
      await registerTaskAsync(HARNESS_TASK, "harness-producer", null);

      await executeTaskAsync(HARNESS_TASK, null, "simulated producer failure");

      const captured = errors[0];
      if (captured === undefined) throw new Error("executor was not called");
      expect(captured).toBeInstanceOf(TaskManagerError);
      expect(captured?.message).toBe("simulated producer failure");
    } finally {
      await unregisterTaskAsync(HARNESS_TASK);
    }
  });

  it("rejects executing unregistered tasks and clears all registrations", async () => {
    await expect(
      executeTaskAsync(`never-registered-${RUN_ID}`, null),
    ).rejects.toThrow();

    const secondTask = `${HARNESS_TASK}-second`;
    try {
      await registerTaskAsync(HARNESS_TASK, "harness", null);
      await registerTaskAsync(secondTask, "harness", null);
      await unregisterAllTasksAsync();
      // Two distinct names prove clearing did not just remove HARNESS_TASK.
      const registered = await getRegisteredTasksAsync();
      expect(
        registered.find((task) => task.taskName === HARNESS_TASK),
      ).toBeUndefined();
      expect(
        registered.find((task) => task.taskName === secondTask),
      ).toBeUndefined();
    } finally {
      await unregisterAllTasksAsync();
    }
  });
});
