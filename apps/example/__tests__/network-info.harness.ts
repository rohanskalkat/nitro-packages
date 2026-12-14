import { describe, expect, it } from "nitro-ui-harness";
import { Platform } from "nitro-ui-core";
import {
  addNetworkStateListener,
  getIpAddressAsync,
  getNetworkStateAsync,
  isAirplaneModeEnabledAsync,
  useNetworkState,
  NetworkStateType,
} from "nitro-network-info";

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

const VALID_TYPES = new Set<string>([
  NetworkStateType.NONE,
  NetworkStateType.UNKNOWN,
  NetworkStateType.CELLULAR,
  NetworkStateType.WIFI,
  NetworkStateType.BLUETOOTH,
  NetworkStateType.ETHERNET,
  NetworkStateType.WIMAX,
  NetworkStateType.VPN,
  NetworkStateType.OTHER,
]);

const IPV4_OCTET = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

function isValidIpv4(value: string): boolean {
  const octets = value.split(".");
  return octets.length === 4 && octets.every((octet) => IPV4_OCTET.test(octet));
}

function isValidState(state: { type?: NetworkStateType }): boolean {
  return VALID_TYPES.has(state.type ?? "");
}

describe("nitro-network-info native integration", () => {
  it("resolves a valid network state", async () => {
    const state = await getNetworkStateAsync();
    expect(isValidState(state)).toBe(true);
    expect(typeof state.isConnected).toBe("boolean");
    expect(typeof state.isInternetReachable).toBe("boolean");
    // Simulators and emulators ship with connectivity.
    expect(state.isConnected).toBe(true);
    expect(state.type).not.toBe(NetworkStateType.NONE);
    if (Platform.OS !== "android") {
      // Matching expo-network on Apple platforms.
      expect(state.isInternetReachable).toBe(state.isConnected);
    }
  });

  it("resolves an IPv4 address or the 0.0.0.0 fallback", async () => {
    const ip = await getIpAddressAsync();
    expect(isValidIpv4(ip)).toBe(true);
  });

  it("delivers the current state on registration and supports both unsubscribe shapes", async () => {
    const events: string[] = [];
    const subscription = addNetworkStateListener((state) => {
      events.push(state.type ?? "undefined");
    });
    // The subscription is both the unsubscribe function TanStack's
    // onlineManager consumes and an expo-style { remove() } handle.
    expect(typeof subscription).toBe("function");
    expect(typeof subscription.remove).toBe("function");
    // Both platforms deliver an initial emission on registration: iOS fires
    // NWPathMonitor's first path update immediately, and Android debounces its
    // first ConnectivityManager callback by ~250 ms.
    await sleep(500);
    expect(events.length).toBeGreaterThan(0);
    for (const type of events) {
      expect(VALID_TYPES.has(type)).toBe(true);
    }
    subscription();
  });

  it("serves getNetworkStateAsync from the live monitor and re-probes after teardown", async () => {
    const subscription = addNetworkStateListener(() => {});
    await sleep(500);
    // iOS answers this from the running NWPathMonitor's latest path.
    const whileSubscribed = await getNetworkStateAsync();
    expect(isValidState(whileSubscribed)).toBe(true);
    expect(whileSubscribed.isConnected).toBe(true);
    subscription.remove();
    // With no listeners, iOS tears down the monitor and answers via the
    // temporary probe monitor instead.
    const afterTeardown = await getNetworkStateAsync();
    expect(isValidState(afterTeardown)).toBe(true);
    expect(afterTeardown.isConnected).toBe(true);
  });

  it("supports subscription.remove(), is idempotent, and re-registers cleanly", async () => {
    const first = addNetworkStateListener(() => {});
    expect(() => first.remove()).not.toThrow();
    expect(() => first.remove()).not.toThrow();
    expect(() => first()).not.toThrow();
    // A listener registered after the monitor was torn down still emits.
    const events: string[] = [];
    const second = addNetworkStateListener((state) => {
      events.push(state.type ?? "undefined");
    });
    await sleep(500);
    expect(events.length).toBeGreaterThan(0);
    expect(VALID_TYPES.has(events[0] ?? "")).toBe(true);
    second.remove();
  });

  it("resolves isAirplaneModeEnabledAsync on Android only", async () => {
    if (Platform.OS === "android") {
      await expect(isAirplaneModeEnabledAsync()).resolves.toBe(false);
    } else {
      await expect(isAirplaneModeEnabledAsync()).rejects.toThrow(/available/);
    }
  });

  it("exposes the useNetworkState hook", () => {
    expect(typeof useNetworkState).toBe("function");
  });
});
