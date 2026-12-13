import type { UtilityTypes } from '@utils';

export type CommandDefinition = string[];
type ClassicVerifyRule = {
    name?: string;
    pattern: string;
    commands: CommandDefinition[];
    requires?: string[];
};

type BatchVerifyRule = {
    kind: 'batch';
    name?: string;
    patterns: string[];
    commands: CommandDefinition[];
    argsPerPath: string[];
};

export type VerifyRule = ClassicVerifyRule | BatchVerifyRule;

export type Verify = {
    rules: VerifyRule[];
    pre?: CommandDefinition[];
    post?: CommandDefinition[];
};

export type Configuration = UtilityTypes.Prettify<{
    defaultHarness?: string;
    logLevel: 'verbose' | 'quiet' | 'normal';
    noColor: boolean;
    nonInteractive: boolean;
    verify: Verify;
}>;
