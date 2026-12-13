---
id: "0001"
slug: "run-classic-verification-rules-in-configuration-order"
title: "Run classic verification rules in configuration order"
status: "closed"
created_at: "2026-12-13T20:13:05.126Z"
updated_at: "2026-12-13T20:20:04.179Z"
dependencies: []
reason: "done"
---

# Run classic verification rules in configuration order

Make classic checks run in the configured order across selected files. Let projects label each check so a file can have distinct lint, format, and complexity results.

## Tasks

1. [x] Specify classic ordering and terminal behavior in tests
2. [x] Accept names and execute classic rules by command position
3. [x] Render classic outcomes and document rule ordering

## Task details

### 1. Specify classic ordering and terminal behavior in tests

Extend configuration, runner, and CLI coverage. Use observable command effects to establish the order for two paths with lint, format, and a shared command. Expect both lint commands before either format command, both format commands before the shared command, and one shared execution per position. Repeat a command after formatting and assert it sees the updated file. Exercise shared failure attribution, per-path fail-fast, missing requirements, and continued checks for unaffected paths. Assert that normal, short, and dry modes show the intended statuses and that classic-only unnamed configurations retain their existing terminal output format.

### 2. Accept names and execute classic rules by command position

Accept an optional classic display name in the configuration and carry it through compilation. Keep existing patterns, captures, command vectors, and required-file checks. Run each rule in array order and finish each configured command position across eligible paths before advancing. Reuse an identical expanded vector within its position and assign the shared outcome to every participating path. Stop later classic commands and rules for a failed path. Return ordered rule results with one outcome per matching path and enough command detail for rendering. The runner tests should pass and a repeated command at a later position should execute against the checkout at that point.

### 3. Render classic outcomes and document rule ordering

Group named classic outcomes in configured order, with one row per matching path. For grouped unnamed rules, use the rule kind and position as the label. Keep the existing per-file output format when every rule is classic and unnamed. Keep live diagnostics separate from the summary, show available diagnostics in detailed output, and preserve nonzero exit on failure. Keep dry mode side-effect free. Update command help and the verification documentation for names and command ordering. Confirm the CLI tests cover grouped and legacy output.

## References

- [Ready idea](../../plans/design-fast-verification-feedback-for-agents/support-ordered-classic-and-batch-verification-rules/IDEA.md)
- [Configuration](../../../src/conf/configuration.ts) and [validation](../../../src/conf/validate-configuration.ts)
- [Rule compilation](../../../src/commands/verify/compile-rules.ts) and [execution](../../../src/commands/verify/run-checks.ts)
- [Verification command](../../../src/commands/verify.ts) and [CLI tests](../../../tests/commands/verify.test.ts)
- [Command documentation](../../../docs/COMMANDS.md)
