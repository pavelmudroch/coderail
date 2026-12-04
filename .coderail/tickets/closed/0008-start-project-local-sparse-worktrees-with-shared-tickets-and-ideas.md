---
id: "0008"
slug: "start-project-local-sparse-worktrees-with-shared-tickets-and-ideas"
title: "Start project-local sparse worktrees with shared tickets and ideas"
status: "closed"
created_at: "2026-12-03T20:36:13.394Z"
updated_at: "2026-12-04T05:36:04.788Z"
dependencies:
  - "0007"
reason: "done"
---

# Start project-local sparse worktrees with shared tickets and ideas

Create project-local sparse worktrees for code while sharing tickets, ideas, and project configuration with the primary checkout.

## Tasks

1. [x] Cover nested starts, carry, and shared metadata routing
2. [x] Create and exclude the project-local sparse checkout
3. [x] Route ticket and idea operations to the discovered project
4. [x] Document and validate VS Code worktree discovery

## Task details

### 1. Cover nested starts, carry, and shared metadata routing

Add CLI and Git-fixture coverage for starts from the primary checkout and from another linked checkout, including before `cr init`. Exercise repeat starts, occupied destinations, tracked or unignored content in the reserved directory, and both affirmative and negative carry choices. Verify that staged, unstaged, and untracked code can carry while root `.coderail/` changes stay in the source checkout. Exercise ticket and idea reads and writes from the primary checkout, a sparse checkout and its source subdirectory, an explicit `--cwd`, and an older full checkout with its own metadata.

### 2. Create and exclude the project-local sparse checkout

Use the discovered project checkout when it belongs to the invoking Git repository, with the primary Git registration as the fallback for an uninitialized repository or a caller outside the project's ancestor tree. Create `<primary>/.coderail/worktrees/<slug>` with sparse checkout excluding only root `.coderail/`. Keep branch naming, base selection, absolute path output, `cr work` review status, and the in-place flow. Configure a repository-local Git exclusion as needed before initialization, preserve existing exclusions, and reject conflicting tracked or unignored content before reserving or populating the destination.

Read carry input from the invoking checkout and filter root metadata from both carry detection and transfer. Validate that Git registers the linked checkout, its own status shows code edits, and primary status and ordinary staging leave the nested checkout out. Verify that commits still retain the tracked metadata tree from the base.

### 3. Route ticket and idea operations to the discovered project

Reuse runtime ancestor lookup and initialization validation. Use its nearest metadata root for configuration, ticket and idea reads and writes, locks, dependencies, and link updates. Keep the effective working directory available for caller-relative path arguments and Git operations. Validate that writes land in the shared primary store from a sparse checkout and that an older full checkout still uses its own store.

### 4. Document and validate VS Code worktree discovery

Update the command guide, README, and workflow instructions for the new path, the shared metadata behavior, and the `git.detectWorktrees` setting. With the primary folder open and that setting enabled, start a worktree from the CLI and confirm an edit appears under a separate Source Control Repositories entry. Repeat after reloading the window.

## Review findings

- Route the top-level `cr ticket` listing through the discovered metadata root. `src/commands/ticket.ts` still calls `getTicketList()` with the process working directory as its default. In an initialized fixture, `cr ticket --json` from a new sparse checkout's `src/` and `cr --cwd <sparse>/src ticket --json` from outside the repository both returned `[]` for an existing shared ticket that the primary listing and the linked `cr ticket next --json` returned. Pass the discovered root and add assertions for the top-level listing from a sparse subdirectory, using `--cwd`, and from a full legacy checkout with its own records.
- Validate that a discovered project path still resolves to a working tree in the invoking Git repository before using it. In `src/work.ts`, a matching registration path can be stale. I replaced a registered parent checkout in a temporary fixture with a separate Git repository holding the same base commit while a nested caller remained a valid linked checkout of the original repository. The two checkouts had distinct common Git directories, yet `cr work start` succeeded inside the unrelated project and placed its worktree under that project's `.coderail/worktrees`. Revalidate the checkout root and common Git directory before reading or writing its reserved directory or exclusion, and cover fallback when the nearest Coderail project is unrelated.
- Preserve linked starts when a bare repository owns the registrations and the caller is a normal linked working tree. In a bare-repository fixture with committed local `main`, `cr work start --no` succeeded on the `2920a00` baseline and now fails with `Git ls-files failed (exit 128): fatal: this operation must be run in a work tree`. The first Git registration is the bare directory, so `prepareWorktreeDirectory` cannot inspect it as a working tree. Handle the no-primary-working-tree case without treating the bare directory as a checkout, and add a real Git fixture for it.

## References

- [Proposal](../../plans/place-coderail-worktrees-inside-the-project/IDEA.md)
- [Runtime context](../../../src/runtime/context.ts)
- [Start command](../../../src/commands/work/start.ts)
- [Worktree Git workflow](../../../src/work.ts)
- [Start command tests](../../../tests/commands/work/start.test.ts)
- [Command guide](../../../docs/COMMANDS.md)
- [Workflow instructions](../../../assets/instructions/skills/compass/SKILL.md)
