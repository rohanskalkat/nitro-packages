internal import Foundation
internal import NitroModules

final class HybridWebBrowser: HybridWebBrowserSpec {
  private static var appStateListeners: [Foundation.UUID: any Callback<(NativeAppStateStatus), Void>] = [:]
  private static var redirectListeners: [Foundation.UUID: any Callback<(NativeRedirectEvent), Void>] = [:]

  static func warmUpAsync(browserPackage: String?) throws -> any Promise<NativeServiceActionResult> {
    return .resolved(with: NativeServiceActionResult(servicePackage: nil))
  }

  static func coolDownAsync(browserPackage: String?) throws -> any Promise<NativeServiceActionResult> {
    return .resolved(with: NativeServiceActionResult(servicePackage: nil))
  }

  static func mayInitWithUrlAsync(url: String, browserPackage: String?) throws -> any Promise<NativeServiceActionResult> {
    return .resolved(with: NativeServiceActionResult(servicePackage: nil))
  }

  static func getCustomTabsSupportingBrowsersAsync() throws -> any Promise<NativeWebBrowserCustomTabsResults> {
    return .resolved(with: NativeWebBrowserCustomTabsResults(
      defaultBrowserPackage: nil,
      preferredBrowserPackage: nil,
      browserPackages: [],
      servicePackages: []
    ))
  }

  static func openBrowserAsync(url: String, options: NativeWebBrowserOpenOptions?) throws -> any Promise<NativeWebBrowserResult> {
    return .rejected(with: RuntimeError("The iOS browser implementation has not been installed yet."))
  }

  static func dismissBrowser() throws -> any Promise<NativeWebBrowserResult> {
    return .rejected(with: RuntimeError("No browser is open."))
  }

  static func openAuthSessionAsync(authUrl: String, redirectUrl: String?, options: NativeWebBrowserOpenOptions?) throws -> any Promise<NativeWebBrowserAuthSessionResult> {
    return .rejected(with: RuntimeError("The iOS auth session implementation has not been installed yet."))
  }

  static func dismissAuthSession() throws {}

  static func cancelPendingBrowserOpen() throws -> any Promise<Void> {
    return .resolved()
  }

  static func getCurrentAppState() throws -> NativeAppStateStatus? {
    return nil
  }

  static func addOnAppStateChangedListener(listener: any Callback<(NativeAppStateStatus), Void>) throws -> ListenerSubscription {
    let id = Foundation.UUID()
    appStateListeners[id] = listener
    return ListenerSubscription(remove: .native {
      appStateListeners.removeValue(forKey: id)
    })
  }

  static func addOnRedirectUrlListener(listener: any Callback<(NativeRedirectEvent), Void>) throws -> ListenerSubscription {
    let id = Foundation.UUID()
    redirectListeners[id] = listener
    return ListenerSubscription(remove: .native {
      redirectListeners.removeValue(forKey: id)
    })
  }
}
