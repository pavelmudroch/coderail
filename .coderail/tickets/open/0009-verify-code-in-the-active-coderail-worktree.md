---
id: "0009"
slug: "verify-code-in-the-active-coderail-worktree"
title: "Verify code in the active Coderail worktree"
status: "open"
created_at: "2026-12-03T20:36:13.503Z"
updated_at: "2026-12-03T20:36:13.503Z"
dependencies:
  - "0008"
---

# Verify code in the active Coderail worktree

Load verification rules from the shared project and run verification against the code in the active checkout.

## Tasks

1. [ ] Cover shared rules and checkout-local verification
2. [ ] Use the active checkout for file selection and command execution

## Task details

### 1. Cover shared rules and checkout-local verification

Add fixtures with distinct primary and sparse worktree edits. Exercise `--changed`, explicit paths from a subdirectory, `--cwd`, and a root-relative rule such as `src/**`. Record the working directory of checks and pre/post hooks. Verify that project-wide directory traversal from the primary checkout skips nested managed checkouts.

### 2. Use the active checkout for file selection and command execution

Keep configuration lookup at the discovered metadata root. For a managed sparse worktree, use the invoking checkout root for changed-file discovery, rule-relative paths, and execution of checks and hooks. Resolve explicit relative inputs from the effective working directory. Exclude the reserved worktree area from a project-wide walk in the primary checkout and preserve existing behavior for ordinary initialized projects.

Validate that checks see the sparse checkout's code changes and receive checkout-relative paths. Project-wide verification from the primary checkout must cover its own files once.

## References

- [Proposal](../../plans/place-coderail-worktrees-inside-the-project/IDEA.md)
- [Verify command](../../../src/commands/verify.ts)
- [File selection](../../../src/commands/verify/select-files.ts)
- [Verification command tests](../../../tests/commands/verify.test.ts)
- [File selection tests](../../../tests/commands/verify/select-files.test.ts)
