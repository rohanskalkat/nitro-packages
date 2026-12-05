// Copyright 2026-present 650 Industries. All rights reserved.
// Adapted from expo-modules-core@328760b. See the package README for porting provenance.

#if os(iOS)
  internal import UIKit

  internal enum SceneGeometry {
    static func foregroundScene() -> UIWindowScene? {
      let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
      return scenes.first { $0.activationState == .foregroundActive }
        ?? scenes.first { $0.activationState == .foregroundInactive }
    }

    static func keyWindow() -> UIWindow? {
      guard let scene = foregroundScene() else {
        return nil
      }
      return scene.windows.first { $0.isKeyWindow } ?? scene.windows.first
    }

    @discardableResult
    static func anchorPopover(of controller: UIViewController, to view: UIView?) -> Bool {
      guard let popover = controller.popoverPresentationController else {
        return false
      }
      guard let sourceView = view ?? keyWindow()?.rootViewController?.view else {
        return false
      }
      popover.sourceView = sourceView
      popover.sourceRect = CGRect(
        x: sourceView.bounds.midX, y: sourceView.bounds.maxY, width: 0, height: 0)
      return true
    }
  }
#endif
