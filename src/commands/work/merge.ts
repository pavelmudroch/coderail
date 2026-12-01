import { Cli } from '@cli';
import type { Command, ParsedArguments, RunContext } from '@commands';
import { Log } from '@log';
import { mergeWork } from '@work';

type MergeArguments = { help: boolean };

export class Merge implements Command<MergeArguments> {
    readonly requiresInit = false;

    parseArguments(originalArgs: readonly string[]): ParsedArguments<MergeArguments> {
        const [argument, ...rest] = originalArgs;
        if (argument === '-h' || argument === '--help') {
            return { args: { help: true }, rest: [] };
        }
        if (argument === undefined || (argument === '--' && rest.length === 0)) {
            return { args: { help: false }, rest: [] };
        }
        if (argument.startsWith('--help=')) {
            Cli.raiseUsageError('Option "--help" does not take a value.', this);
        }
        if (argument !== '--' && argument.startsWith('-')) {
            Cli.raiseUsageError(`Unknown option "${argument}".`, this);
        }
        const unexpected = argument === '--' ? rest : originalArgs;
        Cli.raiseUsageError(`Unexpected arguments: ${unexpected.join(' ')}`, this);
    }

    shouldHandleHelp({ args }: ParsedArguments<MergeArguments>): boolean {
        return args.help;
    }

    getUsage(): string {
        return [
            'Usage:',
            '  cr work merge [--help]',
            '',
            '  Fast-forward origin/main from a clean work branch and clean up the work branches.',
            '',
            'Options:',
            '  -h, --help           Show this help message and exit.',
        ].join('\n');
    }

    getSubcommand(): undefined {
        return undefined;
    }

    async run({ context, signal }: RunContext<MergeArguments>): Promise<void> {
        const result = await mergeWork(context.currentWorkingDirectory, signal);
        if (!result.complete) {
            const status =
                result.mainCommit === null
                    ? `Could not confirm integration of "${result.branch}" into origin/main. Check the remote main tip before retrying.`
                    : `Work "${result.branch}" was integrated into origin/main at ${result.mainCommit}. Still to do: ${result.remaining}.`;
            const recovery =
                result.mainCommit !== null && result.localBranchDeleted
                    ? `Resolve the blocker and remove the local Git configuration section "branch.${result.branch}" once the branch is absent.`
                    : 'Resolve the blocker, switch back to the retained work branch if needed, and rerun "cr work merge".';
            throw new Error(`${status} ${String(result.error)}\n${recovery}`);
        }
        Log.output(
            `Merged ${result.branch} into main at ${result.mainCommit} and cleaned up the work branches.`,
        );
    }
}
