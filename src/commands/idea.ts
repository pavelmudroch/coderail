import { Cli } from '@cli';
import type { Command, ParsedArguments } from '@commands';
import { Log } from '@log';

import type { RunContext } from './helpers/command.ts';
import { Archive } from './idea/archive.ts';
import { Create } from './idea/create.ts';
import { ensurePlansDir } from './idea/helpers/ensure-plans-dir.ts';
import { formatText, getIdeaArtifacts } from './idea/helpers/format.ts';
import { getIdeaTree } from './idea/helpers/get-idea-tree.ts';
import { Ready } from './idea/ready.ts';
import { Reopen } from './idea/reopen.ts';
import { Split } from './idea/split.ts';

type IdeaArguments = {
    help: boolean;
    json: boolean;
    command?: string;
};

export class Idea implements Command<IdeaArguments> {
    readonly requiresInit = true;

    parseArguments(originalArgs: readonly string[]): ParsedArguments<IdeaArguments> {
        const args: IdeaArguments = { help: false, json: false };
        const rest: string[] = [];
        for (let i = 0; i < originalArgs.length; i++) {
            const arg = originalArgs[i];
            if (arg === undefined) {
                continue;
            }
            if (arg === '-h' || arg === '--help') {
                args.help = true;
                return { args, rest };
            }
            if (arg === '--json') {
                args.json = true;
                rest.push(arg);
                continue;
            }
            if (arg.startsWith('--help=')) {
                Cli.raiseUsageError('Option "--help" does not take a value.', this);
            }
            if (arg.startsWith('--json=')) {
                Cli.raiseUsageError('Option "--json" does not take a value.', this);
            }
            if (arg === '--') {
                args.command = originalArgs[i + 1];
                rest.push(...originalArgs.slice(i + 2));
                return { args, rest };
            }
            if (arg.startsWith('-')) {
                Cli.raiseUsageError(`Unknown option "${arg}".`, this);
            }
            args.command = arg;
            rest.push(...originalArgs.slice(i + 1));
            return { args, rest };
        }
        return { args, rest };
    }

    shouldHandleHelp(parsedArguments: ParsedArguments<IdeaArguments>): boolean {
        return parsedArguments.args.help;
    }

    getUsage(): string {
        const usageLines = [
            'Usage:',
            '  cr idea [--help] [--json] [<command>]',
            '',
            '  Display structured idea tree. Also provides subcommands for idea management.',
            '',
            'Options:',
            '  -h, --help           Show this help message and exit.',
            '      --json           Output the result in JSON format.',
            '',
            'Commands:',
            '  create               Create a new idea.',
            '  split                Split an existing idea into multiple child sub ideas.',
            '  ready                Mark an idea as ready for further processing.',
            '  archive              Archive a ready idea after creating tickets.',
            '  reopen               Reopen an existing idea. Not applicable to a split idea.',
        ];
        return usageLines.join('\n');
    }

    getSubcommand(parsedArguments: ParsedArguments<IdeaArguments>): Command | undefined {
        switch (parsedArguments.args.command) {
            case 'archive':
                return new Archive();
            case 'create':
                return new Create();
            case 'split':
                return new Split();
            case 'ready':
                return new Ready();
            case 'reopen':
                return new Reopen();
            case undefined:
                return undefined;
            default:
                Cli.raiseUsageError(
                    `Unknown idea subcommand "${parsedArguments.args.command}".`,
                    this,
                );
        }
    }

    async run(context: RunContext<IdeaArguments>): Promise<void> {
        try {
            const { currentWorkingDirectory, repositoryRoot } = context.context;
            const root = repositoryRoot ?? currentWorkingDirectory;
            await ensurePlansDir(root);
            const ideaTree = await getIdeaTree(root);

            if (context.parsedArguments.args.json) {
                Log.output(JSON.stringify(getIdeaArtifacts(ideaTree), null, 4));
                return;
            }

            Log.output(formatText(ideaTree));
        } catch (error) {
            throw new Error('Cannot build idea tree', { cause: error });
        }
    }
}
