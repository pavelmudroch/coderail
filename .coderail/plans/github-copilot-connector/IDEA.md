---
title: "GitHub Copilot connector"
status: "archived"
---

## Intended outcome

Add GitHub Copilot as a first-class Coderail harness with the full Codex and Claude connector suite. Cover project-local and user-wide installation and uninstallation, default-harness selection, doctor checks, neutral skill references, skills with supporting files, custom subagents, and general instructions when bundled. Preserve manual-only skill behavior and the shared installation lifecycle, including manifest ownership and conflict handling.

## Current understanding

Coderail registers Codex and Claude in `src/harness.ts`. The `HarnessConnector` interface in `src/harness/connector.ts` translates skills, custom subagents, and instructions for project or user installation. The shared installer owns file validation, manifest tracking, and filesystem changes.

GitHub Copilot CLI and the Copilot harness in VS Code share some project conventions, including `.github/copilot-instructions.md` and `.github/skills/`. Copilot CLI also documents user-level instructions under `COPILOT_HOME` or `~/.copilot`. Supported discovery locations depend on the target experience and asset type. [Copilot CLI instructions](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-custom-instructions) · [Copilot CLI skills](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills) · [VS Code customization locations](https://code.visualstudio.com/docs/agent-customization/migrate-customizations)

## Connector design

Use GitHub Copilot CLI for acceptance checks and use native locations shared by the VS Code Copilot harness where applicable. Register `copilot` in `src/harness.ts` and add a `CopilotConnector` in `src/harness/copilot.ts` implementing the existing `HarnessConnector` interface. This fits `cr install copilot`, `cr install --local copilot`, the matching uninstall commands, and `default_harness = copilot`. Doctor uses the existing executable lookup and manifest discovery.

| Asset | Project-local | User-wide |
| --- | --- | --- |
| Skill and supporting files | `.github/skills/<name>/` | `<copilot-home>/skills/<name>/` |
| Custom subagent | `.github/agents/<name>.agent.md` | `<copilot-home>/agents/<name>.agent.md` |
| General instructions | `.github/copilot-instructions.md` | `<copilot-home>/copilot-instructions.md` |
| Install manifest | `.github/.coderail-install` | `<copilot-home>/.coderail-install` |

Use the project’s `.github` directory as the local connector home so its manifest stays independent of the Codex manifest at the project root. For global installation, use `~/.copilot` or an absolute `COPILOT_HOME`, consistent with the existing connectors’ override handling. The connector translates `<skill>name</skill>` to `/name`, preserves `disable-model-invocation` in skill frontmatter, preserves supporting file layout and binary contents, and emits Markdown agent profiles. The shared installer owns file validation, conflict handling and manifest writes. General instructions use the existing whole-file conflict rules. [Copilot CLI reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference) · [Custom agent profiles](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/create-custom-agents-for-cli)

Copilot CLI 1.0.83 discovered a fixture skill and personal instructions under an isolated `COPILOT_HOME`. GitHub documents that the override applies to the whole configuration directory, including custom agents. Agent discovery and use are part of the implementation verification. [Copilot CLI configuration directory](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-config-dir-reference)

General instructions require the scope-wide activation of the harness’s main instruction file. Claude supports a dedicated `.claude/rules/coderail.md` for this purpose. Copilot documents dedicated `.instructions.md` files as path-specific, so the connector follows the Codex whole-file model and uses the canonical `copilot-instructions.md` in both scopes. The shared conflict rules protect an existing unowned or modified file. The current bundle has no general instructions file, so these destinations are used only when one is supplied. [Copilot CLI custom instructions](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-custom-instructions)

## Verification expectations

- Check default and overridden global homes, project-local paths, translated skill references, invocation metadata, supporting files, agent profiles, and general instructions.
- Exercise install, reinstall, doctor and uninstall with Copilot selected explicitly and as the configured default. Check that a mixed local install keeps independent manifests and that Copilot uninstall leaves the other harnesses’ files and unrelated `.github` files in place.
- Confirm local and global asset discovery in GitHub Copilot CLI, including an alternate `COPILOT_HOME`. Check explicit skill invocation, manual-only skill metadata, custom agent selection, and instruction discovery in a representative CLI session.
