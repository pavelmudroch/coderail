---
title: "Work branch review base and finalization"
status: "archived"
---

## Intended outcome

Keep the committed review range stable when a work branch is published.
Explore `cr work merge` to fast-forward the integration branch, preserve the
original commit IDs so GitHub can recognize the PR as merged, and remove the
local and origin work branches after integration.

## Current behavior

[`cr work start`](../../../src/work.ts) sets the starting local branch as
the upstream. Status computes the merge base of HEAD and that upstream.
A scratch repository reproduced that `git push origin HEAD` preserves
the range while `git push -u origin HEAD` replaces the upstream with the
published work branch and collapses the range to HEAD..HEAD. The
[PR skill](../../../assets/instructions/skills/pr/SKILL.md) currently uses
the local upstream as its PR target and publishes without changing tracking.
See the [original work management design](../work-management/IDEA.md).

## Agreed behavior

- The basic work workflow always targets `main` for the review range,
  GitHub pull requests, and finalization. Upstream tracking is independent
  of that target. Existing work branches and fresh clones can resolve the
  same target without per-branch metadata.
- `cr work start` requires local `main` to be checked out. From another
  branch, report how to switch to `main` and leave the checkout untouched.
  Keep the existing clean working tree requirement and create the work branch
  from the local `main` tip.
- `cr work merge` uses Git and the caller's existing Git authentication.
  The user decides whether to open a PR manually or through the PR skill.
  Finalization works with an unpublished work branch. If the branch exists
  on `origin`, its tip must match the local tip before integration.
- Merge starts on a work branch with a clean working tree. On success it
  leaves local `main` checked out and synced with the published result.
  It can catch up a local `main` that is behind. If the operation would
  discard local `main` commits or `main` is checked out in another
  worktree, it stops before the push and explains what needs resolving.

- For work branches, compute the merge base against the locally cached
  `origin/main` when available, otherwise use local `main`. If neither
  exists, report the comparison ref, base commit, and range as unavailable.
  Show the comparison ref alongside the tracking upstream so the user can
  see which ref supplied the base. Keep status read-only and preserve the
  existing upstream comparison on ordinary branches.
- Fetch `origin/main`. If it already contains the work commit, proceed to
  cleanup using the fetched main tip as the result. Otherwise require a
  fast-forward to the work commit. Use a normal push to advance the target
  ref and let server rules apply. If the push is rejected, retain both work
  branches.
- Clean up after confirming both work tips are reachable from the published
  target. Guard remote deletion against a concurrent update. Report partial
  success with the remaining steps. A retry from the work branch can finish
  cleanup when the target already contains the work.
- GitHub documents [indirect PR merges](https://docs.github.com/en/pull-requests/reference/pull-request-merges#indirect-merges)
  when the PR head becomes reachable from the base, including through a direct
  push to the default branch.

## Command structure

- Keep status rendering and subcommand dispatch in
  [`src/commands/work.ts`](../../../src/commands/work.ts). Add a
  `baseRef` field to JSON status and display it as `Base ref` in text,
  alongside the actual Git upstream and existing base commit.
- Keep Git behavior in [`src/work.ts`](../../../src/work.ts) and add a
  `cr work merge` command handler under `src/commands/work/` for arguments,
  help, and success or partial-success reporting. Keep Git execution inside
  the work module.
- Update the [PR skill](../../../assets/instructions/skills/pr/SKILL.md) to
  target `main` explicitly. Document the status and merge behavior in
  [`docs/COMMANDS.md`](../../../docs/COMMANDS.md).

## Verification expectations

Verify that start succeeds from a clean local `main` and leaves refs and
the checkout untouched when invoked from another branch.
Exercise publish with and without upstream changes, and confirm review and PR
targets agree. Cover comparison with cached and local main, absence of both
refs, and ordinary branches. Use temporary Git repositories to exercise fast-forward and
already-integrated paths, unpublished work, mismatched published tips,
divergent target history, rejected pushes, and a remote work branch advancing
before cleanup. Verify that local main catches up safely, and that commits
outside the result or a separate main worktree block the push. Check GitHub's
PR state for a successful direct fast-forward when a PR already exists.

In a manual test, the user confirmed that GitHub marked the open PR as merged
after the work was merged into `main` and `main` was pushed.
