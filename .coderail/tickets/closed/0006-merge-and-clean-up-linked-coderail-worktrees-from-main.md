---
id: "0006"
slug: "merge-and-clean-up-linked-coderail-worktrees-from-main"
title: "Merge and clean up linked Coderail worktrees from main"
status: "closed"
created_at: "2026-12-02T11:14:31.175Z"
updated_at: "2026-12-02T13:23:59.267Z"
dependencies:
  - "0005"
reason: "done"
---

# Merge and clean up linked Coderail worktrees from main

Integrate a managed linked worktree from the checkout holding local `main` and make each post-publication cleanup step recoverable.

## Tasks

1. [x] Add real Git coverage for linked integration and recovery
2. [x] Add command coverage for worktree selection and outcome reporting
3. [x] Discover and revalidate managed worktrees
4. [x] Publish and synchronize main using the existing safeguards
5. [x] Remove the selected worktree and support cleanup recovery
6. [x] Wire merge selection, output, and workflow documentation

## Task details

### 1. Add real Git coverage for linked integration and recovery

Extend the work Git tests with temporary repositories, linked checkouts, and a temporary remote.

- **Expected outcome.** Cover managed candidate discovery, exclusion of unrelated worktrees, successful publication from local `main`, and clean-checkout, fast-forward, expected-tip, and remote confirmation safeguards. Include changed candidates and dirty invoking or selected checkouts, as well as existing in-place merge coverage.
- **Validation.** Assert remote and local tips and worktree registrations before and after each run. Cover staged, unstaged, untracked, and ignored files, locks, branch changes, and active Git operations that block safe removal. Exercise recovery after publication and after the selected worktree has been removed. Assert unrelated paths and changed refs survive.

### 2. Add command coverage for worktree selection and outcome reporting

Extend the merge command tests for default and explicit candidate selection, terminal behavior, and cleanup reporting.

- **Expected outcome.** Cover zero, one, and multiple candidates, interactive name selection, explicit slug selection, and multiple candidates when the CLI cannot prompt. Include invocation from a managed linked checkout and the existing in-place merge path.
- **Validation.** Verify that candidate choices display slug and path, ambiguous non-interactive runs exit without publishing, and linked-checkout guidance points to the checkout holding local `main`. Partial completion reports what landed, what remains, and how to resume.

### 3. Discover and revalidate managed worktrees

In `src/work.ts`, derive candidates from Git worktree registrations and use the directory convention established by ticket 0005.

- **Expected outcome.** Return slug, branch, and absolute path only for attached `coderail/work/<slug>` branches in the corresponding managed directory. Revalidate the selected registration and branch before integration. Distinguish managed linked starts from existing in-place work.
- **Validation.** Discovery tests include matching registrations, wrong paths or branches, detached worktrees, and changed registration state. Unrelated Git worktrees stay outside the candidate set.

### 4. Publish and synchronize main using the existing safeguards

Extend the Git merge operation for invocation from local `main` with a selected worktree. Reuse the existing publication protections and preserve the in-place flow.

- **Expected outcome.** Require both checkouts to be clean before publishing. Retain the fast-forward, expected-tip, and remote confirmation checks. After confirmation, synchronize local `main` in the invoking checkout before cleanup. Report publication and the remaining operation if local synchronization fails.
- **Validation.** Integration tests verify the exact published and local tips and that blocked prepublication runs have no remote effects. The in-place merge tests still pass.

### 5. Remove the selected worktree and support cleanup recovery

Finish worktree and branch cleanup after publication and local synchronization. Return enough information to resume at the remaining step if any cleanup fails.

- **Expected outcome.** Recheck contents and Git state, including ignored files, before non-forced Git removal. Retain the worktree when it has changes, ignored files, a lock, an unsafe branch state, or an active Git operation. Report the reason and recovery steps. After worktree removal, recovery identifies the exact retained ref or configuration section and uses the expected published tip to guard branch deletion.
- **Validation.** The recovery tests cover retry after an ignored-file blocker and after partial cleanup with no worktree registration. Changed refs, user-owned paths, and unrelated worktrees survive.

### 6. Wire merge selection, output, and workflow documentation

Update `src/commands/work/merge.ts`, help, the command guide, and relevant Coderail workflow instructions.

- **Expected outcome.** From local `main`, select the only managed candidate automatically, report when none exist, and prompt by worktree name when there are several. Support `cr work merge <slug>` and list choices without selecting when prompting is unavailable. Respect existing non-interactive configuration and terminal detection. From a managed linked checkout, direct the user to run `cr work merge <slug>` where `main` is checked out. Document partial completion and preserve in-place merge instructions.
- **Validation.** Command tests cover selection and failure output. Follow the documented linked and in-place merge paths using a temporary remote.

## References

- [Source idea](../../plans/start-coderail-work-in-a-linked-git-worktree/IDEA.md)
- [Start ticket](0005-start-coderail-work-in-a-linked-git-worktree.md)
- [Merge command](../../../src/commands/work/merge.ts)
- [Git work operations](../../../src/work.ts)
- [Work Git tests](../../../tests/work.test.ts)
- [Merge command tests](../../../tests/commands/work/merge.test.ts)
- [Command guide](../../../docs/COMMANDS.md)
- [Compass workflow](../../../assets/instructions/skills/compass/SKILL.md)

## Review findings

- Recheck the invoking checkout immediately before publishing linked work. Its initial clean-main check runs before remote fetch and ref discovery, and only the selected checkout is checked again before the push. In a real local fixture, a custom `remote.origin.uploadpack` wrapper added an untracked file to the invoking checkout during the first fetch. The command advanced remote `main` and only then reported that local synchronization required a clean checkout. Revalidate the invoking checkout's branch, local main tip and cleanliness after remote preflight and before the push. Add a regression that changes the invoking checkout during that preflight and asserts the remote tip stays at its original commit.
- Protect edits hidden from Git status by index flags. In a real local fixture, `git update-index --assume-unchanged hidden-edit` followed by rewriting the tracked file made the cleanup status check report clean. `cr work merge topic` then removed the worktree and the modified file. Retain the checkout and report files whose index flags prevent reliable verification, or independently verify those files before removal. Include a regression for the hidden edit and keep the original file bytes available for recovery.

The linked merge now checks the invoking checkout's branch, tip, and cleanliness
in one Git status snapshot after the remote preflight. The regression changes
each during upload-pack and verifies that the remote main tip stays in place.

Before publishing and before removing the linked worktree, the merge rejects
assume-unchanged or unverifiable skip-worktree paths and reports which files
need attention. Regressions cover hidden edits before and after publication,
preservation of the original bytes, recovery, and absent sparse entries.
