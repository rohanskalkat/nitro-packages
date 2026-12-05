# Contributing

## Setup

Use Bun. From the repository root:

```sh
bun install
bun run prepare:example
bun run typecheck
bun test
```

The example app owns `apps/example/ios` and `apps/example/android`. Do not edit generated `.nitro/` metadata; run `bun run prepare:example` after changing dependencies, module configuration, or Nitro specs.

## Package rules

- Keep publishable packages in `packages/<name>`.
- Keep the example app private in `apps/example`.
- Pin `nitro-core` and `nitrogen` through the root workspace catalog.
- Commit generated Nitrogen bindings for native modules.
- Exercise public package APIs from the example app when practical.
- Use `*.harness.ts` or `*.harness.tsx` for tests that need native code or the Hermes runtime.
- Keep credentials, keystores, signing identities, and local environment files out of the repository.

## Validation

Run the checks that match the change:

- TypeScript package or example change: `bun run typecheck`.
- JavaScript runtime behavior: `bun test` for host tests and `bun run test:android` or `bun run test:ios` for native integration behavior.
- Nitro spec change: `bun run specs`, then typecheck and rebuild the affected platform.
- Packaging change: `bun run release --package <name>` and inspect the archive in `.release/`.

Do not publish packages unless the user explicitly asks.
