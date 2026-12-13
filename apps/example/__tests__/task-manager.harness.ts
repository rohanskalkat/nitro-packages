import { describe, expect, it } from 'nitro-ui-harness'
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
} from 'nitro-task-manager'

const HARNESS_TASK = 'task-manager-harness-task'

describe('nitro-task-manager native integration', () => {
  it('reports the API as available and supports defineTask', async () => {
    expect(await isAvailableAsync()).toBe(true)
    expect(isTaskDefined(HARNESS_TASK)).toBe(false)
    defineTask(HARNESS_TASK, () => {})
    expect(isTaskDefined(HARNESS_TASK)).toBe(true)
  })

  it('registers, reads, and unregisters tasks in the persistent registry', async () => {
    await registerTaskAsync(HARNESS_TASK, 'harness', { interval: 30 })
    expect(await isTaskRegisteredAsync(HARNESS_TASK)).toBe(true)
    expect(await getTaskOptionsAsync(HARNESS_TASK)).toEqual({ interval: 30 })

    const tasks = await getRegisteredTasksAsync()
    const entry = tasks.find((task) => task.taskName === HARNESS_TASK)
    expect(entry?.taskType).toBe('harness')
    expect(entry?.options).toEqual({ interval: 30 })

    await unregisterTaskAsync(HARNESS_TASK)
    expect(await isTaskRegisteredAsync(HARNESS_TASK)).toBe(false)
    expect(await getTaskOptionsAsync(HARNESS_TASK)).toBeNull()
  })

  it('executes a registered task and resolves after the executor finishes', async () => {
    const bodies: { data: unknown; taskType: string }[] = []
    defineTask(HARNESS_TASK, (body) => {
      bodies.push({ data: body.data, taskType: body.executionInfo.taskType })
    })
    await registerTaskAsync(HARNESS_TASK, 'harness-producer', null)

    await executeTaskAsync(HARNESS_TASK, { ping: 'native' })

    const body = bodies[0]
    if (body === undefined) throw new Error('executor was not called')
    expect(body.data).toEqual({ ping: 'native' })
    expect(body.taskType).toBe('harness-producer')
    await unregisterTaskAsync(HARNESS_TASK)
  })

  it('delivers producer errors as TaskManagerError', async () => {
    const errors: (TaskManagerError | null)[] = []
    defineTask(HARNESS_TASK, (body) => {
      errors.push(body.error)
    })
    await registerTaskAsync(HARNESS_TASK, 'harness-producer', null)

    await executeTaskAsync(HARNESS_TASK, null, 'simulated producer failure')

    const captured = errors[0]
    if (captured === undefined) throw new Error('executor was not called')
    expect(captured).toBeInstanceOf(TaskManagerError)
    expect(captured?.message).toBe('simulated producer failure')
    await unregisterTaskAsync(HARNESS_TASK)
  })

  it('rejects executing unregistered tasks and clears all registrations', async () => {
    await expect(executeTaskAsync('never-registered-harness', null)).rejects.toThrow()

    await registerTaskAsync(HARNESS_TASK, 'harness', null)
    await unregisterAllTasksAsync()
    expect(await getRegisteredTasksAsync()).toHaveLength(0)
  })
})
