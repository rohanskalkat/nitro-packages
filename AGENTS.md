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
- Do not create task-specific ADRs, design documents, or other one-off Markdown files unless the user explicitly asks. Capture essential decisions in the relevant package README or code comments instead.

## Chunked implementation workflow

After each implementation chunk is completed:

1. Run read-only review subagents for correctness, code quality, simplification, and adherence to repository conventions. Reviewers must not edit files; the primary agent applies fixes.
2. Fix every substantive issue they find, or explicitly explain why a finding is not applicable.
3. Run the relevant verification commands, including tests, typecheck, and lint when a lint command exists for the changed area.
4. Fix any verification failures.
5. Review the final diff and generate a concise commit message.
6. Commit the chunk without any co-author trailer or mention of a co-author. Do not push unless the user explicitly asks.
