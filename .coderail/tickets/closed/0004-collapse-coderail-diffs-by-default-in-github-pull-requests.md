---
id: "0004"
slug: "collapse-coderail-diffs-by-default-in-github-pull-requests"
title: "Collapse Coderail diffs by default in GitHub pull requests"
status: "closed"
created_at: "2026-12-02T11:14:28.331Z"
updated_at: "2026-12-02T11:36:00.506Z"
dependencies: []
reason: "done"
---

# Collapse Coderail diffs by default in GitHub pull requests

Install a repository-root Git attribute during Coderail initialization so reviewers can expand Coderail diffs on demand and projects can keep selected paths visible.

## Tasks

1. [x] Add initialization and Git attribute regression tests
2. [x] Install the default attribute during project initialization
3. [x] Adopt the rule in Coderail and document project adoption

## Task details

### 1. Add initialization and Git attribute regression tests

Extend the project initialization and init command tests with temporary Git repositories.

- **Expected outcome.** Cover first initialization and adoption on rerun with missing or populated attributes, duplicate prevention, preservation of existing rule position and unrelated attributes, and precedence of an explicit visibility exception. Cover preview without writes, explicit `--dry <directory>` target selection, nested and non-Git targets, a template supplying attributes, and ordinary template conflict handling on rerun even when the default is the only difference. Exercise preview against planned template content and the existing treatment of startup scripts.
- **Validation.** Use `git check-attr linguist-generated` on direct and nested `.coderail/` paths, a source path, and a Coderail path with an explicit exception. Assert preview actions and unchanged bytes on disk where applicable.

### 2. Install the default attribute during project initialization

Add the behavior to `ProjectInitialization.initialize` using its existing options, planned file state, and report.

- **Expected outcome.** Apply `/.coderail/** linguist-generated` only when the actual initialization target is a Git worktree root, including linked roots. Create or prepend the rule after successful template processing. Preserve existing rules, their order, and any already-present default in place. In preview, compute the action using planned template content, report it without writing, and use the existing startup policy. Preserve standard template conflict behavior.
- **Validation.** The project initialization and init command regression tests pass. Rerunning init without a template conflict leaves an existing default in place and adds no duplicate.

### 3. Adopt the rule in Coderail and document project adoption

Add the rule to this repository's root `.gitattributes` and update the init section of the command guide.

- **Expected outcome.** Explain first initialization, adoption by rerunning `cr init`, the visibility exception `/.coderail/config -linguist-generated`, and the effect on GitHub language statistics.
- **Validation.** `git check-attr` confirmed that the attribute is set for representative Coderail paths and unspecified for source. The regression tests confirmed that an explicit visibility exception unsets it. The approved validation scope uses these local Git checks and GitHub's documented behavior for default diff visibility and language statistics. [GitHub changed-file display](https://docs.github.com/en/repositories/working-with-files/managing-files/customizing-how-changed-files-appear-on-github)

## References

- [Source idea](../../plans/collapse-coderail-files-by-default-in-github-pull-requests/IDEA.md)
- [Project initialization](../../../src/project/initialization.ts)
- [Init command](../../../src/commands/init.ts)
- [Template application](../../../src/templates/apply.ts)
- [Initialization tests](../../../tests/project/initialization.test.ts)
- [Init command tests](../../../tests/commands/init.test.ts)
- [Command guide](../../../docs/COMMANDS.md)
- [GitHub changed-file display](https://docs.github.com/en/repositories/working-with-files/managing-files/customizing-how-changed-files-appear-on-github)
- [Git attributes](https://git-scm.com/docs/gitattributes)

## Review finding

The root probe inherits Git repository-selection environment variables. With `GIT_DIR` set to another repository's absolute `.git` path, running `cr init --dry <non-Git directory>` reports and writes `.gitattributes` in that directory. Git reports the target as the worktree root because of the inherited override. Probe the actual target independently of inherited repository selection and add a regression test that confirms a non-Git target still receives no attribute file.

The probe now discovers the target with inherited Git environment variables removed. Regression tests cover preview and apply outside Git with `GIT_DIR` pointing to another repository and apply in a Git worktree root with `GIT_DIR` pointing to a missing path. The linked worktree test continues to pass.
