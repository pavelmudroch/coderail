import { Cli } from '@cli';
import type { Command, ParsedArguments, RunContext } from '@commands';
import { Fs } from '@fs';
import { Log } from '@log';
import { Md } from '@md';
import { Path } from '@path';
import { join } from '@std/path';
import {
    resolveTicket,
    scanTicketLinks,
    TICKET_STATUS,
    updateTicketLinks,
    withTicketLock,
} from '@tickets';

import { formatText } from './helpers/format.ts';

type CloseArguments = {
    help: boolean;
    ticketId: string;
    json: boolean;
    reason: 'done' | 'duplicate' | 'dismissed';
    duplicateOf?: string;
};

export class Close implements Command<CloseArguments> {
    readonly requiresInit = true;

    parseArguments(originalArgs: readonly string[]): ParsedArguments<CloseArguments> {
        const args: CloseArguments = {
            help: false,
            ticketId: '',
            json: false,
            reason: 'done',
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
                if (!args.ticketId) {
                    args.ticketId = positional.shift() ?? '';
                }
                rest.push(...positional);
                break;
            }
            if (arg === '-r' || arg === '--reason' || arg.startsWith('--reason=')) {
                const value = arg.startsWith('--reason=')
                    ? arg.slice('--reason='.length)
                    : originalArgs[++i];
                if (!value || value.startsWith('-')) {
                    Cli.raiseUsageError('Option "--reason" requires a value.', this);
                }
                if (value !== 'done' && value !== 'duplicate' && value !== 'dismissed') {
                    Cli.raiseUsageError(
                        'Reason must be "done", "duplicate", or "dismissed".',
                        this,
                    );
                }
                args.reason = value;
                continue;
            }
            if (arg === '-d' || arg === '--duplicate-of' || arg.startsWith('--duplicate-of=')) {
                const value = arg.startsWith('--duplicate-of=')
                    ? arg.slice('--duplicate-of='.length)
                    : originalArgs[++i];
                if (!value || value.startsWith('-')) {
                    Cli.raiseUsageError('Option "--duplicate-of" requires a value.', this);
                }
                args.duplicateOf = value;
                continue;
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
            if (!args.ticketId) {
                args.ticketId = arg;
                continue;
            }
            rest.push(arg);
        }
        if (rest.length > 0) {
            Cli.raiseUsageError(`Unexpected arguments: ${rest.join(' ')}`, this);
        }
        if (!args.ticketId) {
            Cli.raiseUsageError('Missing required ticket ID.', this);
        }
        if (args.reason === 'duplicate') {
            if (args.duplicateOf === undefined) {
                Cli.raiseUsageError('Reason "duplicate" requires option "--duplicate-of".', this);
            }
        } else if (args.duplicateOf !== undefined) {
            Cli.raiseUsageError('Option "--duplicate-of" requires reason "duplicate".', this);
        }
        return { args, rest };
    }

    shouldHandleHelp(parsedArguments: ParsedArguments<CloseArguments>): boolean {
        return parsedArguments.args.help;
    }

    getUsage(): string {
        const usageLines = [
            'Usage:',
            '  cr ticket close [--help] [--json] [--reason <done | dismissed>] <ticket>',
            '  cr ticket close [--help] [--json] --reason duplicate',
            '                  --duplicate-of <ticket> <ticket>',
            '',
            '  Close the currently open or active ticket with the given identifier.',
            '',
            'Options:',
            '  -h, --help           Show this help message and exit.',
            '      --json           Output the result in JSON format.',
            '  -r, --reason <done | duplicate | dismissed>',
            '                       Reason for closing the ticket. Defaults to "done".',
            '  -d, --duplicate-of <ticket>',
            '                       Specify the ID, filename, or path of the duplicate target.',
            '                       This option is only allowed and required when the reason',
            '                       is set to "duplicate".',
            '',
            'Arguments:',
            '  <ticket>             ID, filename, or path of the ticket to close.',
        ];
        return usageLines.join('\n');
    }

    getSubcommand(): Command | undefined {
        return undefined;
    }

    async run(context: RunContext<CloseArguments>): Promise<void> {
        const id = context.parsedArguments.args.ticketId;
        const { currentWorkingDirectory, repositoryRoot } = context.context;
        const cwd = repositoryRoot ?? currentWorkingDirectory;
        try {
            const result = await withTicketLock(cwd, id, context.signal, async () => {
                const ticket = await resolveTicket(cwd, id);
                if (
                    ticket.status !== TICKET_STATUS.OPEN &&
                    ticket.status !== TICKET_STATUS.ACTIVE
                ) {
                    throw new Error(`Ticket "${id}" is not open or active.`);
                }
                const { reason, duplicateOf } = context.parsedArguments.args;
                const duplicate =
                    duplicateOf === undefined ? undefined : await resolveTicket(cwd, duplicateOf);
                if (duplicate?.id === ticket.id) {
                    throw new Error('A ticket cannot be a duplicate of itself.');
                }
                const directory = join(cwd, Path.CODERAIL_DIR, Path.TICKETS_DIR, 'closed');
                const path = join(directory, `${ticket.id}-${ticket.slug}.md`);
                if (await Fs.exists(path)) {
                    throw new Error(`Ticket with "${path}" already exists.`);
                }
                const target = { id: ticket.id, slug: ticket.slug, path };
                const scan = await scanTicketLinks(cwd, target, context.signal);
                context.signal.throwIfAborted();
                await Fs.makeDirectory(directory);
                const markdown = await Md.parse(await Fs.read(ticket.path, { text: true }));
                markdown.frontmatter.status = TICKET_STATUS.CLOSED;
                markdown.frontmatter.reason = reason;
                if (duplicate !== undefined) {
                    markdown.frontmatter['duplicate-of'] = duplicate.id;
                } else {
                    delete markdown.frontmatter['duplicate-of'];
                }
                markdown.frontmatter.updated_at = new Date().toISOString();
                await Fs.write(path, Md.toStream(markdown));
                await Deno.remove(ticket.path);
                const warnings = await updateTicketLinks(cwd, target, scan, context.signal);
                for (const warning of [...scan.warnings, ...warnings]) {
                    Log.warn(warning.path, warning.message);
                }
                return resolveTicket(cwd, id);
            });
            if (context.parsedArguments.args.json) {
                Log.output(JSON.stringify([result], null, 4));
                return;
            }
            Log.output(formatText([result]));
        } catch (error) {
            throw new Error(`Cannot close ticket "${id}"`, { cause: error });
        }
    }
}
