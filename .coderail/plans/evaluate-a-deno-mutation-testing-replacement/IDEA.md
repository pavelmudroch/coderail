---
title: "Evaluate a Deno mutation testing replacement"
status: "open"
---

## Outcome

Decide whether Coderail should keep, adapt, or replace Mutasaurus. Establish what a Deno-native replacement would need to prove before choosing an implementation or committing to a published package.

The motivating use cases are reducing equivalent loose-versus-strict equality mutants, running from the single test path available to `cr verify` without supplying source paths, and controlling exhaustive generation with a custom comment discovered automatically.

The [repository verification workflow](../design-fast-verification-feedback-for-agents/build-coderail-repository-verification-workflow/IDEA.md) delegates tests, coverage, and the automatic mutation stage to one repository script. Test changes trigger a mutation audit after the ordinary tests and coverage pass. If the only test changes are deletions, the full-suite coverage check completes verification. The agent runs the same command for every handoff. The script owns the per-invocation temporary directory and cleanup and can share the clean test baseline with mutation. Runtime is a constraint on the candidate budget.

## Agreed mutation gate

- Evaluate an audited mutant against relevant suites. The edited suite's result is diagnostic. A kill by any relevant suite passes the gate for that mutant. A mutant that survives all relevant suites fails the gate.
- Choose the budgeted candidate set before execution. A required audit that crashes, times out, or leaves planned work incomplete fails verification. Report the selected and evaluated counts and the outstanding candidates. Completing a smaller planned set satisfies the gate.
- Audit the suites that consume a changed test helper or fixture. Use static dependencies and explicit associations for runtime-only consumers. If the repository script cannot identify a consumer, fail with the unmapped path so an association can be added.
- When the test itself changed, include every imported production file in the mutation scope, even when the caller supplies a narrower list of changed source files. For example, a changed `read.test.ts` expands the scope beyond an explicitly supplied `read.ts` to its other imported production files. If the test itself did not change and the caller supplies changed production paths, those paths limit the mutation scope.

## Current understanding

- The test-file rule in [`.coderail/config`](../../config) already supplies a matched test and source pair. [`tools/internal/mutate.ts`](../../../tools/internal/mutate.ts) selects inputs, switches Mutasaurus to exhaustive mode when the test directory has an `.exhaustive` marker, and reports the first changed line of each survivor.
- The wrapper returns success for invalid arguments. On completed runs its exit status depends only on the survivor count, so zero generated mutations, errors, timeouts, or incomplete mutants can coexist with a successful exit. Whether those should block verification is a policy decision.
- The pinned engine can receive arrays of source and test paths. It builds its own per-test coverage map and cleans up `.mutasaurus` in the configured working directory, so concurrent use requires separate working directories. It selects tests by source file rather than mutation location, and its result gives the test set and aggregate status without identifying the individual suite that killed a mutant. It supports a wall-clock timeout. Its public configuration provides no deterministic mutant-count limit and no input for reusing the verifier's coverage profiles.
- The pinned [Mutasaurus 0.1.5 mutator](https://jsr.io/@mutasaurus/mutasaurus/0.1.5/src/mutator.ts) generates edits for binary and assignment expressions. Exhaustive mode expands the replacement tables for those node kinds. A literal boolean flip or replacing an `if` condition with `false` requires new generation behavior. Mutasaurus already offers workers and timeout handling.
- The default replacement table already mixes negation with equality strictness, for example `===` → `!=`. Exhaustive mode also emits strictness-only variants such as `===` → `==`. The pinned engine selects its tables with one run-wide flag. Its configured operator list is not passed to the generator.
- Import discovery needs to account for barrel modules. The resolved graph for [`tests/fs/read.test.ts`](../../../tests/fs/read.test.ts) includes [`src/fs.ts`](../../../src/fs.ts), which reaches other filesystem helpers. Mutating every reachable module would run the focused read tests against unrelated operations and produce findings outside their intended scope.
- The local Deno 2.9.8 graph resolves `@cli` to a repository `file:` URL and `@std/expect` to a `jsr:` dependency. It also labels `import type` as a type edge separately from runtime code. Use resolved locations and edge types to classify mutation candidates, including aliases and re-exports.
- A Deno 2.9.8 fixture selected a test via both its statically imported TypeScript helper and a JSON module imported by that helper. A fixture read through `Deno.readTextFile` selected no tests by path. Shared test support can use dependency selection for imports and explicit associations for runtime-only fixtures.

## Options

| Option | Benefit | Cost or limitation |
| --- | --- | --- |
| Keep Mutasaurus and improve the wrapper | Smallest change for argument handling, diagnostics, and verification policy | Candidate generation and execution remain governed by the upstream engine |
| Patch upstream or fork | Reuse execution machinery while adding operators or fixing specific engine behavior | Upstream collaboration or ongoing responsibility for maintaining a fork |
| Trial StrykerJS with the Deno test command | Compare an existing engine before owning one | Its command runner lacks integrated coverage analysis. Coderail config and fixture compatibility need a trial. [StrykerJS configuration](https://stryker-mutator.io/docs/stryker-js/configuration/) |
| Build an internal Deno tool | Control which changes are meaningful and how the verification gate behaves | Own TypeScript edit correctness, isolation, Deno execution, timeouts, result classification and reporting |

## Candidate scope for a custom tool

### Proposed behavior

- Use the paths and clean baseline from the repository verification script. Resolve runtime import graphs through Deno so aliases and re-exports work. Restrict candidates to project source files. Use the clean baseline to identify which reachable code the selected tests actually exercise. The exact coverage filter and reporting for uncovered code remain open.
- Preserve strictness when negating equality, for example `===` → `!==` and `!=` → `==`. Omit strictness-only replacements by default. TypeScript leaves the operators in the emitted JavaScript. The motivation for filtering is that the two operators often behave identically for the operand values allowed by the types. The intentional nullish idiom `value == null` is a case where coercion does matter. Treat any coercion-specific mutations as a separate policy decision.
- Apply the comment to an entire file. The proposed default is exhaustive generation of the useful operator set at eligible sites, with a file-level comment opting into a reduced set. Compare the default against the feedback time budget before deciding. A source-file comment is the proposed placement so a file has the same policy whichever test reaches it.

### Testing and verification proposal

- Organize tests around observable module contracts. Use direct unit tests for focused contracts such as parsers and path handling when they improve diagnosis or make edge cases easy to enumerate. Exercise private implementation through its callers. Keep a small set of CLI scenarios for argument routing, exit codes, and on-disk effects.
- Run the focused test during iteration. Then run affected tests before handoff using the Deno dependency graph where it fits. Use coverage to flag missing execution and survivor details to identify missing assertions. Existing Coderail rules enforce mirrored paths and invoke mutation only for selected test files. Treat moving to boundary-based test selection as a verification policy change.
- When the selected test did not change and the caller supplies changed production paths, use those production paths as the mutation targets. Start with eligible changed locations and choose related tests that cover each site. Treat changed paths and covered sites as separate filters. Report a changed location with no coverage as such.
- When the selected test changed, use its runtime imports to establish production scope, including on mixed source and test changes. Include all imported production files in the scope before applying site eligibility and the mutation budget. A survivor in the changed suite may be killed by another suite. Label the scope and use combined relevant-suite results for the project-level gate.
- For import-derived scope, walk runtime edges in Deno's resolved graph through repository test helpers and production modules. Keep canonical local files under the configured production roots, initially `src/`. Exclude tests, type-only imports, and external packages even when their modules are cached locally. Use changed-suite coverage to identify eligible executed sites. Subprocess entry points and computed runtime paths can use explicit repository associations.
- For an automatic test-change audit, consider covered, eligible mutation sites in production code exercised by the changed suites. Use the same checkout as the ordinary coverage run. Report an empty candidate set with a reason. Capturing coverage for the changed suites separately from the full run may be necessary to attribute production execution to those suites.
- For a changed shared test helper or fixture, use the suites that import it or a repository-maintained association for runtime-only consumers as the changed-test scope. Once candidates have been selected, use all suites that exercise each candidate location to judge the mutant. The changed-test run and the broader run can share candidate results if the runner preserves which suite caught the edit.
- Deduplicate by file, source range, and replacement. Apply a configured candidate count using a stable selection order. Report the test scope, considered and evaluated candidates, limits and incomplete work. A timeout is a distinct outcome. Measure useful results and runtime before setting the default budget.
- Give agents reproducible feedback with the test name or scope, source location, precise edit and outcome. For bug fixes, a regression that fails against the old behavior and passes after the fix provides a direct check of the intended behavior. Review survivors for observable effects before adding assertions.

### Implementation responsibilities

The CLI validates the test argument and reports outcomes. Source discovery resolves the runtime graph and combines it with baseline coverage if that policy is adopted. The AST mutator owns deterministic single edits, operator selection and comment scope. The executor runs the same Deno test command against each mutant in a disposable copy that retains local edits, config, imports, and fixtures. Report path, range, before-and-after text, and outcome. Define how survivors, invalid mutants, timeouts, incomplete runs and zero applicable mutations affect the exit status. Consider concurrency once timing on representative pairs is known.

## Evidence for a decision

An isolated probe used [`src/path/is-within.ts`](../../../src/path/is-within.ts) and its [paired tests](../../../tests/path/is-within.test.ts). The baseline passed. The pinned runner reported one type-error mutant in default mode, and one killed plus three type-error mutants in exhaustive mode. Both exited successfully. Manually forcing the trailing-separator condition to `false` made the existing test fail on the trailing-root case. This confirms a useful kind of behavioral change outside the current generator's scope. It does not establish how common the gap is or how a replacement would perform.

Compare import discovery on a direct import and an alias or barrel import that reaches an unexercised sibling. Confirm an unchanged test with explicit changed source paths keeps that scope, and a changed test with the same explicit paths expands the scope to all imported production files. Verify equality negation preserves strictness and that a file-wide comment affects only the intended file. Exercise source-only and test-only changes, including two suites that disagree on a mutant. Include a fixture with known killed and surviving mutants, a failing baseline, an invalid mutant and a timeout. Confirm that local edits reach the disposable copy and the original checkout survives interruption intact. Compare elapsed time and actionable findings on comparable candidates.

## Open decisions

- Should candidates include transitive project imports reached through facades, and should only executed locations be eligible?
- Confirm source-file comment placement, the exhaustive default, the reduced operator set, and whether coercion-specific mutants have a place as explicit opt-ins.
- Decide how the runner identifies the suites that exercise each candidate location. Confirm the candidate budget and how to classify a generated mutation that cannot type-check.
- Is the intended consumer Coderail maintainers, or should the package serve independent Deno projects?
