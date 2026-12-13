---
id: "0002"
slug: "run-batch-verification-rules-alongside-classic-rules"
title: "Run batch verification rules alongside classic rules"
status: "closed"
created_at: "2026-12-13T20:13:07.269Z"
updated_at: "2026-12-13T20:27:41.908Z"
dependencies:
  - "0001"
reason: "done"
---

# Run batch verification rules alongside classic rules

Let projects mix aggregate commands with per-file checks in one ordered rule list. Each batch receives arguments derived from all matching selected paths and reports one result.

## Tasks

1. [x] Specify mixed-rule configuration, execution, and reporting in tests
2. [x] Validate and compile batch rules
3. [x] Execute batches at their configured positions
4. [x] Render batch outcomes and document mixed rules

## Task details

### 1. Specify mixed-rule configuration, execution, and reporting in tests

Cover a batch first and a batch after a formatter. Exercise explicit paths, stable argument order, a path containing spaces, and a path matching two patterns with different captures. Expect the first match to supply captures and every command to receive the same suffix. Assert that a capture missing from any configured pattern is rejected. Cover an empty batch, overlapping and disjoint batches after a classic failure, a batch command failing before later commands in the same batch, and later rules continuing after a failed batch. Exercise a batch-only invocation with hooks, and verify one aggregate row, blocking paths, dry plans, failure diagnostics, and nonzero exit.

### 2. Validate and compile batch rules

Extend the existing ordered array with entries declaring `kind = "batch"`, `patterns`, `commands`, and `args_per_path`, with optional display names. Validate one or more batch command vectors and preserve accepted classic configuration. Reuse classic pattern semantics. Compile first-match expansion for each path, validate that each referenced capture is available in every pattern, and support `${@path}` as the project-relative path in `args_per_path`. Keep user-defined captures such as `${path}` distinct. Validate parsing and order through the normal configuration loader and confirm each expanded value remains a single argument.

### 3. Execute batches at their configured positions

Collect matching paths and their argument groups in stable selection order. Skip an empty batch without spawning a process. If any matching path failed an earlier classic rule, skip the entire batch and retain its blocking paths. Otherwise pass the same collected suffix directly to every configured command in order. Stop that batch at its first failed command, record one aggregate result, and leave later rules eligible under their own conditions. Return matched paths and command outcomes for reporting. Update hook eligibility to include batch-only work. Confirm the order, isolation, and hook tests pass.

### 4. Render batch outcomes and document mixed rules

Show one summary row per batch in configuration order, including for a blocked batch with its blocking paths. Use configured display names or the rule kind and position. Include the batch label, matched paths, and expanded commands in dry output without spawning processes. In detailed output, surface available failure diagnostics and keep live output separate from the summary. Return nonzero when a batch or other required verification step fails or cannot finish. Document a mixed configuration and confirm existing unnamed classic output still passes its compatibility tests.

## References

- [Ready idea](../../plans/design-fast-verification-feedback-for-agents/support-ordered-classic-and-batch-verification-rules/IDEA.md)
- [Classic rule ordering](0001-run-classic-verification-rules-in-configuration-order.md)
- [Configuration loading](../../../src/conf/load-configuration.ts), [validation](../../../src/conf/validate-configuration.ts), and [rule compilation](../../../src/commands/verify/compile-rules.ts)
- [Rule execution](../../../src/commands/verify/run-checks.ts), [verification command](../../../src/commands/verify.ts), and [CLI tests](../../../tests/commands/verify.test.ts)
- [Command documentation](../../../docs/COMMANDS.md)
