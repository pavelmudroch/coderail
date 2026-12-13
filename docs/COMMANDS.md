# Commands and configuration

[Overview and workflow](../README.md) · [Installation](INSTALLATION.md) · [Commands and configuration](COMMANDS.md) · [Automation](AUTOMATION.md)

## Table of contents

- [Start a project](#start-a-project)
- [Agent instructions](#agent-instructions)
- [Ideas and tickets](#ideas-and-tickets)
- [Review work](#review-work)
- [Archive completed work](#archive-completed-work)
- [Configuration](#configuration)
- [Verify your changes](#verify-your-changes)
- [Command help and current limitations](#command-help-and-current-limitations)

## Start a project

Run these commands from your project's root directory:

```sh
cd /path/to/your/project
cr init
cr ticket create "Add a search page"
cr ticket next
```

`cr init` creates `.coderail/config` without replacing an existing
configuration. It also creates or repairs `.coderail/.gitignore`, preserving
custom content. Runtime output is ignored. The configuration, ignore file,
attributes file, plans, and tickets remain eligible for version control,
including nested content.
Already tracked files stay tracked; init does not remove them from Git's index.

For existing projects, rerun `cr init` from the project root to repair the ignore
rules. Commands requiring initialization check the nearest `.coderail` directory
and report incomplete initialization with `cr init` guidance. They do not skip
an incomplete nested project in favor of an initialized parent. Init remains
available to repair it.

At a Git worktree root, `cr init` adds `** linguist-generated` to
`.coderail/.gitattributes`. GitHub collapses matching diffs by default and
excludes the files from the repository's language statistics. Reviewers can
expand the diffs in **Files changed**.

To migrate an existing project, rerun `cr init` at the worktree root and commit
`.coderail/.gitattributes` and `.coderail/.gitignore`. Local attributes override
matching root-level Linguist rules. To keep configuration diffs visible, put
`/config -linguist-generated` below the default in `.coderail/.gitattributes`.
After moving any exceptions, manually remove the old
`/.coderail/** linguist-generated` rule from the root `.gitattributes` and commit
that change. Run `cr init --dry` to preview pending updates to the local files.

Tickets and ideas are Markdown files under `.coderail`, so you can edit their
contents and keep them in version control alongside your code.

## Agent instructions

Install CodeRail's bundled skills and subagents for Codex, Claude, or GitHub Copilot CLI.

```sh
cr install codex
cr install claude
cr install copilot
```

The `orchestrate` skill delegates ready-ticket implementation, review, and
commits. See the [automated implementation guide](AUTOMATION.md).

Bundled subagents include `implementer` for implementing, verifying, and closing
assigned tickets, `reviewer` for checking completed tickets, and `worker` for
general delegated tasks. The `research` skill delegates its investigation to
`worker`.

The `commit` and `ticket` skill descriptions instruct agents to invoke them only
when explicitly asked to create commits or tickets. This guidance is supplied
through their descriptions, without a `disable-model-invocation` frontmatter flag.

Installation is global by default. Use `--local` from an initialized project to
install into that project instead:

```sh
cr install --local codex
cr uninstall --local codex
```

You can name multiple harnesses in one command. If you omit the harness, CodeRail uses
`default_harness` from configuration; for example, `default_harness = codex`.
If installation fails for a harness, `cr install` reports the error, continues
with any remaining harnesses, and exits with status `1`.

| Harness | Global home | Project-local destinations |
| --- | --- | --- |
| Codex | `~/.codex`, or absolute `CODEX_HOME` | `.codex/skills/`, `.codex/agents/`, and `AGENTS.md` |
| Claude | `~/.claude`, or absolute `CLAUDE_CONFIG_DIR` | `.claude/skills/`, `.claude/agents/`, and `.claude/rules/coderail.md` |
| GitHub Copilot CLI | `~/.copilot`, or absolute `COPILOT_HOME` | `.github/skills/`, `.github/agents/`, and `.github/copilot-instructions.md` |

Global skills and subagents go into `skills/` and `agents/` under the harness
home. General instructions, when bundled, become `AGENTS.md` for Codex,
`rules/coderail.md` for Claude, or `copilot-instructions.md` for GitHub Copilot.
Codex subagents use TOML. Claude subagents use Markdown, and Copilot custom
agents use `agents/<name>.agent.md`. CodeRail translates skill references to
slash commands such as `/explore` for Copilot.
Local operations ignore global home overrides and target the nearest ancestor
containing `.coderail`, including when invoked from a subdirectory.

CodeRail tracks installed files in a separate `.coderail-install` manifest for
each harness and scope. Unchanged owned files update without prompts; existing
unowned files and modified owned files require `--force` and confirmation.
For unattended conflict handling, combine `--force` with `--yes` to approve or
`--no` to decline. CodeRail manages Codex `AGENTS.md` and Copilot
`copilot-instructions.md` as whole files.

`cr uninstall <harness>` removes owned instruction files in the selected scope.
Modified files require the same force and confirmation options; unrelated files
are preserved. Missing instruction sources are allowed, and omitted skills are
left installed. Reinstalling a present Codex skill whose invocation flag was
removed retires its obsolete owned invocation-policy file under the same protections.

## Ideas and tickets

Capture an idea and display the idea tree:

```sh
cr idea create "Improve search"
cr idea
```

Idea creation and splitting prepare new idea directories in the project's
`.coderail/.tmp` before renaming them into place. This directory is created as
needed and ignored by the project's generated Git ignore rules. Temporary
resources are cleaned up when the command exits; the shared `.tmp` directory
remains.

Use `cr idea ready <idea>` when an idea is ready for further processing,
`cr idea split <idea> "First part" "Second part"` to divide it, or
`cr idea reopen <idea>` to reopen it. After creating tickets from a ready idea,
use `cr idea archive <idea>` to mark it as archived. Only ready ideas can be
archived; `--json` returns the updated idea. Archived ideas remain visible with
their status in `cr idea` and `cr idea --json`, and can be reopened while they
remain in the checkout. Use the idea identifier returned by the CLI.

Tickets track implementation work. After creating a ticket, use its returned ID
in subsequent commands. Existing tickets can be identified by a numeric ID with
at least four digits, an ID-prefixed filename or slug such as
`0001-improve-search.md` or `0001-improve-search`, or a ticket path.
Paths and filenames resolve by their leading ID within the current project, even
if the ticket has moved to another status directory. Dependency and duplicate
references accept the same forms and store numeric IDs. For example, if the ID is `0001`:

```sh
cr ticket next --limit 1
cr ticket activate 0001
cr ticket close 0001
```

For the same ticket, a path can be reused after activation moves the file:

```sh
cr ticket activate .coderail/tickets/open/0001-improve-search.md
cr ticket close .coderail/tickets/open/0001-improve-search.md
```

`cr ticket next` lists open tickets whose dependencies are satisfied, ordered by ID.
Create a dependent ticket with `cr ticket create --depends-on 0001 "Add search filters"`.
Use `cr ticket reopen 0001` to reopen a closed ticket. Idea and ticket commands
support `--json` for scripts. Concurrent creates in checkouts that share the
same ticket store wait their turn to allocate an ID and write the ticket.

Activation, closure, and reopening update matching Markdown link destinations
under `.coderail/plans` to the ticket's current path, preserving query strings
and fragments. Link update warnings do not undo the ticket change. Use
`cr doctor --repair` to repair eligible stale links in plans and between tickets.
See [diagnosing setup problems](INSTALLATION.md#diagnosing-setup-problems).

## Review work

Start new work with a quoted title. By default, Coderail creates a linked
checkout from the committed tip of local `main`. The branch tracks local
`main` and the invoking checkout keeps its branch, files, and index.

```sh
cr work start "Some work TITLe!"
# Change into the absolute checkout path printed by Coderail.
cr work
```

The example creates `coderail/work/some-work-title` in
`<project>/.coderail/worktrees/some-work-title` inside the project checkout.
Without a Coderail project in the same Git repository, the directory is under
the primary Git checkout. If a bare repository owns the worktree registrations,
Coderail uses the invoking checkout when no project checkout is available.
Titles are lowercased, accents and unsupported punctuation are stripped, and spaces
and slashes become hyphens. Start rejects an empty slug, an existing branch,
an occupied destination, and tracked or unignored content in the reserved
worktree directory. New worktrees stay out of ordinary project Git status
and staging, including before `cr init`.

Enter the printed checkout to edit code. Git checks out the base files except
the root `.coderail/` directory. Commits still retain its tracked tree. Idea
and ticket commands and project configuration use the nearest ancestor with
a `.coderail/` directory. Existing full checkouts with their own `.coderail/`
keep using that store. Commit and publish shared planning changes from the
project checkout.

When the invoking checkout has pending code changes, Coderail asks whether to
carry them. Carry preserves staged, unstaged, and untracked changes outside
the root `.coderail/` directory. Root metadata and ignored untracked files
stay in the source checkout. Resolve merge conflicts and unstaged submodule
changes before carrying. Use `--yes` to carry code changes or `--no` to start
fresh. Provide one of these flags when changes exist and prompting is unavailable.

With the project folder open in VS Code, enable `git.detectWorktrees` to see
the linked checkouts as separate Source Control Repositories entries. Edit a
file in a linked checkout to see the change under its own branch. Reload the
window if you are checking discovery after changing the setting.

If creation or carry fails after setup begins, inspect the reported checkout
path and branch with `git worktree list` and `git status` in the retained
checkout. Use `git status --ignored` to find files ignored there. Resolve
conflicts or save any needed changes before removing the worktree and branch
with Git and retrying.

Run `cr work start --no-worktree "Some work TITLe!"` to switch branches in
the current checkout. This requires committed local `main` checked out with
a clean working tree, including submodules. Ignored files can stay.

While on the work branch, `git push origin HEAD` publishes it while keeping its
configured upstream. Pull requests target `main`.

Run `cr work` from a Git working tree to show the branch, its configured
upstream, the comparison ref, the merge base, HEAD, and the review range. The
command works on regular branches too. For a branch named
`coderail/work/<name>`, it also shows `<name>` as the work name. These commands
work without `cr init` and accept the global `--cwd <path>` option to select a
checkout or a directory inside it.

Text output abbreviates commit IDs. `cr work --json` writes an object with
`work`, `branch`, `upstream`, `baseRef`, `baseCommit`, `headCommit`, and
`reviewRange` to stdout, with full commit IDs and `null` for unavailable values.

The review range covers committed changes from the merge base of HEAD and
`baseRef` through HEAD. On a work branch, `baseRef` is cached `origin/main`
when available or local `main` otherwise. This comparison stays the same when
`git push -u` changes the work branch's tracking upstream. Ordinary branches
use their configured upstream when it resolves locally.

Work status is read-only and uses locally available refs. The range is
unavailable with a detached HEAD, before the first commit, when the comparison
ref is unavailable, or when the histories have no common ancestor. Editing and
staging files leaves the committed range unchanged.

Substitute the two reported commit IDs into `git diff <base> <head>` to see
the aggregate patch.

For linked work, usually run `cr work merge` from the Coderail project checkout
holding local `main`. You can also run it from inside a managed project-local
sparse worktree. It uses the project checkout for selection and integration.
If cleanup removes the worktree containing your current directory, run
`cd /path/to/project` to return to the project checkout. From a legacy sibling
worktree, run merge from the checkout holding local `main`.

The command selects the only managed worktree automatically and asks for a slug
when there are several. In scripts, specify the slug, for example
`cr work merge some-work-title`.
The selected worktree must be clean. Compatible staged, unstaged, and untracked
changes can stay in the local `main` checkout, including shared ticket and idea
edits you can commit and publish separately. If a pending change would be
affected by the fast-forward, the command reports the path before publishing.
If Git index flags hide files from status, inspect and save any edits, then
clear the reported flags before retrying.

When a fast-forward is possible, the command publishes the original commits to
`origin/main`, synchronizes local `main`, then removes the selected worktree and
its work branches. Pending or ignored files, an active Git operation, a lock,
or a changed branch can block worktree removal after publication. If the command confirms
publication but reports remaining steps, resolve the blocker and run the printed
`cr work merge --cleanup=<expected-work-tip> <slug>` command from local
`main`, or from a managed project-local worktree that still exists. That command
verifies that the work tip printed in the recovery command is on `origin/main`
and guards branch deletion with that commit. Use the same command from the
project checkout if the linked checkout has already been removed.

For in-place work, run `cr work merge` from the clean work branch. Both
workflows use Git authentication and work with or without a pull request.
The work tip must match the published work branch if one exists. Local
`main` must exist. For in-place work, other checkouts and in-progress Git
operations must release local `main`. Origin must have one push destination.

If work lacks commits from `main`, the command shows its rebase target and
asks for approval. It chooses the newer of local `main` and `origin/main`
when one contains the other. Reconcile their histories first if they have
diverged. Use `--yes` to approve the rebase. If a rebase is needed,
`--no` prints the plan and exits with status 1. A non-interactive call without
either flag does the same. A normal fast-forward needs no approval.

The rebase runs in the selected work checkout. If it conflicts, resolve the
conflicts there and use `git rebase --continue`, or use `git rebase --abort`.
For published work, use the displayed branch and verified lease to update
the remote after resolving conflicts. When the command completes a rebase
of a published branch, it pushes that work branch with a lease pinned to
its previously verified commit. It leaves `main` and the work checkout
in place while you review the updated PR, even with `--yes`. Run the
printed merge command again after review. For unpublished work, the same
invocation resumes the fast-forward after rebase. Updates to `origin/main`
always use a regular fast-forward push.

An in-place merge leaves local `main` checked out at the published commit
and removes the local work branch, its repository-local Git configuration,
and any published work branch it observed. If the work has already landed,
the command synchronizes local `main` and completes cleanup. A changed
published work tip is preserved. If the command reports
that the work was integrated with steps remaining, resolve the reported
blocker, switch back to the retained work branch if needed, and run
`cr work merge` again. If only configuration cleanup remains, resolve the blocker
and run `git config --local --remove-section "branch.<work-branch>"` with the full
work branch name once the branch is absent. If integration could not be
confirmed, check the remote `main` tip before retrying from the retained work
branch.

## Archive completed work

Use `cr archive` to move eligible completed records from an initialized Git
project into local history. Start with `cr archive preview`. It reports eligible
groups and explains why deferred groups must stay. Candidates include closed
tickets and plans marked `archived` or `split`. Preview keeps related records
together based on plan hierarchy, ticket dependencies and duplicate references,
and Markdown links. References from retained records can defer the entire group.
Stale links to archive records can block selection. Use `cr doctor` to diagnose
ticket links and correct any invalid destinations before retrying. Files selected
for archival must be committed regular files that match `HEAD` in both the index
and the working tree.

```sh
cr archive preview
cr archive apply doctor-cleanup "Retain completed Doctor work"
```

Apply rechecks eligibility and requests confirmation before recording and
removing files. For non-interactive use, pass `--yes` after approval. Pause edits
to source files, plans, and tickets while apply runs. The bundled `archive`
skill can preview the selection and request approval in your agent session.
From a managed sparse worktree, preview and apply use the shared project
checkout's `HEAD`, index, and files. Apply shows the target checkout before
asking for approval.

Batch names use lowercase letters or digits separated by single hyphens. Supply
a nonempty description as one argument. CodeRail prefixes the name with the UTC
date to form a batch ID such as `2026-11-25_doctor-cleanup`. Apply uses your Git
identity to commit the batch to the local `coderail/archive-history` branch.
Switch away from that branch in any worktree before applying. Apply then removes
source files from the working tree, leaving the deletions unstaged for review
and commit in the target checkout. CodeRail attempts rollback if source removal
fails. After all source files are removed, apply prunes their empty ancestor
directories starting with the deepest. It keeps `.coderail/plans/` and
`.coderail/tickets/`, and can remove `.coderail/tickets/closed/` after archiving
the last ticket there if the directory is empty. Unexpected directory cleanup
errors produce warnings and the archive batch stays recorded.

New tickets can reuse IDs removed from the checkout, so use the batch ID and
listing path to identify an archived ticket.

Browse retained files from a Git checkout with the local archive branch. These
commands also work after the archived records have left the project tree.

```sh
cr archive list
cr archive plans 2026-11-25_doctor-cleanup
cr archive tickets 2026-11-25_doctor-cleanup
cr archive read 2026-11-25_doctor-cleanup/README.md
```

Replace the example batch ID with one from `cr archive list`. Pass a path
printed by `plans` or `tickets` to `read` to retrieve that file. Each batch also
contains a `README.md` with its description, source revision, and original file
paths. CodeRail updates Markdown links between files in the same batch to use
their archived locations. `preview`, `apply`, `list`, `plans`, and `tickets`
support `--json`. `read` writes the archived file's raw bytes to stdout.

## Configuration

Save project settings in `.coderail/config`, or global defaults in
`config` under the CodeRail installation directory.

When upgrading from a version that uses `coderail.conf`, rename that file to
`config` in `.coderail/` and in the installation directory, if present. The old
filename is no longer read. In existing projects, run `cr init` after renaming
to update `.coderail/.gitignore` so the new file stays tracked.

## Verify your changes

Configure verification rules in `.coderail/config`. For example, a project
using Deno can check each TypeScript source file with:

```toml
[[verify.rules]]
name = "Type check"
pattern = "src/${path:**/}${file:*}.ts"
commands = [
    ["deno", "check", "src/${path}${file}.ts"]
]
```

The pattern captures directory and file names for substitution into command
arguments. Replace the example command with your project's checks; any tools
used by a rule must be installed separately.

```sh
cr verify ./src/main.ts
cr verify ./src
cr verify --changed
cr verify --short --changed
cr verify -s -c
cr verify --dry --changed
```

`-c` or `--changed` selects pending paths from Git status, including untracked
files. Batch rules can match deleted paths and both paths of a rename. Classic
rules check existing files, including the destination of a rename. An explicit
path must exist even when combined with `--changed`. Rules run from the project
root in configuration order. Each command runs across eligible files
before the next command in the rule. Files with identical expanded arguments
share one execution at that command position. Repeating the command at a later
position runs it again against the checkout at that point. A failed command
stops later commands and rules for that file. Other files continue.

A rule can declare `requires` paths. When the rule starts, each matching file
is skipped if any of its required files are missing. Optional `[verify]` `pre`
and `post` command arrays run once around matching work. Place that section
before rule entries.

Classic and batch rules can share the same ordered list. For example, format
each selected source file, then type-check all selected source and test files
in one command.

```toml
[[verify.rules]]
name = "Format"
pattern = "src/${file:**}.ts"
commands = [["deno", "fmt", "src/${file}.ts"]]

[[verify.rules]]
kind = "batch"
name = "Type check"
patterns = ["src/**/*.ts", "tests/**/*.ts"]
commands = [["deno", "check"]]
args_per_path = ["${@path}"]
```

Batch rules require at least one pattern and one non-empty command vector.
For each matching file, the first matching pattern supplies captures for
`args_per_path`. Every referenced capture must appear in every pattern.
`${@path}` expands to the project-relative path. Each expanded value is passed
as one argument, including when it contains spaces. The arguments are
collected in sorted path order and appended to every command in the batch.

A batch is skipped if it has no matching files or if any matching file failed
an earlier classic check. A failed batch command stops the remaining commands
in that batch and makes verification exit nonzero. Later rules can still run.

In a managed project-local sparse worktree, `cr verify` reads the shared
`.coderail/config`. It selects files, checks `requires` paths, and runs all
verification commands using the linked checkout as the root. When invoked
from the project checkout, recursive directory selection skips
`.coderail/worktrees/`.

By default, `cr verify` shows each command before it starts and streams its
output line by line to stderr, including preparation and cleanup. Statuses are
printed to stdout. When files share a command, its live output appears once and
each file gets its own status. A batch or an optional rule `name` enables
grouped output in configuration order. Classic rules show one status per
matching file. Batch rules show one aggregate status and list any paths that
blocked the batch. Unnamed rules use labels such as `Classic rule 2` and
`Batch rule 3`. With only unnamed classic rules, the summary shows one status
per selected file. Files without applicable commands are reported as `skipped`.

Use `--short` to show file statuses and any preparation or cleanup failures.
The global `--quiet` flag suppresses command output and keeps detailed statuses.

During implementation, prefer one summary invocation with explicit changed source
and test paths, such as `cr verify -s ./src/main.ts ./tests/main.test.ts`, then use
`cr verify <failed-file>` for failure details. This reuses shared checks and runs
preparation once. Include every file required by repository instructions and honor
requirements for separate invocations. If running checks separately, stop on failure
or accumulate failures so a passing final command cannot hide an earlier failure.
After corrections, repeat relevant checks and the final aggregate verification
before closing the ticket. A `skipped` result does not validate behavior.

Add `--dry` to preview expanded commands, including preparation and cleanup,
without executing them. Applicable files, batches, and commands are reported as
`planned`. Batch plans show the matched paths and expanded commands, including
with `--short`. Required files are checked against the current filesystem, so
rules that depend on files normally created by preparation may be skipped in a
dry run.

## Command help and current limitations

Use `cr --help`, `cr <command> --help`, or a subcommand's help, such as
`cr ticket close --help`, for available options. Global options include
`--cwd <path>`, `--non-interactive`, `--no-color`, `--verbose`, and `--quiet`.
For example, `cr --cwd /path/to/project ticket next` selects another project.

Commands that support `--json` write JSON to stdout with four-space indentation.
Live terminal display updates go to stderr. Verbose diagnostics also go to stderr
and start with `debug:`.

Templates are stored at `<installRoot>/templates/<name>`, including during source
development. Use `cr template` to list them alphabetically or `cr template <name>`
to inspect an exact name. `--json` returns an array of `{ name, description, path }`
entries; `--path` prints absolute paths, one per line. These output flags are
mutually exclusive. Use `cr template -- create` or `cr template -- delete` to
inspect a template with a reserved name.

`cr template create <name> [--description <text>] [--json | --path]` scaffolds an
empty `assets/` directory, an empty `config` file, and an extensionless `template`
metadata file using Coderail config syntax (`description = "text"`). The description
defaults to an empty string. Startup scripts (`startup.sh`, `startup.ps1`, or
`startup.ts`) are optional and are not generated. Existing directories are protected.

`cr template delete <name> [--yes] [--json | --path]` recursively removes the
named template after confirmation. Declining succeeds without a result record.
Noninteractive deletion requires `--yes`. Deletion returns the removed template's
former path and metadata in the selected output format.

`cr init <template> ...` applies installation templates to the effective working
directory selected by `--cwd`, in the order supplied. Nested assets are copied
into the project and settings are merged into `.coderail/config`: later scalar
values override earlier values, arrays are appended and deduplicated, and
property comments are preserved. A comment block already present as an exact,
contiguous sequence at the same property is not appended again. Existing directories merge and identical files
are skipped. By default, a differing file or file/directory mismatch fails before
any of that template's assets or configuration are written. Invalid layout or settings
also fail before copying. Errors and cancellation stop subsequent templates;
earlier applications and partial I/O changes remain in place.

After copying assets and saving merged settings, each template runs at most one
startup script before the next template begins. On Unix, `startup.sh` takes
precedence over `startup.ts`; on Windows, `startup.ps1` takes precedence over
`startup.ts`. A script for the other platform is ignored. If no applicable script
exists, initialization continues without startup. Scripts run from the target
project root using `sh`, `pwsh -File`, or `deno run -A`, with inherited input and
output streams. The required interpreter must be available on `PATH`.

Missing interpreters and nonzero exits fail initialization. Cancellation
terminates the running child and stops later templates. Script effects, copied
assets, and merged settings remain in place after failure or cancellation.

Use `cr init --force <template> ...` to confirm each differing-file overwrite.
All required answers are collected before that template writes any assets or
configuration. Declining preserves the file and continues with remaining assets,
configuration merging, startup, and subsequent templates. Identical files and
merging directories need no confirmation; file/directory mismatches always fail.
For unattended use, add `--yes` to accept every overwrite or `--no` to skip every
conflicting file. Both require `--force` and cannot be combined. Force alone
requires an interactive terminal when a differing file is encountered. The short
forms are `-f`, `-y`, and `-n`.

Use `cr init my-template --dry` for a read-only preview. It reports planned
copies, skips, configuration merges, asset conflicts, and selected startup
scripts, including when the project directory does not exist. Templates are
compared in order against preceding planned files and cumulative configuration.
Preview never creates files, asks overwrite questions, or runs scripts; arbitrary
startup effects are not predicted. All known asset conflicts are reported and
cause failure even with `--force --yes` or `--force --no`.

Use `cr init my-template --dry ./preview` to perform full initialization in an
alternate directory, creating it if needed. Relative directories resolve against
the effective `--cwd`. Assets, merged configuration, startup scripts, and normal
overwrite confirmation rules all apply there. With no templates, this creates
only the base project setup. The original working directory is left untouched.

`--dry` consumes its next argument as a directory unless that argument starts
with `-`. Put template names before `--dry`: `cr init --dry my-template` initializes
a directory named `my-template` without applying a template. An option immediately
after `--dry` leaves it in preview mode. Arguments after `--` remain literal
template names.
Use `cr doctor --repair` for supported automatic repairs; see
[diagnostics and repair limits](INSTALLATION.md#diagnosing-setup-problems).
