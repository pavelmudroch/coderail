---
title: "Replace Bun style tooling with Deno-managed Biome"
status: "archived"
---

## Outcome

Remove Bun from Coderail's development workflow. Deno owns dependency installation,
type checking, testing, coverage, mutation testing, and compilation. Biome owns
formatting and linting. Developers can install the local tools with Deno and run them
without Bun, a separate Node.js installation, npm, or a global Biome installation.
IDE integrations use the workspace's pinned native Biome binary. The installed
Coderail CLI continues to ship as a standalone executable.

## Scope

- Migrate the tooling and convert intentional lint suppressions. Defer the whole-tree
  style cleanup.
- Keep JSR dependencies on native JSR, including Mutasaurus. Deno places packages
  that use npm distribution, including Biome, Oxc, and their native binaries,
  under local `node_modules`.

## Design

- Keep `deno.json` and `deno.lock` as the dependency sources. Declare an exact Biome
  version in the imports and use `"nodeModulesDir": "auto"`. Run
  `deno install --frozen` to bootstrap local packages and explicitly ignore
  `/node_modules/` in Git. Keep the existing Oxc pin used by `oxc-walker` and its
  platform-specific binding.
- Put shared formatting and lint policy in `biome.json` or `biome.jsonc`. Keep four
  spaces, 100 columns, single quotes for TypeScript, semicolons, trailing commas,
  LF, and required control-flow braces. Include project TypeScript and preserve
  format-on-save for TypeScript, TSX, and JSON. Exclude assets, packaged files, and
  generated output. Leave import organization off by default to avoid declaration
  reordering. The current Bun config enables sorting while the development guide
  describes it as disabled, so document the chosen Biome behavior explicitly.
- Expose the local CLI through `deno task biome`. Use `deno task biome check src tests
  tools` for a read-only check, `deno task biome check --write ./path/to/file.ts`
  for formatting and supported lint fixes, and `deno task biome format --write
  ./path/to/file.ts` for formatting alone. Update `.coderail/config` to run the combined
  check and fix for each selected TypeScript file from the repository root, followed
  by its existing Deno rules. Remove `bunfig.toml` and update the development
  instructions with the local bootstrap and commands.
- In `.vscode/settings.json`, replace the Run On Save command with the official
  Biome extension as the formatter for TypeScript, TSX, and JSON. Keep that
  format-on-save scope. Recommend `biomejs.biome` in the workspace. Use its
  workspace package discovery to find the native `@biomejs/cli-*` executable
  through the local `@biomejs/biome` package. Document that developers should
  install dependencies with Deno before opening the workspace and remove any
  user-level `biome.lsp.bin` override that points to a global installation.
  Workspace settings should avoid platform-specific paths into Deno's internal
  package layout. IDE launch uses the native executable directly.
- Map current lint rules to verified Biome equivalents where available and document
  meaningful rule gaps. Deno remains authoritative for import-map resolution and
  type checking. Preserve the fallthrough exception. Convert intentional
  non-null and control-character-regex suppressions to their Biome equivalents.
  Biome 2.6.8 classifies the brace fix as unsafe by default. Allow that specific fix
  after review so `cr verify` still inserts braces without enabling other unsafe
  edits. Leave `nursery/useExplicitType` off initially and document the gap in
  automated return-type enforcement. The experimental rule also requires type
  annotations on some inferred parameters and variables, with no Bun-style
  `allowExpressions` option. Audit adjacent-overload enforcement and other Bun
  rules for equivalent Biome behavior.
- Preserve the development and release boundary. Use `--node-modules-dir=none
  --exclude-unused-npm` with the production compiler in
  `tools/internal/package-build.ts` and the compiled runtime probe in
  `tools/internal/smoke-package.ts`. Check the analogous compile in the opt-in
  packaging acceptance test. Keep npm packages reachable from the application
  graph available to the executable. Verify on a representative native build and
  a different target through the established packaging checks.

## Evidence

- On Apple Silicon macOS with Deno 2.9.8, a disposable fixture using the cached
  Biome 2.6.8, Mutasaurus 0.1.5, and Oxc 0.153.0 successfully created local npm
  packages and ran Biome with Node.js and Bun off PATH. Oxc returned zero parse
  errors, and the current mutation wrapper generated and killed one mutant with
  the native JSR import. The JSR package itself was absent from `node_modules`.
- The installed VS Code Biome extension (3.8.1) locates the platform binary by
  resolving from the workspace package. Repeating that lookup with VS Code's
  bundled runtime found and launched the Deno-installed Biome 2.6.8 native
  binary with only system directories on PATH. The editor format-on-save flow
  remains an implementation check.
- A disposable Biome fixture confirmed that a per-rule safe fix inserts braces
  and that `check --write` also applies formatting. A separate fixture confirmed
  that `nursery/useExplicitType` reports a missing function return type.
- A read-only comparison across the 276 tracked TypeScript files under `src`,
  `tests`, and `tools` found three existing Bun formatting errors. A prototype
  Biome config reported 78 formatting diagnostics, 32 other lint diagnostics
  that include the legacy suppressions, and 478 `useExplicitType` diagnostics
  (427 in tests). The counts describe the prototype, whose policy still needs
  final review.
- A disposable Deno compile with one npm import embedded about 90 MB of local
  dependencies in auto mode. With the proposed compiler flags, the compiler
  embedded only the imported package, about 316 KB of payload, and the binary ran.
  This probe used a fixture, so the real package build is an implementation check.
- A full project install from the sandbox cache could not resolve the locked
  `decode-named-character-reference@1.3.0`, and the shell could not reach npm.
  The isolated probes reused cached dependencies.

## Verification expectations

- From a clean checkout, bootstrap with the frozen lockfile and run the pinned
  Biome with only Deno on top of the system toolchain. Confirm the local Biome and
  Oxc install and the native JSR Mutasaurus import.
- Exercise the formatter, lint errors, targeted fixes, and intentional suppressions.
  Verify that a selected source or test file still goes through its configured
  Deno checks. In VS Code, confirm the language server selects the workspace's
  native Biome executable and the formatter runs on save for TypeScript, TSX, and
  JSON. Check Linux package discovery against the extension's musl binary lookup.
  Confirm excluded files stay out of the style commands and capture pre-existing
  whole-tree style diagnostics.
- Run Deno type checking, application tests, and a representative mutation check.
  Exercise release packaging and native smoke tests, confirming the artifacts
  still run standalone and exclude Biome, Mutasaurus, and Oxc.

## References

- [Deno dependency management](https://docs.deno.com/runtime/packages/)
- [Deno task command resolution](https://docs.deno.com/runtime/reference/cli/task/)
- [Deno compile options](https://docs.deno.com/runtime/reference/cli/compile/)
- [Biome configuration](https://biomejs.dev/reference/configuration/)
- [Biome VS Code integration](https://biomejs.dev/reference/vscode/)
- [Biome VS Code binary discovery](https://github.com/biomejs/biome-vscode/blob/main/src/locator.ts)
- [Biome block statement rule](https://biomejs.dev/linter/rules/use-block-statements/javascript/)
- [Biome explicit type rule](https://biomejs.dev/linter/rules/use-explicit-type/javascript/)
