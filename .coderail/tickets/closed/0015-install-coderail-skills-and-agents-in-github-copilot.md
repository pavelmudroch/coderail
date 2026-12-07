---
id: "0015"
slug: "install-coderail-skills-and-agents-in-github-copilot"
title: "Install Coderail skills and agents in GitHub Copilot"
status: "closed"
created_at: "2026-12-07T13:05:44.617Z"
updated_at: "2026-12-07T13:20:02.268Z"
dependencies: []
reason: "done"
---

# Install Coderail skills and agents in GitHub Copilot

Make the current Coderail bundle available in Copilot CLI through the shared install, uninstall, and doctor commands in both project-local and user-wide scopes.

## Tasks

1. [x] Add Copilot connector and lifecycle regression tests
2. [x] Translate bundled skills and custom agents to Copilot formats
3. [x] Register Copilot and exercise the shared installation lifecycle
4. [x] Confirm skill and agent discovery in Copilot CLI

## Task details

### 1. Add Copilot connector and lifecycle regression tests

Use the existing harness and installation fixtures to define the expected behavior before implementing the connector.

- Check home resolution for a project, the default user directory, and an absolute `COPILOT_HOME`. Check rejection of a relative override for user installs and independence from the override for local installs.
- Assert native output paths, neutral skill reference translation, preservation of Boolean `disable-model-invocation` values, nested support files, binary byte equality, and Markdown agent profiles.
- Exercise explicit and configured-default install and uninstall in both scopes, reinstall, and doctor executable and manifest checks. Isolate global homes and executable lookups in the fixtures. Check tracked asset conflicts and verify that a mixed local install creates separate manifests and Copilot uninstall leaves the other harnesses' files and unrelated `.github` files in place.

### 2. Translate bundled skills and custom agents to Copilot formats

Implement `CopilotConnector` in `src/harness/copilot.ts` against the existing `HarnessConnector` interface.

- Resolve the project home to `.github` and the user home to `~/.copilot` or an absolute `COPILOT_HOME`.
- Emit skills and their supporting files under `skills/<name>/`. Preserve the directory layout, binary contents, and `disable-model-invocation` metadata. Translate neutral `<skill>name</skill>` references to `/name` in applicable text.
- Emit a valid `agents/<name>.agent.md` profile with the source agent's name, description, body and translated skill references. Follow the existing connector contract for invalid source files and caller-owned data. Until ticket 0016, explicitly reject translation of optional general instructions.
- Pass the Copilot connector tests for translated bytes, paths, home resolution, and invalid input.

### 3. Register Copilot and exercise the shared installation lifecycle

Add `copilot` to `Harness.names` and resolve it through `Harness.get`. Use the shared command paths for explicit selection, `default_harness = copilot`, executable lookup, and manifest discovery. Keep validation, conflict handling and filesystem writes in the shared installer.

- Confirm that `cr install copilot`, `cr install --local copilot`, the matching uninstall commands, and both commands with the configured default select Copilot.
- Confirm that `cr doctor` resolves the `copilot` executable and discovers Copilot's manifest at `.github/.coderail-install` or `<copilot-home>/.coderail-install` as appropriate.
- Pass the lifecycle tests for reinstall, conflict behavior and mixed harness ownership.

### 4. Confirm skill and agent discovery in Copilot CLI

Use distinct fixture names and isolated local and user-wide installs so each session demonstrates the intended discovery scope. In the user-wide check use an alternate `COPILOT_HOME`.

- Confirm the installed skill appears in Copilot CLI, can be invoked explicitly by slash name, and exposes the expected manual-only behavior for a skill with `disable-model-invocation: true`.
- Confirm the installed custom agent can be selected and used from each scope. Record the Copilot CLI version, commands and observed results.

## Coderail CLI verification

In a disposable project with isolated harness homes, the source CLI passed `cr install copilot`, `cr install --local` with `default_harness = "copilot"`, `cr doctor`, `cr install --local copilot` again, `cr uninstall --local copilot`, and `cr uninstall` using the default. Each uninstall removed 24 bundled assets and cleared its manifest.

## Copilot CLI verification

GitHub Copilot CLI 1.0.83 ran from two isolated Git repositories. The local run used an empty alternate `COPILOT_HOME`. The user-wide run used a separate alternate `COPILOT_HOME` and an empty project. Each fixture was installed through Coderail's shared install command.

- `COPILOT_HOME="$fixture_home" copilot skill list --json` reported `cr-0015-local-skill` as `project` and `cr-0015-global-skill` as `personal-copilot` in their respective runs.
- In the interactive `copilot --screen-reader` session, selecting `/cr-0015-local-skill` or `/cr-0015-global-skill` injected that fixture's `<skill-context>` and body marker before the model request. The ordinary `copilot -p 'Please give a harmless color response.'` session omitted the manual-only fixture from the advertised skills and request context in both scopes.
- `copilot --agent "$fixture_agent" -p 'Respond using the selected fixture.'` sent the selected local or personal agent's instructions and unique body marker in the model request. The interactive skill and selected-agent sessions returned the fixture provider's acknowledgment.

The prompt checks used `COPILOT_PROVIDER_BASE_URL="$loopback_provider/v1"`, `COPILOT_PROVIDER_WIRE_API=completions`, and `COPILOT_MODEL=gpt-4.1` with a local OpenAI-compatible fixture provider that captured the CLI's actual request. The hosted Copilot attempt returned an authentication validation error because the sandbox could not reach `api.github.com/copilot_internal/user`.

## References

- [GitHub Copilot connector idea](../../plans/github-copilot-connector/IDEA.md)
- [Harness registry](../../../src/harness.ts) and [connector contract](../../../src/harness/connector.ts)
- [Existing connector example](../../../src/harness/claude.ts) and [shared installer](../../../src/installation.ts)
- [Harness tests](../../../tests/harness.test.ts), [installation lifecycle tests](../../../tests/tools/install-lifecycle.test.ts) and [doctor installation tests](../../../tests/commands/doctor/installation.test.ts)
- [Adding skills in Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills)
- [Creating custom agents in Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/create-custom-agents-for-cli)
- [Copilot CLI configuration directory](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-config-dir-reference)
