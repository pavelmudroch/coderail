---
title: "Design fast verification feedback for agents"
status: "open"
---

## Outcome

Give agents fast, actionable feedback while editing Coderail and one deterministic checker to run when they believe the work is finished. The checker decides the scope and reports whether the change passes or what needs attention. Keep the existing 100% branch, function, and line coverage requirements. Organize tests around observable contracts and select relevant suites without requiring mirrored paths. The checker owns the decision to run mutation testing, with a policy that limits its runtime.

## Current behavior and evidence

- [`.coderail/config`](../../config) maps each selected production file to a same-path test and requires that test to exist. Selecting a test file also requires the paired production file and triggers mutation testing.
- [`deno.json`](../../../deno.json) sets branch, function, and line thresholds to 100%. The installed Deno supports `deno test --related` for direct and transitive imports.
- In an isolated fixture, one source path selected two differently named tests, including one that imported the source through a facade. Both contributed to the source file's 100% coverage. An unrelated suite was skipped. The 100% report omitted a second requested source file that was never loaded and still exited successfully. Coverage enforcement needs to distinguish an absent profile for runnable code from a legitimate type-only module.
- The pinned Biome schema includes `noExcessiveLinesPerFunction`, `useMaxParams`, and `noExcessiveCognitiveComplexity`. CRAP combines cyclomatic complexity and per-function coverage, and equals cyclomatic complexity at full coverage. The Biome rules surface the specific maintainability signal at the relevant function.
- An isolated Deno 2.9.8 fixture confirmed repeated `--related` flags select the union of matching test modules and run a test that imports two targets only once. An edited test can itself be another `--related` target. Supplying it as a positional argument instead restricts test discovery to that path.
- [`cr verify`](../../../src/commands/verify/run-checks.ts) caches identical complete argument arrays across file rules. It does not merge separate commands containing different file paths. File-rule placeholders come from the current file only.

## Proposed workflow

1. **While editing:** Run a focused behavior test and style checks for touched files. When fixing a bug, demonstrate that the regression fails with the old behavior and passes with the fix. Assert results, errors and persisted effects at the smallest relevant module or command boundary. Use direct tests for stable contracts whose edge cases benefit from isolated diagnostics.
2. **Before handoff:** Run `cr verify --changed`. Use the per-file rules for Biome checks and run one batch of Deno tests after the file-level phase. One candidate is a batch command that receives the selected paths from Coderail and passes one `--related` flag per source or test path. A simpler prototype can call `deno test --changed` once if Deno's change selection matches the intended scope. Collect fresh coverage once and enforce 100% on the relevant runnable production source. Report missing coverage profiles explicitly. Account for subprocess-only coverage and test paths, and measure the full suite as a baseline for deciding when broader checks should run.
3. **Maintainability feedback:** Use Biome length, parameter count and cognitive complexity rules as warnings. Pilot them on touched production code and tune thresholds on real changes. Display rule diagnostics without letting warnings alone fail the checker.
4. **Mutation:** Use a conditional batch under the same finish command. The first proposed policy runs after green ordinary checks when a production diff intersects covered, eligible mutation sites. Cap the number of mutants deterministically and report skipped or incomplete work. Keep ordinary tests and coverage as the default feedback for test-only edits while the cost and value of automatic test-only audits remain open. See the [mutation testing idea](../evaluate-a-deno-mutation-testing-replacement/IDEA.md).

## Proposed finish check contract

- Follow the configured Biome formatting policy before testing. The existing per-file rule uses `--write`. Use fresh coverage from the current run.
- Add batch rule support to `cr verify`. A batch rule matches against the same selected path set as the per-file rules and runs once with the deduplicated matching paths as individual command arguments. Run the test batch after the file-level phase. The configuration syntax and how batch results are displayed remain open.
- Return success only when required checks pass. Distinguish a failed check from an inability to finish the check. Show warnings separately.
- Identify the scope that ran and provide a location and actionable diagnostic for each blocker where the underlying tool supplies one. A repeat run for the same inputs should select the same checks.

## Proposed batch rule interface

~~~toml
[[verify.batch]]
name = "Deno tests and coverage"
patterns = ['src/${dir:**/}${name:*}.ts', 'tests/${dir:**/}${name:*}.ts']
command = ["deno", "run", "-A", "tools/internal/verify-tests.ts"]
args_per_file = ['${path}']
~~~

- Match against the selected paths from `cr verify`, including explicit paths. Match any listed pattern, deduplicate overlapping matches, and append one argument group per path in stable order. In the proposed syntax, `${path}` in `args_per_file` is the project-relative path. Pass arguments directly to the process. A direct Deno batch could use `['--related=${path}']` with the same mechanism.
- Execute each batch once after file rules succeed and before post hooks. An empty batch does not spawn a process. Include the batch name, matched paths, and expanded command in dry output. Report its result once and fail verification if it fails.
- Keep Coderail responsible for selecting, matching, and executing commands. Use a named tests-and-coverage batch followed by a named mutation batch. The project tools own Deno test selection, coverage enforcement, and mutation eligibility. Reuse baseline results from the current invocation for mutation. The mechanism for handing those results between batches remains open.
- Extend the verify configuration and its validation to accept batches. Compile matching alongside existing verify patterns and run batches through the existing command execution path. The exact schema and the reporting contract are proposals for review.

## Proposed named checks

- Add optional `name` to `[[verify.rules]]` and use the same field on `[[verify.batch]]`. Names are display labels. They do not change matching, command deduplication, or execution policy. Preserve the existing output for configurations without names.
- Group the final summary by check name in configured order. For named file rules, show one status per check and path. The same file can pass lint and format and have a separate complexity result. For a batch, show one result for the whole command, with the input scope and failure details available in detailed output. Keep live diagnostics separate from the grouped summary.
- Biome's function length, parameter count and cognitive complexity diagnostics are warnings. Display the diagnostic even when the file passes. Generic verify results use the process outcome. Exact warning counts or a machine-readable warning status would require a structured diagnostic interface.
- Show mutation as skipped with a reason when the ordinary gate blocks it or when no eligible mutants exist. A coverage or tests failure belongs to the tests-and-coverage batch instead of every input path.

## Verification expectations

- Show two source edits selecting overlapping suites, with each test module running once, plus an explicitly changed test and a source file whose coverage is split across suites.
- Report a changed runnable file with no profile explicitly, and distinguish a file with only erased type declarations.
- Include a subprocess-only CLI case and verify that both selection and collection account for its execution.
- Show an agent the failing behavior, uncovered locations, or specific maintainability warning with enough context to act. Measure wall-clock time on representative changes.
- Confirm warnings alone produce a successful result, a required failure produces a nonzero exit, and a failed or incomplete runner cannot be reported as a successful verification. Confirm the test phase sees any file-level formatting fixes.
- Verify grouped output shows a file under each check it ran, preserves command deduplication, and reports a shared suite failure only once. Determine terminal and machine-readable representations for named outcomes and skips.

## Open decisions

- Measure full-suite time and coverage on representative handoffs. If narrowing is needed, agree on the deterministic full-suite triggers and how coverage applies to the selected source.
- What warning thresholds give useful feedback on real agent changes?
- Review the batch rule syntax, its failure and ordering behavior, and how batch results should appear in terminal and machine-readable output. A Deno `--changed` command can test the workflow before batch support exists.
