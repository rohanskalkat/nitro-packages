import { describe, expect, it } from "bun:test";
import { compatEventHarness, resetCompatHarness } from "./nitro-test-runtime";

function emitAppState(
  state: "active" | "background" | "inactive" | "unknown" | "extension",
) {
  for (const entry of [...compatEventHarness.appStateListeners])
    entry.listener(state);
}

function emitMemoryWarning() {
  for (const entry of [...compatEventHarness.memoryWarningListeners])
    entry.listener();
}

describe("AppState facade", () => {
  it("initializes native hooks on package entrypoint import and clears stale listeners on re-init", async () => {
    const { AppState } = await import("../src/index");
    expect(compatEventHarness.initializeCalls).toBeGreaterThanOrEqual(1);
    expect(AppState.isAvailable).toBe(true);

    resetCompatHarness();
    const states: string[] = [];
    AppState.addEventListener("change", (state) => states.push(state));
    AppState.addEventListener("memoryWarning", () =>
      states.push("memoryWarning"),
    );
    compatEventHarness.native.initialize();
    expect(compatEventHarness.initializeCalls).toBe(1);
    emitAppState("background");
    emitMemoryWarning();
    expect(states).toEqual([]);
  });

  it("exposes the current native state through currentState", async () => {
    resetCompatHarness();
    compatEventHarness.currentAppState = "background";
    const { AppState } = await import("../src/AppState");
    expect(AppState.currentState).toBe("background");
    compatEventHarness.currentAppState = undefined;
    expect(AppState.currentState).toBeNull();
  });

  it("forwards native state changes in registration order and supports idempotent removal", async () => {
    resetCompatHarness();
    const { AppState } = await import("../src/AppState");
    const events: string[] = [];
    const first = AppState.addEventListener("change", (state) =>
      events.push(`1:${state}`),
    );
    const second = AppState.addEventListener("change", (state) =>
      events.push(`2:${state}`),
    );
    emitAppState("inactive");
    expect(events).toEqual(["1:inactive", "2:inactive"]);
    first.remove();
    first.remove();
    emitAppState("background");
    expect(events).toEqual(["1:inactive", "2:inactive", "2:background"]);
    second.remove();
    emitAppState("active");
    expect(events).toEqual(["1:inactive", "2:inactive", "2:background"]);
  });

  it("forwards memoryWarning notifications until removal", async () => {
    resetCompatHarness();
    const { AppState } = await import("../src/AppState");
    let count = 0;
    const subscription = AppState.addEventListener("memoryWarning", () => {
      count += 1;
    });
    emitMemoryWarning();
    expect(count).toBe(1);
    subscription.remove();
    subscription.remove();
    emitMemoryWarning();
    expect(count).toBe(1);
  });

  it("tracks duplicate callback registrations as independent subscriptions", async () => {
    resetCompatHarness();
    const { AppState } = await import("../src/AppState");
    const states: string[] = [];
    const onChange = (state: string) => {
      states.push(state);
    };
    const firstChange = AppState.addEventListener("change", onChange);
    const secondChange = AppState.addEventListener("change", onChange);
    emitAppState("background");
    expect(states).toEqual(["background", "background"]);
    firstChange.remove();
    emitAppState("active");
    expect(states).toEqual(["background", "background", "active"]);
    secondChange.remove();
    emitAppState("inactive");
    expect(states).toEqual(["background", "background", "active"]);

    let warningCount = 0;
    const onMemoryWarning = () => {
      warningCount += 1;
    };
    const firstWarning = AppState.addEventListener(
      "memoryWarning",
      onMemoryWarning,
    );
    const secondWarning = AppState.addEventListener(
      "memoryWarning",
      onMemoryWarning,
    );
    emitMemoryWarning();
    expect(warningCount).toBe(2);
    firstWarning.remove();
    emitMemoryWarning();
    expect(warningCount).toBe(3);
    secondWarning.remove();
    emitMemoryWarning();
    expect(warningCount).toBe(3);
  });

  it("rejects unsupported event types", async () => {
    const { AppState } = await import("../src/AppState");
    expect(() =>
      Reflect.apply(AppState.addEventListener, AppState, ["blur", () => {}]),
    ).toThrow(TypeError);
    expect(() =>
      Reflect.apply(AppState.addEventListener, AppState, ["focus", () => {}]),
    ).toThrow(TypeError);
  });
});
