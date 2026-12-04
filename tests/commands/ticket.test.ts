import { Fs } from '@fs';
import { Md, type Frontmatter } from '@md';
import { expect } from '@std/expect';
import { join } from '@std/path';

import { Ticket } from '../../src/commands/ticket.ts';
import { captureOutput } from '../log/helpers.ts';

const timestamp = '2026-01-01T12:00:00Z';

async function writeTicket(
    root: string,
    id: string,
    status: string,
    fields: Frontmatter = {},
): Promise<void> {
    const directory = join(root, '.coderail', 'tickets', status);
    await Fs.makeDirectory(directory);
    await Fs.write(
        join(directory, `${id}-ticket.md`),
        Md.toStream(
            Md.create('Ticket details\n', {
                title: `Ticket ${id}`,
                status,
                created_at: timestamp,
                updated_at: timestamp,
                ...fields,
            }),
        ),
    );
}

function runTicket(cwd: string, args: string[], repositoryRoot?: string): Promise<void> {
    const command = new Ticket();
    return command.run({
        context: { currentWorkingDirectory: cwd, repositoryRoot, installRoot: cwd },
        configuration: {
            logLevel: 'normal',
            noColor: true,
            nonInteractive: true,
            verify: { rules: [] },
        },
        signal: new AbortController().signal,
        parsedArguments: command.parseArguments(args),
    });
}

Deno.test('Ticket parses listing options and scopes child arguments', () => {
    const command = new Ticket();
    expect(command.requiresInit).toBe(true);
    expect(command.getUsage()).toContain('cr ticket [--help] [--json] <command>');
    const listing = { args: { help: false, json: false }, rest: [] };
    expect(command.parseArguments([])).toEqual(listing);
    expect(command.parseArguments(new Array<string>(1))).toEqual(listing);
    expect(command.getSubcommand(command.parseArguments([]))).toBeUndefined();
    for (const help of ['-h', '--help']) {
        const parsed = command.parseArguments([help, 'next']);
        expect(command.shouldHandleHelp(parsed)).toBe(true);
        expect(parsed.rest).toEqual([]);
    }
    const child = command.parseArguments(['--json', '--', 'create', 'Example']);
    expect(command.shouldHandleHelp(child)).toBe(false);
    expect(child).toEqual({
        args: { help: false, json: true, command: 'create' },
        rest: ['--json', 'Example'],
    });
    for (const name of ['activate', 'close', 'create', 'next', 'reopen']) {
        const parsed = command.parseArguments([name, '--help']);
        expect(parsed.rest).toEqual(['--help']);
        expect(command.getSubcommand(parsed)?.getUsage()).toContain(`cr ticket ${name}`);
    }
    expect(() => command.getSubcommand(command.parseArguments(['unknown']))).toThrow(
        'Unknown ticket subcommand',
    );
    for (const option of ['--help=true', '--json=true', '--unknown']) {
        expect(() => command.parseArguments([option])).toThrow(option.split('=')[0]);
    }
});

Deno.test('Ticket lists the discovered store and renders dependency trees', async () => {
    const root = await Deno.makeTempDir();
    const cwd = join(root, 'nested');
    using captured = captureOutput();
    try {
        await Deno.mkdir(cwd);
        await writeTicket(root, '0001', 'open');
        await writeTicket(root, '0002', 'active', { dependencies: ['0001', '9999'] });
        await writeTicket(root, '0003', 'closed', { reason: 'done' });
        await writeTicket(root, '0004', 'closed', { reason: 'dismissed' });
        await writeTicket(root, '0005', 'closed', { reason: 'duplicate', 'duplicate-of': '0003' });

        await runTicket(cwd, ['--json'], root);
        const json = captured.stdout.splice(0).join('').replaceAll('\x1b[0K', '');
        expect(JSON.parse(json).map((ticket: { id: string }) => ticket.id)).toEqual([
            '0001',
            '0002',
            '0003',
            '0004',
            '0005',
        ]);

        await runTicket(root, []);
        const tree = captured.stdout.join('');
        expect(tree).toContain('├── 0001');
        expect(tree).toContain('│   └── 0002');
        expect(tree).toContain('└── 0005');
        for (const status of [
            'open',
            'active',
            'closed done',
            'closed dismissed',
            'closed duplicate duplicate of: 0003',
        ]) {
            expect(tree).toContain(`[ ${status} ]`);
        }
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('Ticket reports dependency cycles when rendering its tree', async () => {
    const root = await Deno.makeTempDir();
    try {
        await writeTicket(root, '0001', 'open', { dependencies: ['0002'] });
        await writeTicket(root, '0002', 'open', { dependencies: ['0001'] });
        await expect(runTicket(root, [])).rejects.toThrow('Circular ticket dependency: 0001');
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});
