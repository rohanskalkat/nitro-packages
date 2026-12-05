// Copyright 2022-present 650 Industries. All rights reserved.
// Adapted from expo-web-browser@58.1.0. See the package README for porting provenance.

#if os(iOS)
  internal import SafariServices
  internal import UIKit

  internal final class WebBrowserSession: NSObject, SFSafariViewControllerDelegate,
    UIAdaptivePresentationControllerDelegate
  {
    let viewController: SFSafariViewController
    let onDismiss: (NativeWebBrowserResultType) -> Void
    let didPresent: () -> Void

    init(
      url: URL,
      options: NativeWebBrowserOpenOptions?,
      onDismiss: @escaping (NativeWebBrowserResultType) -> Void,
      didPresent: @escaping () -> Void
    ) {
      self.onDismiss = onDismiss
      self.didPresent = didPresent

      let configuration = SFSafariViewController.Configuration()
      configuration.barCollapsingEnabled = options?.enableBarCollapsing ?? false
      configuration.entersReaderIfAvailable = options?.readerMode ?? false

      viewController = SFSafariViewController(url: url, configuration: configuration)
      viewController.modalPresentationStyle = (options?.presentationStyle ?? .overfullscreen)
        .modalPresentationStyle()
      viewController.dismissButtonStyle = (options?.dismissButtonStyle ?? .done)
        .safariDismissButtonStyle()
      viewController.preferredBarTintColor = nativeUIColor(options?.toolbarColor)
      viewController.preferredControlTintColor = nativeUIColor(options?.controlsColor)

      super.init()
      viewController.delegate = self
      viewController.presentationController?.delegate = self
    }

    func open() {
      var currentViewController = SceneGeometry.keyWindow()?.rootViewController
      while currentViewController?.presentedViewController != nil {
        currentViewController = currentViewController?.presentedViewController
      }

      guard let currentViewController else {
        onDismiss(.cancel)
        return
      }

      SceneGeometry.anchorPopover(of: viewController, to: currentViewController.view)
      currentViewController.present(viewController, animated: true) {
        self.didPresent()
      }
    }

    var isPresented: Bool {
      return viewController.presentingViewController != nil
    }

    func dismiss(completion: ((NativeWebBrowserResultType) -> Void)? = nil) {
      viewController.dismiss(animated: true) {
        self.finish(type: .dismiss)
        completion?(.dismiss)
      }
    }

    func safariViewControllerDidFinish(_ controller: SFSafariViewController) {
      finish(type: .cancel)
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
      finish(type: .cancel)
    }

    private func finish(type: NativeWebBrowserResultType) {
      onDismiss(type)
    }

    func finishDroppedPresentation() {
      finish(type: .cancel)
    }
  }
#endif
