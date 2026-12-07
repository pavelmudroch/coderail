---
id: "0016"
slug: "install-general-instructions-in-github-copilot"
title: "Install general instructions in GitHub Copilot"
status: "closed"
created_at: "2026-12-07T13:05:46.999Z"
updated_at: "2026-12-07T13:24:17.338Z"
dependencies:
  - "0015"
reason: "done"
---

# Install general instructions in GitHub Copilot

When a Coderail bundle includes general instructions, install them in Copilot's canonical scope-wide instruction file and protect existing user edits through the shared installer.

## Tasks

1. [x] Add instruction translation and ownership regression tests
2. [x] Emit the canonical Copilot instructions file
3. [x] Confirm instruction discovery in Copilot CLI

## Task details

### 1. Add instruction translation and ownership regression tests

Extend the Copilot connector and lifecycle tests from ticket 0015 with a fixture bundle containing general instructions and a neutral skill reference.

- Check output under `.github/copilot-instructions.md` for local installs and `<copilot-home>/copilot-instructions.md` for global installs, including an alternate `COPILOT_HOME`. Check that a bundle without general instructions adds no instruction file or manifest entry.
- Check normal install, reinstall, and removal for an unchanged owned instruction file. Verify that a pre-existing unowned file and an installed file modified by the user follow the shared conflict rules during install and uninstall.

### 2. Emit the canonical Copilot instructions file

Implement `CopilotConnector.translateGlobalInstructions` with a single home-relative `copilot-instructions.md` output and the same neutral skill reference translation used for Copilot skills and agents. Let the shared installer handle whole-file ownership, conflicts and manifest writes.

- Pass the instruction translation and lifecycle tests in both scopes. Verify that the no-instructions fixture installs successfully with only its skills and agents.

### 3. Confirm instruction discovery in Copilot CLI

Use a benign fixture instruction with a marker that can be observed in a representative CLI session. Verify repository-wide discovery from a local install and personal discovery from an isolated user-wide install under an alternate `COPILOT_HOME`. Keep the other scope clear of the fixture during each check. Record the Copilot CLI version, commands and observed results.

## Copilot CLI verification

GitHub Copilot CLI 1.0.83 ran from two disposable Git repositories with separate alternate `COPILOT_HOME` values. Coderail's shared install command installed each fixture with `install --local copilot` or `install copilot`, respectively. The local fixture's personal home contained no instruction file. The personal fixture's repository contained no instruction file.

Each run set `COPILOT_PROVIDER_BASE_URL="$loopback_provider/v1"`, `COPILOT_PROVIDER_WIRE_API=completions`, and `COPILOT_MODEL=gpt-4.1` and invoked:

```sh
copilot --no-remote --no-remote-export --no-auto-update --disable-builtin-mcps \
  --no-color --no-ask-user --available-tools=skill -p 'Give a brief and harmless response.'
```

The loopback fixture provider captured `CODERAIL_0016_LOCAL_VERIFIED` in the local run's system message and `CODERAIL_0016_GLOBAL_VERIFIED` in the personal run's system message. Each request contained only its own scope's marker, and each CLI session returned the provider's acknowledgment.

## References

- [GitHub Copilot connector idea](../../plans/github-copilot-connector/IDEA.md)
- [0015 Install Coderail skills and agents in GitHub Copilot](0015-install-coderail-skills-and-agents-in-github-copilot.md)
- [Connector contract](../../../src/harness/connector.ts), [shared installer](../../../src/installation.ts) and [install manifest](../../../src/install-manifest.ts)
- [Copilot CLI custom instructions](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-custom-instructions)
- [Copilot CLI configuration directory](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-config-dir-reference)
