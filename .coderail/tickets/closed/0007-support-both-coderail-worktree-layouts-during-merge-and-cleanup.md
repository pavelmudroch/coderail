---
id: "0007"
slug: "support-both-coderail-worktree-layouts-during-merge-and-cleanup"
title: "Support both Coderail worktree layouts during merge and cleanup"
status: "closed"
created_at: "2026-12-03T20:36:08.401Z"
updated_at: "2026-12-03T21:19:10.697Z"
dependencies: []
reason: "done"
---

# Support both Coderail worktree layouts during merge and cleanup

Let existing sibling worktrees finish in place while making project-local worktrees eligible for the same merge and cleanup workflow.

## Tasks

1. [x] Cover both layouts and cleanup retries with Git fixtures
2. [x] Resolve and validate managed worktrees from Git registrations

## Task details

### 1. Cover both layouts and cleanup retries with Git fixtures

Exercise sole-candidate selection, explicit slug selection, and multiple candidates across the sibling and project-local layouts. Use fixtures with an attached Coderail branch, then vary the registered path, branch, tip, and repository identity. Cover cleanup by slug and expected commit after Git has already removed the registration, including a reused path and an unrelated checkout.

### 2. Resolve and validate managed worktrees from Git registrations

In `src/work.ts`, recognize both `<primary>.worktrees/<slug>` and `<primary>/.coderail/worktrees/<slug>`. Require the expected attached branch, canonical path, common Git directory, and tip before cleanup. Use the actual registered path for validation and recovery output. For retries with no registration, validate the original expected commit against the published result and preserve any ambiguous or occupied path. Retain the interactive and non-interactive selection behavior and keep legacy registrations in place.

Validate by merging and removing a worktree in each layout and by retrying cleanup after registration removal. Changed or unrelated checkouts must survive, and recovery must refuse a changed work ref.

## Review findings

- Recovery still carries the original path when publication moves a checkout between supported layouts. In `src/work.ts`, the second validation correctly refuses to remove the relocated checkout, but the incomplete result in the catch block retains the stale path. The CLI then labels the old location as the linked checkout while the validation error identifies the new location. Report the actual unambiguous registration in recovery without replacing the initial path used as the cleanup guard. After removal succeeds, omit the linked checkout location from any subsequent ref or config cleanup error. Extend the existing move and config-lock fixtures to verify the reported path or its absence.

## References

- [Proposal](../../plans/place-coderail-worktrees-inside-the-project/IDEA.md)
- [Worktree Git workflow](../../../src/work.ts)
- [Merge command](../../../src/commands/work/merge.ts)
- [Git workflow tests](../../../tests/work.test.ts)
- [Merge command tests](../../../tests/commands/work/merge.test.ts)
- [Existing linked merge ticket](../closed/0006-merge-and-clean-up-linked-coderail-worktrees-from-main.md)
