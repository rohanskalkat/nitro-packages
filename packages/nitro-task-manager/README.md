# nitro-task-manager

Background task registry and execution dispatch for NitroUI applications.
Ported from `expo-task-manager` with the same API shapes: task registrations
persist across app sessions, and producers deliver executions to executors
defined in the global scope of the JavaScript bundle.

Targets iOS 16+, macOS 13+, and Android API 26+.

## Installation

Install the package as a **direct dependency** of the NitroUI application so
`nitro-ui-cli` autolinks its native Swift/Kotlin code:

```sh
npm install nitro-task-manager
```

Or with Bun:

```sh
bun add nitro-task-manager
```

`nitro-ui-core` and `nitro-ui-renderer` (`>=0.3.0`) are declared as peer
dependencies and are already provided by NitroUI applications.

After installing, run the normal NitroUI preparation and native build commands
for your target platform (`nitro-ui prepare`, `nitro-ui ios`, `nitro-ui
android`, or your macOS desktop build).

### Android headless launches

NitroUI does not merge per-module library manifests, so Android apps that
execute tasks from headless process launches (a `Service`, `Worker`, or
`BroadcastReceiver` starting before any `Activity`) must declare the package's
init provider in the **app's own** `AndroidManifest.xml`:

```xml
<provider
    android:name="com.margelo.nitro.taskmanager.TaskManagerInitProvider"
    android:authorities="${applicationId}.nitro-taskmanager.init"
    android:exported="false" />
```

Without it, registry operations in a headless process can fail until the
first activity attaches a context. Activity-driven flows need nothing extra:
`TaskManagerActivityInitializer` attaches the context automatically.

## API

```ts
import {
  defineTask,
  isTaskDefined,
  isAvailableAsync,
  isTaskRegisteredAsync,
  getTaskOptionsAsync,
  getRegisteredTasksAsync,
  unregisterTaskAsync,
  unregisterAllTasksAsync,
  registerTaskAsync,
  executeTaskAsync,
  TaskManagerError,
  EVENT_NAME,
  type TaskManagerTask,
  type TaskManagerTaskExecutor,
  type TaskManagerTaskExecutorBody,
  type TaskManagerTaskExecutorBodyExecutionInfo,
  type TaskOptions,
} from "nitro-task-manager";
```

### `defineTask(taskName, taskExecutor)`

Defines the function invoked when `taskName` is executed. Call it in the
global scope of the bundle — when the app is launched in the background no
components are mounted, so the executor must already exist. The executor may
return a promise; the execution finishes when it settles. It receives a body
with `data`, `error` (`TaskManagerError | null`), and `executionInfo`
(`taskName`, `taskType`, `executionId`).

```ts
defineTask("background-sync", async ({ data, error }) => {
  if (error) return;
  await sync(data);
});
```

### `registerTaskAsync(taskName, taskType, options?)`

Producer API: registers `taskName` in the persistent registry (`SharedPreferences`
on Android, `UserDefaults` on Apple) so it survives restarts, matching
expo-task-manager's durable registrations. `taskType` identifies the producer
(e.g. `background-fetch`, `location`).

### `executeTaskAsync(taskName, data?, error?)`

Producer API: runs a registered task — delivers an execution to the defined
executor and resolves when it finishes. Rejects if the task is not
registered. Executions time out after ~30 seconds, matching the iOS
background-task window — a timed-out execution resolves like a completed one,
and a late `finishTask` for it is ignored. On iOS each execution holds a
`beginBackgroundTask` assertion (macOS uses a `ProcessInfo` activity) so the
executor can finish its work while the app is backgrounded.

### Querying and unregistering

- `isTaskDefined(taskName)` — an executor is defined for the name.
- `isAvailableAsync()` — `true` on iOS, macOS, and Android.
- `isTaskRegisteredAsync(taskName)` — the task is in the persistent registry.
- `getTaskOptionsAsync(taskName)` — the registered options, or `null`.
- `getRegisteredTasksAsync()` — all registered tasks.
- `unregisterTaskAsync(taskName)` / `unregisterAllTasksAsync()` — remove
  registrations.

## Differences from expo-task-manager

- `registerTaskAsync` and `executeTaskAsync` are public: in NitroUI, task
  producers (packages like a background-fetch module, or app-local native
  code) use them directly. The same functions are available natively as
  `HybridTaskManager.registerTask`/`executeTask` for Swift/Kotlin producers.
- Executions finish automatically when the executor settles instead of
  requiring a `notifyTaskFinishedAsync` call. The settled value resolves as
  `undefined` — executor return values (e.g. a background-fetch result) are
  accepted for convenience but discarded, since no producer reads them.
- A throwing or rejecting executor is logged via `console.error` and still
  finishes the execution; producers cannot distinguish executor failure from
  success.
- An execution for a task with no defined executor is logged via
  `console.warn` and resolved immediately. Executions dispatched before
  `defineTask` runs (e.g. a cold background launch racing bundle evaluation)
  are dropped the same way — there is no startup queue.
- Execution bodies carry `executionId`/`taskType` instead of upstream's
  `eventId`/`appState`, and `defineTask` is not generic over the payload type.

## Testing

`bun test` runs the unit suite against a test double for the native module.
`bun run test:ios` / `bun run test:android` run the on-device harness, which
exercises the real registry and dispatch against the example app's shared
test server (`apps/example/test-server`).

## License

MIT. Ported with attribution from `expo-task-manager` (MIT, © 2015-present
650 Industries).
