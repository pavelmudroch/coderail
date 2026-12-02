---
title: "Collapse Coderail files by default in GitHub pull requests"
status: "archived"
---

## Outcome

Collapse diffs for tracked files under the repository-root `.coderail/`
directory by default in GitHub's **Files changed** view. Project-specific
attribute rules can keep selected diffs visible. Reviewers can expand
collapsed diffs when they need to inspect planning or ticket changes.

## Attribute rule

Have `cr init` add this rule to the root `.gitattributes` on first
initialization and when rerun in an existing project:

```gitattributes
/.coderail/** linguist-generated
```

Preserve unrelated attributes and avoid adding duplicate rules. Document
how to adopt the rule by rerunning `cr init`, and include the rule in this
repository. GitHub uses the committed attribute to hide matching diffs by
default and exclude the files from language statistics.
[GitHub Docs](https://docs.github.com/en/repositories/working-with-files/managing-files/customizing-how-changed-files-appear-on-github)

## Initialization behavior

- Limit automatic setup to initialization targets that are Git worktree
  roots. Non-Git targets and targets inside a worktree below its root are
  outside automatic setup.
- Prepend the default when the root `.gitattributes` exists. Later matching
  rules override it per attribute. The rule `/.coderail/config -linguist-generated`
  can keep configuration changes visible. Leave any already-present default
  in its current position.
  [Git attributes documentation](https://git-scm.com/docs/gitattributes)
- Put the behavior inside `ProjectInitialization.initialize` in
  `src/project/initialization.ts`, using the existing options and report.
  Determine eligibility against the actual initialization target, including
  an explicit `--dry <directory>` target. In preview without a directory,
  report the planned change without writing it.
- Apply the rule after successful template processing. A template can
  supply the initial attributes. Standard template conflict handling applies
  on later runs, even if the added default is the only difference from the
  template asset. Preview uses the planned template asset content and
  follows the existing policy for startup scripts, whose effects are only
  available during apply.
- Document initialization and adoption on reruns in `docs/COMMANDS.md`.

## Verification expectations

- Use `git check-attr` for direct and nested `.coderail/` paths, a source
  path elsewhere, and a Coderail path with an explicit visibility exception.
- Exercise first initialization and a rerun in an existing project missing
  the rule, with a missing or populated `.gitattributes`. Confirm another
  rerun adds no duplicate. Check dry-run reporting without writes and target
  selection for nested and non-Git directories.
- Check that a template can supply the initial `.gitattributes` and that
  rerunning that template handles the changed asset through the usual
  conflict path.
- In GitHub, check a PR that changes both Coderail files and source code.
  Confirm the Coderail diffs start collapsed and can be expanded.
