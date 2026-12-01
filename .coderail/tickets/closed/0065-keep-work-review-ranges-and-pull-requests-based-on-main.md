---
id: "0065"
slug: "keep-work-review-ranges-and-pull-requests-based-on-main"
title: "Keep work review ranges and pull requests based on main"
status: "closed"
created_at: "2026-12-01T11:28:20.310Z"
updated_at: "2026-12-01T11:38:55.239Z"
dependencies: []
reason: "done"
---

# Keep work review ranges and pull requests based on main

Use `main` as the shared target for work status and pull requests so publishing a work branch with upstream tracking leaves the committed review range stable.

## Tasks

1. [x] Cover review comparisons and work start in temporary repositories
2. [x] Resolve the work review base independently of tracking
3. [x] Require local main when starting work
4. [x] Target main in the PR skill and document the workflow

## Task details

### 1. Cover review comparisons and work start in temporary repositories

Update the work module and CLI tests to publish the same work commit with and without setting upstream. Exercise cached `origin/main`, local `main` fallback, neither ref, ordinary branch tracking, and start from both clean `main` and another branch.

Expected outcome:

- Assertions cover the reported upstream, base ref, base commit, and range in text and JSON, including when a fresh clone checks out the published work branch.
- Tests confirm that an invalid start leaves HEAD, refs, and the checkout untouched and that a valid start begins at the local `main` tip.

Validation:

- Run the focused work module and command tests. Use local remotes so the tests require no network access.

### 2. Resolve the work review base independently of tracking

Update `getWorkStatus` in `src/work.ts` to compare work branches with cached `origin/main` when available and local `main` otherwise. Keep the existing upstream comparison for ordinary branches. Add `baseRef` to JSON and render `Base ref` alongside the upstream and base commit in `cr work`.

Expected outcome:

- Status remains read-only. Work branches with neither comparison ref report the comparison ref, base commit, and range as unavailable.
- The configured upstream remains visible, including when it points to the published work branch.

Validation:

- The status cases from task 1 pass, including the same committed range before and after changing tracking.

### 3. Require local main when starting work

Update `startWork` to require local `main` as the current branch and explain how to switch to it when invoked from another branch. Preserve the clean-tree check and update the CLI help.

Expected outcome:

- A clean local `main` produces a work branch at its tip. Other branches fail before any ref or checkout changes.

Validation:

- The start cases from task 1 pass, along with existing dirty-tree and invalid-ref coverage.

### 4. Target main in the PR skill and document the workflow

Update the PR skill to verify and target GitHub's `main` explicitly. Remove its requirement for a local tracking upstream, and retain publication without changing tracking. Update the work start and status sections of the command reference.

Expected outcome:

- PR lookup and creation use the same target as work status even after the tracking upstream changes.
- The command reference describes the `baseRef` field, ref preference, read-only status, and start requirement.

Validation:

- Review the PR skill's target, publishing, and reuse steps against the tracking scenarios covered in task 1.

## Review findings

- Require an exact `refs/heads/main` result before publishing. The ref pattern in
  `git ls-remote --exit-code origin refs/heads/main` also matches ref tails. In a
  fixture with branches `other` and `topic/refs/heads/main`, it exited successfully
  and returned only `refs/heads/topic/refs/heads/main`.
- Update the work instructions in `README.md` and `docs/AUTOMATION.md` to match
  the required local `main` start, the review base independent of tracking, and
  the explicit `main` PR target.

## References

- [Ready idea](../../plans/work-branch-review-base-and-finalization/IDEA.md)
- [Work Git operations](../../../src/work.ts)
- [Work status command](../../../src/commands/work.ts)
- [Work start command](../../../src/commands/work/start.ts)
- [Work repository tests](../../../tests/work.test.ts)
- [Work CLI tests](../../../tests/commands/work.test.ts)
- [Start CLI tests](../../../tests/commands/work/start.test.ts)
- [PR skill](../../../assets/instructions/skills/pr/SKILL.md)
- [Command reference](../../../docs/COMMANDS.md)
