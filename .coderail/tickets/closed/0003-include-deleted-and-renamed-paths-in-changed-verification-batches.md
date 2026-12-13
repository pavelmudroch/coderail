---
id: "0003"
slug: "include-deleted-and-renamed-paths-in-changed-verification-batches"
title: "Include deleted and renamed paths in changed verification batches"
status: "closed"
created_at: "2026-12-13T20:13:09.138Z"
updated_at: "2026-12-13T20:33:03.429Z"
dependencies:
  - "0002"
reason: "done"
---

# Include deleted and renamed paths in changed verification batches

Let batch checks react when Git reports a deletion or rename. Keep classic checks scoped to files that can be checked in the current checkout.

## Tasks

1. [x] Specify deletion and rename behavior in selection and CLI tests
2. [x] Return paths and deletion status from Git selection
3. [x] Apply deletion status when running rules

## Task details

### 1. Specify deletion and rename behavior in selection and CLI tests

Use real temporary Git repositories to exercise a deletion-only change and a rename. Expect the batch suffix to contain the deleted path or both rename paths, and expect only the new rename path to reach classic rules. Cover stable ordering and deduplication when explicit and changed selections overlap. Confirm an explicit missing path remains a selection error and existing untracked-file and managed-worktree selection still work.

### 2. Return paths and deletion status from Git selection

Return project-relative selected paths with deletion status. Read both paths from NUL-delimited rename records, representing the old path as deleted and the new path as added. Preserve the existing treatment of copies, untracked files, project boundaries, and explicit missing paths. Include Git-reported deleted paths even when their parent directory is gone. Keep selection stable and deduplicated. Confirm selection tests exercise deleted paths, rename pairs, and existing explicit paths.

### 3. Apply deletion status when running rules

Pass selection records through the verification command. Exclude deleted paths from classic matching and hook eligibility for classic-only work. Include them in batch matching, argument collection, and dry output, and make a deletion-only batch eligible for hooks. Use the existing managed worktree as the execution root. Update the documented `--changed` behavior and confirm the CLI tests show both rename paths in the batch, only the new path in classic checks, and an error for an explicitly supplied missing path.

## References

- [Ready idea](../../plans/design-fast-verification-feedback-for-agents/support-ordered-classic-and-batch-verification-rules/IDEA.md)
- [Mixed batch rules](0002-run-batch-verification-rules-alongside-classic-rules.md)
- [Path selection](../../../src/commands/verify/select-files.ts) and [selection tests](../../../tests/commands/verify/select-files.test.ts)
- [Rule execution](../../../src/commands/verify/run-checks.ts), [verification command](../../../src/commands/verify.ts), and [CLI tests](../../../tests/commands/verify.test.ts)
- [Command documentation](../../../docs/COMMANDS.md)
