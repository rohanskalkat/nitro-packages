// Copyright 2022-present 650 Industries. All rights reserved.
// Adapted from expo-web-browser@58.1.0. See the package README for porting provenance.

#if os(iOS)
  internal import AuthenticationServices
  internal import Foundation
  internal import NitroModules
  internal import UIKit

  private final class PresentationContextProvider: NSObject,
    ASWebAuthenticationPresentationContextProviding
  {
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
      return SceneGeometry.keyWindow() ?? ASPresentationAnchor()
    }
  }

  internal final class WebAuthSession {
    private(set) var authSession: ASWebAuthenticationSession?
    private let onFinish: (NativeWebBrowserAuthSessionResult) -> Void
    private var didFinish = false

    var isOpen: Bool {
      return authSession != nil && !didFinish
    }

    private var presentationContextProvider = PresentationContextProvider()

    init(
      authUrl: URL,
      redirectUrl: URL?,
      options: NativeWebBrowserOpenOptions?,
      onFinish: @escaping (NativeWebBrowserAuthSessionResult) -> Void
    ) throws {
      self.onFinish = onFinish

      if options?.additionalHeaderFields != nil {
        guard #available(iOS 17.4, *) else {
          throw RuntimeError(
            "Authentication headers require iOS 17.4 or macOS 14.4 or later. Omit additionalHeaderFields on older systems."
          )
        }
      }

      let completionHandler: ASWebAuthenticationSession.CompletionHandler = { callbackUrl, error in
        DispatchQueue.main.async {
          self.finish(with: WebAuthSession.result(callbackUrl: callbackUrl, error: error))
        }
      }

      if options?.preferUniversalLinks == true,
        #available(iOS 17.4, *),
        let redirectUrl,
        redirectUrl.scheme == "https",
        let host = redirectUrl.host(percentEncoded: false),
        !host.isEmpty
      {
        authSession = ASWebAuthenticationSession(
          url: authUrl,
          callback: .https(host: host, path: redirectUrl.path),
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
      if #available(iOS 17.4, *) {
        authSession?.additionalHeaderFields = options?.additionalHeaderFields
      }
    }

    @discardableResult
    func open() -> Bool {
      authSession?.presentationContextProvider = presentationContextProvider
      guard authSession?.start() == true else {
        authSession = nil
        return false
      }
      return true
    }

    func dismiss() {
      let session = authSession
      session?.cancel()
      finish(with: NativeWebBrowserAuthSessionResult(type: .dismiss, url: nil, error: nil))
      DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
        _ = session
      }
    }

    static func result(callbackUrl: URL?, error: Error?) -> NativeWebBrowserAuthSessionResult {
      return NativeWebBrowserAuthSessionResult(
        type: callbackUrl != nil ? .success : .cancel,
        url: callbackUrl?.absoluteString,
        error: error?.localizedDescription
      )
    }

    private func finish(with result: NativeWebBrowserAuthSessionResult) {
      guard !didFinish else {
        return
      }
      didFinish = true
      authSession = nil
      onFinish(result)
    }
  }
#endif
