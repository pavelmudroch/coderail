---
id: "0017"
slug: "move-coderail-generated-file-attributes-into-coderail"
title: "Move Coderail generated-file attributes into .coderail"
status: "closed"
created_at: "2026-12-07T13:15:12.946Z"
updated_at: "2026-12-07T13:25:09.192Z"
dependencies: []
reason: "done"
---

# Move Coderail generated-file attributes into .coderail

Generate the Linguist rule in `.coderail/.gitattributes` so Coderail's GitHub diff and language-statistics settings live alongside its project metadata. Make the file eligible for version control through Coderail's ignore rules.

## Tasks

1. [x] Update regression tests for the new attributes location
2. [x] Move attribute generation and add the ignore exception
3. [x] Adopt the new layout in Coderail and document migration

## Task details

### 1. Update regression tests for the new attributes location

Update the project initialization and CLI tests to exercise the new path.

- **Expected outcome.** Cover creation and reruns at Git worktree roots, including linked worktrees. Cover template-provided attributes, dry-run reporting, and the existing eligibility rules for other targets.
- **Validation.** Use `git check-attr` for direct and nested Coderail paths, a source path, and a config path with a local override. Use Git to verify that the attributes file is eligible for tracking and runtime output is still ignored. Cover an existing project whose ignore file predates the new exception.

### 2. Move attribute generation and add the ignore exception

Write `** linguist-generated` to `.coderail/.gitattributes` and add `!/.gitattributes` to the ignore rules that init installs and repairs.

- **Expected outcome.** Preserve existing attribute bytes and rule order by prepending the default when absent. Handle template content before adding the default and report the new path in `cr init --dry`. Keep the Git worktree-root check. Treat the new ignore exception as optional for runtime initialization and doctor checks so existing projects remain usable before rerunning init.
- **Validation.** Run the updated initialization tests and confirm that a second init adds neither rule again. Confirm that a plain dry-run leaves both files untouched and that init preserves an existing root `.gitattributes` byte for byte.

### 3. Adopt the new layout in Coderail and document migration

Move this repository's default into `.coderail/.gitattributes`, add the local ignore exception, and update the init command guide.

- **Expected outcome.** Explain how to rerun init and commit both files. Explain that local attributes override root-level Linguist rules, so an existing config exception belongs below the new default as `/config -linguist-generated`. Document manual removal of the old root default after moving any exceptions.
- **Validation.** Check that Git recognizes the new rule for representative Coderail files and that the guide uses the new path and exception syntax.

## References

- [Project initialization](../../../src/project/initialization.ts)
- [Runtime initialization check](../../../src/runtime/context.ts)
- [Doctor project checks](../../../src/commands/doctor/project.ts)
- [Project initialization tests](../../../tests/project/initialization.test.ts)
- [Init CLI tests](../../../tests/commands/init.test.ts)
- [Command guide](../../../docs/COMMANDS.md)
- [Original GitHub diff ticket](../closed/0004-collapse-coderail-diffs-by-default-in-github-pull-requests.md)
- [Git attributes](https://git-scm.com/docs/gitattributes)
- [Git ignore](https://git-scm.com/docs/gitignore)
