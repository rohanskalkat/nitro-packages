// Copyright 2022-present 650 Industries. All rights reserved.
// Adapted from expo-web-browser@58.1.0. See the package README for porting provenance.

#if os(iOS)
  internal import SafariServices
  internal import UIKit

  internal func nativeUIColor(_ value: Double?) -> UIColor? {
    guard let value, value.isFinite, value >= 0, value <= Double(UInt32.max) else {
      return nil
    }
    let rgba = UInt32(value)
    let red = CGFloat((rgba >> 24) & 0xff) / 255
    let green = CGFloat((rgba >> 16) & 0xff) / 255
    let blue = CGFloat((rgba >> 8) & 0xff) / 255
    let alpha = CGFloat(rgba & 0xff) / 255
    return UIColor(red: red, green: green, blue: blue, alpha: alpha)
  }

  extension NativeWebBrowserDismissButtonStyle {
    func safariDismissButtonStyle() -> SFSafariViewController.DismissButtonStyle {
      switch self {
      case .done:
        return .done
      case .close:
        return .close
      case .cancel:
        return .cancel
      }
    }
  }

  extension NativeWebBrowserPresentationStyle {
    func modalPresentationStyle() -> UIModalPresentationStyle {
      switch self {
      case .fullscreen:
        return .fullScreen
      case .pagesheet:
        return .pageSheet
      case .formsheet:
        return .formSheet
      case .currentcontext:
        return .currentContext
      case .overfullscreen:
        return .overFullScreen
      case .overcurrentcontext:
        return .overCurrentContext
      case .popover:
        if #available(iOS 27, *), UIDevice.current.userInterfaceIdiom == .pad {
          return .formSheet
        }
        return .popover
      case .automatic:
        return .automatic
      }
    }
  }
#endif
