---
id: "0003"
slug: "use-workspace-biome-for-vs-code-format-on-save"
title: "Use workspace Biome for VS Code format on save"
status: "closed"
created_at: "2026-12-02T08:40:01.693Z"
updated_at: "2026-12-02T09:02:44.739Z"
dependencies:
  - "0002"
reason: "done"
---

# Use workspace Biome for VS Code format on save

Restore format on save for TypeScript, TSX, and JSON using the official Biome extension and the pinned native executable installed by Deno.

## Tasks

1. [x] Define editor save and binary discovery checks
2. [x] Configure the workspace formatter and document setup

## Task details

### 1. Define editor save and binary discovery checks

Prepare unsaved style changes in a TypeScript file, a TSX file, and a JSON file inside the Biome scope. Include an excluded file and a non-target language to check the scope. Prepare to inspect the extension output for its server executable on a native workspace and check the package discovery route on musl Linux.

- **Expected outcome.** The checks distinguish format on save from a manual CLI invocation and identify the binary actually launched by VS Code.
- **Validation.** Save each sample. Compare eligible files with the pinned CLI's formatting, confirm the other samples stay untouched, and verify that the extension resolves the matching workspace `@biomejs/cli-*` package, including the musl variant on musl Linux.

### 2. Configure the workspace formatter and document setup

Remove the Bun Run On Save command from `.vscode/settings.json`. Set `biomejs.biome` as the language-specific formatter and enable format on save for TypeScript, TSX, and JSON. Add a workspace extension recommendation and rely on the extension's workspace package discovery. Document running `deno install --frozen` before opening the workspace and removing any user-level `biome.lsp.bin` override that points to a global installation.

- **Expected outcome.** VS Code launches the workspace's pinned native Biome executable directly through package discovery. Settings work across supported platforms without referencing Deno's internal package layout.
- **Validation.** Use the cases from task 1 with only system directories and Deno on PATH. Confirm editor output identifies the workspace binary and the three languages format on save. Verify the musl lookup against the extension's discovery logic and the installed platform package.

## References

- [Ready idea](../../plans/replace-bun-style-tooling-with-deno-managed-biome/IDEA.md)
- [Deno-managed Biome prerequisite](0002-replace-bun-style-checks-with-deno-managed-biome.md)
- [Workspace settings](../../../.vscode/settings.json)
- [Development guide](../../../docs/DEVELOPMENT.md)
- [Biome VS Code integration](https://biomejs.dev/reference/vscode/)
- [VS Code binary discovery](https://github.com/biomejs/biome-vscode/blob/main/src/locator.ts)
