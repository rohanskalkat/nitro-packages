# Working on nitro-packages

This is a Bun workspace for NitroUI ecosystem packages. `packages/` contains publishable libraries, `apps/example` is the private NitroUI consumer used for integration testing, `config/` contains shared TypeScript and formatting configuration, and `scripts/` contains release and formatting utilities.

## Commands

- Install: `bun install`
- Typecheck everything: `bun run typecheck`
- Host unit tests: `bun test`
- Prepare NitroUI metadata: `bun run prepare:example`
- Android harness: `bun run test:android`
- iOS harness: `bun run test:ios`
- Generate native bindings: `bun run specs`
- Preview package archives: `bun run release` or `bun run release --package <name>`

## Conventions

- Use the shared strict TypeScript config and avoid `any`, type assertions, and non-null assertions in new code.
- Pin `nitro-core` and `nitrogen` with `catalog:` and update both catalog entries together.
- Native modules use Nitro's `bare` environment. Commit `nitrogen/generated` after running specs.
- The example app's `ios/` and `android/` projects are permanent, user-owned native projects. `.nitro/` is generated.
- Private placeholder packages must not be published. Remove `private` only when the implementation is ready.
- Do not commit secrets, signing material, or npm tokens.
- Do not publish packages unless the user explicitly asks.
