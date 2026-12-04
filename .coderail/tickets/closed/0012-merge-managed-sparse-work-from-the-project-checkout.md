---
id: "0012"
slug: "merge-managed-sparse-work-from-the-project-checkout"
title: "Merge managed sparse work from the project checkout"
status: "closed"
created_at: "2026-12-03T20:36:13.829Z"
updated_at: "2026-12-04T07:29:03.606Z"
dependencies:
  - "0008"
  - "0011"
reason: "done"
---

# Merge managed sparse work from the project checkout

Merge and clean up managed sparse work through the project checkout holding local main, including when invoked from the linked checkout.

## Tasks

1. [x] Cover merge and cleanup invoked from a managed sparse worktree
2. [x] Route linked merge selection and cleanup through the project checkout
3. [x] Document invocation and recovery from a linked worktree

## Task details

### 1. Cover merge and cleanup invoked from a managed sparse worktree

Merge from the primary checkout and from a source subdirectory inside the selected managed worktree. Exercise candidate selection and explicit slugs, cleanup retry, a project checkout that does not hold main, and an unrelated nested checkout. Use the shared ticket and idea store to exercise pending edits surviving the merge and committed metadata still participating in ancestry checks.

### 2. Route linked merge selection and cleanup through the project checkout

Have the command use the discovered project checkout when it holds local main and the caller is either in that checkout or in a registered managed sparse worktree sharing its metadata. Use the project checkout for selection and Git operations so cleanup can finish even if it removes the invoking directory. Preserve sole-candidate selection, the multiple-candidate prompt, explicit slugs, cleanup retries, and the existing in-place workflow. Reuse validation for both layouts. Retain the existing guidance for legacy sibling worktree callers.

Validate that the selected worktree can be removed while the caller starts inside it, that a retry uses the project target safely, and that unrelated nested Git checkouts cannot trigger this routing.

### 3. Document invocation and recovery from a linked worktree

Document the project root as the usual place to run merge and explain that cleanup may remove the current directory when invoked from the selected worktree. Describe how to return to the project root and how compatible shared metadata edits stay available for a separate commit and publication.

## Review findings

- Managed sparse merge preflight and cleanup still list worktree registrations with the caller’s inherited Git environment. In `src/work.ts`, `validateManagedWorktree` omits its `environment` argument when calling `worktreeRegistrations`. I reproduced this from a registered project-local `topic/src` with `GIT_DIR`, `GIT_WORK_TREE`, and `GIT_INDEX_FILE` pointing to an unrelated local repository. Candidate selection finds the real topic, then the merge falsely says the selected worktree changed. Pass the sanitized environment through registration validation both before publication and during cleanup. Extend the managed invocation fixture with a separately initialized repository for these inherited overrides so its registration list differs from the project’s.
- Same-checkout in-place merge from a project subdirectory discards the caller’s Git context. In `src/commands/work/merge.ts`, comparing `caller !== project` treats every subdirectory as a checkout boundary. I reproduced an in-place `coderail/work/topic` invocation from `project/src` with a deliberately staged `GIT_INDEX_FILE`. At `34b7be5` the command rejected the dirty index and left the remote branch unchanged. The new implementation clears the alternate index, publishes to `origin/main`, and deletes the local work branch. Use the physical Git checkout root to distinguish a project subdirectory from a different checkout. Retain the caller’s Git context within the same checkout so the existing in-place cleanliness guard applies, and keep the sanitized context for actual boundaries, including unrelated nested Git repositories.

## References

- [Proposal](../../plans/place-coderail-worktrees-inside-the-project/IDEA.md)
- [Merge command](../../../src/commands/work/merge.ts)
- [Merge Git workflow](../../../src/work.ts)
- [Merge command tests](../../../tests/commands/work/merge.test.ts)
- [Command guide](../../../docs/COMMANDS.md)
- [Workflow instructions](../../../assets/instructions/skills/compass/SKILL.md)
