---
id: "0016"
slug: "install-general-instructions-in-github-copilot"
title: "Install general instructions in GitHub Copilot"
status: "open"
created_at: "2026-12-07T13:05:46.999Z"
updated_at: "2026-12-07T13:05:46.999Z"
dependencies:
  - "0015"
---

# Install general instructions in GitHub Copilot

When a Coderail bundle includes general instructions, install them in Copilot's canonical scope-wide instruction file and protect existing user edits through the shared installer.

## Tasks

1. [ ] Add instruction translation and ownership regression tests
2. [ ] Emit the canonical Copilot instructions file
3. [ ] Confirm instruction discovery in Copilot CLI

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

## References

- [GitHub Copilot connector idea](../../plans/github-copilot-connector/IDEA.md)
- [0015 Install Coderail skills and agents in GitHub Copilot](0015-install-coderail-skills-and-agents-in-github-copilot.md)
- [Connector contract](../../../src/harness/connector.ts), [shared installer](../../../src/installation.ts) and [install manifest](../../../src/install-manifest.ts)
- [Copilot CLI custom instructions](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-custom-instructions)
- [Copilot CLI configuration directory](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-config-dir-reference)
