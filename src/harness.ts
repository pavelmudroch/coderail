import { ClaudeConnector } from './harness/claude.ts';
import { CodexConnector } from './harness/codex.ts';
import { CopilotConnector } from './harness/copilot.ts';
import type { HarnessConnector, InstallationTarget } from './harness/connector.ts';

export type { ConnectorFile, InstallationTarget } from './harness/connector.ts';
export type { HarnessConnector };

export interface Harness {
    readonly names: readonly string[];
    get(name: string, target: InstallationTarget): HarnessConnector | null;
}

export const Harness: Harness = {
    names: ['codex', 'claude', 'copilot'],
    get(name: string, target: InstallationTarget): HarnessConnector | null {
        switch (name) {
            case 'codex':
                return new CodexConnector(target);
            case 'claude':
                return new ClaudeConnector(target);
            case 'copilot':
                return new CopilotConnector(target);
        }
        return null;
    },
};
