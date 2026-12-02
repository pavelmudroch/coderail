---
title: "Start Coderail work in a linked Git worktree"
status: "archived"
---

## Outcome

Start a Coderail work branch in its own Git checkout so an agent can plan and
orchestrate tickets there while the user continues working in the original
checkout. Complete the linked work from `main` through the usual fast-forward
integration workflow.

## Current behavior

- `cr work` and `cr work --json` report the current checkout's review range.
- `cr work start <name>` switches a clean local `main` checkout to
  `coderail/work/<slug>` and sets local `main` as its upstream.
- The CLI accepts one quoted title and the Git operation already calls
  `Text.slugify`. `cr work start "Some work TITLe!"` produces
  `coderail/work/some-work-title`. Help currently calls the input a work name
  without showing this behavior.
- `cr work merge` runs from a clean work branch and requires local `main`
  to be free. It switches the invoking checkout to `main` after publishing.
  That flow cannot finish a linked worktree while the original checkout holds
  `main`.
- Coderail plans, tickets, and configuration come from the checkout where the
  agent runs. A new worktree sees the files committed at its starting point.

## Agreed behavior

- Accept a human-readable title as one shell argument and use the existing
  `Text.slugify` rules for the branch and worktree directory. Document the
  quoted title example in help and the command guide.
- From local `main`, `cr work merge` discovers candidate worktrees. It
  selects the only candidate automatically. If there are multiple candidates,
  it asks the user to select by worktree name.
- Make a linked checkout the default for `cr work start <title>`, with
  `cr work start --no-worktree <title>` for the existing in-place behavior.
  The linked mode creates the usual work branch from committed local `main`,
  tracks local `main`, and leaves the invoking checkout's branch, files, and
  index intact even if it is dirty or on another branch.
- Put new checkouts beside the primary checkout under
  `<repo>.worktrees/<slug>` and print the absolute path so the user can start an
  agent session there. Derive the location from the primary checkout so
  invocations from different linked worktrees agree. Reject existing branches
  and occupied destinations without overwriting user files.
- Start the agent in the printed directory before exploration and ticket
  creation, or carry pending changes when planning has already started in
  the original checkout. Setup and recovery should make the path and any
  retained branch discoverable if worktree creation fails partway through.
- Discover merge candidates from Git's worktree registrations and use the
  attached `coderail/work/<slug>` branch to identify each candidate. Show its
  slug and path. With zero candidates, report that there is no linked work to
  merge. For scripts, allow `cr work merge <slug>` to select explicitly. With
  multiple candidates in non-interactive mode, list the choices and exit
  without selecting.
- From `main`, require both the invoking and selected work checkouts to be
  clean before publishing. Retain the existing fast-forward, expected-tip,
  and remote confirmation safeguards. Synchronize local `main` in the
  invoking checkout, then finish branch and worktree cleanup according to
  the agreed lifecycle. Failures after publication must report what landed,
  which checkout or refs remain, and how to resume cleanup.

## Carry changes when starting a linked worktree

Planning and implementation can begin before the worktree exists. Carry
includes staged changes, unstaged changes, and untracked files across the
entire invoking checkout, including newly created ideas. Ignored untracked
files are excluded.

- If there are eligible pending changes, ask whether to carry them into the
  new worktree. State that the choice covers the entire checkout, and skip
  the prompt when there is nothing to carry.
- Accept mutually exclusive `--yes` and `--no` flags on `cr work start` for
  scripts. `--yes` carries the eligible changes. `--no` creates the linked
  checkout without them.
- Copy changes into the new checkout and preserve the original checkout,
  including its index. The new branch still starts from committed local
  `main`. Preserve staged and unstaged changes as such in the new checkout.
  Compute pending edits relative to the source checkout's HEAD, so existing
  source-branch commits stay in that branch when it has diverged from `main`.
  If changes conflict or cannot be carried, report the failure, affected
  paths where available, and any retained branch or worktree. A partial
  copy must not be reported as a successful start.
- When eligible changes exist and the command cannot prompt, require an
  explicit `--yes` or `--no` before creating the branch or checkout. These
  flags apply to linked starts.

## Worktree lifecycle

- Offer registered worktrees whose path and checked-out
  `coderail/work/<slug>` branch both match the Coderail directory convention.
  Leave other Git worktrees in place.
- Automatically remove the selected worktree after confirming publication
  and synchronizing local `main`. Use non-forced Git removal and check for
  ignored files as well as ordinary changes before removing the directory.
  Keep the directory when it contains staged, unstaged, untracked, or
  ignored files, or when its lock, branch state, or an active Git operation
  blocks safe removal. Report the reason and the recovery steps.
- Return enough information to retry cleanup after a partial merge. After
  worktree removal, recovery must still identify the exact retained ref or
  configuration section and avoid deleting a changed branch.
- From a managed linked worktree, direct the user to run
  `cr work merge <slug>` in the checkout holding `main`. Work started with
  `--no-worktree` uses the existing in-place merge workflow.

## Module ownership

- `src/commands/work/start.ts` handles the title, start flags, carry prompt,
  and output. `src/work.ts` identifies carry candidates and handles the Git
  operations. The start operation receives the mode and carry decision and
  returns the created branch and absolute checkout path.
- `src/commands/work/merge.ts` handles explicit selection, prompts, and output.
  The Git layer in `src/work.ts` discovers candidates with slug, branch, and
  absolute path, and revalidates the selected checkout and branch before
  integration. The merge operation reports completion or the remaining step
  following publication. The command should respect the existing
  non-interactive configuration and terminal detection.
- Update the CLI help, command guide, and Coderail workflow instructions
  that invoke start or merge so agents continue from the reported checkout.

## Verification expectations

- Use a real temporary Git repository to exercise both start modes, including
  invocation from a dirty checkout or another worktree. Verify the branch tip,
  upstream, checkout location, review range, and preservation of pending
  changes in the original checkout.
- Exercise missing or unborn local `main`, branch and path collisions, and a
  failed worktree creation. Confirm the command reports actionable recovery and
  preserves user-owned paths and refs.
- Run Coderail ticket discovery inside the linked checkout and confirm it
  reads that checkout's tickets. Exercise the agreed merge and cleanup flow
  with local `main` checked out elsewhere. Cover zero, one, and multiple
  candidates, explicit and non-interactive selection, and preservation of
  unrelated worktrees.
- Exercise the quoted title through the CLI and check that the branch and
  directory both use `some-work-title`.
- Exercise cleanup blockers and retries, including ignored files and partial
  completion after publication. Confirm unrelated directories remain intact.
- Check that a freshly created untracked idea is visible to Coderail in the
  new worktree after carry. Include staged and unstaged edits to the same
  file, deletions, untracked source files, and ignored files. Test carry from
  a branch with commits absent from `main`. Confirm that only pending edits
  carry and that the original checkout and its index are preserved.
- Cover both prompt answers, both script flags, mutually exclusive flag
  validation, clean starts, non-interactive usage, and conflict recovery.
