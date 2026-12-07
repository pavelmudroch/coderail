---
id: "0018"
slug: "prune-empty-source-directories-after-archive-apply"
title: "Prune empty source directories after archive apply"
status: "closed"
created_at: "2026-12-07T13:20:15.271Z"
updated_at: "2026-12-07T13:30:52.640Z"
dependencies: []
reason: "done"
---

# Prune empty source directories after archive apply

After `cr archive apply` removes the source files for a batch, prune empty parent directories in the target checkout. Keep `.coderail/plans/` and `.coderail/tickets/` as the cleanup boundaries.

## Tasks

1. [x] Add archive apply tests for directory cleanup
2. [x] Prune empty source directories after successful file removal
3. [x] Document directory cleanup in the archive command guide

## Task details

### 1. Add archive apply tests for directory cleanup

Extend the archive apply tests with temporary checkouts that exercise directory cleanup through the existing apply entry point.

- Verify that nested plan artifact directories and their plan directory disappear when emptied. Verify that `tickets/closed/` disappears when its last ticket is archived.
- Verify that both boundary directories stay, along with an unrelated empty directory and a candidate directory that still contains an ignored entry or an unrelated empty child.
- Verify that a failed source-file deletion leaves the parent directories available for rollback and restores the original files.
- Simulate a candidate disappearing or gaining an entry during cleanup. Verify that apply succeeds and any new entry survives. Simulate an unexpected cleanup failure and verify that it emits a warning while the batch remains recorded and the archived files remain removed.

The new cleanup assertions should fail against the current implementation and pass once cleanup is implemented.

### 2. Prune empty source directories after successful file removal

Run cleanup in the target checkout after the existing source-file deletion loop completes successfully, outside its rollback path. Derive and deduplicate candidates from the parents of files deleted by this batch. Stop before reaching `.coderail/plans/` or `.coderail/tickets/`. Process candidates deepest first so an emptied child can make its parent eligible.

Verify each candidate is a real directory at the expected location within the checkout and skip symlinks or redirected paths. Check for remaining entries and use non-recursive removal so a directory that gains an entry is preserved. Skip candidates that are already gone or have gained entries. Warn on unexpected filesystem errors and continue cleanup. Keep the successful batch result and its file path list intact.

Run the archive apply tests covering successful cleanup, retained content, and rollback.

### 3. Document directory cleanup in the archive command guide

Describe the cleanup order, the two preserved boundary directories, and when `tickets/closed/` can be removed. Explain that cleanup is limited to ancestors of files deleted by the batch and that unexpected directory cleanup errors are reported as warnings. Check that the guide matches the tested behavior.

## References

- [Archive apply and rollback](../../../src/archive/apply.ts)
- [Archive source selection](../../../src/archive/selection.ts)
- [Archive apply tests](../../../tests/archive/apply.test.ts)
- [Ticket close recreates the closed directory](../../../src/commands/ticket/close.ts)
- [Archive command guide](../../../docs/COMMANDS.md)
