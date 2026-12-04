---
id: "0011"
slug: "preserve-pending-main-changes-during-linked-worktree-merges"
title: "Preserve pending main changes during linked worktree merges"
status: "closed"
created_at: "2026-12-03T20:36:13.720Z"
updated_at: "2026-12-04T07:05:18.972Z"
dependencies:
  - "0007"
reason: "done"
---

# Preserve pending main changes during linked worktree merges

Allow compatible staged, unstaged, and untracked changes in the checkout holding local main to survive linked code integration.

## Tasks

1. [x] Cover compatible pending changes, conflicts, and post-publication recovery
2. [x] Preflight and apply a preserving fast-forward on local main

## Task details

### 1. Cover compatible pending changes, conflicts, and post-publication recovery

Use a local remote and linked checkout to exercise staged, unstaged, and untracked ticket and idea changes on main, including staged and unstaged changes to the same file. Test an incoming update that overlaps local changes, a main-only metadata commit outside the work branch history, a dirty linked checkout, and a blocker introduced after publication.

### 2. Preflight and apply a preserving fast-forward on local main

In the linked merge path, check before publication whether the intended update can preserve the primary index and worktree. Give a conflicting path when a pending edit blocks the update. Keep the selected linked checkout clean before publishing and removing it. Advance local main without changing compatible staged, unstaged, or untracked state. Recheck after publication and keep the existing synchronization and cleanup recovery path if conditions changed. Preserve fast-forward ancestry requirements and the existing in-place cleanliness requirement.

Validate that compatible metadata edits survive in their original Git state, known local blockers leave remote main and the worktree intact, and new blockers after publication produce actionable recovery instructions.

## References

- [Proposal](../../plans/place-coderail-worktrees-inside-the-project/IDEA.md)
- [Fast-forward and cleanup workflow](../../../src/work.ts)
- [Git workflow tests](../../../tests/work.test.ts)
- [Merge command tests](../../../tests/commands/work/merge.test.ts)
