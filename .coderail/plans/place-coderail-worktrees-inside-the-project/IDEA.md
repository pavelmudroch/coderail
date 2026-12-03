---
title: "Place Coderail worktrees inside the project"
status: "archived"
---

## Outcome

Make changes from `cr work start` visible in VS Code Source Control while
the primary project folder is open. Put new linked checkouts in
`<primary>/.coderail/worktrees/<slug>` so they can discover and share the
primary project's Coderail data through the parent directory lookup.

## Current behavior

- `cr work start` uses `<primary>.worktrees/<slug>`. It derives the
  destination from Git's primary checkout registration, even when invoked
  from a linked checkout.
- In [the existing linked-worktree workflow](../start-coderail-work-in-a-linked-git-worktree/IDEA.md),
  `cr work merge` discovers eligible Git worktree registrations from
  local `main`, selects a sole candidate, and prompts for a slug when
  there are several. In non-interactive mode it lists the candidates
  and tells the caller to supply a slug. From a linked worktree it
  directs the caller to run merge in the checkout holding `main`.
  Discovery and cleanup validate the attached branch against the
  expected path. Cleanup retries take the slug and expected commit, so
  a path change also affects recovery after an upgrade.
- VS Code's built-in Git extension reads worktree registrations from Git
  metadata, including paths outside the open project. Its
  `git.detectWorktrees` setting enables automatic discovery of
  CLI-created worktrees in Source Control Repositories.
  [VS Code worktree documentation](https://code.visualstudio.com/docs/sourcecontrol/branches-worktrees)
  [Git extension code](https://github.com/microsoft/vscode/blob/main/extensions/git/src/git.ts)
- Coderail's standard `.coderail/.gitignore` already ignores a
  `worktrees` directory. Linked starts also work before `cr init`, when
  that file may be absent. A temporary Git repo confirmed that a
  repository-local exclusion can keep the nested directory out of primary
  status while retaining its Git registration and independent status.

## Proposed behavior

- Create new linked checkouts in the primary checkout's
  `.coderail/worktrees`, including when the start command runs from
  another linked checkout. Keep the existing command syntax, branch
  naming, and absolute path output.
- Keep the nested directory out of the primary checkout's status, carry
  input, and staging in ordinary Git usage. Preserve support for starts
  before `cr init`. A repository-local exclusion can cover repositories
  without the standard ignore rules and avoid a tracked-file edit.
  Check for tracked or otherwise unignored content at the destination and
  fail safely if it conflicts with the reserved worktree location.
- Keep active sibling worktrees usable in place through merge and cleanup.
  Revalidate the registered path and branch before cleanup in either
  layout. An old cleanup command must remain safe to retry, including when
  the worktree registration is already gone.
- Keep Git path selection and managed-worktree validation in
  [`src/work.ts`](../../../src/work.ts). Document the selected layout and
  VS Code setting in the existing command guide and workflow instructions.

## Shared project metadata proposal

Create the linked checkout as a Git sparse checkout excluding only the
root `.coderail/` directory. Resolve ticket and idea operations to the
primary project while keeping code operations in the linked checkout.
[Ticket ID allocation under concurrent creation](../prevent-ticket-id-collisions-across-parallel-worktrees/IDEA.md)
builds on this shared metadata routing.

A temporary Git repo confirmed the sparse layout works for both sibling
and nested worktrees. It also confirmed that `cr --cwd <primary> ticket
create` writes to the primary project.

### Project lookup

- Start at the command's effective working directory, including
  `--cwd`, and walk up its parents. Use the nearest directory that
  contains a `.coderail/` directory as the metadata project root.
- From a sparse checkout under `<primary>/.coderail/worktrees/<slug>`,
  including any source subdirectory, this resolves to `<primary>`.
  Ticket and idea commands use the discovered root for reads and writes.
  An existing checkout with its own `.coderail/` continues to use that
  directory. A sibling sparse worktree cannot discover the primary root
  by walking its parents.
- Reuse the ancestor search in [`src/runtime/context.ts`](../../../src/runtime/context.ts).
  It already discovers and validates the metadata project root. Use that
  root for all commands that require initialized Coderail data, including
  configuration, ticket and idea operations, and archive selection.
  Keep the effective working directory available for paths and Git
  operations whose target depends on where the command was invoked.

### Commands with two roots

- `cr verify` loads its rules from the discovered Coderail root.
  From a sparse worktree, use that checkout for changed-file discovery,
  rule-relative paths, and execution of checks and hooks. With the
  current single-root implementation, a rule such as `src/**` can see
  `.coderail/worktrees/<slug>/src/...`, and checks can run from the
  primary checkout.
- `cr archive preview` and `cr archive apply` both target the discovered
  Coderail root. When invoked from a registered Coderail sparse worktree
  that shares the primary project's metadata, apply checks eligibility
  against the primary checkout's index and HEAD and removes eligible
  records there. Show that checkout in the existing confirmation.
  Update the current same-checkout safeguard to allow this managed
  worktree relationship while continuing to reject an unrelated Git
  checkout nested under the project.
- Use the discovered Coderail root as the project context for linked
  work. Start creates new worktrees under that root. Merge and cleanup
  use the project checkout as their target when it holds local `main`,
  including when invoked from a managed sparse worktree. Retain the
  existing candidate selection, explicit slug, and fast-forward rules.
  Resolve candidates from Git registrations for both supported layouts.
- Run `cr work merge` from the Coderail root as the usual workflow.
  An invocation from a managed worktree still merges through the root
  and completes normal cleanup even when the selected worktree contains
  the caller's working directory. Document that the caller may need
  to return to the project root after cleanup removes that directory.
- Keep the invoking checkout for `cr work` review status,
  `cr work start --no-worktree`, and the source of any pending changes
  to carry. For a sparse linked start, omit pending changes under the
  root `.coderail/` from carry because that metadata stays in the
  primary checkout.

### Fast-forward with pending changes on main

- For a linked merge, allow pending changes in the checkout holding
  local `main` when the fast-forward can preserve them. The primary use
  case is edits to tracked or new ticket and idea files, including staged
  changes. Preserve staged, unstaged, and untracked changes in place.
  Keep the selected linked checkout clean before publishing and removing
  it.
- The user commits and publishes shared ticket and idea edits separately.
  Leave pending metadata edits in the primary checkout through a
  compatible code merge.
- Check for local blockers before publishing to `origin/main`. Report a
  conflicting path and keep local changes and the worktree intact.
  Preserve the existing recovery path if local synchronization is
  blocked after publication by a state change. Keep the ancestry
  requirement for fast-forwarding, including when metadata has already
  been committed to `main`.
- Git sparse checkout only omits tracked paths from disk. A commit
  created in the sparse worktree still contains the tracked
  `.coderail/` tree from its base. Incoming changes from another branch
  or an older full worktree can still touch those paths. The in-place
  `--no-worktree` flow uses the existing checkout and keeps its
  `.coderail/` visible.

### When main advances

1. Try the normal fast-forward-only merge.
2. If a fast-forward is blocked because the work branch lacks commits
   on the integration target, show the selected branch, rebase target,
   planned remote push if any, and steps to proceed. Prompt for approval
   unless `--yes` or `--no` was supplied. These flags are mutually
   exclusive and apply to the rebase path. `--yes` proceeds and `--no`
   prints the steps and stops. A non-interactive invocation without an
   answer also prints the steps and stops. An ordinary fast-forward
   needs no rebase approval.
3. On approval, rebase the work branch in its own checkout. Choose the
   latest applicable `main` tip when it includes the other tip. If local
   and remote `main` have diverged, report that they need reconciliation.
   If rebase stops for conflicts, preserve Git's rebase state and report
   how to resolve or abort. For a published work branch, include the
   verified lease and branch in the recovery instructions so the user
   can update it after completing rebase. A blocked update caused by
   pending local files calls for resolving those files.
4. If the work branch was already published and the rebase rewrote its
   commits, update the same remote work branch using a lease tied to
   its verified pre-rebase remote commit ID. Require that the pre-rebase
   local tip matches the published tip before offering to rewrite it.
   Stop if the lease fails. An unpublished branch needs no push. An
   open PR follows the updated branch and may need checks or review to
   run again.
5. After pushing a rebased work branch, stop and print
   `Review the PR, then run cr work merge <slug> again.` Use the actual
   slug for linked work and give the in-place command when applicable.
   Leave `main` and the work checkout available during review. This
   pause also applies when the rebase was approved with `--yes`.
6. For an unpublished branch, retry the fast-forward in the same
   invocation. On either route, revalidate the fast-forward target and
   the selected checkout before publication and cleanup. `main`
   advances with a regular fast-forward push.

## Module ownership

- Runtime discovery supplies the Coderail project root and the invoking
  directory. Ticket and idea commands use the project root for data.
  Verify loads the project's configuration and uses the active checkout
  for its files and checks. Archive apply validates the invoking and
  target checkout relationship before using the target's Git state.
- Work command handlers select the checkout and candidate and own the
  prompt, flags, and next-step output. The Git workflow in `src/work.ts`
  owns path and ref validation, the rebase and guarded push, the
  fast-forward, and cleanup. Return enough state for the command to
  distinguish a review pause from completion or a recoverable failure.

## Verification expectations

- With the primary project open in VS Code and `git.detectWorktrees`
  enabled, create a CLI worktree and confirm its changes are visible under
  a separate entry in Source Control Repositories. Confirm the behavior
  after a window reload too.
- In the shared metadata workflow, verify that ticket and idea commands
  run from either checkout use the primary project. Include a command run
  from a source subdirectory, an explicit `--cwd`, and an existing
  checkout with its own metadata. Verify that code status and verification
  operate on the selected checkout. Exercise the full merge lifecycle
  with both pending and committed metadata edits.
- Preview and apply an archive from a managed sparse worktree. Confirm
  both commands target the same primary checkout, and exercise the
  safeguard from an unrelated nested Git checkout.
- Exercise start from the primary checkout and from
  another linked checkout, including a repo without Coderail initialization.
  Check that an edit inside the new worktree appears in its own Git status,
  and that subsequent starts and carry ignore the existing nested checkout.
  Verify that carry excludes primary metadata while copying eligible code
  changes.
- Exercise merge and cleanup for worktrees in both layouts, including a
  cleanup retry after the registration is gone and preservation of
  unrelated paths. Test successful merge and cleanup initiated from a
  subdirectory of the selected managed sparse worktree. Check the effect
  of nested checkouts on explicit project-wide verification, which walks
  directories from its input paths.
- Exercise a fast-forward with staged, unstaged, and untracked metadata
  on `main`, an incoming update that overlaps a pending local path, and
  a work branch whose history excludes a metadata commit on `main`.
  Confirm that compatible local edits retain their index and worktree
  state and that a known collision blocks publication.
- Exercise the prompt, both flags, and a non-interactive invocation
  without a flag. Cover unpublished and published work branches, rebase
  conflicts, a lease rejected because the remote branch changed, and
  both linked and in-place work.
- After a successful push of a rebased work branch, verify that
  `main` and the checkout are left in place and the rerun message
  identifies the work. On rerun, verify the ordinary fast-forward and
  cleanup path. Verify that an unpublished branch completes without
  the review pause.
