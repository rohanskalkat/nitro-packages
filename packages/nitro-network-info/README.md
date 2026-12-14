# nitro-network-info

Network connectivity information for NitroUI applications. Ported from
`expo-network` with the same API shapes, so code written against expo-network
works unmodified — and the event subscription is compatible with TanStack
Query's `onlineManager` like `@react-native-community/netinfo` is.

Targets iOS 16+, macOS 13+, and Android API 26+.

## Installation

Install the package as a **direct dependency** of the NitroUI application so
`nitro-ui-cli` autolinks its native Swift/Kotlin code:

```sh
npm install nitro-network-info
```

Or with Bun:

```sh
bun add nitro-network-info
```

`nitro-ui-core` and `nitro-ui-renderer` (`>=0.3.0`) are declared as peer
dependencies and are already provided by NitroUI applications. `react` (`>=19`)
is a peer dependency for the `useNetworkState` hook.

### Android permission

Add `ACCESS_NETWORK_STATE` to your app's `AndroidManifest.xml` — without it the
module cannot read connectivity information:

```xml
<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
```

After installing, run the normal NitroUI preparation and native build commands
for your target platform (`nitro-ui prepare`, `nitro-ui ios`, `nitro-ui
android`, or your macOS desktop build).

## API

```ts
import {
  addNetworkStateListener,
  getIpAddressAsync,
  getNetworkStateAsync,
  isAirplaneModeEnabledAsync,
  useNetworkState,
  UnavailabilityError,
  NetworkStateType,
  type NetworkState,
  type NetworkStateEvent,
  type NetworkSubscription,
} from "nitro-network-info";
```

### `getNetworkStateAsync()`

```ts
const state = await getNetworkStateAsync();
// { type: 'WIFI', isConnected: true, isInternetReachable: true }
```

Returns a `NetworkState`:

- `type` — one of `NetworkStateType.NONE`, `UNKNOWN`, `CELLULAR`, `WIFI`,
  `BLUETOOTH`, `ETHERNET`, `WIMAX`, `VPN`, `OTHER`.
- `isConnected` — a usable network connection exists.
- `isInternetReachable` — the connection can reach the internet. On iOS and
  macOS this mirrors `isConnected` (matching expo-network, which does not
  probe a remote host); on Android it reports
  `NET_CAPABILITY_VALIDATED` / the captive-portal check.

### `getIpAddressAsync()`

```ts
const ip = await getIpAddressAsync(); // e.g. '192.168.1.42'
```

Returns the device's current IPv4 address, or `'0.0.0.0'` when none is
available.

### `isAirplaneModeEnabledAsync()` — Android only

```ts
const airplaneMode = await isAirplaneModeEnabledAsync();
```

Reads `Settings.Global.AIRPLANE_MODE_ON`. On iOS and macOS the promise rejects
with an `UnavailabilityError` (`error.code === 'ERR_UNAVAILABLE'`), matching
expo-network.

### `addNetworkStateListener(listener)`

```ts
const subscription = addNetworkStateListener((state) => {
  // state: NetworkState — fired on every connectivity change
});
subscription.remove(); // or: subscription()
```

The returned subscription is **both** a callable unsubscribe function and an
object with a `remove()` method, so it works wherever expo-network's
`EventSubscription` or NetInfo's unsubscribe function is expected. Removal is
idempotent.

The native monitor (`NWPathMonitor` on Apple platforms, a
`ConnectivityManager` default-network callback on Android) runs only while at
least one listener is registered — polling `getNetworkStateAsync()` does not
keep a monitor alive.

### `useNetworkState()`

React hook returning the current `NetworkState`, updated on every change:

```tsx
function Screen() {
  const state = useNetworkState();
  return <Text>{state.isConnected ? "online" : "offline"}</Text>;
}
```

## TanStack Query

Feed connectivity into `onlineManager` exactly like the NetInfo integration —
the subscription returned by `addNetworkStateListener` is already the
unsubscribe function `setEventListener` expects:

```ts
import { onlineManager } from "@tanstack/react-query";
import { addNetworkStateListener } from "nitro-network-info";

onlineManager.setEventListener((setOnline) =>
  addNetworkStateListener((state) => setOnline(state.isConnected === true)),
);
```

## Notes

- Import the package statically from your application entry; import-time
  initialization clears stale listeners on dev hot reloads.
- Android debounces rapid callback bursts (250 ms), and emits a `NONE` state
  immediately when the active network is lost — matching expo-network's fix
  for stale `isConnected` on Android 13+.
- Android reports `NONE`, `WIFI`, `CELLULAR`, `BLUETOOTH`, `ETHERNET`, `VPN`,
  or `UNKNOWN` from `NetworkCapabilities` transports; Apple platforms report
  `NONE`, `WIFI`, `CELLULAR` (e.g. iPhone tethering on macOS), `ETHERNET`, or
  `UNKNOWN` — VPN and other interfaces map to `UNKNOWN`, matching expo-network.
  `WIMAX` and `OTHER` stay in the enum for expo-network compatibility but are
  never emitted.
- The name is `nitro-network-info` (not `nitro-network`) because the bare
  `nitro-network` npm name is reserved as a placeholder by a third party.

## Porting baseline

- Upstream package: `expo-network@58.0.6`
- Includes the upstream `onLost` stale-state fix (expo/expo#37972)
- Target platforms: iOS 16+, macOS 13+, and Android API 26+

## Testing

Host unit tests run with:

```sh
bun test
```

End-to-end device tests live in `apps/example/__tests__/network-info.harness.ts`
and exercise the real native implementation — live `NWPathMonitor` /
`ConnectivityManager` state, listener delivery, and subscription teardown.
Run them with:

```sh
bun run test:ios
bun run test:android
```

macOS native builds are verified against SwiftPM (`swift build`); `apps/example`
does not include a macOS harness target.

## Attribution

Substantial portions are adapted from Expo's MIT-licensed `expo-network`
package. Copyright notices are retained in the repository license and adapted
source files.
