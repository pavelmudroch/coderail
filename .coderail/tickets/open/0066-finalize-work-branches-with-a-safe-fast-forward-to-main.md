---
id: "0066"
slug: "finalize-work-branches-with-a-safe-fast-forward-to-main"
title: "Finalize work branches with a safe fast-forward to main"
status: "open"
created_at: "2026-12-01T11:28:23.892Z"
updated_at: "2026-12-01T11:28:23.892Z"
dependencies:
  - "0065"
---

# Finalize work branches with a safe fast-forward to main

Add `cr work merge` to publish a work branch's original commits to `main` and complete branch cleanup using Git and the caller's existing authentication.

## Tasks

1. [ ] Cover finalization with temporary Git repositories
2. [ ] Validate and publish the main result
3. [ ] Sync local main and clean up work branches safely
4. [ ] Expose the merge command and document completion and recovery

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

## References

- [Ready idea](../../plans/work-branch-review-base-and-finalization/IDEA.md)
- [Work Git operations](../../../src/work.ts)
- [Work command dispatch](../../../src/commands/work.ts)
- [Existing subcommand pattern](../../../src/commands/work/start.ts)
- [Work CLI tests](../../../tests/commands/work.test.ts)
- [Command reference](../../../docs/COMMANDS.md)
- [0065 — Keep work review ranges and pull requests based on main](./0065-keep-work-review-ranges-and-pull-requests-based-on-main.md)
