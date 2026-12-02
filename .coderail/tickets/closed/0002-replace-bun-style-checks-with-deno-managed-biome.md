---
id: "0002"
slug: "replace-bun-style-checks-with-deno-managed-biome"
title: "Replace Bun style checks with Deno-managed Biome"
status: "closed"
created_at: "2026-12-02T08:39:59.431Z"
updated_at: "2026-12-02T08:56:10.472Z"
dependencies:
  - "0001"
reason: "done"
---

# Replace Bun style checks with Deno-managed Biome

Use one frozen Deno install for local development tools and run Biome through the Deno task runner and `cr verify`. Migrate intentional suppressions and record existing style diagnostics for later cleanup.

## Tasks

1. [x] Define focused acceptance cases for the tooling migration
2. [x] Install the pinned toolchain through Deno
3. [x] Configure Biome policy and migrate intentional suppressions
4. [x] Switch cr verify and document the Deno workflow

## Task details

### 1. Define focused acceptance cases for the tooling migration

Prepare temporary inputs covering configured TypeScript formatting, a missing brace, the fallthrough exception, both intentional suppression types, unchanged import order, and excluded assets and output. Include one lint issue whose unsafe fix must stay disabled. Set up a representative source/test pair to exercise the existing `cr verify` sequence.

- **Expected outcome.** The same inputs cover read-only checks, combined check and fix, and format-only changes. Unsuppressed equivalents show that the suppressed rules stay enabled.
- **Validation.** The read-only command reports issues without writing. Combined fixing adds braces and formats the file while leaving unrelated unsafe issues for review. Format-only leaves the missing brace to the linter. The selected file runs its existing Deno rules after the style pass.

### 2. Install the pinned toolchain through Deno

Set `nodeModulesDir` to `auto`, declare the exact Biome 2.6.8 npm package in `deno.json`, update `deno.lock`, expose the local CLI through `deno task biome`, and add `/node_modules/` to `.gitignore`. Retain the locked Oxc parser version used by `oxc-walker` and its matching platform binding. Keep Mutasaurus and the other JSR packages on native JSR.

- **Expected outcome.** Deno installs local Biome and Oxc packages and launches the workspace Biome with only Deno and the system toolchain on PATH.
- **Validation.** Run `deno install --frozen` from a clean checkout and confirm the locked Biome version, an Oxc parse with the native binding, and a representative mutation check using the native JSR import. Run Deno type checking and the application suite. Repeat the established packaging and native smoke checks from ticket 0001 with the migrated dependency graph and confirm the artifacts omit Biome, Mutasaurus, and Oxc.

### 3. Configure Biome policy and migrate intentional suppressions

Set the shared policy in `biome.json` or `biome.jsonc`. Cover project TypeScript and support TSX and JSON formatting. Use four spaces, a 100-character line width, TypeScript single quotes, semicolons, trailing commas, and LF. Exclude assets, packaged files, local dependencies, and generated output. Disable import organization by default. Audit `bunfig.toml` rule by rule, including adjacent overloads, and enable verified equivalents where available. Preserve the fallthrough exception and leave `nursery/useExplicitType` off. After reviewing the rule, mark only the missing-brace fix safe. Convert the intentional non-null and control-character-regex comments to Biome suppressions with their original rationales.

- **Expected outcome.** Biome enforces the agreed style and lint policy. Deno continues to resolve imports and check types.
- **Validation.** Run the focused cases from task 1. Run `deno task biome check src tests tools` without writes and capture the resulting style baseline for future cleanup.

### 4. Switch cr verify and document the Deno workflow

Replace the Bun rule in `.coderail/config` with `deno task biome check --write` for each selected TypeScript path from the repository root, ahead of the existing Deno rules. Remove `bunfig.toml`. In the development guide, document frozen bootstrap, `deno task biome check src tests tools`, targeted `deno task biome check --write ./path/to/file.ts`, and targeted `deno task biome format --write ./path/to/file.ts`. Document import organization, fallthrough, and verified rule gaps. Explain that Biome's experimental explicit-type rule also covers some inferred parameters and variables and has no `allowExpressions` equivalent.

- **Expected outcome.** The command-line development workflow uses Deno and local Biome from setup through per-file verification. The guide records the existing style baseline and the scope of the deferred cleanup.
- **Validation.** Run `cr verify` for the representative source and test selection with Bun off PATH. Observe brace insertion before the configured Deno tests, coverage, and mutation checks. Run the documented style commands against the focused cases, including exclusions.

## References

- [Ready idea](../../plans/replace-bun-style-tooling-with-deno-managed-biome/IDEA.md)
- [Release compile prerequisite](0001-keep-coderail-release-binaries-standalone-with-local-deno-packages.md)
- [Deno configuration](../../../deno.json) and [lockfile](../../../deno.lock)
- [Existing Bun policy](../../../bunfig.toml)
- [Verification configuration](../../config)
- [Development guide](../../../docs/DEVELOPMENT.md)
- [Mutation wrapper](../../../tools/internal/mutate.ts)
- [Biome configuration](https://biomejs.dev/reference/configuration/)
- [Biome brace rule](https://biomejs.dev/linter/rules/use-block-statements/javascript/)
- [Biome explicit type rule](https://biomejs.dev/linter/rules/use-explicit-type/javascript/)
