# nitro-packages

A Bun workspace for NitroUI ecosystem packages, modeled on the package layout and release workflow in [`margelo/nitro-ui`](https://github.com/margelo/nitro-ui).

The repository is intentionally independent from the NitroUI framework repo. It uses the published NitroUI SDK for the example app and keeps community packages under `packages/`.

## Layout

```text
packages/              Publishable NitroUI packages, one directory per npm package
apps/example/          NitroUI example app used as the integration consumer
config/                Shared strict TypeScript and native formatting configuration
scripts/               Release, formatting, and repository utility scripts
.github/workflows/     CI for workspace validation
```

The root `package.json` follows NitroUI's workspace pattern:

- `packages/*` are library workspaces.
- `apps/*` are private consumer apps.
- `apps/example/Modules/*` is reserved for app-local Nitro modules.
- `workspaces.catalog` pins the exact `nitro-core` and `nitrogen` release together, matching the NitroUI SDK version in use.

## Current packages

| Package              | Status                                                                                                                                                                                         |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nitro-web-browser`  | System browser and OAuth web-authentication package for iOS 16+, macOS 13+, and Android API 26+, ported from `expo-web-browser`. Declares `nitro-compat` as a peer dependency.                 |
| `nitro-compat`       | React Native-compatible `AppState` and `Linking` primitives for NitroUI targeting iOS 16+, macOS 13+, and Android API 26+.                                                                     |
| `nitro-network-info` | Network connectivity state, reachability, IP address, and change listeners for iOS 16+, macOS 13+, and Android API 26+, ported from `expo-network`. TanStack Query `onlineManager`-compatible. |
| `nitro-store-review` | Native in-app review requests and store review page links for iOS 16+, macOS 13+, and Android API 26+, ported from `expo-store-review`. |
| `nitro-task-manager` | Persistent background task registry and execution dispatch for iOS 16+, macOS 13+, and Android API 26+, ported from `expo-task-manager`.                                                       |
| `@rohanskalkat/nitro-webview` | Native WebView component (`WKWebView` / `android.webkit.WebView`) for iOS 16+ and Android API 26+, with scheme allowlisting, paired load events, and JSON-eval support.                  |

## Example app and tests

`apps/example` runs NitroUI `0.6.1`. It owns its permanent `ios/` and `android/` projects, like a normal NitroUI app, and consumes `nitro-web-browser`, `nitro-compat`, `nitro-network-info`, and `@rohanskalkat/nitro-webview` through `workspace:*`, so new package code is exercised without publishing first.

Device tests use [`nitro-ui-harness`](https://www.npmjs.com/package/nitro-ui-harness), the same test harness style as the NitroUI repository. Test files are named `*.harness.ts` or `*.harness.tsx` and run inside the example app's Hermes runtime. The device test suites live in [compat.harness.ts](apps/example/__tests__/compat.harness.ts), [web-browser.harness.ts](apps/example/__tests__/web-browser.harness.ts), [network-info.harness.ts](apps/example/__tests__/network-info.harness.ts), and [web-view.harness.tsx](apps/example/__tests__/web-view.harness.tsx), with platform-specific browser coverage in `web-browser.ios.harness.ts` and `web-browser.android.harness.ts`. Without an explicit `--device`, the harness uses the booted iOS simulator or the only connected Android device. `apps/example/test-server` is a shared local server all harnesses may use for remote loads — keep its routes stable.

Useful commands:

```sh
bun install

# Prepare the example app's .nitro metadata after dependency or module changes
bun run prepare:example

bun run typecheck
bun test

# Device integration tests
bun run test:android
bun run test:ios

# Example development server
cd apps/example
bun run start
```

NitroUI `0.6.1` supports development on Apple Silicon macOS and x86-64 Linux or Windows. iOS builds require macOS with Xcode 27 and target iOS 16 or newer (the packages' `Package.swift` manifests also declare macOS 13 or newer for SwiftPM library consumers). Android builds require JDK 17, Android SDK 36, NDK `29.0.14206865`, CMake `3.22.1`, Python 3, and Ninja, and target Android API 26 or newer. Set `ANDROID_HOME` and add the SDK `platform-tools` to `PATH` for Android device builds. Linux and Windows hosts support Android builds only.

## Adding a package

1. Copy or rename `packages/nitro-web-browser`, or create the same minimal package shape.
2. Use a public npm-compatible package name and remove `private` when the package is ready.
3. Keep TypeScript source in `src/` and use the shared `config/tsconfig.hermes.json`.
4. For a native Nitro module, add `nitro.json`, `src/specs/<Name>.nitro.ts`, `ios/`, `android/`, and optionally `cpp/`. Use `nitro-core` and `nitrogen` through `catalog:` so they stay pinned together. If your native package depends on another native workspace package (such as `nitro-web-browser` depending on `nitro-compat`), declare it in `peerDependencies` (with `workspace:*` in `devDependencies`) because `nitro-ui-cli` only autolinks direct dependencies of the consuming app.
5. Run `bun run specs` after changing a Nitro spec and commit the generated `nitrogen/generated` files.
6. Add the package to `apps/example` with `workspace:*` and cover its behavior with a harness test where practical.
7. Run `bun install`, `bun run prepare:example`, and `bun run typecheck`.

Native packages should follow NitroUI's bare-module model: `environment: "bare"` in `nitro.json`, Swift and Kotlin implementations, generated bindings committed, and Android dependencies in the module's `android/build.gradle` or `android/nitro-ui.gradle`.

## Releasing

`scripts/release.ts` is adapted from NitroUI's package staging approach. It:

- scans publishable packages in `packages/*` and skips private placeholders,
- copies package source plus standard native inputs (`Package.swift`, `ios/`, `android/`, `cpp`, `nitrogen/generated`, and `nitro.json`) when present,
- resolves `workspace:*` and `catalog:` dependency ranges to exact versions,
- removes development-only manifest fields,
- adds repository metadata when an `origin` remote exists,
- packs reproducible `.tgz` archives into `.release/`,
- publishes and verifies npm integrity checksums when asked.

Private packages are never selected. Versions can be independent: edit a package's `version`, then pack or publish only that package. A shared version can be prepared across the selected publishable packages with `--version`.

Preview archives:

```sh
bun run release
bun run release --package nitro-compat
bun run release --package nitro-web-browser
```

Prepare a coordinated or single-package version bump (run before committing and landing the release commit; `scripts/release.ts` rejects combining `--version` with `--publish` in one invocation):

```sh
bun run release --version 0.1.0
bun run release --package nitro-compat --version 0.1.0
```

Publish already-versioned packages from a clean release checkout:

```sh
bun run release --publish
bun run release --verify
```

Publish one package:

```sh
bun run release --package nitro-compat --publish
bun run release --package nitro-web-browser --publish
```

Publishing requires npm authentication in the environment. Unlike the NitroUI framework release script, this repository does not hard-code a maintainer, require a Mac, or build Hermes compiler packages. If a package later needs binary artifacts or trusted publishing, add a package-specific workflow instead of putting those requirements in the generic script.

Use an npm organization or unscoped package names consistently. Do not publish packages unless the user explicitly asks.
