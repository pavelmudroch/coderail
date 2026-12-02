---
name: ticket
description: Invoke this skill only if explicitly asked to create tickets.
---

## Goal

Decompose available implementation context into small, actionable tickets.

- Define tickets as vertical slices delivering specific features or value across required system layers.
- Define tasks as focused horizontal slices scoped to individual layers, components, or concerns.
- Keep tickets small and actionable.
- Minimize task dependencies and file overlap.
- Declare explicit dependencies between tickets.
- Include test tasks where they provide meaningful behavioral validation, and place them before the corresponding implementation tasks. Do not manufacture runtime-test tasks for type-only changes; define independently verifiable tasks using type correctness and configured verification instead.

## Boundary

- Follow [ticket shape](references/ticket-shape.md).
- Create tickets using `cr ticket --json create <title>`.
- Declare dependencies using repeated `-d <ticket-id>` options.
- Edit only ticket files returned by `cr ticket --json create`.
- Preserve CLI-generated front matter.
- If the context is an idea without status 'ready', report failure.

## Work Context

Before creating any tickets:

1. Inspect the current work context using `cr work --json`.
2. If already on a work branch, continue within the existing work.
3. Otherwise, derive a concise work title and ask the user whether to start a linked checkout from committed local `main` or continue on the current branch.
4. If the user chooses new work, invoke `cr work start "Some work TITLe!"` with the chosen title. This example creates `<repo>.worktrees/some-work-title` next to the primary checkout. A fresh checkout sees committed files at its starting point. If planning has begun, use the carry prompt or pass the user's choice as `--yes` to copy pending changes, including ideas, or `--no` to start fresh. Use `--no-worktree` for an in-place start from clean local `main`.
5. Enter the reported checkout before exploration or ticket creation. If work creation fails, inspect the reported branch and checkout before retrying and wait for a successful start before creating tickets.

## Completion

For each implementation unit:

1. Create a ticket and declare its dependencies.
2. Describe its purpose briefly.
3. Add numbered checkbox tasks under `## Tasks`.
4. Specify implementation scope, expected outcome, and validation criteria for each task under `## Task details`.
5. Reference relevant files, documentation, specifications, and related tickets under `## References`.
6. Verify that every task is independently actionable and has verifiable outcomes.
7. Create or update TICKETS.md with ticket references, next to corresponding IDEA.md if applicable and mark idea archived `cr idea archive <idea-path>`.
