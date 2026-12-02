# Developing CodeRail

[User guide](../README.md) · [Release and packaging guide](RELEASING.md)

## Table of contents

- [Runtime and tooling](#runtime-and-tooling)
- [Style commands and configuration](#style-commands-and-configuration)
- [VS Code](#vs-code)
- [Lint rules and compatibility](#lint-rules-and-compatibility)
- [Application checks](#application-checks)
- [Existing style violations and CI](#existing-style-violations-and-ci)

## Runtime and tooling

Deno manages dependencies, type checking, tests, coverage, mutation testing, and compilation.
From the repository root, install the locked toolchain and confirm the Biome version.

```sh
deno install --frozen
deno task biome --version
```

Deno installs Biome 2.6.8 and Oxc with their native binaries in the workspace's `node_modules`.
Mutasaurus and the other JSR packages resolve through Deno's JSR support. The development workflow
requires Deno and system tools. Shipped Coderail binaries embed the application dependencies.

## Style commands and configuration

| Command | Purpose |
| --- | --- |
| `deno task biome check src tests tools` | Check formatting and lint without writing files |
| `deno task biome check --write ./path/to/file.ts` | Format and apply safe lint fixes, including missing braces |
| `deno task biome format --write ./path/to/file.ts` | Format without applying lint fixes |

Biome covers TypeScript, TSX, and JSON. It uses four spaces, a 100-character line width, LF newlines,
and single quotes, semicolons, and trailing commas for TypeScript.
Assets, local dependencies, and build, packaging, coverage, and mutation outputs are excluded.
Import organization is disabled to preserve declaration and specifier order. [Biome configuration](../biome.json)

The `useBlockStatements` rule requires braces for control-flow bodies. The project overrides
Biome's default fix classification for this rule so `check --write` inserts braces. Other unsafe
fixes require explicit opt-in. [Biome's brace rule](https://biomejs.dev/linter/rules/use-block-statements/javascript/)

## VS Code

Run `deno install --frozen` from the repository root before opening the workspace. Install the
recommended Biome extension (`biomejs.biome`) to format TypeScript, TSX, and JSON on save.
Remove any user-level `biome.lsp.bin` setting that points to a global installation so the
extension finds the pinned native executable in the workspace packages.
[Biome's VS Code extension](https://biomejs.dev/reference/vscode/)

## Lint rules and compatibility

Biome uses its recommended rules with explicit errors for `any`, unused code, restricted-name
shadowing, sparse arrays, non-null assertions, banned types, empty interfaces, adjacent overloads,
inner declarations, invalid built-in instantiation, and async functions without `await`.
`useImportType` checks type-only imports. The fallthrough rule is disabled to preserve intentional
switch fallthrough. Warnings from the recommended rules are reported alongside errors.
[Biome's rule mappings](https://biomejs.dev/linter/javascript/sources/)

The adjacent-overload rule catches separated interface method signatures. Biome 2.6.8 leaves
separated top-level `export declare function` signatures unreported.

Deno's type checker remains authoritative for globals and for resolving the import map, JSR
specifiers, and URLs. Automated explicit return-type enforcement is deferred. Biome 2.6.8's
experimental `useExplicitReturnType` reports contextually typed object methods and getters that the
previous rule allowed, even with `allowExpressions` enabled. The broader experimental
`useExplicitType` also checks some inferred parameters and variables and has no
`allowExpressions` option. [Biome's explicit return-type rule](https://biomejs.dev/linter/rules/use-explicit-return-type/javascript/) ·
[Biome's explicit type rule](https://biomejs.dev/linter/rules/use-explicit-type/javascript/)

Use `biome-ignore lint/style/noNonNullAssertion: <reason>` for intentional non-null assertions and
`biome-ignore lint/suspicious/noControlCharactersInRegex: <reason>` for intentional control
characters in regular expressions.

## Application checks

Run application checks with Deno:

```sh
deno check src tests tools
deno test -A
```

The repository's `.coderail/config` runs Biome's combined lint and format fix from the repository
root for each selected TypeScript file, ahead of the Deno rules.
Source-file test and coverage checks require the corresponding test file;
application test-file test, coverage, and mutation checks require the corresponding
source. Maintainer-tool tests under `tests/tools/` have a separate test rule that
does not require a corresponding application source file.
Type-only modules do not need runtime tests that assert empty exports, or runtime
helpers added solely for coverage. Keep meaningful behavioral tests and follow
the configured checks; do not weaken coverage thresholds to hide failures.

## Existing style violations and CI

The migration limits formatting fixes to files touched by the suppression updates. The read-only
check of `src`, `tests`, and `tools` reported 76 formatting diagnostics and 12 lint errors across
276 files, plus 52 warnings and 72 informational diagnostics. Whole-tree cleanup is deferred.
GitHub Actions workflows build and smoke-check stable and canary release packages. There is no
dedicated pull-request workflow for application tests and style checks.
