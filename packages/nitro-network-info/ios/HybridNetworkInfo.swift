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
    monitor?.cancel()
    monitor = nil
    latestPath = nil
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

    // No listener monitor has delivered a path yet. Mirror expo-network:
    // spin up a temporary monitor and wait for its first path update. The
    // temp monitor dispatches on probeQueue while a concurrent global-queue
    // thread blocks on the semaphore — waiting on monitorQueue would
    // deadlock because the handler is serialized behind the wait.
    let promise: any Promise<NativeNetworkState> = .pending()
    DispatchQueue.global().async {
      let tempMonitor = NWPathMonitor()
      var tempPath: NWPath?
      let semaphore = DispatchSemaphore(value: 0)
      tempMonitor.pathUpdateHandler = { path in
        tempPath = path
        semaphore.signal()
      }
      tempMonitor.start(queue: probeQueue)
      _ = semaphore.wait(timeout: .now() + 5)
      tempMonitor.cancel()

      if let tempPath {
        promise.resolve(result: networkState(for: tempPath))
      } else {
        promise.resolve(
          result: NativeNetworkState(
            type: .unknown, isConnected: false, isInternetReachable: false))
      }
    }
    return promise
  }

  static func getIpAddress() throws -> any Promise<String> {
    var address = "0.0.0.0"
    var ifaddr: UnsafeMutablePointer<ifaddrs>?

    // Matching expo-network: a getifaddrs failure rejects the promise rather
    // than silently reporting 0.0.0.0.
    let error = getifaddrs(&ifaddr)
    guard error == 0 else {
      return .rejected(with: RuntimeError("Could not get IP address: getifaddrs failed with code \(error)"))
    }
    guard let firstAddr = ifaddr else {
      return .resolved(with: address)
    }
    defer { freeifaddrs(ifaddr) }

    for ifptr in sequence(first: firstAddr, next: { $0.pointee.ifa_next }) {
      let interface = ifptr.pointee
      guard interface.ifa_addr.pointee.sa_family == UInt8(AF_INET),
        String(cString: interface.ifa_name).hasPrefix("en")
      else {
        continue
      }
      var hostname = [CChar](repeating: 0, count: Int(NI_MAXHOST))
      getnameinfo(
        interface.ifa_addr,
        socklen_t(interface.ifa_addr.pointee.sa_len),
        &hostname,
        socklen_t(hostname.count),
        nil,
        0,
        NI_NUMERICHOST
      )
      address = String(cString: hostname)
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
    stateLock.unlock()
    startMonitoring()
    return ListenerSubscription(
      remove: .native {
        stateLock.lock()
        listeners.removeAll { $0.id == id }
        let empty = listeners.isEmpty
        stateLock.unlock()
        if empty {
          stopMonitoring()
        }
      })
  }

  // MARK: - NWPathMonitor lifecycle (lazy: runs only while listeners exist)

  private static func startMonitoring() {
    stateLock.lock()
    defer { stateLock.unlock() }
    guard monitor == nil else { return }
    let pathMonitor = NWPathMonitor()
    pathMonitor.pathUpdateHandler = { path in
      stateLock.lock()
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

  private static func stopMonitoring() {
    stateLock.lock()
    monitor?.cancel()
    monitor = nil
    latestPath = nil
    stateLock.unlock()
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
    let type: NativeNetworkStateType = switch connectionType {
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
