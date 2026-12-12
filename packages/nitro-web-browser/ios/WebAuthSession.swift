// Copyright 2022-present 650 Industries. All rights reserved.
// Adapted from expo-web-browser@58.1.0. See the package README for porting provenance.

#if os(iOS) || os(macOS)
  internal import AuthenticationServices
  internal import Dispatch
  internal import Foundation
  internal import NitroModules
  #if os(iOS)
    internal import UIKit
  #elseif os(macOS)
    internal import AppKit
  #endif

  private final class PresentationContextProvider: NSObject,
    ASWebAuthenticationPresentationContextProviding
  {
    #if os(macOS)
      private var temporaryAnchorWindow: NSWindow?

      deinit {
        if let window = temporaryAnchorWindow {
          Self.closeWindow(window)
        }
      }
    #endif

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
      #if os(iOS)
        return SceneGeometry.keyWindow() ?? ASPresentationAnchor()
      #elseif os(macOS)
        if let keyWindow = NSApplication.shared.keyWindow,
          keyWindow.isVisible,
          !keyWindow.isMiniaturized,
          keyWindow.level.rawValue < NSWindow.Level.statusBar.rawValue
        {
          return keyWindow
        }
        if let mainWindow = NSApplication.shared.mainWindow,
          mainWindow.isVisible,
          !mainWindow.isMiniaturized
        {
          return mainWindow
        }
        if let visibleWindow = NSApplication.shared.orderedWindows.first(where: {
          $0.isVisible && !$0.isMiniaturized && $0.level == .normal && $0.canBecomeKey
        }) {
          return visibleWindow
        }
        return makeTemporaryAnchorWindow()
      #endif
    }

    func cleanup() {
      #if os(macOS)
        guard let window = temporaryAnchorWindow else {
          return
        }
        temporaryAnchorWindow = nil
        Self.closeWindow(window)
      #endif
    }

    #if os(macOS)
      private static func closeWindow(_ window: NSWindow) {
        if Thread.isMainThread {
          window.orderOut(nil)
          window.close()
        } else {
          DispatchQueue.main.async {
            window.orderOut(nil)
            window.close()
          }
        }
      }

      private func makeTemporaryAnchorWindow() -> NSWindow {
        if let temporaryAnchorWindow {
          return temporaryAnchorWindow
        }
        let contentRect: NSRect
        if let visibleFrame = (NSScreen.main ?? NSScreen.screens.first)?.visibleFrame {
          contentRect = NSRect(
            x: visibleFrame.midX, y: visibleFrame.midY, width: 1, height: 1)
        } else {
          contentRect = NSRect(x: 0, y: 0, width: 1, height: 1)
        }
        let window = NSWindow(
          contentRect: contentRect,
          styleMask: [.borderless],
          backing: .buffered,
          defer: false
        )
        // Prevent AppKit from releasing the window on close() under ARC.
        window.isReleasedWhenClosed = false
        window.isOpaque = false
        window.alphaValue = 0
        window.ignoresMouseEvents = true
        window.collectionBehavior = [.canJoinAllSpaces, .ignoresCycle, .transient]
        window.orderFrontRegardless()
        temporaryAnchorWindow = window
        return window
      }
    #endif
  }

  internal final class WebAuthSession {
    private(set) var authSession: ASWebAuthenticationSession?
    private let onFinish: (Result<NativeWebBrowserAuthSessionResult, Error>) -> Void
    private var didFinish = false

    var isOpen: Bool {
      return authSession != nil && !didFinish
    }

    private var presentationContextProvider = PresentationContextProvider()

    init(
      authUrl: URL,
      redirectUrl: URL?,
      options: NativeWebBrowserOpenOptions?,
      onFinish: @escaping (Result<NativeWebBrowserAuthSessionResult, Error>) -> Void
    ) throws {
      self.onFinish = onFinish

      if options?.additionalHeaderFields != nil {
        guard #available(iOS 17.4, macOS 14.4, *) else {
          throw RuntimeError(
            "Authentication headers require iOS 17.4 or macOS 14.4 or later. Omit additionalHeaderFields on older systems."
          )
        }
      }

      let completionHandler: ASWebAuthenticationSession.CompletionHandler = {
        [weak self] callbackUrl, error in
        DispatchQueue.main.async {
          self?.finish(with: WebAuthSession.outcome(callbackUrl: callbackUrl, error: error))
        }
      }

      if options?.preferUniversalLinks == true,
        #available(iOS 17.4, macOS 14.4, *),
        let redirectUrl,
        redirectUrl.scheme?.lowercased() == "https",
        let host = redirectUrl.host(percentEncoded: false),
        !host.isEmpty
      {
        authSession = ASWebAuthenticationSession(
          url: authUrl,
          callback: .https(host: host, path: redirectUrl.path),
          completionHandler: completionHandler
        )
      } else if #available(iOS 17.4, macOS 14.4, *),
        let scheme = redirectUrl?.scheme,
        !scheme.isEmpty,
        scheme.lowercased() != "http",
        scheme.lowercased() != "https"
      {
        authSession = ASWebAuthenticationSession(
          url: authUrl,
          callback: .customScheme(scheme),
          completionHandler: completionHandler
        )
      } else {
        authSession = ASWebAuthenticationSession(
          url: authUrl,
          callbackURLScheme: redirectUrl?.scheme,
          completionHandler: completionHandler
        )
      }

      authSession?.prefersEphemeralWebBrowserSession = options?.preferEphemeralSession ?? false
      if #available(iOS 17.4, macOS 14.4, *) {
        authSession?.additionalHeaderFields = options?.additionalHeaderFields
      }
    }

    @discardableResult
    func open() -> Bool {
      authSession?.presentationContextProvider = presentationContextProvider
      guard authSession?.start() == true else {
        didFinish = true
        authSession = nil
        presentationContextProvider.cleanup()
        return false
      }
      return true
    }

    func dismiss() {
      let session = authSession
      let provider = presentationContextProvider
      session?.cancel()
      finish(
        with: .success(NativeWebBrowserAuthSessionResult(type: .dismiss, url: nil, error: nil)),
        cleanupAnchorImmediately: false
      )
      DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
        provider.cleanup()
        _ = session
      }
    }

    static func outcome(callbackUrl: URL?, error: Error?) -> Result<
      NativeWebBrowserAuthSessionResult, Error
    > {
      if let callbackUrl {
        return .success(
          NativeWebBrowserAuthSessionResult(
            type: .success,
            url: callbackUrl.absoluteString,
            error: nil
          ))
      }
      guard let error else {
        return .success(
          NativeWebBrowserAuthSessionResult(
            type: .cancel,
            url: nil,
            error: nil
          ))
      }

      if let authError = error as? ASWebAuthenticationSessionError {
        switch authError.code {
        case .canceledLogin:
          return .success(
            NativeWebBrowserAuthSessionResult(
              type: .cancel,
              url: nil,
              error: error.localizedDescription
            ))
        case .presentationContextNotProvided:
          return .failure(
            RuntimeError(
              "Authentication session failed: no presentation context was provided (\(error.localizedDescription))."
            ))
        case .presentationContextInvalid:
          return .failure(
            RuntimeError(
              "Authentication session failed: the presentation context was invalid (\(error.localizedDescription))."
            ))
        @unknown default:
          break
        }
      }

      return .failure(RuntimeError(error.localizedDescription))
    }

    private func finish(
      with outcome: Result<NativeWebBrowserAuthSessionResult, Error>,
      cleanupAnchorImmediately: Bool = true
    ) {
      guard !didFinish else {
        return
      }
      didFinish = true
      authSession = nil
      if cleanupAnchorImmediately {
        presentationContextProvider.cleanup()
      }
      onFinish(outcome)
    }
  }
#endif
