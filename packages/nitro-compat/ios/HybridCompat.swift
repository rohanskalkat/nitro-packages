internal import Foundation
internal import NitroCompatBootstrap
internal import NitroModules

#if os(iOS)
  internal import ObjectiveC
  internal import UIKit
#elseif os(macOS)
  internal import AppKit
  internal import ApplicationServices
  internal import CoreServices
  internal import ObjectiveC
#endif

/// Objective-C entry point invoked early during launch by `CompatBootstrap.m`.
@objc(NitroCompatBootstrap)
final class CompatBootstrap: NSObject {
  @objc static func install() {
    HybridCompat.installPlatformHooks()
  }

  #if os(macOS)
    @objc static func handleDidFinishLaunching(_ notification: Notification) {
      HybridCompat.handleMacDidFinishLaunching(notification)
    }
  #endif
}

#if os(iOS)
  /// Installs URL capture on the host app's `UIWindowSceneDelegate` classes using
  /// the Objective-C runtime so consuming apps need no delegate boilerplate.
  private enum SceneLinkingInjection {
    private(set) static var installed = false
    private static var firstSceneConnected = false
    private static var swizzledMethods: Set<Method> = []
    // When the manifest lists both a base delegate class and a subclass that
    // overrides the method and calls super, both classes get wrapped and the
    // invocation re-enters a second wrapper. These flags forward the URL only
    // in the outermost wrapper so links are emitted exactly once.
    private static var isHandlingOpenURLContexts = false
    private static var isHandlingContinueUserActivity = false
    private static var isHandlingWillConnect = false

    static func install() {
      precondition(Thread.isMainThread)
      guard !installed else { return }
      installed = true

      let targetClasses = resolveSceneDelegateClasses()
      guard !targetClasses.isEmpty else {
        print(
          "[nitro-compat] No UIWindowSceneDelegate class found; incoming links are unavailable.")
        return
      }

      for sceneDelegateClass in targetClasses {
        installOpenURLContexts(on: sceneDelegateClass)
        installContinueUserActivity(on: sceneDelegateClass)
        installWillConnect(on: sceneDelegateClass)
      }
    }

    private static func resolveSceneDelegateClasses() -> [AnyClass] {
      var classes: [AnyClass] = []
      var seenIds: Set<ObjectIdentifier> = []

      if let manifest = Bundle.main.infoDictionary?["UIApplicationSceneManifest"] as? [String: Any],
        let configurations = manifest["UISceneConfigurations"] as? [String: Any]
      {
        for roleValue in configurations.values {
          guard let configs = roleValue as? [[String: Any]] else { continue }
          for config in configs {
            guard let rawName = config["UISceneDelegateClassName"] as? String else { continue }
            let resolvedClass: AnyClass? = resolveClass(named: rawName)
            if let resolvedClass, seenIds.insert(ObjectIdentifier(resolvedClass)).inserted {
              classes.append(resolvedClass)
            }
          }
        }
      }

      if classes.isEmpty,
        let fallbackClass = NSClassFromString("NitroUIRuntime.NitroUISceneDelegate")
      {
        classes.append(fallbackClass)
      }
      // installMethod skips inherited methods already wrapped on an ancestor, so
      // ancestors must be swizzled before their manifest-listed subclasses.
      return classes.sorted { classDepth(of: $0) < classDepth(of: $1) }
    }

    private static func classDepth(of targetClass: AnyClass) -> Int {
      var depth = 0
      var current: AnyClass? = class_getSuperclass(targetClass)
      while let superclass = current {
        depth += 1
        current = class_getSuperclass(superclass)
      }
      return depth
    }

    private static func resolveClass(named name: String) -> AnyClass? {
      if let direct = NSClassFromString(name) {
        return direct
      }
      if name.contains("$(PRODUCT_MODULE_NAME)"),
        let moduleName = Bundle.main.infoDictionary?["CFBundleExecutable"] as? String
      {
        // Xcode's PRODUCT_MODULE_NAME replaces non-alphanumeric C99 characters with underscores.
        let sanitizedScalars = moduleName.unicodeScalars.map { scalar -> Character in
          CharacterSet.alphanumerics.contains(scalar) ? Character(scalar) : "_"
        }
        let expanded = name.replacingOccurrences(
          of: "$(PRODUCT_MODULE_NAME)", with: String(sanitizedScalars))
        return NSClassFromString(expanded)
      }
      return nil
    }

    private typealias OpenURLContextsImplementation =
      @convention(c) (AnyObject, Selector, UIScene, NSSet) -> Void

    private static func installOpenURLContexts(on sceneDelegateClass: AnyClass) {
      let selector = NSSelectorFromString("scene:openURLContexts:")
      installMethod(
        on: sceneDelegateClass,
        selector: selector,
        protocolName: "UIWindowSceneDelegate",
        fallbackEncoding: "v@:@@",
        trackedMethods: &swizzledMethods,
        wrap: { originalImplementation in
          let original = unsafeBitCast(
            originalImplementation, to: OpenURLContextsImplementation.self)
          let block: @convention(block) (AnyObject, UIScene, NSSet) -> Void = {
            object, scene, contexts in
            if isHandlingOpenURLContexts {
              original(object, selector, scene, contexts)
              return
            }
            isHandlingOpenURLContexts = true
            defer { isHandlingOpenURLContexts = false }
            forwardURLContexts(contexts, coldStart: false)
            original(object, selector, scene, contexts)
          }
          return imp_implementationWithBlock(block)
        },
        create: {
          let block: @convention(block) (AnyObject, UIScene, NSSet) -> Void = { _, _, contexts in
            guard !isHandlingOpenURLContexts else { return }
            isHandlingOpenURLContexts = true
            defer { isHandlingOpenURLContexts = false }
            forwardURLContexts(contexts, coldStart: false)
          }
          return imp_implementationWithBlock(block)
        },
        failureMessage:
          "[nitro-compat] Could not add scene:openURLContexts:; warm links are unavailable."
      )
    }

    private typealias ContinueUserActivityImplementation =
      @convention(c) (AnyObject, Selector, UIScene, NSUserActivity) -> Void

    private static func installContinueUserActivity(on sceneDelegateClass: AnyClass) {
      let selector = NSSelectorFromString("scene:continueUserActivity:")
      installMethod(
        on: sceneDelegateClass,
        selector: selector,
        protocolName: "UISceneDelegate",
        fallbackEncoding: "v@:@@",
        trackedMethods: &swizzledMethods,
        wrap: { originalImplementation in
          let original = unsafeBitCast(
            originalImplementation, to: ContinueUserActivityImplementation.self)
          let block: @convention(block) (AnyObject, UIScene, NSUserActivity) -> Void = {
            object, scene, userActivity in
            if isHandlingContinueUserActivity {
              original(object, selector, scene, userActivity)
              return
            }
            isHandlingContinueUserActivity = true
            defer { isHandlingContinueUserActivity = false }
            forwardUserActivity(userActivity, coldStart: false)
            original(object, selector, scene, userActivity)
          }
          return imp_implementationWithBlock(block)
        },
        create: {
          let block: @convention(block) (AnyObject, UIScene, NSUserActivity) -> Void = {
            _, _, userActivity in
            guard !isHandlingContinueUserActivity else { return }
            isHandlingContinueUserActivity = true
            defer { isHandlingContinueUserActivity = false }
            forwardUserActivity(userActivity, coldStart: false)
          }
          return imp_implementationWithBlock(block)
        },
        failureMessage:
          "[nitro-compat] Could not add scene:continueUserActivity:; warm Universal Links are unavailable."
      )
    }

    private typealias WillConnectImplementation =
      @convention(c) (
        AnyObject, Selector, UIScene, UISceneSession, UIScene.ConnectionOptions
      ) -> Void

    private static func installWillConnect(on sceneDelegateClass: AnyClass) {
      let selector = NSSelectorFromString("scene:willConnectToSession:options:")
      let handleOptions: (UIScene.ConnectionOptions) -> Void = { options in
        let coldStart = !firstSceneConnected
        firstSceneConnected = true
        handleConnectionURLContexts(options.urlContexts, coldStart: coldStart)
        handleConnectionUserActivities(options.userActivities, coldStart: coldStart)
        if coldStart {
          HybridCompat.markInitialUrlCaptureSettled()
        }
      }
      installMethod(
        on: sceneDelegateClass,
        selector: selector,
        protocolName: "UISceneDelegate",
        fallbackEncoding: "v@:@@@",
        trackedMethods: &swizzledMethods,
        wrap: { originalImplementation in
          let original = unsafeBitCast(
            originalImplementation, to: WillConnectImplementation.self)
          let block:
            @convention(block) (
              AnyObject, UIScene, UISceneSession, UIScene.ConnectionOptions
            ) -> Void = { object, scene, session, options in
              if isHandlingWillConnect {
                original(object, selector, scene, session, options)
                return
              }
              isHandlingWillConnect = true
              defer { isHandlingWillConnect = false }
              handleOptions(options)
              original(object, selector, scene, session, options)
            }
          return imp_implementationWithBlock(block)
        },
        create: {
          let block:
            @convention(block) (
              AnyObject, UIScene, UISceneSession, UIScene.ConnectionOptions
            ) -> Void = { _, _, _, options in
              guard !isHandlingWillConnect else { return }
              isHandlingWillConnect = true
              defer { isHandlingWillConnect = false }
              handleOptions(options)
            }
          return imp_implementationWithBlock(block)
        },
        failureMessage:
          "[nitro-compat] Could not add scene:willConnectToSession:options:; cold-start links are unavailable."
      )
    }

    private static func forwardURLContexts(_ contexts: NSSet, coldStart: Bool) {
      for element in contexts {
        guard let context = element as? UIOpenURLContext else { continue }
        HybridCompat.handleIncomingUrl(context.url, coldStart: coldStart)
      }
    }

    private static func handleConnectionURLContexts(
      _ contexts: Set<UIOpenURLContext>, coldStart: Bool
    ) {
      for context in contexts {
        HybridCompat.handleIncomingUrl(context.url, coldStart: coldStart)
      }
    }

    private static func forwardUserActivity(_ userActivity: NSUserActivity, coldStart: Bool) {
      guard userActivity.activityType == NSUserActivityTypeBrowsingWeb,
        let webpageURL = userActivity.webpageURL
      else {
        return
      }
      HybridCompat.handleIncomingUrl(webpageURL, coldStart: coldStart)
    }

    private static func handleConnectionUserActivities(
      _ activities: Set<NSUserActivity>, coldStart: Bool
    ) {
      for activity in activities {
        forwardUserActivity(activity, coldStart: coldStart)
      }
    }
  }
#elseif os(macOS)
  private final class MacAppleEventHandler: NSObject {
    @objc func handleGetURLEvent(
      _ event: NSAppleEventDescriptor, withReplyEvent replyEvent: NSAppleEventDescriptor
    ) {
      guard let rawUrl = event.paramDescriptor(forKeyword: AEKeyword(keyDirectObject))?.stringValue,
        let url = URL(string: rawUrl)
      else {
        return
      }
      HybridCompat.handleIncomingMacUrl(url)
    }
  }

  /// Installs URL and Universal Link capture on the running `NSApplicationDelegate`
  /// when present, or falls back to `NSAppleEventManager` (`kAEGetURL`) if the host
  /// does not use an application delegate.
  private enum MacOSLinkingInjection {
    private static var delegateHooksInstalled = false
    private static var appleEventFallbackInstalled = false
    private static var swizzledMethods: Set<Method> = []
    private static var appleEventHandler: MacAppleEventHandler?

    static func install() {
      precondition(Thread.isMainThread)
      if let delegate = NSApp?.delegate, let delegateClass = object_getClass(delegate) {
        if appleEventFallbackInstalled {
          appleEventFallbackInstalled = false
          NSAppleEventManager.shared().removeEventHandler(
            forEventClass: AEEventClass(kInternetEventClass),
            andEventID: AEEventID(kAEGetURL)
          )
          appleEventHandler = nil
        }
        guard !delegateHooksInstalled else { return }
        delegateHooksInstalled = true
        installOpenURLs(on: delegateClass)
        installContinueUserActivity(on: delegateClass)
        return
      }

      guard !appleEventFallbackInstalled && !delegateHooksInstalled else { return }
      appleEventFallbackInstalled = true
      let handler = MacAppleEventHandler()
      appleEventHandler = handler
      NSAppleEventManager.shared().setEventHandler(
        handler,
        andSelector: #selector(MacAppleEventHandler.handleGetURLEvent(_:withReplyEvent:)),
        forEventClass: AEEventClass(kInternetEventClass),
        andEventID: AEEventID(kAEGetURL)
      )
    }

    private typealias OpenURLsImplementation =
      @convention(c) (AnyObject, Selector, NSApplication, NSArray) -> Void

    private static func installOpenURLs(on delegateClass: AnyClass) {
      let selector = NSSelectorFromString("application:openURLs:")
      installMethod(
        on: delegateClass,
        selector: selector,
        protocolName: "NSApplicationDelegate",
        fallbackEncoding: "v@:@@",
        trackedMethods: &swizzledMethods,
        wrap: { originalImplementation in
          let original = unsafeBitCast(
            originalImplementation, to: OpenURLsImplementation.self)
          let block: @convention(block) (AnyObject, NSApplication, NSArray) -> Void = {
            object, application, urls in
            forwardMacUrls(urls)
            original(object, selector, application, urls)
          }
          return imp_implementationWithBlock(block)
        },
        create: {
          let block: @convention(block) (AnyObject, NSApplication, NSArray) -> Void = {
            _, _, urls in
            forwardMacUrls(urls)
          }
          return imp_implementationWithBlock(block)
        },
        failureMessage:
          "[nitro-compat] Could not add application:openURLs:; incoming links unavailable."
      )
    }

    private typealias ContinueUserActivityImplementation =
      @convention(c) (
        AnyObject, Selector, NSApplication, NSUserActivity, AnyObject?
      ) -> ObjCBool

    private static func installContinueUserActivity(on delegateClass: AnyClass) {
      let selector = NSSelectorFromString("application:continueUserActivity:restorationHandler:")
      installMethod(
        on: delegateClass,
        selector: selector,
        protocolName: "NSApplicationDelegate",
        fallbackEncoding: "B@:@@@",
        trackedMethods: &swizzledMethods,
        wrap: { originalImplementation in
          let original = unsafeBitCast(
            originalImplementation, to: ContinueUserActivityImplementation.self)
          let block:
            @convention(block) (
              AnyObject, NSApplication, NSUserActivity, AnyObject?
            ) -> ObjCBool = { object, application, userActivity, restorationHandler in
              let handled = forwardMacUserActivity(userActivity)
              let originalHandled = original(
                object, selector, application, userActivity, restorationHandler
              ).boolValue
              return ObjCBool(originalHandled || handled)
            }
          return imp_implementationWithBlock(block)
        },
        create: {
          let block:
            @convention(block) (
              AnyObject, NSApplication, NSUserActivity, AnyObject?
            ) -> ObjCBool = { _, _, userActivity, _ in
              ObjCBool(forwardMacUserActivity(userActivity))
            }
          return imp_implementationWithBlock(block)
        },
        failureMessage:
          "[nitro-compat] Could not add application:continueUserActivity:restorationHandler:; Universal Links unavailable."
      )
    }

    private static func forwardMacUrls(_ urls: NSArray) {
      for element in urls {
        guard let url = element as? URL else { continue }
        HybridCompat.handleIncomingMacUrl(url)
      }
    }

    private static func forwardMacUserActivity(_ userActivity: NSUserActivity) -> Bool {
      guard userActivity.activityType == NSUserActivityTypeBrowsingWeb,
        let webpageURL = userActivity.webpageURL
      else {
        return false
      }
      HybridCompat.handleIncomingMacUrl(webpageURL)
      return true
    }
  }
#endif

#if os(iOS) || os(macOS)
  private func installMethod(
    on targetClass: AnyClass,
    selector: Selector,
    protocolName: String,
    fallbackEncoding: String,
    trackedMethods: inout Set<Method>,
    wrap: (IMP) -> IMP,
    create: () -> IMP,
    failureMessage: String
  ) {
    if let method = class_getInstanceMethod(targetClass, selector) {
      // An inherited Method already installed on an ancestor forwards once; do
      // not wrap it again on a delegate subclass present in the manifest.
      guard !trackedMethods.contains(method) else { return }
      let originalImplementation = method_getImplementation(method)
      if !classOwnsMethod(targetClass, selector: selector) {
        let implementation = wrap(originalImplementation)
        // The inherited method's own encoding is authoritative; protocol
        // metadata only serves as a fallback when the runtime reports none.
        let added =
          if let types = method_getTypeEncoding(method) {
            class_addMethod(targetClass, selector, implementation, types)
          } else {
            addObjCMethod(
              to: targetClass,
              selector: selector,
              implementation: implementation,
              protocolName: protocolName,
              fallbackEncoding: fallbackEncoding
            )
          }
        guard added else {
          imp_removeBlock(implementation)
          print(failureMessage)
          return
        }
        if let addedMethod = class_getInstanceMethod(targetClass, selector) {
          trackedMethods.insert(addedMethod)
        }
        return
      }

      trackedMethods.insert(method)
      method_setImplementation(method, wrap(originalImplementation))
      return
    }

    let implementation = create()
    if addObjCMethod(
      to: targetClass,
      selector: selector,
      implementation: implementation,
      protocolName: protocolName,
      fallbackEncoding: fallbackEncoding
    ) {
      if let addedMethod = class_getInstanceMethod(targetClass, selector) {
        trackedMethods.insert(addedMethod)
      }
    } else {
      imp_removeBlock(implementation)
      print(failureMessage)
    }
  }

  private func classOwnsMethod(_ targetClass: AnyClass, selector: Selector) -> Bool {
    var methodCount: UInt32 = 0
    guard let methods = class_copyMethodList(targetClass, &methodCount) else {
      return false
    }
    defer { free(methods) }
    for index in 0..<Int(methodCount) {
      if method_getName(methods[index]) == selector {
        return true
      }
    }
    return false
  }

  private func addObjCMethod(
    to targetClass: AnyClass,
    selector: Selector,
    implementation: IMP,
    protocolName: String,
    fallbackEncoding: String
  ) -> Bool {
    if let objcProtocol = NSProtocolFromString(protocolName),
      let types = protocol_getMethodDescription(objcProtocol, selector, false, true).types
    {
      return class_addMethod(targetClass, selector, implementation, types)
    }
    return fallbackEncoding.withCString { types in
      class_addMethod(targetClass, selector, implementation, types)
    }
  }
#endif

final class HybridCompat: HybridCompatSpec {
  private struct ListenerEntry<CallbackType> {
    let id: Foundation.UUID
    let callback: CallbackType
  }

  private static let stateLock = NSRecursiveLock()
  private static var appStateListeners:
    [ListenerEntry<any Callback<(NativeAppStateStatus), Void>>] = []
  private static var memoryWarningListeners: [ListenerEntry<any Callback<(), Void>>] = []
  private static var urlListeners: [ListenerEntry<any Callback<(NativeUrlEvent), Void>>] = []

  #if os(iOS) || os(macOS)
    private static var currentAppState: NativeAppStateStatus?
    private static var initialUrl: String?
    private static var initialUrlCaptured = false
    private static var lifecycleObservers: [NSObjectProtocol] = []
  #endif

  #if os(macOS)
    private static var initialUrlReadByJS = false
    private static var didScheduleInitialUrlSettle = false
    private static var memoryPressureSource: (any DispatchSourceMemoryPressure)?
  #endif

  // MARK: - Lifecycle & Runtime Reset

  static func initialize() throws {
    stateLock.lock()
    appStateListeners.removeAll()
    memoryWarningListeners.removeAll()
    urlListeners.removeAll()
    #if os(macOS)
      initialUrlReadByJS = false
    #endif
    stateLock.unlock()
    installPlatformHooks()
  }

  // MARK: - AppState

  static func getCurrentAppState() throws -> NativeAppStateStatus? {
    installPlatformHooks()
    #if os(iOS) || os(macOS)
      stateLock.lock()
      defer { stateLock.unlock() }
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
    stateLock.lock()
    appStateListeners.append(ListenerEntry(id: id, callback: listener))
    stateLock.unlock()
    return ListenerSubscription(
      remove: .native {
        stateLock.lock()
        appStateListeners.removeAll { $0.id == id }
        stateLock.unlock()
      })
  }

  static func addOnMemoryWarningListener(
    listener: any Callback<(), Void>
  ) throws -> ListenerSubscription {
    installPlatformHooks()
    let id = Foundation.UUID()
    stateLock.lock()
    memoryWarningListeners.append(ListenerEntry(id: id, callback: listener))
    stateLock.unlock()
    return ListenerSubscription(
      remove: .native {
        stateLock.lock()
        memoryWarningListeners.removeAll { $0.id == id }
        stateLock.unlock()
      })
  }

  // MARK: - Linking

  static func getInitialURL() throws -> any Promise<String?> {
    installPlatformHooks()
    #if os(macOS)
      stateLock.lock()
      initialUrlReadByJS = true
      let url = initialUrl
      stateLock.unlock()
      return .resolved(with: url)
    #elseif os(iOS)
      stateLock.lock()
      let url = initialUrl
      stateLock.unlock()
      return .resolved(with: url)
    #else
      return .resolved(with: nil)
    #endif
  }

  static func addOnUrlListener(listener: any Callback<(NativeUrlEvent), Void>) throws
    -> ListenerSubscription
  {
    installPlatformHooks()
    let id = Foundation.UUID()
    stateLock.lock()
    urlListeners.append(ListenerEntry(id: id, callback: listener))
    stateLock.unlock()
    return ListenerSubscription(
      remove: .native {
        stateLock.lock()
        urlListeners.removeAll { $0.id == id }
        stateLock.unlock()
      })
  }

  static func openURL(url: String) throws -> any Promise<Void> {
    guard let target = validatedURL(from: url) else {
      return .rejected(with: RuntimeError("The provided URL is not valid: \(url)"))
    }
    #if os(iOS)
      let promise: any Promise<Void> = .pending()
      runOnMainThread {
        UIApplication.shared.open(target, options: [:]) { success in
          if success {
            promise.resolve(result: ())
          } else {
            promise.reject(error: RuntimeError("The URL could not be opened: \(url)"))
          }
        }
      }
      return promise
    #elseif os(macOS)
      let promise: any Promise<Void> = .pending()
      runOnMainThread {
        let configuration = NSWorkspace.OpenConfiguration()
        NSWorkspace.shared.open(target, configuration: configuration) { _, error in
          if let error {
            promise.reject(error: RuntimeError("The URL could not be opened: \(url) (\(error))"))
          } else {
            promise.resolve(result: ())
          }
        }
      }
      return promise
    #else
      return .rejected(with: RuntimeError("Linking is supported on iOS, Android, and macOS."))
    #endif
  }

  static func canOpenURL(url: String) throws -> any Promise<Bool> {
    guard let target = validatedURL(from: url) else {
      return .resolved(with: false)
    }
    #if os(iOS)
      let promise: any Promise<Bool> = .pending()
      runOnMainThread {
        promise.resolve(result: UIApplication.shared.canOpenURL(target))
      }
      return promise
    #elseif os(macOS)
      let promise: any Promise<Bool> = .pending()
      runOnMainThread {
        promise.resolve(result: NSWorkspace.shared.urlForApplication(toOpen: target) != nil)
      }
      return promise
    #else
      return .resolved(with: false)
    #endif
  }

  static func openSettings() throws -> any Promise<Void> {
    #if os(iOS)
      return try openURL(url: UIApplication.openSettingsURLString)
    #elseif os(macOS)
      return try openURL(url: "x-apple.systempreferences:")
    #else
      return .rejected(with: RuntimeError("Linking is supported on iOS, Android, and macOS."))
    #endif
  }

  // MARK: - Event plumbing

  #if os(iOS)
    static func markInitialUrlCaptureSettled() {
      stateLock.lock()
      initialUrlCaptured = true
      stateLock.unlock()
    }

    static func handleIncomingUrl(_ url: URL, coldStart: Bool) {
      if coldStart {
        stateLock.lock()
        if !initialUrlCaptured {
          initialUrlCaptured = true
          initialUrl = url.absoluteString
        }
        stateLock.unlock()
        return
      }
      // Matching React Native, warm links always emit url events and do not alter getInitialURL.
      emitUrl(url.absoluteString)
    }
  #elseif os(macOS)
    static func handleMacDidFinishLaunching(_ notification: Notification) {
      installPlatformHooks()
      runOnMainThread {
        // Re-check in case NSApp.delegate was assigned after an early initialize() call.
        MacOSLinkingInjection.install()
      }
      let isDefaultLaunch =
        (notification.userInfo?[NSApplication.launchIsDefaultUserInfoKey] as? NSNumber)?.boolValue
        ?? true
      stateLock.lock()
      if isDefaultLaunch {
        initialUrlCaptured = true
      } else if !initialUrlCaptured && !didScheduleInitialUrlSettle {
        didScheduleInitialUrlSettle = true
        // LaunchServices can deliver application(_:open:) right after didFinishLaunching on
        // non-default launches; bound that window so non-URL launches still emit later warm links.
        DispatchQueue.main.asyncAfter(deadline: .now() + .seconds(2)) {
          stateLock.lock()
          initialUrlCaptured = true
          stateLock.unlock()
        }
      }
      stateLock.unlock()
      runOnMainThread {
        emitAppState(liveApplicationState())
      }
    }

    static func handleIncomingMacUrl(_ url: URL) {
      stateLock.lock()
      let recordAsInitial = !initialUrlCaptured && urlListeners.isEmpty && !initialUrlReadByJS
      initialUrlCaptured = true
      if recordAsInitial {
        initialUrl = url.absoluteString
        stateLock.unlock()
        return
      }
      stateLock.unlock()
      emitUrl(url.absoluteString)
    }
  #endif

  #if os(iOS) || os(macOS)
    private static func emitUrl(_ url: String) {
      let event = NativeUrlEvent(url: url)
      stateLock.lock()
      let snapshot = urlListeners
      stateLock.unlock()
      for entry in snapshot {
        entry.callback.callAndForget(event)
      }
    }

    private static func emitAppState(_ state: NativeAppStateStatus) {
      stateLock.lock()
      guard currentAppState != state else {
        stateLock.unlock()
        return
      }
      currentAppState = state
      let snapshot = appStateListeners
      stateLock.unlock()
      for entry in snapshot {
        entry.callback.callAndForget(state)
      }
    }

    private static func emitMemoryWarning() {
      stateLock.lock()
      let snapshot = memoryWarningListeners
      stateLock.unlock()
      for entry in snapshot {
        entry.callback.callAndForget()
      }
    }
  #endif

  // MARK: - Hook installation & helpers

  static func installPlatformHooks() {
    nitro_compat_ensure_bootstrap()
    #if os(iOS)
      runOnMainThread {
        stateLock.lock()
        let alreadyInstalled = !lifecycleObservers.isEmpty
        if !alreadyInstalled && currentAppState == nil {
          currentAppState = liveApplicationState()
        }
        stateLock.unlock()
        guard !alreadyInstalled else { return }

        let center = NotificationCenter.default
        let observers = [
          center.addObserver(
            forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil
          ) { _ in
            runOnMainThread { emitAppState(liveApplicationState()) }
          },
          center.addObserver(
            forName: UIApplication.willResignActiveNotification, object: nil, queue: nil
          ) { _ in
            runOnMainThread { emitAppState(.inactive) }
          },
          center.addObserver(
            forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: nil
          ) { _ in
            runOnMainThread { emitAppState(.background) }
          },
          // Match RCTAppState: willEnterForeground maps to background so returning
          // from background transitions directly from background -> active.
          center.addObserver(
            forName: UIApplication.willEnterForegroundNotification, object: nil, queue: nil
          ) { _ in
            runOnMainThread { emitAppState(.background) }
          },
          center.addObserver(
            forName: UIApplication.didFinishLaunchingNotification, object: nil, queue: nil
          ) { _ in
            runOnMainThread { emitAppState(liveApplicationState()) }
          },
          center.addObserver(
            forName: UIApplication.didReceiveMemoryWarningNotification, object: nil, queue: nil
          ) { _ in
            runOnMainThread { emitMemoryWarning() }
          },
        ]
        stateLock.lock()
        lifecycleObservers = observers
        stateLock.unlock()
        SceneLinkingInjection.install()
      }
    #elseif os(macOS)
      runOnMainThread {
        stateLock.lock()
        let alreadyInstalled = !lifecycleObservers.isEmpty
        if !alreadyInstalled && currentAppState == nil {
          currentAppState = liveApplicationState()
        }
        stateLock.unlock()
        guard !alreadyInstalled else {
          MacOSLinkingInjection.install()
          return
        }

        let center = NotificationCenter.default
        let stateNotifications: [Notification.Name] = [
          NSApplication.didBecomeActiveNotification,
          NSApplication.didResignActiveNotification,
          NSApplication.didHideNotification,
          NSApplication.didUnhideNotification,
          NSApplication.didChangeOcclusionStateNotification,
          NSApplication.didFinishLaunchingNotification,
        ]
        let observers = stateNotifications.map { name in
          center.addObserver(forName: name, object: nil, queue: nil) { _ in
            runOnMainThread { emitAppState(liveApplicationState()) }
          }
        }
        stateLock.lock()
        lifecycleObservers = observers
        stateLock.unlock()

        if memoryPressureSource == nil {
          let source = DispatchSource.makeMemoryPressureSource(
            eventMask: [.warning, .critical], queue: .main)
          source.setEventHandler {
            emitMemoryWarning()
          }
          source.activate()
          memoryPressureSource = source
        }
        MacOSLinkingInjection.install()
      }
    #endif
  }

  #if os(iOS)
    private static func liveApplicationState() -> NativeAppStateStatus {
      if Bundle.main.bundlePath.hasSuffix(".appex") {
        return .extension
      }
      switch UIApplication.shared.applicationState {
      case .active: return .active
      case .inactive: return .inactive
      case .background: return .background
      @unknown default: return .unknown
      }
    }
  #elseif os(macOS)
    private static func liveApplicationState() -> NativeAppStateStatus {
      if Bundle.main.bundlePath.hasSuffix(".appex") {
        return .extension
      }
      guard let app = NSApp else {
        return .unknown
      }
      if app.isHidden {
        return .background
      }
      if app.isActive {
        return .active
      }
      if !app.occlusionState.contains(.visible) {
        return .background
      }
      return .inactive
    }
  #endif

  private static func runOnMainThread(_ work: @escaping () -> Void) {
    if Thread.isMainThread {
      work()
    } else {
      DispatchQueue.main.async(execute: work)
    }
  }

  private static func validatedURL(from raw: String) -> URL? {
    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty,
      let colonIndex = trimmed.firstIndex(of: ":"),
      colonIndex > trimmed.startIndex
    else {
      return nil
    }
    let normalized = trimmed[..<colonIndex].lowercased() + trimmed[colonIndex...]
    guard let url = URL(string: String(normalized)),
      let scheme = url.scheme,
      !scheme.isEmpty
    else {
      return nil
    }
    return url
  }
}
