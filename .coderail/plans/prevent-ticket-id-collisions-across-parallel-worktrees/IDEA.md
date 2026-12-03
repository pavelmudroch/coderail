---
title: "Prevent ticket ID collisions across parallel worktrees"
status: "archived"
---

## Outcome

Create tickets concurrently from managed sparse worktrees and assign
distinct ticket IDs in the shared primary store.

## Current behavior

- [`cr ticket create`](../../../src/commands/ticket/create.ts) allocates
  one above the highest ticket number in the current checkout's open,
  active, and closed directories. Two worktrees starting from the same
  commit can allocate the same number even when creation is sequential.
  Running the installed CLI in two linked worktrees in a temporary Git
  repo assigned `0001` to both tickets.
- Different titles produce different filenames. Git can integrate them
  without a path conflict, leaving duplicate IDs in ticket frontmatter.
  Coderail detects duplicate IDs and ambiguous ID lookups.
- The current maximum comes from [ticket filenames](../../../src/commands/ticket/helpers/get-last-ticket-id.ts)
  in the three live status directories.
- Git supports [per-worktree sparse checkout](https://git-scm.com/docs/git-sparse-checkout).
  It changes which tracked files each checkout sees, so it leaves the
  underlying allocation problem in place.

## Scope and decisions

The guarantee covers writers to one shared ticket store. Existing full
worktrees that use their own `.coderail/` have separate stores. Archive
apply can free IDs for reuse. Allocation derives the next ID from live
tickets so archiving can start a fresh sequence.

## Implementation dependency

The [project-local worktree idea](../place-coderail-worktrees-inside-the-project/IDEA.md)
provides managed sparse worktrees and routes ticket commands to the shared
primary store. Create its implementation tickets first. When generating
tickets for this idea, give them explicit dependencies on the worktree
tickets that provide the sparse layout and shared ticket root. The
allocation implementation assumes those prerequisites are in place.

## Ticket ID allocation

Simultaneous creates can still read the same maximum before either
writes its ticket. In [`cr ticket create`](../../../src/commands/ticket/create.ts),
serialize the read, selection, and publication of the ticket file under
one allocation lock in the resolved metadata project's
`.coderail/.locks/tickets/` directory. For managed sparse worktrees
and the primary checkout, the lock path is in the primary checkout.
[`withOperationLock`](../../../src/tickets/with-ticket-lock.ts) is an
existing primitive for the critical section. Keep the existing numeric
IDs and CLI syntax.

## Verification expectations

Run `cr ticket create` concurrently from two managed sparse worktrees.
Confirm that both calls succeed, both tickets are written to the primary
store with distinct IDs, and a dependency on either ID resolves from a
managed worktree. Archive the live tickets and confirm that allocation
can start a fresh sequence.
