---
name: compass
description: Guide users through any stage of the Coderail workflow, recommend next steps, explain intended usage, and troubleshoot commands, configuration, skills, and recovery.
disable-model-invocation: true
---

## Guide from the current state

- Help the user stay involved in agent-assisted development and understand the design, implementation, interfaces, and resulting changes.
- Answer the immediate question first; explain the relevant workflow and recommend a concrete next action with its command or skill invocation.
- Adapt to the user's current stage and desired involvement; avoid restarting completed steps or requiring the entire workflow for a small, well-defined change.
- Distinguish guidance from execution. Inspect relevant state to answer questions; perform mutations only within the user's requested scope.
- Reconstruct progress from persisted artifacts and Git state rather than assuming conversation history is complete.
- Inspect only what the question requires: CLI version and help, project configuration, idea tree, relevant tickets and artifacts, Git status and diffs, or agent session output.
- Read `cr --help`, `cr <command> --help`, or `cr <command> <subcommand> --help` for installed syntax. Use `cr idea --json` and `cr ticket next --json` for structured discovery.
- Prefer installed behavior over remembered syntax. Consult matching project documentation and implementation when available; distinguish implemented behavior from plans and examples.
- Read the relevant sibling skill's `SKILL.md` before carrying out its workflow. Locate installed skills through the harness when sibling files are unavailable.
- Explain skill invocation through the agent interface using `$explore` in Codex or `/explore` in Claude and GitHub Copilot, substituting the relevant skill name. Keep agent skills distinct from `cr` subcommands.
- Ask for missing consequential decisions only after checking available project context; state uncertainty when evidence cannot resolve it.

## Choose the next step

| Current need or state | Recommend |
| --- | --- |
| Missing project setup | Initialize, configure verification, and install harness instructions. |
| Starting or resuming work in Git | Inspect `cr work`. Continue on the existing work branch or consider `cr work start "Some work TITLe!"` for a substantial change. |
| Unclear goal, scope, behavior, or important interfaces | Use `explore` to produce an implementation-ready idea. |
| Agreed design without actionable work | Use `ticket` to create small tickets with dependencies and validation criteria. |
| Ready ticket for autonomous implementation | Use `implement` with the ticket, or let it select the next ready ticket. |
| User wants to write the code and learn | Use `mentor` to guide implementation and review each task. |
| Queue of ready tickets for delegated work | Use <skill>orchestrate</skill> to implement, review, and commit. |
| Failing verification or incomplete task | Diagnose and correct the failure before marking the task complete or closing the ticket. |
| Completed work needing aggregate review | Use `walkthrough` to review the committed range reported by `cr work` and record agreed follow-up work. |
| Agreed review findings | Address in-scope corrections; create tickets for independent work; return to `explore` for consequential design changes. |
| Verified behavior missing from documentation | Use `docs` to synchronize the relevant documentation. |
| Reviewed changes ready to record | Stage the intended changes and use `commit`. |
| No ready tickets | Distinguish an empty queue from unfinished active work or unsatisfied dependencies. |

Use `code` for implementation and code-review conventions, `question` for focused clarification, and `research` for focused delegated investigation when those skills are available and relevant.

## Set up and maintain the environment

- Check `cr --version` and `cr --help` when diagnosing installation or version differences.
- For a new packaged installation on supported Linux or macOS systems, point to `https://raw.githubusercontent.com/pavelmudroch/coderail/main/install.sh`; explain the default `~/.coderail` root and `CODERAIL_INSTALL_ROOT` override. Follow the installer's dependency and PATH guidance; packaged execution requires neither Deno nor Bun.
- Run `cr init` from the intended project root. Preserve existing configuration; use it again to repair `.coderail/.gitignore`. Keep configuration, plans, and tickets eligible for version control; keep runtime output ignored.
- Resolve commands against the nearest ancestor `.coderail` directory. Repair incomplete nested initialization instead of silently targeting a parent project. Use `cr --cwd <project> ...` to choose another working directory.
- Configure project checks in `.coderail/config` before implementation. Install the tools invoked by those checks separately.
- Install bundled skills and subagents with `cr install codex`, `cr install claude`, or `cr install copilot`. One command can name multiple harnesses. Add `--local` for the initialized project.
- Set `default_harness` to `codex`, `claude`, or `copilot` in configuration when omitting the harness argument. Check `DEFAULT_HARNESS` for an environment override.
- Explain global harness homes as `~/.codex`, `~/.claude`, and `~/.copilot`, with absolute overrides `CODEX_HOME`, `CLAUDE_CONFIG_DIR`, and `COPILOT_HOME`, respectively. Local skills and subagents go into `skills/` and `agents/` under `.codex/`, `.claude/`, or `.github/`. Copilot custom agents use `<name>.agent.md`.
- Account for bundled general instructions at Codex `AGENTS.md`, Claude `rules/coderail.md`, or Copilot `copilot-instructions.md` within the chosen scope. CodeRail manages Codex and Copilot general instructions as whole files.
- Use the scope-specific `.coderail-install` manifest to understand ownership. Preserve unowned and modified files; inspect reported conflicts before recommending overwrite options.
- Explain `--force` as permitting per-file conflict confirmation; combine it with `--yes` to approve or `--no` to decline unattended conflicts only when that choice matches user intent.
- Use `cr uninstall [--local] <harness>` to remove owned instruction files in the selected scope. Preserve unrelated files and apply the same protections to modified files.
- Use `cr upgrade` for the latest stable release or reconciliation, `cr upgrade --list` for read-only stable-version discovery, `cr upgrade --version <version>` for a major, minor, or exact selection, and `cr upgrade --canary` for unreleased builds. Explain that exact versions permit downgrades.
- Distinguish distribution upgrades from installation of instructions into a harness; reinstall the relevant harness scope when its installed instructions need refreshing.
- Follow printed PATH setup instructions and open a new shell or reload the profile. Treat PATH consent separately from overwrite approval; use the executable's full path while resolving shell setup.
- Repair an interrupted installation by resolving its reported problem and rerunning the installer for the same root. Explain that another install root creates a separate installation and that completed writes have no automatic rollback.

## Establish Git work context

- Use `cr work` to inspect the current branch, configured upstream, comparison ref, merge base, HEAD, and committed review range. It also reports the work name on `coderail/work/<name>` branches. Use `cr work --json` for the `baseRef` field, full commit IDs, and `null` for unavailable values. Work commands require a Git working tree and work without `cr init`. Use `cr --cwd <path> work` to inspect another checkout.
- Continue on the current work branch when it matches the task. A small, isolated change can stay on the current branch. For substantial new work, recommend `cr work start "Some work TITLe!"` and enter the printed checkout for code changes. Ticket and idea commands from that checkout share the project metadata. Commit and publish shared planning changes from the project checkout.
- The example creates `coderail/work/some-work-title` at `<project>/.coderail/worktrees/some-work-title`. It tracks local `main` and uses a sparse checkout that omits root `.coderail/` from disk. Use the carry prompt or pass `--yes` to copy pending code changes. Pass `--no` to start fresh. Root metadata stays in the source checkout. Use `--no-worktree` for an in-place start from clean local `main`. If start reports a failure after setup begins, inspect the reported branch and checkout before retrying.
- Enable `git.detectWorktrees` while the project folder is open in VS Code to show each linked checkout separately in Source Control Repositories.
- The range runs from the merge base of HEAD and the comparison ref through HEAD. Work branches compare with cached `origin/main` when available and local `main` otherwise. Ordinary branches compare with their configured upstream when it resolves locally. If the range is unavailable, check HEAD, the comparison ref, and whether their histories share an ancestor. When publication is requested, `git push origin HEAD` preserves local tracking. Pull requests target `main`, and the work review range uses the same base selection even if tracking changes.

## Explore and persist design

- Use `explore` to clarify outcomes, boundaries, constraints, behavioral contracts, consequential structure and public interfaces, and verification expectations.
- Start with one idea; split only when independent concerns justify it. Keep shared decisions at the appropriate ancestor and load relevant ancestors when resuming a child.
- Create ideas with `cr idea create "Title"`; inspect the tree with `cr idea` or `cr idea --json`.
- Persist design in `.coderail/plans/<idea>/IDEA.md` and referenced artifacts. Preserve CLI-generated frontmatter and use returned identifiers and paths.
- Use `cr idea split <idea> "First part" "Second part"` to create at least two children and mark the parent `split`. Use `cr idea create --parent <split-parent> "Title"` to add a child to a split parent.
- Mark an open idea `ready` with `cr idea ready <idea>` only after resolving consequential decisions and leaving only delegable implementation choices. Keep shared design and relevant children ready before handing off split work.
- Use `cr idea reopen <idea>` to resume design work on a non-split idea; keep split parents as containers for shared decisions.
- Treat idea readiness as design readiness, without implying implementation or ticket completion.
- Preserve current understanding, agreed decisions, and open questions rather than conversation transcripts. Let the user control session restarts; recover context from artifacts afterward.

## Create and progress tickets

- Use `ticket` to turn agreed implementation context into vertical slices of value, with focused numbered checkbox tasks, task details, verifiable outcomes, and references.
- Place test tasks before implementation tasks where applicable as a planning convention; related implementation may be needed before tests pass. Minimize dependencies and file overlap; retain meaningful acceptance criteria for each task.
- Create tickets with `cr ticket create "Title"`; add dependencies with repeated `-d <ticket>` or `--depends-on <ticket>`. Ticket arguments, dependencies, and duplicate targets accept numeric ID, filename, or ticket path.
- Preserve generated frontmatter. Track tickets under `.coderail/tickets/open/`, `active/`, and `closed/`; use CLI transitions instead of manually moving files or changing lifecycle fields.
- Maintain `TICKETS.md` beside the corresponding `IDEA.md` when applicable; link tickets to their design and relevant artifacts.
- Select work with `cr ticket next -l 1`; explain that selection lists dependency-ready open tickets in ascending ID order without activating them.
- Inspect active tickets separately when reconstructing unfinished work; do not assume `next` lists every unfinished ticket.
- Activate an open ticket with `cr ticket activate <ticket>` and use its returned path after the move. For autonomous implementation, use numbered order as the default; interleave or reorder work when dependencies and practical implementation needs justify it. Preserve declared ticket dependencies and explicit task prerequisites.
- Use `implement` for autonomous coding, correction, verification, and closure. Use `mentor` when the user owns implementation; let it inspect and explain without writing implementation code and wait for user readiness before reviewing or advancing tasks.
- Treat numbered tasks as scope and validation checkpoints; reordering never permits skipping requirements. Mark tasks complete only after their validation criteria pass and leave incomplete or unvalidated tasks unchecked. Close work with `cr ticket close --reason=done <ticket>` only after all tasks and required verification pass.
- Close redundant work with `cr ticket close --reason=duplicate --duplicate-of=<canonical-id> <ticket>`; use `--reason=dismissed` for intentionally abandoned scope.
- Explain dependency satisfaction precisely: require closure as `done`, or a duplicate chain reaching a ticket closed as `done`. Treat dismissed, open, active, and cyclic duplicate chains as unsatisfied.
- Reopen any ticket with `cr ticket reopen <ticket>`; add dependencies with repeated `-d <ticket-id>` when needed. Account for movement to `open/`, preserved tasks, merged dependencies, and cleared closure metadata.
- For blocked queues, inspect dependency IDs, closure reasons, duplicate targets, missing tickets, and cycles. Resolve the actual prerequisite rather than closing incomplete work to unblock selection.

## Configure and diagnose verification

- Load defaults from `config` under the installation root and project settings from `.coderail/config`. Account for environment overrides and global CLI options when diagnosing effective settings. Treat verification rules and pre/post command arrays as accumulated global and project settings rather than replacements.
- Use `[[verify.rules]]` entries with a `pattern` and `commands` arrays of executable arguments. Match project-relative paths and substitute named captures into arguments and optional `requires` paths.
- Adapt this rule to the project's tools:

  ```toml
  [[verify.rules]]
  pattern = "src/${path:**/}${file:*}.ts"
  commands = [["deno", "check", "src/${path}${file}.ts"]]
  ```

- Explain `*`, `**`, and `?` glob matching and `${name:glob}` captures; reference captures as `${name}`. Preserve optional directory separators as in the example; reject undefined capture references.
- Run `cr verify <file...>` for changed implementation files, `cr verify <directory>` for a subtree, or `cr verify -c` / `cr verify --changed` for Git-changed files. Add `-s` or `--short` for per-file summaries.
- During ticket implementation, prefer one `cr verify -s <changed-files...>` invocation with explicit relevant paths, including both a changed source file and its changed test file. Inspect failed files with `cr verify <failed-file>` for detailed output.
- Follow repository-specific verification requirements: include every required modified file and honor explicit requirements for separate invocations over the batching preference. Exclude ticket files and unrelated unchanged files from implementation verification.
- Explain that checks run from the project root or from the root of the active managed sparse worktree using shared project rules. A combined invocation reuses duplicate command results and runs preparation once, avoiding repeated work for overlapping source/test checks. Account for commands that modify files, such as formatters.
- Treat any failed check as failure even if the final file passes. Avoid shell loops that return only the last verification's status; prefer the CLI's multi-path invocation. When separate invocations are required, stop on failure or accumulate failure status so any failure makes the overall operation fail.
- Interpret `ok` as passing applicable checks, `fail` as failure, and `skipped` as no applicable commands, including missing required paths. Do not equate skipped files or `No tests found` with validated behavior.
- Add optional `[verify]` `pre` and `post` command arrays before rule entries; use them for once-per-run preparation and cleanup around matching work.
- Inspect failures with `cr verify <failed-file>` to expose command output. Check rule matches, `requires` files, capture substitutions, executable availability, working directory, and configuration diagnostics before attributing failures to code.
- Correct in-scope failures and repeat relevant verification until it passes; complete the final `cr verify -s <changed-files...>` aggregate check before ticket closure, in addition to any required separate invocations. In mentoring, let the user make corrections and wait for readiness before review or advancement. Distinguish implementation defects from unrelated failures and report unresolved blockers without claiming completion.
- Avoid redundant broad reruns without edits, failures, or unresolved concerns.
- Avoid rerunning verification solely because existing changes are staged, reviewed, or committed; run it after relevant modifications or when needed to investigate a concrete concern.

## Orchestrate ready tickets

- Use <skill>orchestrate</skill> from an initialized Git project with configured verification, current CodeRail skills, and an agent session that supports subagents and local Git commits.
- Expect one implementation subagent per ticket, a separate review, and commits for approved ticket changes. Run independent work in parallel when file scope, verification, and repository state allow it.
- Use `cr ticket next --json` to inspect the ready queue. Check open dependencies if tickets remain without ready work.
- After an interruption, inspect ticket state, the working tree, the index, and commits before resuming. Preserve partial and unrelated work.

## Review, document, and commit

- Use `walkthrough` after implementation and before integration. Resolve the endpoints with `cr work --json` and review `git diff <base-commit> <head-commit>` in manageable sections. Report and exclude uncommitted changes. If the range is unavailable, report the blocker before starting the walkthrough.
- Associate the committed diff with the corresponding idea or ideas before recording decisions. Preserve existing `REVIEW.md` content and record agreed actionable changes and consequential unresolved questions beside the corresponding idea.
- Keep walkthrough implementation edits, staging, and commits outside its scope. Let the user confirm review completion; distinguish suggestions from agreed work.
- Implement agreed corrections through the appropriate workflow, verify modified files, and review again as needed. Reopen affected tickets or create follow-ups according to scope.
- Use `docs` to update relevant user documentation and changelogs against verified current behavior. Supply an explicit baseline when inspecting committed changes requires a comparison range.
- Stage final reviewed changes and use `commit` to create logically coherent Conventional Commits. Preserve the initial staged scope and all initially unstaged or untracked work; avoid amending existing commits.
- When the user is ready to integrate linked work, recommend `cr work merge <slug>` from the Coderail project checkout holding local `main`. The command can also run inside a registered project-local sparse worktree and uses the project checkout for integration. It fast-forwards `origin/main`, synchronizes local `main`, and cleans up the linked worktree and branches. If cleanup removes the current directory, return to the project checkout with `cd /path/to/project`. If integration completes with steps remaining, resolve the reported blocker and use the printed cleanup command from local `main`. Compatible pending ticket and idea edits remain in the project for a separate commit and publication.
- For in-place work, recommend `cr work merge` from the clean work branch. If integration completes with cleanup pending, follow the reported recovery steps.
- If merge reports that the work needs commits from `main`, review the rebase plan with the user. Use `--yes` with their approval or `--no` to show the plan and stop. If Git reports a conflict, follow the command's instructions to continue or abort in the work checkout. A rebased published branch requires renewed PR review before running merge again.
- Distinguish ticket closure, verification, staging, review, documentation, commit, and push as separate milestones. Leave pushing under user control.

## Troubleshoot unsupported or unclear behavior

- Reproduce the smallest relevant failure; inspect the exact command, version, working directory, configuration, and diagnostic before recommending a remedy. Use `--verbose` for detail and `--no-color` for plain output when useful.
- Check installed scope and destination when skills are missing or stale; check harness home overrides for global installs and nearest-project selection for local installs.
- Resolve command ambiguity with IDs or returned paths; consult subcommand help rather than inferring commands from skill names or example tickets.
- Treat `doctor` and `template` as placeholders and `cr init <template>` installation as simulated unless the installed implementation demonstrates otherwise. Diagnose manually instead of promising automatic repair or template creation.
- Consult Coderail's `README.md` for user workflows, `DEVELOPMENT.md` for source tooling, `RELEASING.md` for shipping and packaging, and `CHANGELOG.md` for version history when those files are available. Avoid applying Coderail's own development toolchain to unrelated user projects.
- Finish guidance with the most useful next action and any unresolved blocker; avoid presenting the entire workflow when one step answers the question.
