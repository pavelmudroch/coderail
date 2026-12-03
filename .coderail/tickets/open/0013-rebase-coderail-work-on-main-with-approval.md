---

# Rebase Coderail work on main with approval

Offer an approved rebase when main has advanced and pause for renewed review after updating a published work branch.

## Tasks

1. [ ] Cover rebase decisions, guarded publication, and recovery
2. [ ] Select and execute the Git integration path
3. [ ] Add approval flags, plan output, and review instructions

## Task details

### 1. Cover rebase decisions, guarded publication, and recovery

Exercise a normal fast-forward, the prompt, `--yes`, `--no`, conflicting flags, and a non-interactive invocation without an answer. Test linked and in-place work, unpublished and published work branches, diverged local and remote main, a published tip that differs from the pre-rebase local tip, rebase conflicts, and a rejected lease after remote movement. Cover a main-only metadata commit and distinguish it from pending-file blockers.

### 2. Select and execute the Git integration path

Attempt the normal fast-forward first. When work lacks required main commits, identify the latest applicable main tip by ancestry and require reconciliation if local and remote main have diverged. After approval, rebase in the selected work checkout and preserve Git's conflict state for manual resolution or abort. For published work, require the verified pre-rebase local tip to match the remote branch tip before offering a rewrite. When the rebase rewrites commits, push the same work ref with a lease pinned to the verified pre-rebase remote commit ID. A failed lease stops integration. After a successful guarded push, return a review pause with main and the checkout retained.

For unpublished work, retry the fast-forward in the same invocation. After approval or a later rerun, revalidate the selected checkout, work branch, and integration target before publishing or cleaning up. Advance remote main with a regular fast-forward push. Preserve pending-file collision and cleanup recovery behavior.

### 3. Add approval flags, plan output, and review instructions

In the merge handler, make `--yes` and `--no` mutually exclusive and apply them to the rebase decision. When a rebase is needed, show the selected branch, target, planned push if applicable, and steps to proceed. In non-interactive mode without a flag, print the plan and stop. Report how to resolve or abort conflicts and, for published work, provide the branch and verified lease needed after resolution. After a successful published rewrite, print `Review the PR, then run cr work merge <slug> again.` with the actual slug, or the equivalent in-place command, even when approval used `--yes`. Update the command guide and workflow instructions.

Validate that a published rewrite leaves main and the checkout in place until the rerun and that the rerun can fast-forward and clean up. Verify that unpublished work can finish in one invocation.

## References

- [Proposal](../../plans/place-coderail-worktrees-inside-the-project/IDEA.md)
- [Merge Git workflow](../../../src/work.ts)
- [Merge command](../../../src/commands/work/merge.ts)
- [Git workflow tests](../../../tests/work.test.ts)
- [Merge command tests](../../../tests/commands/work/merge.test.ts)
- [Command guide](../../../docs/COMMANDS.md)
- [Workflow instructions](../../../assets/instructions/skills/compass/SKILL.md)
id: "0013"
slug: "rebase-coderail-work-on-main-with-approval"
title: "Rebase Coderail work on main with approval"
status: "open"
created_at: "2026-12-03T20:36:13.977Z"
updated_at: "2026-12-03T20:36:13.977Z"
dependencies:
  - "0012"
---
