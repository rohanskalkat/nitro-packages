internal import Darwin
internal import Dispatch
internal import Foundation
internal import Network
internal import NitroModules

/// Network connectivity state for iOS and macOS, ported from expo-network.
/// `NWPathMonitor` is identical on both platforms; `getifaddrs` resolves the
/// primary `en*` IPv4 interface on iPhones and Macs alike.
final class HybridNetworkInfo: HybridNetworkInfoSpec {
  private struct ListenerEntry {
    let id: Foundation.UUID
    let callback: any Callback<(NativeNetworkState), Void>
  }

  private static let stateLock = NSRecursiveLock()
  private static var listeners: [ListenerEntry] = []
  private static var monitor: NWPathMonitor?
  private static var latestPath: NWPath?
  private static let monitorQueue = DispatchQueue(
    label: "com.margelo.nitro.networkinfo.monitor", qos: .default)
  private static let probeQueue = DispatchQueue(
    label: "com.margelo.nitro.networkinfo.probe", qos: .default)

  // NWInterface.InterfaceType is not CaseIterable; expo-network declares the
  // same fixed order for its "first matching interface wins" lookup.
  private static let appleInterfaceCases: [NWInterface.InterfaceType] = [
    .other, .wifi, .cellular, .loopback, .wiredEthernet,
  ]

  // MARK: - Lifecycle & Runtime Reset

  static func initialize() throws {
    stateLock.lock()
    listeners.removeAll()
    stopMonitoringLocked()
    stateLock.unlock()
  }

  // MARK: - Network state

  static func getNetworkState() throws -> any Promise<NativeNetworkState> {
    stateLock.lock()
    if let latestPath {
      let state = networkState(for: latestPath)
      stateLock.unlock()
      return .resolved(with: state)
    }
    stateLock.unlock()

    // No listener monitor has delivered a path yet. Mirror expo-network: spin
    // up a temporary monitor for its first path update. The probe and its
    // timeout both run on the serial probeQueue, so no thread blocks waiting.
    let promise: any Promise<NativeNetworkState> = .pending()
    probeQueue.async {
      let tempMonitor = NWPathMonitor()
      var settled = false
      let finish = { (path: NWPath?) in
        guard !settled else { return }
        settled = true
        tempMonitor.pathUpdateHandler = nil
        tempMonitor.cancel()
        let state =
          path.map { networkState(for: $0) }
          ?? NativeNetworkState(type: .none, isConnected: false, isInternetReachable: false)
        promise.resolve(result: state)
      }
      let timeout = DispatchWorkItem {
        finish(nil)
      }
      tempMonitor.pathUpdateHandler = { path in
        timeout.cancel()
        finish(path)
      }
      probeQueue.asyncAfter(deadline: .now() + 5, execute: timeout)
      tempMonitor.start(queue: probeQueue)
    }
    return promise
  }

  static func getIpAddress() throws -> any Promise<String> {
    var ifaddr: UnsafeMutablePointer<ifaddrs>?

    // Matching expo-network: a getifaddrs failure rejects the promise rather
    // than silently reporting 0.0.0.0.
    guard getifaddrs(&ifaddr) == 0 else {
      return .rejected(
        with: RuntimeError(
          "Could not get IP address: getifaddrs failed with errno \(errno)"))
    }
    guard let firstAddr = ifaddr else {
      return .resolved(with: "0.0.0.0")
    }
    defer { freeifaddrs(ifaddr) }

    // ifa_addr and ifa_name are nil for interfaces without an address (utun*,
    // awdl*, down interfaces), so guard both before dereferencing — and
    // getnameinfo can fail. Prefer the first non-link-local IPv4 address on an
    // en* interface that is up; fall back to link-local, then "0.0.0.0".
    var linkLocalAddress: String?
    var address = "0.0.0.0"
    for ifptr in sequence(first: firstAddr, next: { $0.pointee.ifa_next }) {
      let interface = ifptr.pointee
      guard let ifaAddr = interface.ifa_addr,
        let ifaName = interface.ifa_name,
        (interface.ifa_flags & UInt32(IFF_UP)) != 0,
        ifaAddr.pointee.sa_family == UInt8(AF_INET),
        String(cString: ifaName).hasPrefix("en")
      else {
        continue
      }
      var hostname = [CChar](repeating: 0, count: Int(NI_MAXHOST))
      guard
        getnameinfo(
          ifaAddr,
          socklen_t(ifaAddr.pointee.sa_len),
          &hostname,
          socklen_t(hostname.count),
          nil,
          0,
          NI_NUMERICHOST
        ) == 0
      else {
        continue
      }
      let candidate = String(cString: hostname)
      if !candidate.hasPrefix("169.254.") {
        address = candidate
        break
      }
      linkLocalAddress = linkLocalAddress ?? candidate
    }
    if address == "0.0.0.0" {
      address = linkLocalAddress ?? address
    }
    return .resolved(with: address)
  }

  static func isAirplaneModeEnabled() throws -> any Promise<Bool> {
    // The facade rejects on non-Android platforms before calling into native
    // code; airplane mode has no API on iOS or macOS.
    return .rejected(
      with: RuntimeError(
        "isAirplaneModeEnabledAsync is only available on Android."))
  }

  static func addOnNetworkStateChangedListener(
    listener: any Callback<(NativeNetworkState), Void>
  ) throws -> ListenerSubscription {
    let id = Foundation.UUID()
    stateLock.lock()
    listeners.append(ListenerEntry(id: id, callback: listener))
    startMonitoringLocked()
    stateLock.unlock()
    return ListenerSubscription(
      remove: .native {
        stateLock.lock()
        listeners.removeAll { $0.id == id }
        if listeners.isEmpty {
          stopMonitoringLocked()
        }
        stateLock.unlock()
      })
  }

  // MARK: - NWPathMonitor lifecycle (lazy: runs only while listeners exist)

  // Callers must hold stateLock: the monitor start/stop decision is made
  // atomically with the listener mutation that triggered it.
  private static func startMonitoringLocked() {
    guard monitor == nil else { return }
    let pathMonitor = NWPathMonitor()
    // A queued pathUpdateHandler can outlive cancel(), so verify this monitor
    // is still the active one under stateLock before touching shared state.
    pathMonitor.pathUpdateHandler = { [weak pathMonitor] path in
      stateLock.lock()
      guard let pathMonitor, monitor === pathMonitor else {
        stateLock.unlock()
        return
      }
      latestPath = path
      let entries = listeners
      stateLock.unlock()
      let state = networkState(for: path)
      for entry in entries {
        entry.callback.callAndForget(state)
      }
    }
    pathMonitor.start(queue: monitorQueue)
    monitor = pathMonitor
  }

  private static func stopMonitoringLocked() {
    monitor?.pathUpdateHandler = nil
    monitor?.cancel()
    monitor = nil
    latestPath = nil
  }

  private static func networkState(for path: NWPath) -> NativeNetworkState {
    let isConnected = path.status == .satisfied
    guard isConnected else {
      return NativeNetworkState(
        type: .none, isConnected: false, isInternetReachable: false)
    }

    // Matching expo-network: resolve the first interface type in allCases
    // order (other, wifi, cellular, loopback, wiredEthernet) — e.g. a VPN
    // tunnel on top of Wi-Fi reports UNKNOWN because .other wins.
    let connectionType = appleInterfaceCases.first { path.usesInterfaceType($0) }
    let type: NativeNetworkStateType =
      switch connectionType {
      case .wifi: .wifi
      case .cellular: .cellular
      case .wiredEthernet: .ethernet
      default: .unknown
      }

    // Matching expo-network on iOS: isInternetReachable always equals isConnected.
    return NativeNetworkState(
      type: type, isConnected: true, isInternetReachable: true)
  }
}
