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
      guard !didFinish else { return }
      var currentViewController = SceneGeometry.keyWindow()?.rootViewController
      var blockedBy: UIViewController?
      while let presented = currentViewController?.presentedViewController {
        // A mid-transition view controller rejects presents onto it.
        if presented.isBeingDismissed || presented.isBeingPresented {
          blockedBy = presented
          break
        }
        currentViewController = presented
      }
      if blockedBy == nil,
        currentViewController?.isBeingDismissed == true
          || currentViewController?.isBeingPresented == true
      {
        blockedBy = currentViewController
      }

      guard let currentViewController else {
        finish(type: .cancel)
        return
      }
      if let blockedBy {
        // The presenter is mid-dismissal, e.g. initialize() ran during an
        // animated teardown: retry once the transition ends. Mark the session
        // so a concurrent openBrowserAsync() resolves 'locked' instead of
        // cancelling this session as a dropped presentation.
        isAwaitingPresentation = true
        deferOpen(for: blockedBy)
        return
      }

      SceneGeometry.anchorPopover(of: viewController, to: currentViewController.view)
      isAwaitingPresentation = false
      currentViewController.present(viewController, animated: true) {
        self.didPresent()
      }
    }

    private func deferOpen(for blocked: UIViewController?) {
      // animate() returns false when the completion will never run; fall
      // through to a queued retry so the session cannot lock forever.
      if let coordinator = blocked?.transitionCoordinator,
        coordinator.animate(alongsideTransition: nil, completion: { _ in
          // The presenter detaches presentedViewController asynchronously; a
          // synchronous retry can still see the mid-transition hierarchy.
          DispatchQueue.main.async { self.open() }
        })
      {
        return
      }
      DispatchQueue.main.async { self.open() }
    }

    var isPresented: Bool {
      return viewController.presentingViewController != nil
    }

    // True while open() is waiting for a blocking dismissal to finish.
    private(set) var isAwaitingPresentation = false

    private var didFinish = false
    private var isDismissing = false
    private var pendingDismissCompletions: [(NativeWebBrowserResultType) -> Void] = []

    func dismiss(animated: Bool = true, completion: ((NativeWebBrowserResultType) -> Void)? = nil) {
      if didFinish {
        completion?(.dismiss)
        return
      }
      if let completion {
        // All callers share one FIFO queue so concurrent dismissBrowser()
        // promises resolve in call order when finish() runs.
        pendingDismissCompletions.append(completion)
      }
      if isDismissing {
        return
      }
      guard isPresented else {
        finish(type: .dismiss)
        return
      }
      isDismissing = true
      if viewController.isBeingDismissed || viewController.isBeingPresented {
        // A transition is already animating; a second dismiss call gets
        // dropped by UIKit without a completion. Piggyback on the in-flight
        // transition instead (isBeingPresented means present() is mid-flight
        // and UIKit drops dismiss() the same way).
        func retryDismiss() {
          DispatchQueue.main.async {
            guard !self.didFinish else { return }
            self.isDismissing = false
            if !self.isPresented {
              self.finish(type: .dismiss)
            } else {
              self.dismiss(animated: animated)
            }
          }
        }
        // animate() returns false when the completion will never run; the
        // queued retry covers that case too.
        guard let coordinator = viewController.transitionCoordinator,
          coordinator.animate(alongsideTransition: nil, completion: { _ in
            guard !self.didFinish else { return }
            if self.isPresented {
              // The transition ended with the browser still on screen: either
              // an interactive swipe dismissal snapped back, or the in-flight
              // transition was the presentation itself. Retry the dismissal on
              // the next turn — UIKit drops synchronous dismiss() calls issued
              // inside the transition completion before the context tears down.
              retryDismiss()
            } else {
              self.isDismissing = false
              self.finish(type: .dismiss)
            }
          })
        else {
          // No coordinator (non-animated transitions); recheck on the next
          // runloop turn so a stale flag cannot hang the promise.
          retryDismiss()
          return
        }
        return
      }
      viewController.dismiss(animated: animated) {
        self.isDismissing = false
        self.finish(type: .dismiss)
      }
    }

    func safariViewControllerDidFinish(_ controller: SFSafariViewController) {
      finish(type: .cancel)
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
      finish(type: .cancel)
    }

    private func finish(type: NativeWebBrowserResultType) {
      guard !didFinish else {
        return
      }
      didFinish = true
      isDismissing = false
      isAwaitingPresentation = false
      let completions = pendingDismissCompletions
      pendingDismissCompletions.removeAll()
      // Queued dismiss callers resolve before onDismiss so the session is
      // fully torn down when the JS-side dismissal promise settles.
      for completion in completions {
        completion(type)
      }
      onDismiss(type)
    }

    func finishDroppedPresentation() {
      finish(type: .cancel)
    }
  }
#endif
