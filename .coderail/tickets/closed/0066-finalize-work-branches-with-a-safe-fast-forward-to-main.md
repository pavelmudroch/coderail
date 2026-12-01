---
id: "0066"
slug: "finalize-work-branches-with-a-safe-fast-forward-to-main"
title: "Finalize work branches with a safe fast-forward to main"
status: "closed"
created_at: "2026-12-01T11:28:23.892Z"
updated_at: "2026-12-01T12:00:49.309Z"
dependencies:
  - "0065"
reason: "done"
---

# Finalize work branches with a safe fast-forward to main

Add `cr work merge` to publish a work branch's original commits to `main` and complete branch cleanup using Git and the caller's existing authentication.

## Tasks

1. [x] Cover finalization with temporary Git repositories
2. [x] Validate and publish the main result
3. [x] Sync local main and clean up work branches safely
4. [x] Expose the merge command and document completion and recovery

## Task details

### 1. Cover finalization with temporary Git repositories

Create work module and CLI scenarios with a disposable bare `origin` and local checkouts. Cover matching published and unpublished work, already-integrated work, mismatched published tips, divergent target history, a rejected push, and a remote work branch update before deletion. Exercise safe catch-up, local-only main commits, main checked out in another worktree, and ineligible starting checkouts.

Expected outcome:

- Assertions inspect ref IDs and checkouts to distinguish pre-push failures, successful finalization, and partial success. An injected cleanup failure can be retried from the work branch without republishing.

Validation:

- Use deterministic hooks or Git fixtures to reproduce rejection and concurrent updates. Run the focused work module and command tests with local remotes.

### 2. Validate and publish the main result

Implement Git preflight and integration in `src/work.ts`. Require a clean work branch, fetch `origin/main`, and check any published work tip against the local tip. Use the fetched main tip if it already contains the work commit. Otherwise require a fast-forward to the work commit and push that commit to `main` with a normal Git push. Before pushing, ensure local `main` can reach the intended result by a fast-forward or is already there, and reject a separate worktree holding `main`.

Expected outcome:

- Published commits retain their original IDs. Work that has already landed can proceed to cleanup. A validation failure or rejected push preserves both work branch refs where present.
- Diagnostics identify the blocking condition, including local main commits outside the intended result or a separate main worktree.

Validation:

- The preflight, fast-forward, already-integrated, and rejection cases from task 1 pass. Compare the published ref with the expected original commit.

### 3. Sync local main and clean up work branches safely

After confirming the published target contains the local work tip and the observed remote work tip, when present, synchronize local `main` and remove eligible work refs. Tie remote deletion to the observed work tip so a concurrent update survives. Keep the Git operations and recovery state in the work module.

Expected outcome:

- Full success leaves local `main` checked out at the published result and removes the local and, when present, remote work branches.
- A failure after publication identifies outstanding steps and preserves recovery options. A retained work branch can be used to retry cleanup once the blocker is resolved.

Validation:

- The checkout, catch-up, cleanup race, and retry cases from task 1 pass. The concurrent remote work tip survives and the CLI can report the outstanding cleanup.

### 4. Expose the merge command and document completion and recovery

Add the merge handler under `src/commands/work/` and register it in the parent work command. Handle help, unexpected arguments, and success or partial-success output in the handler. Document prerequisites, already-integrated behavior, and recovery in the command reference.

Expected outcome:

- `cr work merge` uses normal Git authentication and supports workflows with or without a GitHub PR.
- The command distinguishes full success from an integrated result with outstanding cleanup and tells the caller what remains.

Validation:

- Exercise CLI dispatch and reporting against the temporary repositories in task 1.
- With an authorized disposable GitHub repository and an existing open PR, run a successful direct fast-forward and confirm GitHub reports the PR as merged. Record the observed state and matching commit ID.

The local bare-remote fixtures confirmed that the original work commit reached
`main` under the same object ID. In a manual test, the user confirmed that
GitHub marked the open PR as merged after the work was merged into `main` and
`main` was pushed.

## Review findings

- The worktree guard only sees the `branch` rows in `git worktree list`.
  Git still reserves the source branch during an interactive rebase even
  though the worktree is listed as detached. A linked worktree with a paused
  rebase of `main` therefore allows the initial push, then causes
  `git switch main` to fail. The same guard before local cleanup allows
  `update-ref -d` to remove a work ref reserved by a linked worktree rebase.
  Honor these reservations before publishing or deleting the ref. Add a
  disposable-worktree regression proving remote main stays unchanged when
  Git already considers local `main` in use.
- If the post-push fetch fails or confirms that the work is absent from
  `origin/main`, the CLI still opens with “was integrated into origin/main”
  and prints the attempted commit. Report unconfirmed or missing integration
  distinctly from confirmed integration with cleanup pending. Keep the
  retained-branch recovery path and cover the distinction using the existing
  remote rollback fixture or an equivalent CLI case.

The linked-worktree regressions confirmed that reserved local refs are
preserved. The rollback and missing-ref regressions confirmed that the
command preserves both work refs and reports unconfirmed integration.

## References

- [Ready idea](../../plans/work-branch-review-base-and-finalization/IDEA.md)
- [Work Git operations](../../../src/work.ts)
- [Work command dispatch](../../../src/commands/work.ts)
- [Existing subcommand pattern](../../../src/commands/work/start.ts)
- [Work CLI tests](../../../tests/commands/work.test.ts)
- [Command reference](../../../docs/COMMANDS.md)
- [0065 — Keep work review ranges and pull requests based on main](./0065-keep-work-review-ranges-and-pull-requests-based-on-main.md)
