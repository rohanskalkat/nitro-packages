internal import Foundation
internal import NitroModules

#if os(iOS)
  internal import ObjectiveC
  internal import UIKit

  /// Installs URL capture on the runtime scene delegate class using the
  /// Objective-C runtime, so consuming apps need no delegate boilerplate:
  /// `scene(_:openURLContexts:)` is added for warm links, and
  /// `scene(_:willConnectTo:options:)` is exchanged to capture cold-start
  /// links from the connection options before forwarding to the original.
  private enum SceneLinkingInjection {
    private(set) static var installed = false

    static func install() {
      precondition(Thread.isMainThread)
      guard !installed else { return }
      installed = true
      guard let sceneDelegateClass = NSClassFromString("NitroUIRuntime.NitroUISceneDelegate")
      else {
        print(
          "[nitro-compat] NitroUISceneDelegate not found; incoming links are unavailable.")
        return
      }
      addOpenURLContextsMethod(to: sceneDelegateClass)
      exchangeWillConnectMethod(on: sceneDelegateClass)
    }

    private static func addOpenURLContextsMethod(to sceneDelegateClass: AnyClass) {
      let selector = NSSelectorFromString("scene:openURLContexts:")
      guard !class_respondsToSelector(sceneDelegateClass, selector) else { return }
      guard
        let sceneDelegateProtocol = NSProtocolFromString("UIWindowSceneDelegate"),
        let types = protocol_getMethodDescription(
          sceneDelegateProtocol, selector, false, true
        ).types
      else { return }
      let block: @convention(block) (AnyObject, UIScene, Set<UIOpenURLContext>) -> Void = {
        _, _, contexts in
        for context in contexts {
          HybridCompat.handleIncomingUrl(context.url, coldStart: false)
        }
      }
      let implementation = imp_implementationWithBlock(block)
      if !class_addMethod(sceneDelegateClass, selector, implementation, types) {
        imp_removeBlock(implementation)
        print("[nitro-compat] Could not add openURLContexts; warm links are unavailable.")
      }
    }

    private typealias WillConnectImplementation =
      @convention(c) (
        AnyObject, Selector, UIScene, UISceneSession, UIScene.ConnectionOptions
      ) -> Void

    private static func exchangeWillConnectMethod(on sceneDelegateClass: AnyClass) {
      let selector = NSSelectorFromString("scene:willConnectToSession:options:")
      guard let method = class_getInstanceMethod(sceneDelegateClass, selector) else { return }
      let originalImplementation = method_getImplementation(method)
      let block:
        @convention(block) (
          AnyObject, UIScene, UISceneSession, UIScene.ConnectionOptions
        ) -> Void = { object, scene, session, options in
          for context in options.urlContexts {
            HybridCompat.handleIncomingUrl(context.url, coldStart: true)
          }
          let original = unsafeBitCast(
            originalImplementation, to: WillConnectImplementation.self)
          original(object, selector, scene, session, options)
        }
      method_setImplementation(method, imp_implementationWithBlock(block))
    }
  }
#endif

final class HybridCompat: HybridCompatSpec {
  private static var appStateListeners:
    [Foundation.UUID: any Callback<(NativeAppStateStatus), Void>] = [:]
  private static var urlListeners: [Foundation.UUID: any Callback<(NativeUrlEvent), Void>] = [:]

  #if os(iOS)
    private static var currentAppState: NativeAppStateStatus?
    private static var initialUrl: String?
    private static var initialUrlCaptured = false
    private static var lifecycleObservers: [NSObjectProtocol] = []
  #endif

  // MARK: - AppState

  static func getCurrentAppState() throws -> NativeAppStateStatus? {
    installPlatformHooks()
    #if os(iOS)
      return currentAppState
    #else
      return nil
    #endif
  }

  static func addOnAppStateChangedListener(
    listener: any Callback<(NativeAppStateStatus), Void>
  ) throws -> ListenerSubscription {
    installPlatformHooks()
    let id = Foundation.UUID()
    appStateListeners[id] = listener
    return ListenerSubscription(
      remove: .native {
        appStateListeners.removeValue(forKey: id)
      })
  }

  // MARK: - Linking

  static func getInitialURL() throws -> any Promise<String?> {
    installPlatformHooks()
    #if os(iOS)
      return .resolved(with: initialUrl)
    #else
      return .resolved(with: nil)
    #endif
  }

  static func addOnUrlListener(listener: any Callback<(NativeUrlEvent), Void>) throws
    -> ListenerSubscription
  {
    installPlatformHooks()
    let id = Foundation.UUID()
    urlListeners[id] = listener
    return ListenerSubscription(
      remove: .native {
        urlListeners.removeValue(forKey: id)
      })
  }

  static func openURL(url: String) throws -> any Promise<Void> {
    #if os(iOS)
      guard let target = URL(string: url) else {
        return .rejected(with: RuntimeError("The provided URL is not valid."))
      }
      let promise: any Promise<Void> = .pending()
      DispatchQueue.main.async {
        UIApplication.shared.open(target, options: [:]) { success in
          if success {
            promise.resolve(result: ())
          } else {
            promise.reject(error: RuntimeError("The URL could not be opened: \(url)"))
          }
        }
      }
      return promise
    #else
      return .rejected(with: RuntimeError("Linking is supported only on iOS and Android."))
    #endif
  }

  static func canOpenURL(url: String) throws -> any Promise<Bool> {
    #if os(iOS)
      guard let target = URL(string: url) else {
        return .resolved(with: false)
      }
      let promise: any Promise<Bool> = .pending()
      DispatchQueue.main.async {
        promise.resolve(result: UIApplication.shared.canOpenURL(target))
      }
      return promise
    #else
      return .resolved(with: false)
    #endif
  }

  // MARK: - Event plumbing

  #if os(iOS)
    static func handleIncomingUrl(_ url: URL, coldStart: Bool) {
      if coldStart && !initialUrlCaptured {
        initialUrlCaptured = true
        initialUrl = url.absoluteString
      }
      // Matching React Native, cold-start links do not emit a url event; they are
      // consumed through getInitialURL. Warm links always emit.
      if !coldStart {
        emitUrl(url.absoluteString)
      }
    }

    private static func emitUrl(_ url: String) {
      for listener in urlListeners.values {
        listener.callAndForget(NativeUrlEvent(url: url))
      }
    }

    private static func emitAppState(_ state: NativeAppStateStatus) {
      guard currentAppState != state else { return }
      currentAppState = state
      for listener in appStateListeners.values {
        listener.callAndForget(state)
      }
    }
  #endif

  /// Installs lifecycle observation and scene-delegate URL capture exactly once.
  /// Runs synchronously when the JavaScript module first touches the bridge,
  /// which happens during app launch evaluation, before any scene connects.
  private static func installPlatformHooks() {
    #if os(iOS)
      let install = {
        guard lifecycleObservers.isEmpty else { return }
        currentAppState = appState(for: UIApplication.shared.applicationState)
        let center = NotificationCenter.default
        lifecycleObservers = [
          center.addObserver(
            forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil
          ) { _ in emitAppState(.active) },
          center.addObserver(
            forName: UIApplication.willResignActiveNotification, object: nil, queue: nil
          ) { _ in emitAppState(.inactive) },
          center.addObserver(
            forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: nil
          ) { _ in emitAppState(.background) },
          center.addObserver(
            forName: UIApplication.willEnterForegroundNotification, object: nil, queue: nil
          ) { _ in emitAppState(.inactive) },
        ]
        SceneLinkingInjection.install()
      }
      if Thread.isMainThread {
        install()
      } else {
        DispatchQueue.main.async(execute: install)
      }
    #endif
  }

  #if os(iOS)
    private static func appState(for state: UIApplication.State) -> NativeAppStateStatus {
      switch state {
      case .active: return .active
      case .inactive: return .inactive
      case .background: return .background
      @unknown default: return .unknown
      }
    }
  #endif
}
