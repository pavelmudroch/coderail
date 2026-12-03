---

# Merge managed sparse work from the project checkout

Merge and clean up managed sparse work through the project checkout holding local main, including when invoked from the linked checkout.

## Tasks

1. [ ] Cover merge and cleanup invoked from a managed sparse worktree
2. [ ] Route linked merge selection and cleanup through the project checkout
3. [ ] Document invocation and recovery from a linked worktree

## Task details

### 1. Cover merge and cleanup invoked from a managed sparse worktree

Merge from the primary checkout and from a source subdirectory inside the selected managed worktree. Exercise candidate selection and explicit slugs, cleanup retry, a project checkout that does not hold main, and an unrelated nested checkout. Use the shared ticket and idea store to exercise pending edits surviving the merge and committed metadata still participating in ancestry checks.

### 2. Route linked merge selection and cleanup through the project checkout

Have the command use the discovered project checkout when it holds local main and the caller is either in that checkout or in a registered managed sparse worktree sharing its metadata. Use the project checkout for selection and Git operations so cleanup can finish even if it removes the invoking directory. Preserve sole-candidate selection, the multiple-candidate prompt, explicit slugs, cleanup retries, and the existing in-place workflow. Reuse validation for both layouts. Retain the existing guidance for legacy sibling worktree callers.

Validate that the selected worktree can be removed while the caller starts inside it, that a retry uses the project target safely, and that unrelated nested Git checkouts cannot trigger this routing.

### 3. Document invocation and recovery from a linked worktree

Document the project root as the usual place to run merge and explain that cleanup may remove the current directory when invoked from the selected worktree. Describe how to return to the project root and how compatible shared metadata edits stay available for a separate commit and publication.

## References

- [Proposal](../../plans/place-coderail-worktrees-inside-the-project/IDEA.md)
- [Merge command](../../../src/commands/work/merge.ts)
- [Merge Git workflow](../../../src/work.ts)
- [Merge command tests](../../../tests/commands/work/merge.test.ts)
- [Command guide](../../../docs/COMMANDS.md)
- [Workflow instructions](../../../assets/instructions/skills/compass/SKILL.md)
id: "0012"
slug: "merge-managed-sparse-work-from-the-project-checkout"
title: "Merge managed sparse work from the project checkout"
status: "open"
created_at: "2026-12-03T20:36:13.829Z"
updated_at: "2026-12-03T20:36:13.829Z"
dependencies:
  - "0008"
  - "0011"
---
