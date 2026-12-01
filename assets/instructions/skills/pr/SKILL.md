---
name: pr
description: Publish the current work branch and create or update a GitHub pull request against its base branch.
disable-model-invocation: true
---

## Goal

Publish the current work branch to GitHub and create or reuse a pull request against its base branch, preserving the existing commit history.

## Boundary

- Invoke `cr work` to determine the current work context.
- Require an active work branch with a valid local upstream.
- Require a clean working tree.
- Resolve the pull request target branch from the configured upstream.
- Verify that the corresponding remote target branch exists.
- Push the work branch to `origin` without modifying its upstream configuration or force-pushing.
- Check whether an open pull request already exists for the work branch and target branch.
- Reuse the existing pull request if available.
- Otherwise, create a new pull request.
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
