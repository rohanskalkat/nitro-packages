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

| Package | Status |
| --- | --- |
| `nitro-web-browser` | System browser and OAuth web-authentication package ported from `expo-web-browser`. |
| `nitro-compat` | React Native-compatible `AppState` and `Linking` primitives for NitroUI. |

## Example app and tests

`apps/example` was scaffolded with `create-nitro-ui@0.3.0`. It owns its permanent `ios/` and `android/` projects, like a normal NitroUI app. It already consumes `nitro-web-browser` through `workspace:*`, so new package code is exercised without publishing first.

Device tests use [`nitro-ui-harness`](https://www.npmjs.com/package/nitro-ui-harness), the same test harness style as the NitroUI repository. Test files are named `*.harness.ts` or `*.harness.tsx` and run inside the example app's Hermes runtime. The browser package tests are in [web-browser.harness.ts](apps/example/__tests__/web-browser.harness.ts), with platform-specific coverage beside it. Without an explicit `--device`, the harness uses the booted iOS simulator or the only connected Android device.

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

NitroUI 0.3.0 supports development on Apple Silicon macOS and x86-64 Linux or Windows. iOS builds require macOS with Xcode 27 and target iOS 16 or newer. Android builds require JDK 17, Android SDK 36, NDK `29.0.14206865`, CMake `3.22.1`, Python 3, and Ninja, and target Android API 26 or newer. Set `ANDROID_HOME` and add the SDK `platform-tools` to `PATH` for Android device builds. Linux and Windows hosts support Android builds only.

## Adding a package

1. Copy or rename `packages/nitro-web-browser`, or create the same minimal package shape.
2. Use a public npm-compatible package name and remove `private` when the package is ready.
3. Keep TypeScript source in `src/` and use the shared `config/tsconfig.hermes.json`.
4. For a native Nitro module, add `nitro.json`, `src/<Name>.nitro.ts`, `ios/`, `android/`, and optionally `cpp/`. Use `nitro-core` and `nitrogen` through `catalog:` so they stay pinned together.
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
bun run release --package nitro-web-browser
```

Prepare a coordinated version bump:

```sh
bun run release --version 0.1.0
```

Publish already-versioned packages from a clean release checkout:

```sh
bun run release --publish
bun run release --verify
```

Publish one package:

```sh
bun run release --package nitro-web-browser --publish
```

Publishing requires npm authentication in the environment. Unlike the NitroUI framework release script, this repository does not hard-code a maintainer, require a Mac, or build Hermes compiler packages. If a package later needs binary artifacts or trusted publishing, add a package-specific workflow instead of putting those requirements in the generic script.

Use an npm organization or unscoped package names consistently. Do not publish packages unless the user explicitly asks.
