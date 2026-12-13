import { Cli } from '@cli';
import type { Command, ParsedArguments } from '@commands';
import { Log } from '@log';
import { getManagedProjectWorktree } from '@work';

import type { RunContext } from './helpers/command.ts';
import { compileRules } from './verify/compile-rules.ts';
import {
    type CommandResult,
    executeCommand,
    type FileResult,
    runChecks,
} from './verify/run-checks.ts';
import { selectFiles } from './verify/select-files.ts';

type VerifyArguments = {
    help: boolean;
    short: boolean;
    changed: boolean;
    dry: boolean;
    paths: string[];
};

export class Verify implements Command<VerifyArguments> {
    readonly requiresInit = true;

    parseArguments(originalArgs: readonly string[]): ParsedArguments<VerifyArguments> {
        const args: VerifyArguments = {
            help: false,
            short: false,
            changed: false,
            dry: false,
            paths: [],
        };
        for (const [index, arg] of originalArgs.entries()) {
            if (arg === undefined) {
                continue;
            }
            if (arg === '-h' || arg === '--help') {
                args.help = true;
                return { args, rest: [] };
            }
            if (arg === '--') {
                args.paths.push(...originalArgs.slice(index + 1));
                break;
            }
            if (arg === '-s' || arg === '--short') {
                args.short = true;
                continue;
            }
            if (arg === '-c' || arg === '--changed') {
                args.changed = true;
                continue;
            }
            if (arg === '--dry') {
                args.dry = true;
                continue;
            }
            for (const option of ['--help', '--short', '--changed', '--dry']) {
                if (arg.startsWith(`${option}=`)) {
                    Cli.raiseUsageError(`Option "${option}" does not take a value.`, this);
                }
            }
            if (arg.startsWith('-')) {
                Cli.raiseUsageError(`Unknown option "${arg}".`, this);
            }
            args.paths.push(arg);
        }
        if (!args.changed && args.paths.length === 0) {
            Cli.raiseUsageError('Specify at least one path or --changed.', this);
        }
        return { args, rest: [] };
    }

    shouldHandleHelp(parsedArguments: ParsedArguments<VerifyArguments>): boolean {
        return parsedArguments.args.help;
    }

    getUsage(): string {
        const usageLines = [
            'Usage:',
            '  cr verify [--help] [--short] [--dry] --changed [<path> ...]',
            '  cr verify [--help] [--short] [--dry] <path> [<path> ...]',
            '',
            '  Run verification rules in configuration order for the selected paths.',
            '  Classic rules complete each command position across matching files before',
            '  the next. Identical commands share a result within that position. A failed',
            '  classic check stops later checks for that file.',
            '  Batch rules run once for their matching paths, unless any of those paths',
            '  failed a classic check. Batch rules and named rules group statuses by rule.',
            '',
            '  Commands and their live output appear on stderr. Statuses, including JSON',
            '  command/status lines, appear on stdout. --short shows summary statuses.',
            '  --quiet suppresses command output while retaining detailed statuses.',
            '',
            '  Optional verify.pre and verify.post run once around matching work.',
            '',
            'Options:',
            '  -h, --help           Show this help message and exit.',
            '  -s, --short          Show summary statuses for files and batches.',
            '                       Statuses are "ok", "fail", "planned", or "skipped".',
            '  -c, --changed        Select pending paths from Git status. Batch rules can',
            '                       match deletions and both sides of renames.',
            '      --dry            Show planned commands without executing them.',
            '',
            'Arguments:',
            '  <path>               Path to the file or directory to verify. If directory is',
            '                       provided, all files within it will be considered.',
        ];
        return usageLines.join('\n');
    }

    getSubcommand(): Command | undefined {
        return undefined;
    }

    async run(context: RunContext<VerifyArguments>): Promise<void> {
        const { repositoryRoot, currentWorkingDirectory } = context.context;
        if (!repositoryRoot) {
            throw new Error('No initialized project found. Run "cr init" first.');
        }

        const root =
            (await getManagedProjectWorktree(
                repositoryRoot,
                currentWorkingDirectory,
                context.signal,
            )) ?? repositoryRoot;
        const args = context.parsedArguments.args;
        const rules = compileRules(context.configuration.verify.rules);
        const files = await selectFiles(
            root,
            currentWorkingDirectory,
            args.paths,
            args.changed,
            context.signal,
        );
        const verify = context.configuration.verify;
        const notifications =
            Log.level !== 'quiet' && !args.short && !args.dry
                ? {
                      onStart: (command: string[]) => Log.info(JSON.stringify(command)),
                      onLine: (line: string) => Log.info(line),
                  }
                : undefined;
        const hasWork = files.some(({ path, deleted }) =>
            rules.some((rule) =>
                rule.kind === 'batch'
                    ? rule.match(path) !== undefined
                    : !deleted && rule.match(path)?.commands.some((command) => command.length > 0),
            ),
        );
        const runActions = async (phase: 'pre' | 'post', signal: AbortSignal): Promise<boolean> => {
            let successful = true;
            for (const command of verify[phase] ?? []) {
                if (command.length === 0) {
                    continue;
                }
                const outcome = await executeCommand(
                    root,
                    command,
                    signal,
                    args.dry,
                    notifications,
                );
                if (!args.short || outcome.status === 'fail') {
                    Log.output(
                        `${phase === 'pre' ? 'Preparation' : 'Cleanup'} ${formatStatus(
                            outcome.status,
                        )}`,
                    );
                }
                if (!args.short) {
                    Log.output(`  ${JSON.stringify(command)} ${formatStatus(outcome.status)}`);
                    if (outcome.output) {
                        Log.info(outcome.output);
                    }
                }
                if (outcome.status === 'fail') {
                    successful = false;
                    Deno.exitCode = 1;
                    if (phase === 'pre') {
                        break;
                    }
                }
            }
            return successful;
        };
        try {
            if (hasWork && !(await runActions('pre', context.signal))) {
                return;
            }
            const result = await runChecks(
                root,
                files,
                rules,
                context.signal,
                args.dry,
                notifications,
            );
            if (result.rules.some((rule) => rule.kind === 'batch' || rule.name !== undefined)) {
                for (const [index, rule] of result.rules.entries()) {
                    if (rule.kind === 'batch') {
                        const name = rule.name ?? `Batch rule ${index + 1}`;
                        const blocking = rule.blockedBy.length
                            ? ` (blocked by ${JSON.stringify(rule.blockedBy)})`
                            : '';
                        Log.output(`${name} ${formatStatus(rule.status)}${blocking}`);
                        if (!args.short || args.dry) {
                            Log.output(`  Paths ${JSON.stringify(rule.paths)}`);
                            reportCommands(rule.commands, '  ');
                        }
                        continue;
                    }
                    if (rule.files.length === 0) {
                        continue;
                    }
                    Log.output(rule.name ?? `Classic rule ${index + 1}`);
                    for (const file of rule.files) {
                        reportFile(file, args.short, '  ');
                    }
                }
            } else {
                for (const file of result.files) {
                    reportFile(file, args.short);
                }
            }

            if (result.uniqueCommands === 0) {
                Log.output('No tests found');
            }

            if (result.failedFiles > 0 || result.failedBatches > 0) {
                Deno.exitCode = 1;
            }
        } finally {
            // Cleanup is best effort after cancellation; forced termination cannot run finally.
            if (hasWork) {
                await runActions('post', new AbortController().signal);
            }
        }
    }
}

function reportFile(file: FileResult, short: boolean, indent = ''): void {
    Log.output(`${indent}${file.path} ${formatStatus(file.status)}`);
    if (!short) {
        reportCommands(file.commands, `${indent}  `);
    }
}

function reportCommands(commands: CommandResult[], indent: string): void {
    for (const command of commands) {
        Log.output(`${indent}${JSON.stringify(command.command)} ${formatStatus(command.status)}`);
        if (command.output) {
            Log.info(command.output);
        }
    }
}

function formatStatus(status: FileResult['status']): string {
    switch (status) {
        case 'ok':
            return Log.color.green(status);
        case 'fail':
            return Log.color.red(status);
        case 'planned':
            return Log.color.cyan(status);
        case 'skipped':
            return Log.color.yellow(status);
        // deno-coverage-ignore-start
        default: {
            const exhaustiveCheck: never = status;
            return exhaustiveCheck;
        }
        // deno-coverage-ignore-stop
    }
}
