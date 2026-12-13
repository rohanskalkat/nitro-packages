import { beforeEach, describe, expect, test } from 'bun:test'

import {
  defineTask,
  EVENT_NAME,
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
} from '../src/index'
import { resetTaskManagerHarness, taskManagerHarness } from './nitro-test-runtime'

beforeEach(() => {
  resetTaskManagerHarness()
})

describe('module setup', () => {
  test('initializes native state on package import', () => {
    expect(taskManagerHarness.initializeCalls).toBeGreaterThan(0)
  })

  test('exports the upstream-compatible event name', () => {
    expect(EVENT_NAME).toBe('TaskManager.executeTask')
  })
})

describe('defineTask', () => {
  test('defines and reports task executors', () => {
    expect(isTaskDefined('unit-test-task')).toBe(false)
    defineTask('unit-test-task', () => {})
    expect(isTaskDefined('unit-test-task')).toBe(true)
  })

  test('rejects invalid arguments', () => {
    expect(() => defineTask('', () => {})).toThrow(TypeError)
    // @ts-expect-error runtime validation for non-TS callers
    expect(() => defineTask('task', undefined)).toThrow(TypeError)
    // @ts-expect-error runtime validation for non-TS callers
    expect(() => defineTask('task', 'not a function')).toThrow(TypeError)
  })
})

describe('registry', () => {
  test('reports availability', async () => {
    expect(await isAvailableAsync()).toBe(true)
  })

  test('registers, reads, and unregisters tasks', async () => {
    const options = { interval: 60, region: 'us-west' }
    await registerTaskAsync('fetch-task', 'background-fetch', options)

    expect(await isTaskRegisteredAsync('fetch-task')).toBe(true)
    expect(await isTaskRegisteredAsync('missing-task')).toBe(false)
    expect(await getTaskOptionsAsync('fetch-task')).toEqual(options)

    const tasks = await getRegisteredTasksAsync()
    expect(tasks).toHaveLength(1)
    expect(tasks[0]).toEqual({
      taskName: 'fetch-task',
      taskType: 'background-fetch',
      options: options,
    })

    await unregisterTaskAsync('fetch-task')
    expect(await isTaskRegisteredAsync('fetch-task')).toBe(false)
    expect(await getTaskOptionsAsync('fetch-task')).toBeNull()
  })

  test('unregisters all tasks', async () => {
    await registerTaskAsync('task-a', 'producer-a', null)
    await registerTaskAsync('task-b', 'producer-b', null)
    expect(await getRegisteredTasksAsync()).toHaveLength(2)

    await unregisterAllTasksAsync()
    expect(await getRegisteredTasksAsync()).toHaveLength(0)
  })
})

describe('execution', () => {
  test('delivers executions to the defined executor and finishes', async () => {
    const bodies: { data: unknown; error: TaskManagerError | null; executionId: number }[] = []
    defineTask('exec-task', (body) => {
      bodies.push({
        data: body.data,
        error: body.error,
        executionId: body.executionInfo.executionId,
      })
    })
    await registerTaskAsync('exec-task', 'test-producer', null)

    await executeTaskAsync('exec-task', { ping: true })

    const body = bodies[0]
    if (body === undefined) throw new Error('executor was not called')
    expect(body.data).toEqual({ ping: true })
    expect(body.error).toBeNull()
    expect(taskManagerHarness.finishedExecutions).toEqual([body.executionId])
  })

  test('delivers null data when the producer attaches no payload', async () => {
    const bodies: { data: unknown }[] = []
    defineTask('null-data-task', (body) => {
      bodies.push({ data: body.data })
    })
    await registerTaskAsync('null-data-task', 'test-producer', null)

    await executeTaskAsync('null-data-task')

    expect(bodies[0]?.data).toBeNull()
  })

  test('runs concurrent executions with distinct ids that each finish once', async () => {
    const executionIds: number[] = []
    defineTask('concurrent-task', (body) => {
      executionIds.push(body.executionInfo.executionId)
    })
    await registerTaskAsync('concurrent-task', 'test-producer', null)

    await Promise.all([
      executeTaskAsync('concurrent-task', 1),
      executeTaskAsync('concurrent-task', 2),
      executeTaskAsync('concurrent-task', 3),
    ])

    expect(executionIds).toHaveLength(3)
    expect(new Set(executionIds).size).toBe(3)
    expect(taskManagerHarness.finishedExecutions).toHaveLength(3)
    expect(new Set(taskManagerHarness.finishedExecutions)).toEqual(new Set(executionIds))
  })

  test('delivers producer errors as TaskManagerError and awaits async executors', async () => {
    const errors: (TaskManagerError | null)[] = []
    defineTask('error-task', async (body) => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      errors.push(body.error)
    })
    await registerTaskAsync('error-task', 'test-producer', null)

    await executeTaskAsync('error-task', null, 'producer exploded')

    const captured = errors[0]
    if (captured === undefined) throw new Error('executor was not called')
    expect(captured).toBeInstanceOf(TaskManagerError)
    expect(captured?.message).toBe('producer exploded')
    expect(captured?.code).toBe('ERR_TASK_EXECUTION_FAILED')
  })

  test('resolves executions with no defined executor or a throwing executor', async () => {
    await registerTaskAsync('no-executor-task', 'test-producer', null)
    await expect(executeTaskAsync('no-executor-task', null)).resolves.toBeUndefined()

    defineTask('throwing-task', () => {
      throw new Error('executor failed')
    })
    await registerTaskAsync('throwing-task', 'test-producer', null)
    await expect(executeTaskAsync('throwing-task', null)).resolves.toBeUndefined()
    expect(taskManagerHarness.finishedExecutions).toHaveLength(2)
  })

  test('rejects execution of unregistered tasks', async () => {
    await expect(executeTaskAsync('never-registered', null)).rejects.toThrow('not registered')
  })

  // Must run last: initialize() clears execute listeners, matching a real
  // runtime reload, so no test after it can rely on the module's dispatch.
  test('resolves pending executions when the native module initializes', async () => {
    defineTask('pending-task', async () => {
      await new Promise(() => {})
    })
    await registerTaskAsync('pending-task', 'test-producer', null)

    const execution = executeTaskAsync('pending-task', null)
    taskManagerHarness.native.initialize()

    await expect(execution).resolves.toBeUndefined()
  })
})
