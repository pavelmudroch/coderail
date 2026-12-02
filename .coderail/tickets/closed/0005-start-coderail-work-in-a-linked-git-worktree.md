---
id: "0005"
slug: "start-coderail-work-in-a-linked-git-worktree"
title: "Start Coderail work in a linked Git worktree"
status: "closed"
created_at: "2026-12-02T11:14:28.399Z"
updated_at: "2026-12-02T13:02:41.445Z"
dependencies: []
reason: "done"
---

# Start Coderail work in a linked Git worktree

Make a separate checkout the default for `cr work start` so an agent can start planning there or carry pending changes into it while the user continues in the original checkout.

## Tasks

1. [x] Add real Git coverage for worktree creation and carry
2. [x] Add command coverage for start modes and carry choices
3. [x] Create the linked branch and checkout from local main
4. [x] Copy eligible pending changes with their staging state
5. [x] Wire start flags, carry decisions, and checkout output
6. [x] Update start documentation and agent instructions

## Task details

### 1. Add real Git coverage for worktree creation and carry

Extend the work Git tests with temporary repositories and the start operation contract described below.

- **Expected outcome.** Cover both modes, dirty and other-branch invocation, invocation from another linked checkout, branch and directory naming, branch tip and upstream, review range, and unchanged invoking checkout and index. Exercise missing and unborn local `main`, branch and path collisions, and partial creation failure without overwriting user-owned paths or refs.
- **Validation.** Assertions inspect actual Git state and recovery output. Carry fixtures cover staged and unstaged edits to the same file, deletions, untracked source and idea files, ignored files, a source branch with commits absent from `main`, and a conflict with the destination. Assert that only pending edits carry and the original index and worktree contents remain intact.

### 2. Add command coverage for start modes and carry choices

Extend the work start command tests around argument parsing, terminal interaction, and command output.

- **Expected outcome.** Exercise both prompt answers, both script flags, conflicting flags, use of carry flags with in-place mode, a clean linked start, and a non-interactive dirty start with and without a decision. Pass `"Some work TITLe!"` as one argument and assert `some-work-title` in the branch and directory. Test that Coderail can discover a carried untracked idea and sees the linked checkout's own tickets.
- **Validation.** Check prompt scope, branch and worktree creation boundaries, absolute path reporting, and checkout-local idea and ticket discovery. A dirty non-interactive start without a decision creates no branch or checkout.

### 3. Create the linked branch and checkout from local main

Implement the start operation in `src/work.ts`. Receive the mode and carry decision and return the created branch and absolute checkout path.

- **Expected outcome.** Use `Text.slugify` for `coderail/work/<slug>` and `<repo>.worktrees/<slug>`. Derive the location from the primary checkout. Create the branch at committed local `main`, with local `main` as upstream. Leave the invoking checkout's branch, files, and index intact in linked mode. Preserve the existing clean-local-`main` start checks and behavior in in-place mode.
- **Validation.** Creation tests verify actual refs, upstream, path, and invoking state. Existing branches and occupied paths are refused, and a partial creation failure identifies any retained branch and checkout path.

### 4. Copy eligible pending changes with their staging state

In `src/work.ts`, discover carry candidates across the invoking checkout and copy the changes when requested.

- **Expected outcome.** Compute pending changes relative to source HEAD. Carry staged edits as staged, unstaged edits as unstaged, and eligible untracked files as untracked. Include deletions and exclude ignored untracked files. Preserve the invoking checkout and index even when its branch diverges from `main`.
- **Validation.** Carry fixtures preserve both versions of a partially staged file and include the newly created idea. A conflict or copy failure reports the failure, affected paths when available, and retained worktree or branch. Partial copies never return a successful start.

### 5. Wire start flags, carry decisions, and checkout output

Implement the title and start options in `src/commands/work/start.ts` and reuse existing configuration and terminal detection.

- **Expected outcome.** Default to linked mode and make the existing workflow available through `--no-worktree`. Accept mutually exclusive `--yes` and `--no` for linked starts. With eligible changes and no explicit decision, ask whether to carry changes from the entire checkout. Skip the prompt on a clean start and require a decision when prompting is unavailable. Print the absolute checkout path on success.
- **Validation.** The command tests cover parser, prompt, non-interactive, and output behavior. Help shows the quoted title example and the resulting slug.

### 6. Update start documentation and agent instructions

Update the command guide, automation guide, and Coderail workflow instructions that invoke `cr work start`.

- **Expected outcome.** Document the quoted title, default destination, carry choices, in-place option, and failure recovery. Direct agents to move into the reported checkout before exploration and ticket creation. Explain how already-started planning can be carried and that a fresh checkout sees committed files at its starting point.
- **Validation.** Review the guides and instructions against both start modes and follow the documented path into a checkout where `cr work` and ticket discovery use that checkout.

## Review findings

- With `core.autocrlf=true`, carrying an eligible untracked LF text file fails before creation. Git emits a conversion warning on stderr and returns the expected diff exit code 1, but the carry helper treats that combination as failure. Carry should succeed for normal Git line-ending settings and preserve the original bytes of untracked files. Add a real Git regression case.
- An untracked file eligible in the invoking checkout can be ignored in the destination when local `main` added a matching rule. The command currently reports success and copies the file as ignored, hiding it from ordinary status and leaving a future cleanup blocker. Detect that conflict and report the path with the retained checkout and branch, or preserve the file as visible untracked work without changing repository ignore rules. Add a diverged-branch fixture.
- A file marked with `git add -N` appears as an unstaged addition (` A`) in the source but as an ordinary untracked file (`??`) in the destination, which drops the index intent and hides the file from ordinary `git diff`. Preserve the intent-to-add state or report that the change cannot be carried. Add a regression case.
- The main workflow in `README.md` still says to start from a clean local `main` checkout and omits entering the reported checkout. Update those instructions for linked mode alongside the command and automation guides.

## References

- [Source idea](../../plans/start-coderail-work-in-a-linked-git-worktree/IDEA.md)
- [Start command](../../../src/commands/work/start.ts)
- [Git work operations](../../../src/work.ts)
- [Work Git tests](../../../tests/work.test.ts)
- [Start command tests](../../../tests/commands/work/start.test.ts)
- [Command guide](../../../docs/COMMANDS.md)
- [Automation guide](../../../docs/AUTOMATION.md)
- [Compass workflow](../../../assets/instructions/skills/compass/SKILL.md)
- [Ticket workflow](../../../assets/instructions/skills/ticket/SKILL.md)
- [Follow-up merge ticket](../open/0006-merge-and-clean-up-linked-coderail-worktrees-from-main.md)
