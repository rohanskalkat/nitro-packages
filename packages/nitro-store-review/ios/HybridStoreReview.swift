internal import Dispatch
internal import Foundation
internal import NitroModules
internal import StoreKit

#if os(iOS)
  internal import UIKit
#elseif os(macOS)
  internal import AppKit
#endif

/// Native store review flows for iOS and macOS, ported from expo-store-review.
final class HybridStoreReview: HybridStoreReviewSpec {
  static func isAvailable() throws -> any Promise<Bool> {
    return .resolved(with: !isRunningFromTestFlight())
  }

  static func requestReview() throws -> any Promise<Void> {
    let promise: any Promise<Void> = .pending()
    DispatchQueue.main.async {
      #if os(iOS)
        guard let scene = foregroundScene() else {
          promise.reject(error: RuntimeError("No foreground UIWindowScene is available."))
          return
        }
        AppStore.requestReview(in: scene)
      #elseif os(macOS)
        guard let controller = foregroundController() else {
          promise.reject(error: RuntimeError("No foreground NSViewController is available."))
          return
        }
        AppStore.requestReview(in: controller)
      #else
        promise.reject(error: RuntimeError("In-app review is unavailable on this platform."))
        return
      #endif
      promise.resolve(result: ())
    }
    return promise
  }

  static func storeUrl(options: NativeStorePageOptions?) throws -> String? {
    guard let appStoreId = options?.appStoreId, isNumeric(appStoreId) else {
      return nil
    }
    #if os(iOS)
      return "itms-apps://apps.apple.com/app/id\(appStoreId)?action=write-review"
    #elseif os(macOS)
      return "macappstore://apps.apple.com/app/id\(appStoreId)"
    #else
      return nil
    #endif
  }

  static func openStorePage(options: NativeStorePageOptions?) throws -> any Promise<Void> {
    let promise: any Promise<Void> = .pending()
    DispatchQueue.main.async {
      guard let urlString = try? storeUrl(options: options),
        let url = URL(string: urlString)
      else {
        promise.reject(error: RuntimeError("An App Store item identifier is required."))
        return
      }

      #if os(iOS)
        UIApplication.shared.open(url, options: [:]) { opened in
          if opened {
            promise.resolve(result: ())
          } else {
            promise.reject(error: RuntimeError("The App Store page could not be opened."))
          }
        }
      #elseif os(macOS)
        if NSWorkspace.shared.open(url) {
          promise.resolve(result: ())
        } else {
          promise.reject(error: RuntimeError("The App Store page could not be opened."))
        }
      #else
        promise.reject(error: RuntimeError("Store pages are unavailable on this platform."))
      #endif
    }
    return promise
  }

  #if os(iOS)
    private static func foregroundScene() -> UIWindowScene? {
      let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
      return scenes.first { $0.activationState == .foregroundActive }
        ?? scenes.first { $0.activationState == .foregroundInactive }
    }
  #elseif os(macOS)
    private static func foregroundController() -> NSViewController? {
      return NSApplication.shared.keyWindow?.contentViewController
        ?? NSApplication.shared.mainWindow?.contentViewController
    }
  #endif

  private static func isRunningFromTestFlight() -> Bool {
    #if targetEnvironment(simulator)
      return false
    #endif

    // TestFlight apps use a sandbox receipt and do not carry the provisioning
    // profile bundled into local Xcode builds.
    let isSandboxEnvironment =
      Bundle.main.appStoreReceiptURL?.lastPathComponent == "sandboxReceipt"
    return isSandboxEnvironment && !hasEmbeddedProvisioningProfile()
  }

  private static func hasEmbeddedProvisioningProfile() -> Bool {
    #if os(iOS)
      return Bundle.main.path(forResource: "embedded", ofType: "mobileprovision") != nil
    #elseif os(macOS)
      return Bundle.main.path(forResource: "embedded", ofType: "provisionprofile") != nil
    #else
      return false
    #endif
  }

  private static func isNumeric(_ value: String) -> Bool {
    return !value.isEmpty && value.allSatisfy { $0.isASCII && $0.isNumber }
  }
}
