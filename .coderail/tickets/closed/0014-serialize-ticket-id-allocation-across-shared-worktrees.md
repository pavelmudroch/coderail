---
id: "0014"
slug: "serialize-ticket-id-allocation-across-shared-worktrees"
title: "Serialize ticket ID allocation across shared worktrees"
status: "closed"
created_at: "2026-12-03T20:39:59.387Z"
updated_at: "2026-12-04T05:46:03.914Z"
dependencies:
  - "0008"
reason: "done"
---

# Serialize ticket ID allocation across shared worktrees

Give concurrent `cr ticket create` calls distinct numeric IDs when they write to the same ticket store. Derive each ID from the live ticket inventory so archive apply can free IDs for reuse.

## Tasks

1. [x] Cover concurrent creation from managed sparse worktrees
2. [x] Serialize allocation and publication in the shared store
3. [x] Validate ID reuse after archive apply

## Task details

### 1. Cover concurrent creation from managed sparse worktrees

Use the managed worktree setup from ticket 0008 to run two overlapping CLI processes with different ticket titles from two sparse worktrees. Coordinate the regression fixture so it exercises contention without relying on process timing alone.

Verify that both commands succeed, their JSON results contain distinct IDs, and both files land in the primary store with matching filenames and front matter. From a managed worktree, create a follow-up ticket that depends on both IDs and confirm that both resolve.

### 2. Serialize allocation and publication in the shared store

Use `withOperationLock` with one allocation lock under the resolved metadata project's `.coderail/.locks/tickets/` directory. Keep the live maximum scan, next-ID selection, and ticket file publication in the same critical section. Hold the lock through file publication and use the command's abort signal with the existing lock helper.

Verify that both the primary checkout and managed sparse worktrees use the same lock path, and that an older full worktree with its own metadata uses its own lock. Verify that a failed create releases the lock and a subsequent create succeeds. Preserve the numeric ID format, dependency handling, and CLI output.

### 3. Validate ID reuse after archive apply

In a disposable project, create tickets, close the live tickets, and apply the archive. Create another ticket from a managed sparse worktree and verify that the empty live inventory restarts the sequence at `0001`.

## References

- [Idea and verification expectations](../../plans/prevent-ticket-id-collisions-across-parallel-worktrees/IDEA.md)
- [0008 Start project-local sparse worktrees with shared tickets and ideas](0008-start-project-local-sparse-worktrees-with-shared-tickets-and-ideas.md)
- [Ticket creation](../../../src/commands/ticket/create.ts)
- [Live ticket ID scan](../../../src/commands/ticket/helpers/get-last-ticket-id.ts)
- [Operation lock](../../../src/tickets/with-ticket-lock.ts)
- [Ticket creation tests](../../../tests/commands/ticket/create.test.ts)
- [Managed worktree tests](../../../tests/commands/work/start.test.ts)
- [Archive apply tests](../../../tests/commands/archive/apply.test.ts)
