# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.10.1] - 2026-12-07

### Fixed

- `cr install` exits with status `1` when installation fails for any requested
  harness.

## [0.10.0] - 2026-12-07

### Added

- `cr install copilot` and `cr uninstall copilot` manage GitHub Copilot CLI skills,
  custom agents, and general instructions when bundled. Use `--local` for the
  project's `.github/` directory. `cr doctor` checks both installation scopes.

### Changed

- `cr init` now writes the `linguist-generated` rule to `.coderail/.gitattributes`.
  Rerun init and move any exceptions before removing the old root rule.

### Fixed

- `cr archive apply` removes empty source directories beneath `.coderail/plans/`
  and `.coderail/tickets/` after archiving.

## [0.9.0] - 2026-12-04

### Added

- `cr work merge` can rebase linked or in-place work onto the newer of local
  and remote `main` when their histories allow it. Use `--yes` to approve the
  rebase or `--no` to preview it. Rebasing published work updates its branch
  with a Git lease and pauses for PR review.

### Changed

- `cr work start` now creates sparse checkouts under `.coderail/worktrees/`.
  Ideas, tickets, and configuration are shared with the project checkout.
  Carrying pending changes copies edits outside root `.coderail/`.
- Run `cr work merge` from a managed project-local worktree or from the project
  checkout on local `main`. Legacy sibling worktrees still merge from local
  `main`. Linked merges preserve compatible pending changes on local `main`.
- `cr archive preview` and `apply` use the shared project checkout from a
  sparse worktree. Apply reports the target checkout before confirmation.
- Verbose diagnostics on stderr use the `debug:` prefix in place of `notice:`.

### Fixed

- `cr verify` reads shared project rules and checks files in the active sparse
  checkout. Directory scans from the project checkout skip nested worktrees.
- Concurrent `cr ticket create` calls sharing a project allocate distinct
  ticket IDs.

## [0.8.0] - 2026-12-02

### Added

- `cr work merge` fast-forwards `origin/main`, synchronizes local `main`, and
  cleans up work branches. Run it from local `main` to finish a linked
  worktree, or from the work branch for in-place work. If linked cleanup is
  interrupted after publication, follow the printed `--cleanup` command.
- `cr init` adds a Git attribute at the worktree root so GitHub collapses
  `.coderail/` diffs by default.

### Changed

- `cr work start <title>` creates a sibling Git worktree from committed local
  `main` by default. Use `--yes` or `--no` to decide whether to copy pending
  changes, or `--no-worktree` to switch branches in a clean local `main`
  checkout.

### Fixed

- Release executables embed the npm packages the CLI uses and run without
  access to the build checkout's `node_modules`.

## [0.7.0] - 2026-11-27

### Added

- `cr work` shows the current Git branch, upstream, and committed review range
  in text or JSON. `cr work start <name>` creates and switches to a
  `coderail/work/<name>` branch that tracks the current local branch.

### Changed

- JSON output from `cr archive`, `cr template`, and `cr ticket` subcommands
  uses four-space indentation.

### Fixed

- Live terminal display updates stay on stderr, so they no longer add escape
  sequences to command results on stdout.

## [0.6.0] - 2026-11-25

### Added

- `cr archive` previews eligible groups of closed tickets and completed plan
  trees, records approved batches on the local `coderail/archive-history` branch,
  and removes their source files from the checkout. Browse batches with `list`,
  `plans`, `tickets`, and `read`. The bundled `archive` skill previews the
  selection and asks for approval before applying it.

### Changed

- `cr doctor` groups skipped checks, shows labeled details and manual fixes for
  failures, and highlights available automatic repairs.

### Fixed

- Ticket activation, closure, and reopening update matching Markdown links in
  plans when the ticket path changes. `cr doctor` detects stale links in plans
  and between tickets, and `cr doctor --repair` updates unambiguous links.

## [0.5.1] - 2026-11-24

### Added

- Dedicated `implementer` and `reviewer` subagents for ticket implementation,
  verification, and review through the `orchestrate` skill.

### Changed

- The `research` skill delegates investigations to the `worker` subagent.
- The `commit` and `ticket` skills use explicit-request guidance in their
  descriptions instead of the `disable-model-invocation` frontmatter flag.

## [0.5.0] - 2026-11-22

### Added

- The `orchestrate` skill delegates ready tickets to implementation and review
  subagents and commits approved changes. The bundled `review` skill validates
  completed tickets and reopens them when corrections are required.
- `cr verify` streams command output to stderr by default, including preparation
  and cleanup. Use `cr verify --short` for summary statuses only.

### Removed

- The `cr loop` subcommand. Invoke `orchestrate` in your agent session to
  process the ready ticket queue. CodeRail ignores legacy `[loop]` settings.

## [0.4.1] - 2026-11-16

### Fixed

- Idea creation and splitting stage temporary directories under the project's
  `.coderail/.tmp`, avoiding cross-filesystem renames from the system temp
  directory and keeping temporary writes within project sandbox permissions.

## [0.4.0] - 2026-11-12

### Added

- Installation template listing, inspection, creation, and deletion with `cr template`,
  including JSON and path output.
- `cr init <template> ...` copies template assets, merges project configuration,
  and runs platform-specific startup scripts in template order. Supports confirmed
  overwrites, a read-only `--dry` preview, and initialization in an alternate
  directory with `--dry <directory>`.
- `cr idea archive <idea>` archives ready ideas after ticket creation; archived
  ideas remain listed and can be reopened.
- `cr doctor --repair` repairs missing project configuration and incomplete ignore
  rules, conservative instruction frontmatter defects, and unambiguous ticket
  placement, then reruns diagnostics and reports unresolved issues.
- Doctor diagnostics for ticket metadata, filenames and status directories,
  duplicate IDs, dependency and duplicate-reference integrity, cycles, and blocked
  progression. Markdown skills and subagents are validated by frontmatter,
  allowing valid customized instructions.
- Download progress indicators for upgrade release archives and checksums.
- Windows PowerShell installer for x86_64 and ARM64, with checksum verification,
  a configurable installation directory, and support for reinstalling or repairing
  an existing installation.

### Changed

- `cr loop` accepts existing staged project changes without auto-commit, allowing
  restarts without an intervening commit. Unstaged and untracked project changes
  must be staged first; auto-commit still requires a clean project.
- Agent skills allow autonomous tasks to be interleaved while preserving
  dependencies, validation criteria, and completion checks.
- Implementation and mentoring guidance prefers batched verification with
  failure-preserving execution and respects repository-specific requirements.
- Testing guidance calls for meaningful behavioral tests, avoiding placeholder
  runtime tests and production coverage workarounds for type-only modules.
- Upgrade summaries report completed write, removal, and skipped-file counts and
  manifest status on stderr, with file paths shown under `--verbose`.
- Canary executables report `X.Y.Z-canary+sha.<short-sha>` in `cr --version`,
  identifying the channel and first seven characters of the source commit.

### Fixed

- Reapplying template configuration preserves comments without appending comment
  blocks already present at the same property.
- Ticket commands accept IDs, filenames, and paths, including dependency and
  duplicate references, with validation during ticket resolution.
- Preserve completed asset progress and manifest status in upgrade failure reports
  when switching the launcher fails.

## [0.3.0] - 2026-11-11

### Added

- `cr verify --dry` previews verification, preparation, and cleanup commands
  without executing them, using a `planned` status and supporting `--short`.
- Read-only `cr doctor` diagnostics for installation resources, distribution-owned
  files, launcher and PATH, project initialization, configuration sources,
  global and local harness instructions, and the configured harness executable.
  Checks run even outside a project or with invalid configuration, collect
  independent failures with manual repair guidance, and return a failing exit
  status when issues are found. Automatic repair remains unimplemented.
- Verbose Doctor progress on stderr, including diagnostic paths and executable
  candidates, while retaining the final report on stdout in quiet mode.

### Changed

- Automated loop reviewers are directed to use the `ticket` skill when updating
  or creating tickets.

## [0.2.0] - 2026-11-11

### Added

- `cr verify -c` as a short alias for `--changed`.
- Functional Codex and Claude instruction installation and removal in global and
  project-local scopes, including skills, subagents, and optional general
  instructions, with ownership tracking and existing-file protection.
- Native Codex TOML subagents and skill invocation policies, plus harness-specific
  skill references in translated instructions.
- `docs` skill for synchronizing documentation with implemented changes and
  `mentor` skill for guiding users through ticket implementation and verification.
- `cr loop` implements dependency-ready tickets in fresh Codex or Claude sessions,
  verifies ticket closure, and stages each successful attempt within the initialized
  project. Supports attempt limits, optional review and commits, and raw JSONL logs.
- Per-harness loop model and effort settings, with stage-specific configuration
  and CLI overrides checked by execution preflight before implementation.
- Non-interactive Codex and Claude execution with streaming output and process-group
  cleanup on cancellation or execution failure.

### Changed

- Renamed project configuration from `.coderail/coderail.conf` to `.coderail/config`
  and installation-wide configuration from `coderail.conf` to `config`. The old
  filename is no longer read; rename existing files and run `cr init` in existing
  projects to update ignore rules.
- Renamed the workflow guidance skill from `help` to `compass`.
- Loop implementation and commit prompts use native Codex or Claude skill syntax.
  Auto-review uses built-in instructions without requiring a separate review skill,
  reopening tickets for corrections within scope and creating tickets for independent work.

### Fixed

- Reinstalling a Codex skill removes obsolete owned invocation policies when its
  invocation flag is omitted, while protecting modified and unrelated files.
- Invalid UTF-8 Claude general instructions reject through the returned promise.
- Installer cleanup preserves bootstrap executables that are active or recorded
  as distribution-owned after activation, including interrupted installations.
- `cr init` repairs project ignore rules while preserving custom content, keeping
  nested plans and tickets eligible for version control and runtime output ignored.
  Commands requiring initialization report incomplete projects with repair guidance.
- Exploration inspects the existing idea tree before choosing where to record work.

## [0.1.1] - 2026-11-05

### Fixed

- Forward upgrade version selection correctly to the `cr upgrade` subcommand.
- Report installation progress and check that the bootstrap executable created
  the launcher before reporting success.

## [0.1.0] - 2026-11-05

### Added

- Project initialization with `cr init` and project-specific configuration.
- Idea management with tree views, creation, splitting, ready and reopen commands,
  and JSON output.
- Ticket management with dependencies, activation, closing, reopening, selection of
  next available tickets, and JSON output.
- Configurable file verification with `cr verify`, including changed-file selection,
  preparation and cleanup commands, and concise status output.
- Release packages for Linux, macOS, and Windows on x64 and ARM64, with checksums.
- Stable and rolling canary releases, with `cr upgrade` support for the latest
  stable release, a selected version, or the latest canary via `--canary`.
- Upgrade checks for package integrity and platform compatibility, with protection
  for modified files and preservation of user templates.
- Shell installer for first-time installation and repair on Linux and macOS,
  using verified stable packages and a configurable installation directory.
  Downloads prefer `curl` and fall back to `wget` when `curl` is unavailable.
- `cr upgrade --list` displays published stable versions with `latest` and
  `current` markers without changing the installation.
- Optional PATH setup after installation or upgrade, with separate consent for
  Bash, Zsh, Fish, and Windows. Non-interactive sessions receive manual instructions.
- Expanded the README into a user guide covering installation, project setup,
  ideas, tickets, verification, upgrades, and current command limitations.
  Development and release instructions now live in `DEVELOPMENT.md` and
  `RELEASING.md`.

### Known limitations

- The Codex and Claude connectors are still stubs. Installing or removing
  instructions for either harness is not yet functional, including project-local
  installation with `--local`.

[Unreleased]: https://github.com/pavelmudroch/coderail/compare/v0.10.1...HEAD
[0.1.0]: https://github.com/pavelmudroch/coderail/releases/tag/v0.1.0
[0.1.1]: https://github.com/pavelmudroch/coderail/compare/v0.1.0...v0.1.1
[0.2.0]: https://github.com/pavelmudroch/coderail/compare/v0.1.1...v0.2.0
[0.3.0]: https://github.com/pavelmudroch/coderail/compare/v0.2.0...v0.3.0
[0.4.0]: https://github.com/pavelmudroch/coderail/compare/v0.3.0...v0.4.0
[0.4.1]: https://github.com/pavelmudroch/coderail/compare/v0.4.0...v0.4.1
[0.5.0]: https://github.com/pavelmudroch/coderail/compare/v0.4.1...v0.5.0
[0.5.1]: https://github.com/pavelmudroch/coderail/compare/v0.5.0...v0.5.1
[0.6.0]: https://github.com/pavelmudroch/coderail/compare/v0.5.1...v0.6.0
[0.7.0]: https://github.com/pavelmudroch/coderail/compare/v0.6.0...v0.7.0
[0.8.0]: https://github.com/pavelmudroch/coderail/compare/v0.7.0...v0.8.0
[0.9.0]: https://github.com/pavelmudroch/coderail/compare/v0.8.0...v0.9.0
[0.10.0]: https://github.com/pavelmudroch/coderail/compare/v0.9.0...v0.10.0
[0.10.1]: https://github.com/pavelmudroch/coderail/compare/v0.10.0...v0.10.1
