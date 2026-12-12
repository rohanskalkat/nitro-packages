internal import Dispatch
internal import Foundation
internal import NitroModules

#if os(macOS)
  internal import AppKit
#endif

final class HybridWebBrowser: HybridWebBrowserSpec {
  private static var appStateListeners:
    [Foundation.UUID: any Callback<(NativeAppStateStatus), Void>] = [:]
  private static var redirectListeners:
    [Foundation.UUID: any Callback<(NativeRedirectEvent), Void>] = [:]

  #if os(iOS)
    private static var currentWebBrowserSession: WebBrowserSession?
    private static var vcDidPresent = false
  #endif

  #if os(iOS) || os(macOS)
    private static var currentAuthSession: WebAuthSession?
  #endif

  static func warmUpAsync(browserPackage: String?) throws -> any Promise<NativeServiceActionResult>
  {
    return .resolved(with: NativeServiceActionResult(servicePackage: nil))
  }

  static func coolDownAsync(browserPackage: String?) throws -> any Promise<
    NativeServiceActionResult
  > {
    return .resolved(with: NativeServiceActionResult(servicePackage: nil))
  }

  static func mayInitWithUrlAsync(url: String, browserPackage: String?) throws -> any Promise<
    NativeServiceActionResult
  > {
    return .resolved(with: NativeServiceActionResult(servicePackage: nil))
  }

  static func getCustomTabsSupportingBrowsersAsync() throws -> any Promise<
    NativeWebBrowserCustomTabsResults
  > {
    return .resolved(
      with: NativeWebBrowserCustomTabsResults(
        defaultBrowserPackage: nil,
        preferredBrowserPackage: nil,
        browserPackages: [],
        servicePackages: []
      ))
  }

  static func openBrowserAsync(url: String, options: NativeWebBrowserOpenOptions?) throws
    -> any Promise<NativeWebBrowserResult>
  {
    #if os(iOS)
      let promise: any Promise<NativeWebBrowserResult> = .pending()
      DispatchQueue.main.async {
        openBrowserOnMain(url: url, options: options, promise: promise)
      }
      return promise
    #elseif os(macOS)
      let promise: any Promise<NativeWebBrowserResult> = .pending()
      DispatchQueue.main.async {
        openBrowserOnMain(url: url, promise: promise)
      }
      return promise
    #else
      return .rejected(
        with: RuntimeError("Browser sessions are supported only on iOS, macOS, and Android."))
    #endif
  }

  static func dismissBrowser() throws -> any Promise<NativeWebBrowserResult> {
    #if os(iOS)
      let promise: any Promise<NativeWebBrowserResult> = .pending()
      DispatchQueue.main.async {
        guard let session = currentWebBrowserSession else {
          promise.reject(error: RuntimeError("There is no web browser to dismiss"))
          return
        }
        session.dismiss { type in
          currentWebBrowserSession = nil
          promise.resolve(result: NativeWebBrowserResult(type: type))
        }
      }
      return promise
    #elseif os(macOS)
      return .rejected(
        with: RuntimeError(
          "Browser sessions on macOS open in the default browser and cannot be dismissed programmatically."
        ))
    #else
      return .rejected(with: RuntimeError("There is no web browser to dismiss"))
    #endif
  }

  static func openAuthSessionAsync(
    authUrl: String, redirectUrl: String?, options: NativeWebBrowserOpenOptions?
  ) throws -> any Promise<NativeWebBrowserAuthSessionResult> {
    #if os(iOS) || os(macOS)
      let promise: any Promise<NativeWebBrowserAuthSessionResult> = .pending()
      DispatchQueue.main.async {
        openAuthSessionOnMain(
          authUrl: authUrl, redirectUrl: redirectUrl, options: options, promise: promise)
      }
      return promise
    #else
      return .rejected(
        with: RuntimeError(
          "Authentication sessions are supported only on iOS, macOS, and Android."))
    #endif
  }

  static func dismissAuthSession() throws {
    #if os(iOS) || os(macOS)
      DispatchQueue.main.async {
        let session = currentAuthSession
        currentAuthSession = nil
        session?.dismiss()
      }
    #endif
  }

  static func cancelPendingBrowserOpen() throws -> any Promise<Void> {
    return .resolved()
  }

  static func getCurrentAppState() throws -> NativeAppStateStatus? {
    return nil
  }

  static func addOnAppStateChangedListener(listener: any Callback<(NativeAppStateStatus), Void>)
    throws -> ListenerSubscription
  {
    let id = Foundation.UUID()
    appStateListeners[id] = listener
    return ListenerSubscription(
      remove: .native {
        appStateListeners.removeValue(forKey: id)
      })
  }

  static func isRedirectUrlRegistered(url: String) throws -> Bool {
    return true
  }

  static func addOnRedirectUrlListener(listener: any Callback<(NativeRedirectEvent), Void>) throws
    -> ListenerSubscription
  {
    let id = Foundation.UUID()
    redirectListeners[id] = listener
    return ListenerSubscription(
      remove: .native {
        redirectListeners.removeValue(forKey: id)
      })
  }

  #if os(iOS)
    private static func openBrowserOnMain(
      url: String,
      options: NativeWebBrowserOpenOptions?,
      promise: any Promise<NativeWebBrowserResult>
    ) {
      if vcDidPresent && currentWebBrowserSession == nil {
        vcDidPresent = false
      } else if let session = currentWebBrowserSession, !session.isPresented {
        session.finishDroppedPresentation()
      }

      guard currentWebBrowserSession == nil else {
        promise.resolve(result: NativeWebBrowserResult(type: .locked))
        return
      }

      guard let target = validWebURL(url) else {
        promise.reject(error: RuntimeError("The provided URL is not valid."))
        return
      }

      var didSettle = false
      let session = WebBrowserSession(
        url: target,
        options: options,
        onDismiss: { type in
          guard !didSettle else {
            return
          }
          didSettle = true
          promise.resolve(result: NativeWebBrowserResult(type: type))
          currentWebBrowserSession = nil
        },
        didPresent: {
          vcDidPresent = true
        }
      )
      currentWebBrowserSession = session
      session.open()
    }
  #elseif os(macOS)
    private static func openBrowserOnMain(
      url: String,
      promise: any Promise<NativeWebBrowserResult>
    ) {
      guard let target = validWebURL(url) else {
        promise.reject(error: RuntimeError("The provided URL is not valid."))
        return
      }

      guard NSWorkspace.shared.urlForApplication(toOpen: target) != nil else {
        promise.reject(
          error: RuntimeError(
            "The browser could not be opened: No application was found to open the URL."))
        return
      }

      NSWorkspace.shared.open(target, configuration: NSWorkspace.OpenConfiguration()) { _, error in
        DispatchQueue.main.async {
          if let error {
            promise.reject(
              error: RuntimeError(
                "The browser could not be opened: \(error.localizedDescription)"))
          } else {
            promise.resolve(result: NativeWebBrowserResult(type: .opened))
          }
        }
      }
    }
  #endif

  #if os(iOS) || os(macOS)
    private static func validWebURL(_ raw: String) -> URL? {
      guard let url = URL(string: raw),
        let scheme = url.scheme?.lowercased(),
        scheme == "http" || scheme == "https",
        let host = url.host(percentEncoded: false),
        !host.isEmpty
      else {
        return nil
      }
      return url
    }

    private static func openAuthSessionOnMain(
      authUrl: String,
      redirectUrl: String?,
      options: NativeWebBrowserOpenOptions?,
      promise: any Promise<NativeWebBrowserAuthSessionResult>
    ) {
      guard currentAuthSession?.isOpen != true else {
        promise.reject(error: RuntimeError("Another web browser is already open"))
        return
      }
      guard let authTarget = validWebURL(authUrl) else {
        promise.reject(error: RuntimeError("The provided URL is not valid."))
        return
      }
      var redirectTarget: URL?
      if let redirectUrl {
        guard let parsed = URL(string: redirectUrl),
          let scheme = parsed.scheme,
          !scheme.isEmpty
        else {
          promise.reject(error: RuntimeError("The provided URL is not valid."))
          return
        }
        redirectTarget = parsed
      }

      weak var createdSession: WebAuthSession?
      do {
        let session = try WebAuthSession(
          authUrl: authTarget,
          redirectUrl: redirectTarget,
          options: options,
          onFinish: { outcome in
            if let createdSession, currentAuthSession === createdSession {
              currentAuthSession = nil
            }
            switch outcome {
            case .success(let result):
              promise.resolve(result: result)
            case .failure(let error):
              promise.reject(error: error)
            }
          }
        )
        createdSession = session
        guard session.open() else {
          promise.reject(error: RuntimeError("The authentication session could not be started."))
          return
        }
        currentAuthSession = session
      } catch {
        promise.reject(error: error)
      }
    }
  #endif
}
