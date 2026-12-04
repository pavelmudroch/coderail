import { Fs } from '@fs';
import { Log } from '@log';
import { Md } from '@md';
import { projectIgnoreLines } from '@project';
import { expect } from '@std/expect';
import { fromFileUrl, join } from '@std/path';
import type { Ticket } from '@tickets';

import { UsageError } from '../../../src/cli/usage-error.ts';
import { Create } from '../../../src/commands/ticket/create.ts';
import { crOutput, git, write } from '../archive/fixtures.ts';

Deno.test('Ticket create requires initialization and supports help', () => {
    const command = new Create();
    expect(command.requiresInit).toBe(true);
    expect(command.getSubcommand()).toBeUndefined();
    expect(command.getUsage()).toContain('cr ticket create');
    for (const args of [['-h', '--unknown'], ['--help'], ['New ticket', '--help']]) {
        expect(command.shouldHandleHelp(command.parseArguments(args))).toBe(true);
    }
    expect(command.shouldHandleHelp(command.parseArguments(['New ticket']))).toBe(false);
});

async function withWorkspace(run: (cwd: string, tickets: string) => Promise<void>): Promise<void> {
    const cwd = await Deno.realPath(await Deno.makeTempDir());
    try {
        await run(cwd, join(cwd, '.coderail', 'tickets'));
    } finally {
        await Deno.remove(cwd, { recursive: true });
    }
}

async function create(
    cwd: string,
    args: string[],
    signal = new AbortController().signal,
): Promise<unknown[][]> {
    const command = new Create();
    const originalOutput = Log.output;
    const output: unknown[][] = [];
    Log.output = (...messages): void => {
        output.push(messages);
    };
    try {
        await command.run({
            context: { currentWorkingDirectory: cwd, installRoot: '/install' },
            configuration: {
                logLevel: 'normal',
                noColor: false,
                nonInteractive: false,
                verify: { rules: [] },
            },
            parsedArguments: command.parseArguments(args),
            signal,
        });
        return output;
    } finally {
        Log.output = originalOutput;
    }
}

async function writeTicket(tickets: string, status: string, name: string): Promise<void> {
    await Deno.mkdir(join(tickets, status), { recursive: true });
    await Fs.write(
        join(tickets, status, name),
        Md.toStream(
            Md.create('Existing ticket\n', {
                title: 'Existing ticket',
                status,
                dependencies: [],
                ...(status === 'closed' ? { reason: 'done' } : {}),
            }),
        ),
    );
}

async function expectFailure(operation: Promise<unknown>, cause: string): Promise<void> {
    try {
        await operation;
        throw new Error('Expected creation to fail.');
    } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toBe('Cannot create ticket "New ticket"');
        expect((error as Error).cause).toBeInstanceOf(Error);
        expect(((error as Error).cause as Error).message).toContain(cause);
    }
}

Deno.test('Ticket create writes an open ticket and prints its ID, title, and path', async () => {
    await withWorkspace(async (cwd, tickets) => {
        const title = 'Příliš : "New ticket"';
        const path = join(tickets, 'open', '0001-prilis-new-ticket.md');
        expect(await create(cwd, [title])).toEqual([
            [`${Log.color.yellow('0001')} ${Log.color.cyan(title)} ${Log.color.gray(path)}`],
        ]);
        const markdown = await Md.parse(await Fs.read(path, { text: true }));
        const timestamp = markdown.frontmatter.created_at;
        expect(typeof timestamp).toBe('string');
        expect(Number.isNaN(Date.parse(timestamp as string))).toBe(false);
        expect(markdown.frontmatter).toEqual({
            id: '0001',
            slug: 'prilis-new-ticket',
            title,
            status: 'open',
            created_at: timestamp,
            updated_at: timestamp,
            dependencies: [],
        });
        let content = '';
        for await (const chunk of markdown.content) {
            content += chunk;
        }
        expect(content.trim()).toBe('');
    });
});

Deno.test({
    name: 'Ticket create allocates IDs across statuses and preserves dependency tickets',
    fn: async () => {
        await withWorkspace(async (cwd, tickets) => {
            await writeTicket(tickets, 'open', '0002-first.md');
            await writeTicket(tickets, 'active', '0005-second.md');
            await writeTicket(tickets, 'closed', '0009-third.md');
            await writeTicket(tickets, 'open', 'notes.md');
            await Deno.mkdir(join(tickets, 'open', '9999-directory.md'));
            const existingTickets = [
                ['open', '0002-first.md'],
                ['active', '0005-second.md'],
                ['closed', '0009-third.md'],
            ];
            const originals = await Promise.all(
                existingTickets.map(([status, name]) =>
                    Deno.readTextFile(join(tickets, status as string, name as string)),
                ),
            );
            const output = await create(cwd, [
                '--json',
                'New ticket',
                '-d',
                '0002',
                '-d',
                '0005',
                '-d',
                '0009',
                '-d',
                '0002',
            ]);
            const path = join(tickets, 'open', '0010-new-ticket.md');
            const markdown = await Md.parse(await Fs.read(path, { text: true }));
            await markdown.content.cancel();
            expect(markdown.frontmatter.id).toBe('0010');
            expect(markdown.frontmatter.dependencies).toEqual(['0002', '0005', '0009']);
            expect(output).toHaveLength(1);
            expect(output[0]).toHaveLength(1);
            expect(JSON.parse(output[0]?.[0] as string)).toEqual([
                {
                    path,
                    id: '0010',
                    slug: 'new-ticket',
                    title: 'New ticket',
                    dependencies: ['0002', '0005', '0009'],
                    status: 'open',
                },
            ]);
            for (const [index, [status, name]] of existingTickets.entries()) {
                expect(
                    await Deno.readTextFile(join(tickets, status as string, name as string)),
                ).toBe(originals[index]);
            }
        });
    },
});

Deno.test('Ticket create supports IDs beyond four digits and repeated titles', async () => {
    await withWorkspace(async (cwd, tickets) => {
        await writeTicket(tickets, 'closed', '9999-old.md');
        await create(cwd, ['New ticket']);
        await create(cwd, ['New ticket', '-d', '10000']);
        expect(await Fs.exists(join(tickets, 'open', '10000-new-ticket.md'))).toBe(true);
        const markdown = await Md.parse(
            await Fs.read(join(tickets, 'open', '10001-new-ticket.md'), { text: true }),
        );
        await markdown.content.cancel();
        expect(markdown.frontmatter.dependencies).toEqual(['10000']);
    });
});

Deno.test('Ticket create rejects missing and self dependencies before writing', async () => {
    await withWorkspace(async (cwd, tickets) => {
        for (const dependency of ['0001', '0002']) {
            await expectFailure(
                create(cwd, ['New ticket', '-d', dependency]),
                `Ticket not found: ${dependency}`,
            );
            expect(await Fs.exists(tickets)).toBe(false);
        }
    });
});

Deno.test('Ticket create reports unreadable status directories and unsafe IDs', async () => {
    await withWorkspace(async (cwd, tickets) => {
        await Deno.mkdir(tickets, { recursive: true });
        await Deno.writeTextFile(join(tickets, 'open'), 'Preserve me');
        await expectFailure(create(cwd, ['New ticket']), 'Not a directory');
        expect(await Deno.readTextFile(join(tickets, 'open'))).toBe('Preserve me');
        await Deno.remove(join(tickets, 'open'));
        await writeTicket(tickets, 'closed', '9007199254740991-old.md');
        await expectFailure(create(cwd, ['New ticket']), 'Cannot allocate a safe ticket ID.');
        expect(await Fs.exists(join(tickets, 'open'))).toBe(false);
    });
});

Deno.test('Ticket create preserves an existing destination', async () => {
    await withWorkspace(async (cwd, tickets) => {
        const originalExists = Fs.exists;
        const lock = join(cwd, '.coderail', '.locks', 'tickets', 'allocation.lock');
        Fs.exists = async (path): Promise<boolean> => {
            expect(path).toBe(join(tickets, 'open', '0001-new-ticket.md'));
            expect(await originalExists(lock)).toBe(true);
            return true;
        };
        try {
            await expectFailure(create(cwd, ['New ticket']), 'already exists.');
        } finally {
            Fs.exists = originalExists;
        }
        expect(await Fs.exists(tickets)).toBe(false);
        expect(await Fs.exists(lock)).toBe(false);
        await create(cwd, ['New ticket']);
        expect(await Fs.exists(join(tickets, 'open', '0001-new-ticket.md'))).toBe(true);
    });
});

Deno.test('Ticket create honors cancellation without removing another operation’s lock', async () => {
    await withWorkspace(async (cwd, tickets) => {
        const directory = join(cwd, '.coderail', '.locks', 'tickets');
        const lock = join(directory, 'allocation.lock');
        await Fs.makeDirectory(directory);
        const owner = await Fs.makeTempFile(lock);
        const controller = new AbortController();
        try {
            const pending = create(cwd, ['New ticket'], controller.signal);
            controller.abort(new Error('Canceled ticket creation'));
            await expectFailure(pending, 'Canceled ticket creation');
            expect(await Fs.exists(lock)).toBe(true);
            expect(await Fs.exists(tickets)).toBe(false);
        } finally {
            await owner.remove();
        }
    });
});

Deno.test('Ticket create parses a title, repeated dependencies, and JSON output', () => {
    const command = new Create();
    expect(command.parseArguments(['New ticket'])).toEqual({
        args: { help: false, ticketTitle: 'New ticket', dependsOn: [], json: false },
        rest: [],
    });
    for (const args of [
        ['-d', '0001', 'New ticket', '--depends-on', '0002', '--json', '-d', '0001'],
        ['--json', '--depends-on=0001', '--depends-on=0002', '--', 'New ticket'],
    ]) {
        expect(command.parseArguments(args)).toEqual({
            args: {
                help: false,
                ticketTitle: 'New ticket',
                dependsOn: ['0001', '0002'],
                json: true,
            },
            rest: [],
        });
    }
    expect(command.parseArguments(['--', '--help']).args.ticketTitle).toBe('--help');
    expect(command.parseArguments(['New ticket', '--'])).toEqual(
        command.parseArguments(['New ticket']),
    );
    const sparseArgs: string[] = [];
    sparseArgs.length = 1;
    sparseArgs.push('New ticket');
    expect(command.parseArguments(sparseArgs)).toEqual(command.parseArguments(['New ticket']));
});

Deno.test('Ticket create rejects invalid arguments with usage', () => {
    const command = new Create();
    for (const args of [
        [],
        [''],
        ['   '],
        ['--'],
        ['one', 'two'],
        ['one', '--', 'two'],
        ['--', 'one', 'two'],
        ['-d'],
        ['--depends-on'],
        ['--depends-on='],
        ['--depends-on', '--help'],
        ['--depends-on', '0001'],
        ['--json'],
        ['--json=true', 'New ticket'],
        ['-x'],
        ['--help=value'],
        ['.'],
        ['..'],
        ['!!!'],
        ['../outside'],
        ['/absolute'],
        ['nested/title'],
        ['nested\\title'],
    ]) {
        try {
            command.parseArguments(args);
            throw new Error('Expected a usage error.');
        } catch (error) {
            expect(error).toBeInstanceOf(UsageError);
            expect((error as UsageError).usage()).toBe(command.getUsage());
        }
    }
});

Deno.test('Ticket create normalizes dependency filenames and paths', async () => {
    await withWorkspace(async (cwd, tickets) => {
        await writeTicket(tickets, 'closed', '0001-existing-ticket.md');
        await create(cwd, [
            'New ticket',
            '-d',
            '0001-existing-ticket.md',
            '-d',
            join(tickets, 'closed', '0001-existing-ticket.md'),
        ]);
        const markdown = await Md.parse(
            await Fs.read(join(tickets, 'open', '0002-new-ticket.md'), { text: true }),
        );
        await markdown.content.cancel();
        expect(markdown.frontmatter.dependencies).toEqual(['0001']);
        await expectFailure(
            create(cwd, ['New ticket', '-d', 'invalid']),
            'Invalid ticket identifier',
        );
    });
});

const decoder = new TextDecoder();
const main = fromFileUrl(new URL('../../../src/main.ts', import.meta.url));

async function commitWorkspace(cwd: string): Promise<void> {
    await git(cwd, 'add', '--all');
    await git(
        cwd,
        '-c',
        'user.name=Coderail Tests',
        '-c',
        'user.email=coderail@example.test',
        '-c',
        'core.hooksPath=../no-hooks',
        'commit',
        '--no-gpg-sign',
        '-m',
        'Record ticket fixture',
    );
}

async function runCli(cwd: string, ...args: string[]): Promise<string> {
    const result = await crOutput(cwd, ...args);
    if (!result.success) {
        throw new Error(decoder.decode(result.stderr));
    }
    return decoder.decode(result.stdout);
}

async function initProject(root: string): Promise<string> {
    const project = join(root, 'project');
    await git(root, 'init', '--initial-branch=main', project);
    await write(project, '.coderail/.gitignore', `${projectIgnoreLines.join('\n')}\n`);
    await commitWorkspace(project);
    return project;
}

async function sparseWorktree(project: string, name: string): Promise<string> {
    await runCli(project, 'work', 'start', '--no', name);
    return join(project, '.coderail', 'worktrees', name);
}

function createdTicket(result: Deno.CommandOutput): Ticket {
    if (!result.success) {
        throw new Error(decoder.decode(result.stderr));
    }
    return JSON.parse(decoder.decode(result.stdout))[0];
}

async function marker(path: string): Promise<string> {
    const deadline = performance.now() + 10_000;
    do {
        try {
            const value = await Deno.readTextFile(path);
            if (value) {
                return value;
            }
        } catch (error) {
            if (!(error instanceof Deno.errors.NotFound)) {
                throw error;
            }
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
    } while (performance.now() < deadline);
    throw new Error(`Ticket create did not reach ${path}`);
}

Deno.test('Ticket create holds one allocation lock through publication in shared worktrees', async () => {
    await withWorkspace(async (root) => {
        const project = await initProject(root);
        const first = await sparseWorktree(project, 'first');
        const second = await sparseWorktree(project, 'second');
        const legacy = join(`${project}.worktrees`, 'legacy');
        await git(project, 'worktree', 'add', '-b', 'coderail/work/legacy', legacy, 'main');

        const lockPath = (cwd: string): string =>
            join(cwd, '.coderail', '.locks', 'tickets', 'allocation.lock');
        const sharedLock = lockPath(project);
        const legacyLock = lockPath(legacy);
        const release = join(root, 'release');
        const preload = join(root, 'coordinate-create.ts');
        const markers = join(root, 'markers');
        await Deno.mkdir(markers);
        // Pause the first publisher just before its atomic rename and observe real lock contention.
        await Deno.writeTextFile(
            preload,
            `const phase = Deno.env.get('CODERAIL_TEST_CREATE_PHASE');
const marker = ${JSON.stringify(markers)} + '/' + phase;
const rename = Deno.rename;
const open = Deno.open;
let announced = false;
Deno.open = async (path, options) => {
    try {
        return await open(path, options);
    } catch (error) {
        if (!announced && String(path).endsWith('allocation.lock') && error instanceof Deno.errors.AlreadyExists) {
            announced = true;
            await Deno.writeTextFile(marker, String(path));
        }
        throw error;
    }
};
Deno.rename = async (source, target) => {
    if (!announced) {
        announced = true;
        await Deno.writeTextFile(marker, String(target));
    }
    if (phase === 'publishing') {
        const deadline = performance.now() + 15_000;
        while (true) {
            try {
                await Deno.stat(${JSON.stringify(release)});
                break;
            } catch (error) {
                if (!(error instanceof Deno.errors.NotFound) || performance.now() >= deadline) {
                    throw error;
                }
            }
            await new Promise((resolve) => setTimeout(resolve, 10));
        }
    }
    await rename(source, target);
};`,
        );
        const pending: Promise<Deno.CommandOutput>[] = [];
        const start = (cwd: string, phase: string, title: string): Promise<Deno.CommandOutput> => {
            const result = new Deno.Command(Deno.execPath(), {
                cwd,
                args: [
                    'run',
                    '-A',
                    '--preload',
                    preload,
                    main,
                    '--no-color',
                    'ticket',
                    'create',
                    '--json',
                    title,
                ],
                env: { CODERAIL_TEST_CREATE_PHASE: phase },
            }).output();
            pending.push(result);
            return result;
        };

        await Fs.makeDirectory(join(legacy, '.coderail', '.locks', 'tickets'));
        const isolated = await Fs.makeTempFile(legacyLock);
        const publications: Promise<Deno.CommandOutput>[] = [];
        try {
            publications.push(start(first, 'publishing', 'First ticket'));
            const destination = await marker(join(markers, 'publishing'));
            expect(destination).toBe(
                join(project, '.coderail', 'tickets', 'open', '0001-first-ticket.md'),
            );
            expect(await Fs.exists(destination)).toBe(false);
            publications.push(start(second, 'second', 'Second ticket'));
            publications.push(start(project, 'primary', 'Primary ticket'));
            const legacyCreation = start(legacy, 'legacy', 'Legacy ticket');
            expect(
                await Promise.all(
                    ['second', 'primary', 'legacy'].map((name) => marker(join(markers, name))),
                ),
            ).toEqual([sharedLock, sharedLock, legacyLock]);
            expect(await Fs.exists(sharedLock)).toBe(true);
            await isolated.remove();
            const legacyTicket = createdTicket(await legacyCreation);
            expect(legacyTicket).toMatchObject({
                id: '0001',
                path: join(legacy, '.coderail', 'tickets', 'open', '0001-legacy-ticket.md'),
            });
            expect(await Fs.exists(destination)).toBe(false);
        } finally {
            await Deno.writeTextFile(release, '');
            await isolated.remove();
            await Promise.allSettled(pending);
        }

        const created = (await Promise.all(publications)).map(createdTicket);
        expect(created.map(({ id }) => id).sort()).toEqual(['0001', '0002', '0003']);
        for (const { id, path, slug, title } of created) {
            expect(path).toBe(join(project, '.coderail', 'tickets', 'open', `${id}-${slug}.md`));
            const markdown = await Md.parse(await Fs.read(path, { text: true }));
            await markdown.content.cancel();
            expect(markdown.frontmatter).toMatchObject({ id, slug, title });
        }
        const dependencies = created.slice(0, 2).map(({ id }) => id);
        const followup = createdTicket(
            await crOutput(
                second,
                'ticket',
                'create',
                '--json',
                ...dependencies.flatMap((id) => ['--depends-on', id]),
                'Both sparse tickets',
            ),
        );
        expect(followup).toMatchObject({ id: '0004', dependencies });
        expect(await Fs.exists(sharedLock)).toBe(false);
    });
});

Deno.test('Ticket create reuses the first ID after archive apply empties the shared store', async () => {
    await withWorkspace(async (root) => {
        const project = await initProject(root);
        const sparse = await sparseWorktree(project, 'sparse');
        for (const title of ['First archived ticket', 'Second archived ticket']) {
            const { id } = createdTicket(
                await crOutput(sparse, 'ticket', 'create', '--json', title),
            );
            await runCli(project, 'ticket', 'close', id);
        }
        await commitWorkspace(project);
        const archive = JSON.parse(
            await runCli(
                project,
                'archive',
                'apply',
                '--json',
                '--yes',
                'reuse',
                'Free live ticket IDs',
            ),
        );
        expect(archive).toMatchObject({
            status: 'applied',
            paths: [
                '.coderail/tickets/closed/0001-first-archived-ticket.md',
                '.coderail/tickets/closed/0002-second-archived-ticket.md',
            ],
        });
        const { id, path } = createdTicket(
            await crOutput(sparse, 'ticket', 'create', '--json', 'Fresh ticket'),
        );
        expect(id).toBe('0001');
        expect(path).toBe(join(project, '.coderail', 'tickets', 'open', '0001-fresh-ticket.md'));
    });
});
