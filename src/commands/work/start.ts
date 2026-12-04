import { Cli } from '@cli';
import type { Command, ParsedArguments, RunContext } from '@commands';
import { Log } from '@log';
import { startWork, type WorkStartOptions } from '@work';

type StartArguments = {
    help: boolean;
    workName: string;
    noWorktree: boolean;
    carry?: boolean;
};

export class Start implements Command<StartArguments> {
    readonly requiresInit = false;

    parseArguments(originalArgs: readonly string[]): ParsedArguments<StartArguments> {
        const positional: string[] = [];
        let noWorktree = false;
        let yes = false;
        let no = false;
        for (const [index, arg] of originalArgs.entries()) {
            if (arg === '-h' || arg === '--help') {
                return { args: { help: true, workName: '', noWorktree: false }, rest: [] };
            }
            if (arg === '--') {
                positional.push(...originalArgs.slice(index + 1));
                break;
            }
            if (arg === '--no-worktree') {
                noWorktree = true;
                continue;
            }
            if (arg === '--yes') {
                yes = true;
                continue;
            }
            if (arg === '--no') {
                no = true;
                continue;
            }
            const option = /^(--help|--no-worktree|--yes|--no)=/.exec(arg)?.[1];
            if (option !== undefined) {
                Cli.raiseUsageError(`Option "${option}" does not take a value.`, this);
            }
            if (arg.startsWith('-')) {
                Cli.raiseUsageError(`Unknown option "${arg}".`, this);
            }
            positional.push(arg);
        }

        const [workName, ...extra] = positional;
        if (workName === undefined || workName.trim() === '') {
            Cli.raiseUsageError('Missing required work name.', this);
        }
        if (extra.length > 0) {
            Cli.raiseUsageError(`Unexpected arguments: ${extra.join(' ')}`, this);
        }
        if (yes && no) {
            Cli.raiseUsageError('Options "--yes" and "--no" are mutually exclusive.', this);
        }
        if (noWorktree && (yes || no)) {
            Cli.raiseUsageError('Options "--yes" and "--no" require a linked worktree.', this);
        }
        return {
            args: { help: false, workName, noWorktree, carry: yes || (no ? false : undefined) },
            rest: [],
        };
    }

    shouldHandleHelp({ args }: ParsedArguments<StartArguments>): boolean {
        return args.help;
    }

    getUsage(): string {
        return [
            'Usage:',
            '  cr work start [--help] [--no-worktree | --yes | --no] <work-name>',
            '',
            '  Create a new work branch in a project-local sparse worktree by default,',
            '  with optional carrying of pending code changes.',
            '',
            'Options:',
            '  -h, --help           Show this help message and exit.',
            '      --no-worktree    Switch branches in a clean local main checkout.',
            '      --yes            Carry pending code changes into the linked worktree.',
            '      --no             Start without carrying pending changes.',
            '',
            'Arguments:',
            '  <work-name>          Title for the new work branch, quoted if it contains spaces.',
            '',
            '  cr work start "Some work TITLe!" creates coderail/work/some-work-title',
            '  at <project>/.coderail/worktrees/some-work-title.',
        ].join('\n');
    }

    getSubcommand(): undefined {
        return undefined;
    }

    async run({
        context,
        configuration,
        parsedArguments,
        signal,
    }: RunContext<StartArguments>): Promise<void> {
        const { workName, noWorktree, carry } = parsedArguments.args;
        const confirm = (): boolean => {
            if (configuration.nonInteractive || Log.nonInteractive || !Deno.stdin.isTerminal()) {
                throw new Error(
                    'The checkout has pending changes. Use --yes to carry them or --no to start without them.',
                );
            }
            return Log.confirm('Carry pending code changes from this checkout?', {
                default: false,
            });
        };
        const options: WorkStartOptions = noWorktree
            ? { mode: 'in-place' }
            : { mode: 'linked', carry: carry ?? confirm, projectRoot: context.repositoryRoot };
        const result = await startWork(context.currentWorkingDirectory, workName, options, signal);
        Log.output(`Started work on ${result.branch}.`);
        Log.output(`Checkout: ${result.path}`);
    }
}
