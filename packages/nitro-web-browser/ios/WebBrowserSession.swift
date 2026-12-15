// Copyright 2022-present 650 Industries. All rights reserved.
// Adapted from expo-web-browser@58.1.0. See the package README for porting provenance.

#if os(iOS)
  internal import SafariServices
  internal import UIKit

  internal final class WebBrowserSession: NSObject, SFSafariViewControllerDelegate,
    UIAdaptivePresentationControllerDelegate
  {
    private static let fallbackRetryInterval: DispatchTimeInterval = .milliseconds(16)
    private static let maxFallbackRetries = 120

    let viewController: SFSafariViewController
    let onDismiss: (NativeWebBrowserResultType) -> Void

    init(
      url: URL,
      options: NativeWebBrowserOpenOptions?,
      onDismiss: @escaping (NativeWebBrowserResultType) -> Void
    ) {
      self.onDismiss = onDismiss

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

    func open(after blockers: [WebBrowserSession] = []) {
      guard !didFinish else { return }
      if let blocker = blockers.first(where: { !$0.isFinished }) {
        // Wait for any session tearing down from a reload to leave the window
        // hierarchy before walking presentedViewController, so we never present
        // onto a dying controller.
        isAwaitingPresentation = true
        blocker.dismiss(animated: false) { _ in
          DispatchQueue.main.async {
            self.open(after: blockers)
          }
        }
        return
      }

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
        // The presenter is mid-transition: retry once the transition ends. Mark
        // the session so a concurrent openBrowserAsync() resolves 'locked'
        // instead of cancelling this session as a dropped presentation.
        isAwaitingPresentation = true
        deferOpen(for: blockedBy)
        return
      }

      openFallbackRetries = 0
      SceneGeometry.anchorPopover(of: viewController, to: currentViewController.view)
      isAwaitingPresentation = false
      currentViewController.present(viewController, animated: true)
      // UIKit attaches presentingViewController synchronously when presentation
      // is accepted; if it remains nil, UIKit dropped the present without a callback.
      if !isPresented {
        finish(type: .cancel)
      }
    }

    private func deferOpen(for blocked: UIViewController?) {
      // animate() returns false when the completion will never run; fall
      // through to a bounded frame-delayed retry so we neither spin nor hang.
      if let coordinator = blocked?.transitionCoordinator,
        coordinator.animate(alongsideTransition: nil, completion: { _ in
          // The presenter detaches presentedViewController asynchronously; a
          // synchronous retry can still see the mid-transition hierarchy.
          DispatchQueue.main.async { self.open() }
        })
      {
        openFallbackRetries = 0
        return
      }
      guard openFallbackRetries < Self.maxFallbackRetries else {
        finish(type: .cancel)
        return
      }
      openFallbackRetries += 1
      DispatchQueue.main.asyncAfter(deadline: .now() + Self.fallbackRetryInterval) {
        self.open()
      }
    }

    var isPresented: Bool {
      return viewController.presentingViewController != nil
    }

    var isFinished: Bool {
      return didFinish
    }

    // True while open() is waiting for a blocking dismissal to finish.
    private(set) var isAwaitingPresentation = false

    private var didFinish = false
    private var isDismissing = false
    private var shouldAnimateDismiss = true
    private var openFallbackRetries = 0
    private var dismissFallbackRetries = 0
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
      shouldAnimateDismiss = shouldAnimateDismiss && animated
      if isDismissing {
        return
      }
      guard let presenter = viewController.presentingViewController else {
        finish(type: .dismiss)
        return
      }
      isDismissing = true

      func scheduleRetry(immediate: Bool) {
        guard dismissFallbackRetries < Self.maxFallbackRetries else {
          isDismissing = false
          finish(type: .dismiss)
          return
        }
        dismissFallbackRetries += 1
        let attempt = {
          guard !self.didFinish else { return }
          self.isDismissing = false
          if !self.isPresented {
            self.finish(type: .dismiss)
          } else {
            self.dismiss(animated: self.shouldAnimateDismiss)
          }
        }
        if immediate {
          DispatchQueue.main.async(execute: attempt)
        } else {
          DispatchQueue.main.asyncAfter(
            deadline: .now() + Self.fallbackRetryInterval,
            execute: attempt
          )
        }
      }

      if viewController.isBeingDismissed || viewController.isBeingPresented
        || presenter.isBeingDismissed || presenter.isBeingPresented
      {
        // A transition is already animating; a second dismiss call gets
        // dropped by UIKit without a completion. Piggyback on the in-flight
        // transition instead (isBeingPresented means present() is mid-flight
        // and UIKit drops dismiss() the same way).
        let coordinator = viewController.transitionCoordinator ?? presenter.transitionCoordinator
        guard let coordinator,
          coordinator.animate(alongsideTransition: nil, completion: { _ in
            guard !self.didFinish else { return }
            if self.isPresented {
              // The transition ended with the browser still on screen: either
              // an interactive swipe dismissal snapped back, or the in-flight
              // transition was the presentation itself. Retry the dismissal on
              // the next turn — UIKit drops synchronous dismiss() calls issued
              // inside the transition completion before the context tears down.
              scheduleRetry(immediate: true)
            } else {
              self.isDismissing = false
              self.finish(type: .dismiss)
            }
          })
        else {
          // No coordinator (non-animated transitions) or animate() declined;
          // recheck after a frame so we neither busy-spin nor hang the promise.
          scheduleRetry(immediate: false)
          return
        }
        return
      }

      // Dismiss from presentingViewController rather than viewController: calling
      // dismiss() on viewController itself when a child modal (such as the Share
      // sheet) is presented dismisses only the child and leaves SFSafariViewController
      // stranded on screen.
      presenter.dismiss(animated: shouldAnimateDismiss) {
        guard !self.didFinish else { return }
        if self.isPresented {
          scheduleRetry(immediate: false)
        } else {
          self.isDismissing = false
          self.finish(type: .dismiss)
        }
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
      // Settle onDismiss first so HybridWebBrowser clears currentWebBrowserSession
      // and resolves openBrowserAsync before queued dismissBrowser() promises settle.
      onDismiss(type)
      for completion in completions {
        completion(.dismiss)
      }
    }

    func finishDroppedPresentation() {
      finish(type: .cancel)
    }
  }
#endif
