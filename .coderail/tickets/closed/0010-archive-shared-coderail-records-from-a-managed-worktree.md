---
id: "0010"
slug: "archive-shared-coderail-records-from-a-managed-worktree"
title: "Archive shared Coderail records from a managed worktree"
status: "closed"
created_at: "2026-12-03T20:36:13.612Z"
updated_at: "2026-12-04T06:52:20.605Z"
dependencies:
  - "0008"
reason: "done"
---

# Archive shared Coderail records from a managed worktree

Let a managed sparse worktree preview and apply archiving against the shared project's files and Git state.

## Tasks

1. [x] Cover archive targeting and the nested-checkout safeguard
2. [x] Use the primary checkout for shared archives

## Task details

### 1. Cover archive targeting and the nested-checkout safeguard

Exercise preview and apply from a registered sparse worktree, including an invocation from a subdirectory. Set up different HEAD and index state in the primary and invoking checkouts so the tests can distinguish which was used. Exercise an unrelated nested Git repository and retain coverage for a checkout that owns its metadata.

### 2. Use the primary checkout for shared archives

Use the discovered Coderail root for archive selection and history commands that require initialized data. Extend the apply safeguard using the managed worktree relationship from `src/work.ts`. Check the registration, shared Git repository, and discovered project before allowing cross-checkout apply. Check eligibility using primary HEAD and index, show the target checkout in the existing confirmation, and remove eligible source files in that checkout.

Validate that preview and apply agree on the target, staged or modified primary records retain existing eligibility behavior, and apply from an unrelated nested checkout fails before mutation.

## Review findings

- Archive preview and apply can read the invoking worktree's Git index after selecting the primary checkout. In an isolated Git fixture with a clean, committed primary archive record created after the sparse checkout branched, preview from the sparse checkout's `src` lists the record normally. With `GIT_INDEX_FILE` set to the invoking checkout's index, the same command reports that the clean primary file differs in the index. Git sets repository-local environment variables when invoking hooks, and archive's Git subprocesses inherit those variables even when their working directory is the primary checkout. Resolve cross-checkout identity without inherited repository-local Git settings and pin archive selection, recording, and source checks to the target checkout's own Git context. Cover preview and apply with an inherited linked-checkout Git environment and keep the existing same-checkout behavior.

## References

- [Proposal](../../plans/place-coderail-worktrees-inside-the-project/IDEA.md)
- [Archive commands](../../../src/commands/archive)
- [Archive apply implementation](../../../src/archive/apply.ts)
- [Managed worktree Git workflow](../../../src/work.ts)
- [Archive apply command tests](../../../tests/commands/archive/apply.test.ts)
- [Archive apply tests](../../../tests/archive/apply.test.ts)
