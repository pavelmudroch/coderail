---
name: pr
description: Publish the current work branch and create or reuse a GitHub pull request against main.
disable-model-invocation: true
---

## Goal

Publish the current work branch to GitHub and create or reuse a pull request against `main`, preserving the existing commit history.

## Boundary

- Invoke `cr work` to determine the current work context.
- Require an active work branch.
- Require a clean working tree.
- Resolve the push destination with `git remote get-url --push --all origin` and require exactly one destination pointing to a GitHub repository. Derive `<origin-repository>` from that destination and use it for all PR operations below. Run `git ls-remote --exit-code <push-destination> refs/heads/main` and require both a successful exit and an output row whose second tab-separated field is exactly `refs/heads/main` before publishing.
- Push the current work branch to the matching branch on `origin` with `git push origin HEAD:refs/heads/<work-branch>` to preserve its upstream configuration.
- Check whether an open pull request already exists with the published work branch in `<origin-repository>` as the head and `main` as the base. With GitHub CLI, use `gh pr list --repo <origin-repository> --state open --head <work-branch> --base main --json url,isCrossRepository` and consider only entries where `isCrossRepository` is `false`.
- Reuse the existing pull request if available.
- Otherwise, create a pull request with those same branches. With GitHub CLI, use `gh pr create --repo <origin-repository> --head <work-branch> --base main`.
- Derive the pull request title and description from the complete work scope, not only the latest orchestration or commit.
- Summarize implemented changes, relevant design decisions and verification results.
- Use GitHub CLI (`gh`) or an available GitHub MCP integration to communicate with GitHub.
- Do not merge, rebase or delete branches.
- Do not modify repository files or existing commits.
- Assume `cr verify` was run and passed.

## Completion

- Report failure if no active work context exists or any required operation fails.
- Report whether the pull request was created or reused.
- Report the source branch, target branch and pull request URL.
- Leave the current work branch checked out.
- Leave final review and integration to the user.
