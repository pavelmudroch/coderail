import { Cli } from '@cli';
import type { Command, ParsedArguments, RunContext } from '@commands';
import { Fs } from '@fs';
import { Log } from '@log';
import { Md } from '@md';
import { join } from '@std/path';

import { formatText, getIdeaArtifacts } from './helpers/format.ts';
import { IDEA_STATUS } from './helpers/idea-frontmatter.ts';
import { resolveIdea } from './helpers/resolve-idea.ts';

type ArchiveArguments = {
    help: boolean;
    ideaReference: string;
    json: boolean;
};

export class Archive implements Command<ArchiveArguments> {
    readonly requiresInit = true;

    parseArguments(originalArgs: readonly string[]): ParsedArguments<ArchiveArguments> {
        const args: ArchiveArguments = {
            help: false,
            ideaReference: '',
            json: false,
        };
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
            if (arg.startsWith('--help=')) {
                Cli.raiseUsageError('Option "--help" does not take a value.', this);
            }
            if (arg === '--') {
                const positional = originalArgs.slice(i + 1);
                if (!args.ideaReference) {
                    args.ideaReference = positional.shift() ?? '';
                }
                rest.push(...positional);
                break;
            }
            if (arg === '--json') {
                args.json = true;
                continue;
            }
            if (arg.startsWith('--json=')) {
                Cli.raiseUsageError('Option "--json" does not take a value.', this);
            }
            if (arg.startsWith('-')) {
                Cli.raiseUsageError(`Unknown option "${arg}".`, this);
            }
            if (!args.ideaReference) {
                args.ideaReference = arg;
                continue;
            }
            rest.push(arg);
        }
        if (rest.length > 0) {
            Cli.raiseUsageError(`Unexpected arguments: ${rest.join(' ')}`, this);
        }
        if (!args.ideaReference.trim()) {
            Cli.raiseUsageError('Missing required idea reference.', this);
        }
        return { args, rest };
    }

    shouldHandleHelp(parsedArguments: ParsedArguments<ArchiveArguments>): boolean {
        return parsedArguments.args.help;
    }

    getUsage(): string {
        return [
            'Usage:',
            '  cr idea archive [--help] [--json] <idea>',
            '',
            '  Archive an existing idea. Applicable only to ideas with status "ready".',
            '',
            'Options:',
            '  -h, --help           Show this help message and exit.',
            '      --json           Output the idea as JSON.',
            '',
            'Arguments:',
            '  <idea>               Path, slug, id or title of the idea to archive.',
        ].join('\n');
    }

    getSubcommand(): Command | undefined {
        return undefined;
    }

    async run(context: RunContext<ArchiveArguments>): Promise<void> {
        const reference = context.parsedArguments.args.ideaReference;
        try {
            const { currentWorkingDirectory, repositoryRoot } = context.context;
            const idea = await resolveIdea(
                repositoryRoot ?? currentWorkingDirectory,
                reference,
                currentWorkingDirectory,
            );
            if (idea.frontmatter.status !== IDEA_STATUS.READY) {
                throw new Error(`Idea "${idea.id}" is not ready.`);
            }
            const filePath = join(idea.path, 'IDEA.md');
            const markdown = await Md.parse(await Fs.read(filePath, { text: true }));
            markdown.frontmatter.status = IDEA_STATUS.ARCHIVED;
            await Fs.write(filePath, Md.toStream(markdown));
            idea.frontmatter.status = IDEA_STATUS.ARCHIVED;
            if (context.parsedArguments.args.json) {
                Log.output(JSON.stringify(getIdeaArtifacts([idea]), null, 4));
                return;
            }
            Log.output(formatText([idea]));
        } catch (error) {
            throw new Error(`Cannot archive idea "${reference}"`, { cause: error });
        }
    }
}
