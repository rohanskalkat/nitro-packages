# nitro-web-browser

System browser and web authentication sessions for NitroUI, ported from the native-relevant parts of `expo-web-browser`.

The package is intentionally `private` until the native browser implementation lands and passes the validation matrix. Do not publish it yet.

## Porting baseline

- Upstream package: `expo-web-browser@58.1.0`
- Upstream tag: `expo-web-browser@58.1.0`
- Upstream revision: `328760b60ba9c0bb82eb75b6e492a7702b5b0338`
- Target platforms: iOS 16+ and Android API 26+

The port adapts upstream TypeScript, Swift, Kotlin, and test cases where they are meaningful in NitroUI. It intentionally excludes React Native and Expo Modules runtime glue, Expo config plugins, Expo-specific build scaffolding, and the upstream web implementation.

## Architecture

The public API follows Expo's browser and authentication session shape. Android authentication logic depends on two small compatibility seams shaped like the limited parts of React Native `Linking` and `AppState` used by upstream. Their initial implementation uses NitroUI activity lifecycle integration and a package-owned redirect activity. The seams are isolated so future first-class NitroUI linking and lifecycle APIs can replace them without rewriting the ported browser logic.

## Attribution

Substantial portions are adapted from Expo's MIT-licensed `expo-web-browser` package. Copyright notices are retained in the repository license and adapted source files.
