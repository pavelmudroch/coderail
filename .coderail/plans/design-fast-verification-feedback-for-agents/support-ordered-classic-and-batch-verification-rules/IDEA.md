---
title: "Support ordered classic and batch verification rules"
status: "archived"
---

## Outcome

Let projects interleave classic and batch rules in one ordered `cr verify` configuration and see actionable terminal results. The command supplies selected paths and runs configured commands. Repository tools own test selection, coverage, mutation, and artifact management.

The [repository verification workflow](../build-coderail-repository-verification-workflow/IDEA.md) consumes this interface.

## Current behavior

- [`cr verify`](../../../../src/commands/verify/run-checks.ts) caches identical complete argument arrays across file rules. It does not merge separate commands containing different file paths. File-rule placeholders come from the current file only.
- [`cr verify --changed`](../../../../src/commands/verify/select-files.ts) selects existing files from Git status, including untracked files. Deleted files and changes already committed on the branch are outside that selection.
- [`cr verify`](../../../../src/commands/verify.ts) uses the caller’s managed worktree as its project root.

## Selection and execution contract

- Include deleted paths in `--changed` selection. Classic rules skip deleted paths and batch rules can collect them.
- Treat a rename selected by `--changed` as a deletion at the old path and an addition at the new path. Classic rules check the new file and batch rules can collect both paths. An explicitly supplied missing path remains a selection error.
- Follow the execution order in configuration. Classic and batch rules can be interleaved, including a batch as the first rule. The repository chooses where formatting runs. The existing Biome rule uses `--write`.
- Classic rules run for matching paths and report a result per matching path under the rule name. Existing `requires` checks still skip paths whose required files are missing. The first failed classic command stops the remaining classic commands and rules for that path. Other paths continue.
- Within a classic rule, finish each configured command position across all eligible paths before advancing to the next position. For two paths and `[lint, format, shared]`, run lint for both, then format for both, then the shared command once. Reuse identical expanded argument vectors across paths at the same command position and apply the shared outcome to all participating paths. A later configured position runs against the checkout state at that point.
- Each batch rule collects configured values from its matching paths. If an earlier classic rule failed for any matching path, skip the entire batch and report the reason. Otherwise execute its configured command list once for the collected scope and report one overall result under its name. A failure on a path outside the batch has no effect on that batch.
- A failed batch makes verification exit nonzero. Its result has no per-path attribution, so later rules continue under their own eligibility conditions.
- Return nonzero when a required rule fails or cannot finish. Show actionable command diagnostics when available.

## Batch rule format

Use the existing ordered rule array. Classic entries keep `pattern`, `commands`, and `requires`, and can add a display name. Batch entries declare `kind = "batch"`, `patterns`, `commands`, and `args_per_path`. Both rule types accept one or more commands as an array of argument vectors.

~~~toml
[[verify.rules]]
kind = "batch"
name = "Deno verification"
patterns = ['src/${dir:**/}${name:*}.ts', 'tests/${dir:**/}${name:*}.ts']
commands = [["deno", "run", "-A", "tools/internal/verify-tests.ts"]]
args_per_path = ['${@path}']
~~~

- Match against the selected paths from `cr verify`, including explicit paths. Use the first matching pattern's captures and append one argument group per path in stable order. In the proposed syntax, `${@path}` in `args_per_path` is the project-relative path. The `@` prefix distinguishes a built-in from user-defined captures such as `${path}` in existing rules. Pass arguments directly to the process. A direct Deno batch could use `['--related=${@path}']` with the same mechanism. Require referenced captures in every eligible pattern so any first match can expand the template.
- Execute each eligible batch once at its configured position. An empty batch does not spawn a process. Include the batch name, matched paths, and expanded commands in dry output. Report its result once and fail verification if it fails.
- Collect the arguments once and append the same argument list to each command. Commands run in array order. Stop the current batch at its first failed command and let subsequent rules retain their own eligibility.

## Terminal output

- Use terminal output for the agent workflow, including the existing normal, short, and dry modes. Machine-readable reporting is outside this change.
- Add optional `name` to classic rules and use the same field on batch rules. Names are display labels. They do not change matching, command deduplication, or execution policy. Preserve the existing output for configurations containing only unnamed classic rules. Use the rule kind and position as the fallback label for unnamed rules in the grouped summary.
- Group the final summary by check name in configured order. For named classic rules, show one row per matching path. The same file can pass lint and format and have a separate complexity result. Show one row per batch and include the blocking path when an earlier classic failure skips the batch. Keep live diagnostics separate from the grouped summary. Detailed output can show the input scope and command failure details.

## Module boundaries

- [`src/conf/configuration.ts`](../../../../src/conf/configuration.ts) and [`src/conf/validate-configuration.ts`](../../../../src/conf/validate-configuration.ts) define and validate both entries in the existing ordered rule array, including existing classic fields.
- [`select-files.ts`](../../../../src/commands/verify/select-files.ts) returns selected project-relative paths and their deletion status. [`compile-rules.ts`](../../../../src/commands/verify/compile-rules.ts) matches configured patterns and expands command arguments from each match. These modules keep Git selection and template expansion outside execution policy.
- [`run-checks.ts`](../../../../src/commands/verify/run-checks.ts) executes ordered rules and deduplicates commands within a classic command position. It returns ordered rule results with classic per-path outcomes or an aggregate batch outcome. Batch results carry the matched paths and, when blocked, the path or paths with earlier classic failures. [`verify.ts`](../../../../src/commands/verify.ts) handles CLI options, preparation and cleanup hooks, and renders the results. Hooks wrap applicable work, including invocations with only batch work.

## Verification expectations

- Exercise a batch before a classic rule and one after a formatter. Check that an earlier classic failure skips later classic checks for that path and skips an overlapping batch, while a disjoint batch still runs.
- Exercise a deletion-only change and a rename. Confirm both paths of a rename reach the batch, only the new path reaches classic rules, and a missing explicit path still errors.
- Check batch argument ordering, paths with spaces, first-match captures, the same collected suffix on each command, and fail-fast behavior within a batch. Confirm a failed batch leaves later rules eligible.
- Verify grouped output shows a file under each check it matched, reports a shared suite failure only once, and names the blocking path for a skipped batch.
- Verify two paths finish their path-specific commands before a shared command, that the shared command runs once and its result reaches both paths, and that repeating a check after a formatter executes it again.
- Confirm a failed command yields a nonzero exit and detailed diagnostics, and dry mode shows the planned command without running it.

## Implementation freedom

- Choose the internal result type and terminal layout within the reporting contract above. Use the existing command execution path and keep repository-specific test policy in the configured script.
