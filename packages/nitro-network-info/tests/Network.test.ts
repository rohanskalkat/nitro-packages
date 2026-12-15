import { describe, expect, it } from "bun:test";
import { act, createElement } from "react";
import { create, type ReactTestRenderer } from "react-test-renderer";

import {
  networkInfoHarness,
  platformHarness,
  resetNetworkInfoHarness,
} from "./nitro-test-runtime";
import type { TestNetworkState } from "./nitro-test-runtime";
import type { NetworkState } from "../src/Network.types";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function emitNetworkState(state: TestNetworkState) {
  for (const entry of [...networkInfoHarness.stateListeners])
    entry.listener(state);
}

// platformHarness is shared across packages (web-browser registers 'android'),
// so restore the previous OS even when an assertion fails.
async function withPlatformOS<T>(
  os: "ios" | "android",
  run: () => Promise<T>,
): Promise<T> {
  const previous = platformHarness.OS;
  platformHarness.OS = os;
  try {
    return await run();
  } finally {
    platformHarness.OS = previous;
  }
}

describe("Network facade", () => {
  it("initializes native hooks on package entrypoint import and clears stale listeners on re-init", async () => {
    const { addNetworkStateListener } = await import("../src/index");
    expect(networkInfoHarness.initializeCalls).toBeGreaterThanOrEqual(1);

    resetNetworkInfoHarness();
    const states: (string | undefined)[] = [];
    addNetworkStateListener((state) => states.push(state.type));
    networkInfoHarness.native.initialize();
    expect(networkInfoHarness.initializeCalls).toBe(1);
    emitNetworkState({
      type: "CELLULAR",
      isConnected: true,
      isInternetReachable: true,
    });
    expect(states).toEqual([]);
  });

  it("resolves the current network state through getNetworkStateAsync", async () => {
    resetNetworkInfoHarness();
    networkInfoHarness.networkState = {
      type: "ETHERNET",
      isConnected: true,
      isInternetReachable: true,
    };
    const { getNetworkStateAsync, NetworkStateType } =
      await import("../src/Network");
    const state = await getNetworkStateAsync();
    expect(state.type).toBe(NetworkStateType.ETHERNET);
    expect(state.isConnected).toBe(true);
    expect(state.isInternetReachable).toBe(true);
  });

  it("propagates native errors from getNetworkStateAsync", async () => {
    resetNetworkInfoHarness();
    networkInfoHarness.networkStateError = new Error("no connectivity");
    const { getNetworkStateAsync } = await import("../src/Network");
    await expect(getNetworkStateAsync()).rejects.toThrow("no connectivity");
  });

  it("resolves the IPv4 address through getIpAddressAsync", async () => {
    resetNetworkInfoHarness();
    const { getIpAddressAsync } = await import("../src/Network");
    await expect(getIpAddressAsync()).resolves.toBe("192.168.1.42");
  });

  it("propagates native errors from getIpAddressAsync", async () => {
    resetNetworkInfoHarness();
    networkInfoHarness.ipAddressError = new Error("no interface");
    const { getIpAddressAsync } = await import("../src/Network");
    await expect(getIpAddressAsync()).rejects.toThrow("no interface");
  });

  it("delivers the full event payload in registration order and supports idempotent removal", async () => {
    resetNetworkInfoHarness();
    const { addNetworkStateListener } = await import("../src/Network");
    const events: NetworkState[] = [];
    const first = addNetworkStateListener((state) => events.push({ ...state }));
    const second = addNetworkStateListener((state) =>
      events.push({ ...state }),
    );
    emitNetworkState({
      type: "WIFI",
      isConnected: true,
      isInternetReachable: true,
    });
    expect(events).toEqual([
      { type: "WIFI", isConnected: true, isInternetReachable: true },
      { type: "WIFI", isConnected: true, isInternetReachable: true },
    ]);
    first.remove();
    first.remove();
    expect(networkInfoHarness.listenerRemoveCalls).toBe(1);
    emitNetworkState({
      type: "NONE",
      isConnected: false,
      isInternetReachable: false,
    });
    expect(events).toEqual([
      { type: "WIFI", isConnected: true, isInternetReachable: true },
      { type: "WIFI", isConnected: true, isInternetReachable: true },
      { type: "NONE", isConnected: false, isInternetReachable: false },
    ]);
    second.remove();
    emitNetworkState({
      type: "CELLULAR",
      isConnected: true,
      isInternetReachable: true,
    });
    expect(events).toHaveLength(3);
  });

  it("delivers to two subscriptions registered with the same callback", async () => {
    resetNetworkInfoHarness();
    const { addNetworkStateListener } = await import("../src/Network");
    const events: (string | undefined)[] = [];
    const listener = (state: NetworkState) => events.push(state.type);
    const first = addNetworkStateListener(listener);
    addNetworkStateListener(listener);
    first.remove();
    emitNetworkState({
      type: "WIFI",
      isConnected: true,
      isInternetReachable: true,
    });
    expect(events).toEqual(["WIFI"]);
  });

  it("returns a subscription that is both callable and has remove()", async () => {
    resetNetworkInfoHarness();
    const { addNetworkStateListener } = await import("../src/Network");
    const events: string[] = [];
    const callable = addNetworkStateListener((state) =>
      events.push(`c:${state.type}`),
    );
    const removable = addNetworkStateListener((state) =>
      events.push(`r:${state.type}`),
    );
    // TanStack Query's onlineManager consumes the subscription as an
    // unsubscribe function; expo-network consumers call .remove().
    callable();
    emitNetworkState({
      type: "WIFI",
      isConnected: true,
      isInternetReachable: true,
    });
    expect(events).toEqual(["r:WIFI"]);
    removable.remove();
    emitNetworkState({
      type: "NONE",
      isConnected: false,
      isInternetReachable: false,
    });
    expect(events).toEqual(["r:WIFI"]);
  });

  it("keeps teardown idempotent across mixed callable and remove() calls", async () => {
    resetNetworkInfoHarness();
    const { addNetworkStateListener } = await import("../src/Network");
    const first = addNetworkStateListener(() => {});
    const second = addNetworkStateListener(() => {});
    first();
    first.remove();
    second.remove();
    second();
    expect(networkInfoHarness.listenerRemoveCalls).toBe(2);
    expect(networkInfoHarness.stateListeners.size).toBe(0);
  });

  it("throws UnavailabilityError for isAirplaneModeEnabledAsync on non-Android platforms", async () => {
    await withPlatformOS("ios", async () => {
      resetNetworkInfoHarness();
      const { isAirplaneModeEnabledAsync, UnavailabilityError } =
        await import("../src/Network");
      const failure = await isAirplaneModeEnabledAsync().catch(
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(UnavailabilityError);
      if (!(failure instanceof UnavailabilityError)) {
        throw new Error("expected an UnavailabilityError");
      }
      expect(failure.name).toBe("UnavailabilityError");
      expect(failure.code).toBe("ERR_UNAVAILABLE");
      expect(failure.message).toContain("isAirplaneModeEnabledAsync");
      expect(failure.message).toContain("ios");
      expect(networkInfoHarness.airplaneModeCalls).toBe(0);
    });
  });

  it("resolves isAirplaneModeEnabledAsync on Android", async () => {
    await withPlatformOS("android", async () => {
      resetNetworkInfoHarness();
      const { isAirplaneModeEnabledAsync } = await import("../src/Network");
      await expect(isAirplaneModeEnabledAsync()).resolves.toBe(false);
      networkInfoHarness.airplaneMode = true;
      await expect(isAirplaneModeEnabledAsync()).resolves.toBe(true);
    });
  });

  it("propagates native errors from isAirplaneModeEnabledAsync on Android", async () => {
    await withPlatformOS("android", async () => {
      resetNetworkInfoHarness();
      networkInfoHarness.airplaneModeError = new Error("settings locked");
      const { isAirplaneModeEnabledAsync } = await import("../src/Network");
      await expect(isAirplaneModeEnabledAsync()).rejects.toThrow(
        "settings locked",
      );
    });
  });

  it("exposes the expo-network NetworkStateType values", async () => {
    const { NetworkStateType } = await import("../src/Network");
    expect({ ...NetworkStateType }).toEqual({
      NONE: "NONE",
      UNKNOWN: "UNKNOWN",
      CELLULAR: "CELLULAR",
      WIFI: "WIFI",
      BLUETOOTH: "BLUETOOTH",
      ETHERNET: "ETHERNET",
      WIMAX: "WIMAX",
      VPN: "VPN",
      OTHER: "OTHER",
    });
  });
});

describe("useNetworkState", () => {
  it("hydrates from getNetworkStateAsync, re-renders on events, and unsubscribes on unmount", async () => {
    resetNetworkInfoHarness();
    const { useNetworkState } = await import("../src/Network");
    const renders: NetworkState[] = [];
    function Probe() {
      renders.push(useNetworkState());
      return null;
    }

    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(createElement(Probe));
    });
    expect(renders[0]).toEqual({});
    expect(renders.at(-1)).toEqual({
      type: "WIFI",
      isConnected: true,
      isInternetReachable: true,
    });
    expect(networkInfoHarness.stateListeners.size).toBe(1);

    await act(async () => {
      emitNetworkState({
        type: "CELLULAR",
        isConnected: true,
        isInternetReachable: false,
      });
    });
    expect(renders.at(-1)).toEqual({
      type: "CELLULAR",
      isConnected: true,
      isInternetReachable: false,
    });

    act(() => {
      renderer.unmount();
    });
    expect(networkInfoHarness.stateListeners.size).toBe(0);
    const renderCount = renders.length;
    emitNetworkState({
      type: "NONE",
      isConnected: false,
      isInternetReachable: false,
    });
    await act(async () => {});
    expect(renders).toHaveLength(renderCount);
  });

  it("does not let a late initial fetch overwrite a delivered event", async () => {
    resetNetworkInfoHarness();
    const { useNetworkState } = await import("../src/Network");
    const renders: NetworkState[] = [];
    function Probe() {
      renders.push(useNetworkState());
      return null;
    }

    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(createElement(Probe));
    });
    // The native listener fires before the in-flight getNetworkState resolves.
    emitNetworkState({
      type: "CELLULAR",
      isConnected: true,
      isInternetReachable: true,
    });
    await act(async () => {});
    expect(renders.at(-1)).toEqual({
      type: "CELLULAR",
      isConnected: true,
      isInternetReachable: true,
    });
    act(() => {
      renderer.unmount();
    });
  });

  it("keeps the empty initial state when the initial fetch rejects", async () => {
    resetNetworkInfoHarness();
    networkInfoHarness.networkStateError = new Error("no connectivity");
    const { useNetworkState } = await import("../src/Network");
    const renders: NetworkState[] = [];
    function Probe() {
      renders.push(useNetworkState());
      return null;
    }

    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(createElement(Probe));
    });
    expect(renders.at(-1)).toEqual({});
    act(() => {
      renderer.unmount();
    });
  });
});
