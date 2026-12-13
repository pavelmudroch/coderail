---
title: "Design fast verification feedback for agents"
status: "split"
---

## Outcome

Give agents fast, actionable feedback while editing Coderail and one deterministic checker to run when they believe the work is finished. The checker decides the scope and reports whether the change passes or what needs attention. Keep the existing 100% branch, function, and line coverage requirements. Organize tests around observable contracts and select relevant suites without requiring mirrored paths. The checker owns the decision to run mutation testing, with a policy that limits its runtime.

## Shared decisions

- Verify pending changes before committing. Agents commit only after successful verification and can pass existing paths explicitly when they need to check additional files. Automatic selection does not need to include prior commits.
- For parallel tasks in separate worktrees, `cr verify --changed` can select each agent's pending files independently. In a shared checkout, explicit paths can scope each agent's run to files they changed. Suites related to both path sets may still run in both invocations, and both runs see the same working tree.
- Agents use the terminal summary. The generic command owns path selection, configured rule execution, and reporting. The repository script owns test scope, coverage, optional mutation, and per-invocation isolation.

## Child ideas

- [Ordered classic and batch verification rules](support-ordered-classic-and-batch-verification-rules/IDEA.md) defines the generic configuration and execution contract.
- [Coderail repository verification workflow](build-coderail-repository-verification-workflow/IDEA.md) uses that contract to run the repository’s checks.
- [Evaluate a Deno mutation testing replacement](../evaluate-a-deno-mutation-testing-replacement/IDEA.md) remains a separate idea linked to the repository workflow.
