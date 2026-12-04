import { Log } from '@log';
import { projectIgnoreLines } from '@project';
import { expect } from '@std/expect';
import { join } from '@std/path';

import { Start } from '../../../src/commands/work/start.ts';
import { captureOutput } from '../../log/helpers.ts';
import { crOutput, git, write } from '../archive/fixtures.ts';

async function cli(
    cwd: string,
    ...args: string[]
): Promise<{ code: number; stdout: string; stderr: string }> {
    const { code, stdout, stderr } = await crOutput(cwd, 'work', ...args);
    const decoder = new TextDecoder();
    return {
        code,
        stdout: decoder.decode(stdout).replaceAll('\x1b[0K', ''),
        stderr: decoder.decode(stderr),
    };
}

async function commit(cwd: string, message: string): Promise<void> {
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
        '--allow-empty',
        '-m',
        message,
    );
}

async function snapshot(cwd: string): Promise<string[]> {
    return await Promise.all([
        git(cwd, 'worktree', 'list', '--porcelain'),
        git(cwd, 'for-each-ref'),
        git(cwd, 'config', '--local', '--list'),
        git(cwd, 'status', '--porcelain=v1', '--branch'),
    ]);
}

async function expectRejected(cwd: string, name: string, message: string): Promise<void> {
    const before = await snapshot(cwd);
    const result = await cli(cwd, 'start', '--no-worktree', name);
    expect(result).toMatchObject({ code: 1, stdout: '' });
    expect(result.stderr).toContain(message);
    expect(await snapshot(cwd)).toEqual(before);
}

Deno.test('work start from a nested directory tracks the exact local main ref', async () => {
    const root = await Deno.makeTempDir();
    try {
        const repo = join(root, 'repo');
        const nested = join(repo, 'nested');
        await Deno.mkdir(nested, { recursive: true });
        await git(repo, 'init', '--initial-branch=base');
        await Deno.writeTextFile(join(repo, '.gitignore'), 'ignored\n');
        await git(repo, 'add', '.gitignore');
        await commit(repo, 'base');
        await git(repo, 'switch', '-c', 'main', '--track=direct', 'base');
        await git(repo, 'tag', '--no-sign', 'main');
        await commit(repo, 'advance main past the tag and upstream');
        await git(repo, 'config', 'branch.autoSetupMerge', 'inherit');
        await git(repo, 'config', 'core.warnAmbiguousRefs', 'true');
        await Deno.writeTextFile(join(nested, 'ignored'), 'ignored');
        const tip = await git(repo, 'rev-parse', 'HEAD');

        const branch = 'coderail/work/internal-archive-history';
        expect(
            await cli(root, 'start', '--no-worktree', 'internal/archive-history', '--cwd', nested),
        ).toEqual({
            code: 0,
            stdout: `Started work on ${branch}.\nCheckout: ${await Deno.realPath(repo)}\n`,
            stderr: '',
        });
        expect(await git(repo, 'branch', '--show-current')).toBe(branch);
        expect(await git(repo, 'rev-parse', 'refs/heads/main')).toBe(tip);
        expect(await git(repo, 'rev-parse', 'HEAD')).toBe(tip);
        expect(await git(repo, 'config', `branch.${branch}.remote`)).toBe('.');
        expect(await git(repo, 'config', `branch.${branch}.merge`)).toBe('refs/heads/main');
        expect(await Deno.readTextFile(join(nested, 'ignored'))).toBe('ignored');
        await expect(Deno.stat(join(repo, '.coderail'))).rejects.toBeInstanceOf(
            Deno.errors.NotFound,
        );

        const result = await cli(root, '--json', '--cwd', nested);
        expect(result).toMatchObject({ code: 0, stderr: '' });
        expect(JSON.parse(result.stdout)).toEqual({
            work: 'internal-archive-history',
            branch,
            upstream: 'heads/main',
            baseRef: 'main',
            baseCommit: tip,
            headCommit: tip,
            reviewRange: `${tip}..${tip}`,
        });
        await expectRejected(repo, 'nested work', 'git switch main');
        await git(repo, 'switch', 'main');
        await expectRejected(repo, 'Internal Archive History', `Branch "${branch}" already exists`);
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('work start rejects invalid source and destination refs before switching', async () => {
    const root = await Deno.makeTempDir();
    try {
        await git(root, 'init', '--initial-branch=main');
        await expectRejected(root, 'topic', 'at least one commit');
        const tracked = join(root, 'tracked');
        await Deno.writeTextFile(tracked, 'main');
        await git(root, 'add', 'tracked');
        await commit(root, 'initial');
        await expectRejected(root, '/ ! /', 'empty slug');
        await git(root, 'branch', 'coderail/work/topic');
        await expectRejected(root, 'topic', 'already exists');
        await git(root, 'switch', '-c', 'other');
        await Deno.writeTextFile(tracked, 'other');
        await git(root, 'add', 'tracked');
        await commit(root, 'advance other branch');
        await expectRejected(root, 'new topic', 'git switch main');
        expect(await Deno.readTextFile(tracked)).toBe('other');
        await git(root, 'switch', '--detach');
        await expectRejected(root, 'topic', 'git switch main');
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('work start rejects unstaged, staged, untracked, and submodule changes', async () => {
    const root = await Deno.makeTempDir();
    try {
        const repo = join(root, 'repo');
        const origin = join(root, 'submodule-origin');
        await git(root, 'init', '--initial-branch=main', repo);
        await git(root, 'init', '--initial-branch=main', origin);
        await Deno.writeTextFile(join(origin, 'tracked'), 'committed');
        await git(origin, 'add', 'tracked');
        await commit(origin, 'submodule initial');
        await git(repo, '-c', 'protocol.file.allow=always', 'submodule', 'add', origin, 'sub');
        const tracked = join(repo, 'tracked');
        await Deno.writeTextFile(tracked, 'committed');
        await git(repo, 'add', 'tracked');
        await commit(repo, 'initial');

        await Deno.writeTextFile(tracked, 'changed');
        await expectRejected(repo, 'topic', 'clean working tree');
        await git(repo, 'add', 'tracked');
        await expectRejected(repo, 'topic', 'clean working tree');
        await git(repo, 'restore', '--staged', '--worktree', 'tracked');

        await git(repo, 'config', 'status.showUntrackedFiles', 'no');
        const untracked = join(repo, 'untracked');
        await Deno.writeTextFile(untracked, 'untracked');
        await expectRejected(repo, 'topic', 'clean working tree');
        await Deno.remove(untracked);

        await git(repo, 'config', 'submodule.sub.ignore', 'all');
        await Deno.writeTextFile(join(repo, 'sub', 'tracked'), 'changed');
        await expectRejected(repo, 'topic', 'clean working tree');
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('work start handles help, usage, and Git errors outside a working tree', async () => {
    const root = await Deno.makeTempDir();
    try {
        const command = new Start();
        expect(command.requiresInit).toBe(false);
        expect(command.getSubcommand()).toBeUndefined();
        expect(command.getUsage()).toContain(
            'cr work start "Some work TITLe!" creates coderail/work/some-work-title',
        );
        for (const help of ['-h', '--help']) {
            expect(command.shouldHandleHelp(command.parseArguments([help]))).toBe(true);
            const result = await cli(root, 'start', help, '--bad');
            expect(result).toMatchObject({ code: 0, stderr: '' });
            expect(result.stdout).toBe(`${command.getUsage()}\n`);
        }
        const parsed = command.parseArguments(['--', '-topic']);
        expect(parsed).toEqual({
            args: { help: false, workName: '-topic', noWorktree: false, carry: undefined },
            rest: [],
        });
        expect(command.shouldHandleHelp(parsed)).toBe(false);
        expect(command.parseArguments(['topic', '--help'])).toEqual({
            args: { help: true, workName: '', noWorktree: false },
            rest: [],
        });
        const errors = [
            { args: [], message: 'Missing required work name.' },
            { args: ['  '], message: 'Missing required work name.' },
            { args: ['--'], message: 'Missing required work name.' },
            { args: ['--help=true'], message: 'Option "--help" does not take a value.' },
            { args: ['--bad'], message: 'Unknown option "--bad".' },
            { args: ['--yes=true'], message: 'Option "--yes" does not take a value.' },
            {
                args: ['topic', '--yes', '--no'],
                message: 'Options "--yes" and "--no" are mutually exclusive.',
            },
            ...['--yes', '--no'].map((flag) => ({
                args: ['topic', flag, '--no-worktree'],
                message: 'Options "--yes" and "--no" require a linked worktree.',
            })),
            { args: ['topic', 'extra'], message: 'Unexpected arguments: extra' },
            {
                args: ['topic', '--', 'extra', 'names'],
                message: 'Unexpected arguments: extra names',
            },
        ];
        for (const { args, message } of errors) {
            expect(() => command.parseArguments(args)).toThrow(message);
            const result = await cli(root, 'start', ...args);
            expect(result).toMatchObject({ code: 2, stdout: '' });
            expect(result.stderr).toContain(message);
            expect(result.stderr).toContain(
                'cr work start [--help] [--no-worktree | --yes | --no] <work-name>',
            );
        }

        const outside = await cli(root, 'start', 'topic');
        expect(outside).toMatchObject({ code: 1, stdout: '' });
        expect(outside.stderr).toContain('not a git repository');
        await git(root, 'init', '--bare', '.');
        const bare = await cli(root, 'start', 'topic');
        expect(bare).toMatchObject({ code: 1, stdout: '' });
        expect(bare.stderr).toContain('requires a Git working tree');
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('work start defaults to a linked checkout and handles scripted carry choices', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        const repo = join(root, 'repo');
        await git(root, 'init', '--initial-branch=main', repo);
        await write(root, '.coderail/.gitignore', `${projectIgnoreLines.join('\n')}\n`);
        const exclude = join(repo, '.git', 'info', 'exclude');
        await Deno.writeTextFile(exclude, 'preserve-this-rule');
        await commit(repo, 'initial');
        const slug = 'some-work-title';
        const branch = `coderail/work/${slug}`;
        const checkout = join(repo, '.coderail', 'worktrees', slug);
        expect(await cli(repo, 'start', 'Some work TITLe!')).toEqual({
            code: 0,
            stdout: `Started work on ${branch}.\nCheckout: ${checkout}\n`,
            stderr: '',
        });
        expect(await git(checkout, 'branch', '--show-current')).toBe(branch);
        expect(await git(repo, 'branch', '--show-current')).toBe('main');
        expect(await Deno.readTextFile(exclude)).toBe(
            'preserve-this-rule\n/.coderail/worktrees/\n',
        );
        expect(await cli(repo, 'start', 'Some work TITLe!')).toMatchObject({ code: 1 });

        await write(repo, 'src/pending.txt', 'pending');
        const before = await snapshot(repo);
        const failure = await cli(repo, 'start', 'No decision');
        expect(failure).toMatchObject({ code: 1, stdout: '' });
        expect(failure.stderr).toContain('Use --yes to carry them or --no');
        expect(await snapshot(repo)).toEqual(before);
        await expect(
            Deno.stat(join(repo, '.coderail', 'worktrees', 'no-decision')),
        ).rejects.toBeInstanceOf(Deno.errors.NotFound);

        for (const [flag, carries] of [
            ['--no', false],
            ['--yes', true],
        ] as const) {
            const name = carries ? 'carry' : 'without';
            const path = join(repo, '.coderail', 'worktrees', name);
            expect(await cli(repo, 'start', flag, name)).toMatchObject({
                code: 0,
                stderr: '',
                stdout: `Started work on coderail/work/${name}.\nCheckout: ${path}\n`,
            });
            expect(await git(path, 'status', '--porcelain=v1', '-uall')).toBe(
                carries ? '?? src/pending.txt' : '',
            );
        }
        expect(await Deno.readTextFile(join(repo, 'src/pending.txt'))).toBe('pending');
        expect(await Deno.readTextFile(exclude)).toBe(
            'preserve-this-rule\n/.coderail/worktrees/\n',
        );
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('work start prompts for the entire checkout only when it can ask and changes exist', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    const terminal = Deno.stdin.isTerminal;
    const confirm = Log.confirm;
    using captured = captureOutput();
    try {
        const repo = join(root, 'repo');
        const nested = join(repo, 'nested');
        await git(root, 'init', '--initial-branch=main', repo);
        await Deno.mkdir(nested);
        await commit(repo, 'initial');
        const command = new Start();
        const signal = new AbortController().signal;
        const run = (name: string, nonInteractive = false): Promise<void> =>
            command.run({
                context: { currentWorkingDirectory: nested, installRoot: root },
                configuration: {
                    logLevel: 'normal',
                    noColor: true,
                    nonInteractive,
                    verify: { rules: [] },
                },
                parsedArguments: command.parseArguments([name]),
                signal,
            });
        Log.confirm = () => {
            throw new Error('Unexpected prompt');
        };
        Deno.stdin.isTerminal = () => false;
        await run('clean');
        await write(repo, 'outside.txt', 'outside the current directory');

        const before = await snapshot(repo);
        await expect(run('no terminal')).rejects.toThrow('Use --yes');
        Deno.stdin.isTerminal = () => true;
        await expect(run('config disables prompts', true)).rejects.toThrow('Use --yes');
        Log.nonInteractive = true;
        await expect(run('log disables prompts')).rejects.toThrow('Use --yes');
        Log.nonInteractive = false;
        expect(await snapshot(repo)).toEqual(before);

        for (const carries of [false, true]) {
            const name = carries ? 'accepted' : 'declined';
            let prompted = 0;
            Log.confirm = (message) => {
                expect(message).toContain('pending code changes');
                prompted += 1;
                return carries;
            };
            const path = join(repo, '.coderail', 'worktrees', name);
            await run(name);
            expect(prompted).toBe(1);
            expect(captured.stdout.join('')).toContain(`Checkout: ${path}`);
            expect(await git(path, 'status', '--porcelain=v1', '-uall')).toBe(
                carries ? '?? outside.txt' : '',
            );
        }
    } finally {
        Deno.stdin.isTerminal = terminal;
        Log.confirm = confirm;
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('work start shares tickets and ideas while keeping sparse code checkouts separate', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        const repo = join(root, 'repo');
        await git(root, 'init', '--initial-branch=main', repo);
        await write(repo, '.coderail/.gitignore', `${projectIgnoreLines.join('\n')}\n`);
        await write(repo, 'src/tracked.txt', 'tracked\n');
        await write(repo, 'src/other/.coderail/code.txt', 'ordinary code\n');
        const run = async (cwd: string, ...args: string[]): Promise<string> => {
            const result = await crOutput(cwd, ...args);
            expect(new TextDecoder().decode(result.stderr)).toBe('');
            expect(result.code).toBe(0);
            return new TextDecoder().decode(result.stdout);
        };
        await run(repo, 'ticket', 'create', 'Committed ticket');
        await git(repo, 'add', '--all');
        await commit(repo, 'initialize project');
        const metadata = await git(repo, 'rev-parse', 'HEAD:.coderail');
        const old = join(root, 'repo.worktrees', 'old');
        await git(repo, 'worktree', 'add', '-b', 'coderail/work/old', old, 'main');
        await run(repo, 'idea', 'create', 'Shared idea');
        await run(old, 'idea', 'create', 'Old idea');

        // Pending shared metadata alone must not trigger a carry prompt.
        const linked = await cli(repo, 'start', 'New project work');
        const path = join(repo, '.coderail', 'worktrees', 'new-project-work');
        const nested = join(path, 'src');
        expect(linked).toMatchObject({ code: 0, stderr: '' });
        expect(linked.stdout).toContain(`Checkout: ${path}`);
        expect(await git(repo, 'worktree', 'list', '--porcelain')).toContain(`worktree ${path}`);
        await expect(Deno.stat(join(path, '.coderail'))).rejects.toBeInstanceOf(
            Deno.errors.NotFound,
        );
        expect(await Deno.readTextFile(join(nested, 'other', '.coderail', 'code.txt'))).toBe(
            'ordinary code\n',
        );
        expect(await run(path, 'idea', '--json')).toContain('Shared idea');
        expect(await run(old, 'idea', '--json')).toContain('Old idea');
        expect(await run(old, 'idea', '--json')).not.toContain('Shared idea');
        expect(await run(nested, 'idea', 'create', 'Linked idea')).toContain('Linked idea');
        expect(await run(root, '--cwd', nested, 'idea', '--json')).toContain('Linked idea');
        await run(root, '--cwd', nested, 'idea', 'create', 'Explicit cwd idea');
        expect(await run(repo, 'idea', '--json')).toContain('Explicit cwd idea');
        const callerRelativeIdea = '../../../plans/shared-idea/IDEA.md';
        expect(await run(nested, 'idea', 'ready', callerRelativeIdea)).toContain('Shared idea');
        expect(await run(path, 'idea', 'archive', 'shared-idea')).toContain('Shared idea');
        expect(await run(path, 'idea', 'reopen', 'shared-idea')).toContain('Shared idea');
        expect(
            await run(path, 'idea', 'split', 'shared-idea', 'First child', 'Second child'),
        ).toContain('First child');
        expect(
            await run(path, 'idea', 'create', '--parent', 'shared-idea', 'Third child'),
        ).toContain('Third child');
        expect(await run(repo, 'idea', '--json')).toContain('Third child');

        expect(JSON.parse(await run(path, 'work', '--json')).branch).toBe(
            'coderail/work/new-project-work',
        );
        await run(path, 'ticket', 'create', '--depends-on', '0001', 'Linked ticket');
        await run(old, 'ticket', 'create', 'Legacy ticket');
        const sharedTickets = await run(repo, 'ticket', '--json');
        expect(sharedTickets).toContain('Linked ticket');
        expect(sharedTickets).not.toContain('Legacy ticket');
        expect(await run(nested, 'ticket', '--json')).toBe(sharedTickets);
        expect(await run(root, '--cwd', nested, 'ticket', '--json')).toBe(sharedTickets);
        const legacyTickets = await run(old, 'ticket', '--json');
        expect(legacyTickets).toContain('Legacy ticket');
        expect(legacyTickets).not.toContain('Linked ticket');
        const plan = '.coderail/plans/shared-idea/TICKETS.md';
        await write(
            repo,
            plan,
            '[Committed ticket](../../tickets/open/0001-committed-ticket.md)\n',
        );
        expect(await run(repo, 'ticket', 'next', '--json')).not.toContain('Linked ticket');
        await run(nested, 'ticket', 'activate', '0001');
        expect(await Deno.readTextFile(join(repo, plan))).toContain(
            '/active/0001-committed-ticket.md',
        );
        await run(path, 'ticket', 'close', '0001');
        expect(await Deno.readTextFile(join(repo, plan))).toContain(
            '/closed/0001-committed-ticket.md',
        );
        const ready = await run(repo, 'ticket', 'next', '--json');
        expect(ready).toEqual(await run(root, '--cwd', nested, 'ticket', 'next', '--json'));
        expect(ready).toContain('Linked ticket');
        expect(await run(old, 'ticket', 'next', '--json')).toContain('Committed ticket');
        expect(await run(old, 'ticket', 'next', '--json')).not.toContain('Linked ticket');
        await run(path, 'ticket', 'reopen', '0001');
        expect(await run(repo, 'ticket', 'next', '--json')).toContain('Committed ticket');
        expect(await Deno.readTextFile(join(repo, plan))).toContain(
            '/open/0001-committed-ticket.md',
        );

        await write(path, 'src/edited.txt', 'nested code edit');
        expect(await git(path, 'status', '--porcelain=v1', '-uall')).toBe('?? src/edited.txt');
        expect(await git(repo, 'status', '--porcelain=v1', '-uall')).not.toContain('worktrees');
        await git(repo, 'add', '--all');
        expect(await git(repo, 'diff', '--cached', '--name-only')).not.toContain('worktrees');
        await git(path, 'add', '--all');
        await commit(path, 'sparse code edit');
        expect(await git(path, 'rev-parse', 'HEAD:.coderail')).toBe(metadata);
        expect(await cli(nested, 'start', '--no', 'Second linked')).toMatchObject({
            code: 0,
            stdout: expect.stringContaining(join(repo, '.coderail', 'worktrees', 'second-linked')),
        });
        expect(await cli(old, 'start', '--no', 'Old linked')).toMatchObject({
            code: 0,
            stdout: expect.stringContaining(join(old, '.coderail', 'worktrees', 'old-linked')),
        });
        expect(
            await run(join(old, '.coderail', 'worktrees', 'old-linked'), 'idea', '--json'),
        ).toContain('Old idea');
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('Start runs with the command context and honors cancellation', async () => {
    const root = await Deno.makeTempDir();
    try {
        await git(root, 'init', '--initial-branch=main');
        await commit(root, 'initial');
        const command = new Start();
        const run = (signal: AbortSignal): Promise<void> =>
            command.run({
                context: { currentWorkingDirectory: root, installRoot: root },
                configuration: {
                    logLevel: 'normal',
                    noColor: true,
                    nonInteractive: true,
                    verify: { rules: [] },
                },
                parsedArguments: command.parseArguments(['--no-worktree', 'My Topic']),
                signal,
            });
        using captured = captureOutput();
        const reason = new Error('cancel start');
        await expect(run(AbortSignal.abort(reason))).rejects.toBe(reason);
        expect(captured.stdout).toEqual([]);
        await run(new AbortController().signal);
        expect(captured.stdout.join('').replaceAll('\x1b[0K', '')).toBe(
            `Started work on coderail/work/my-topic.\nCheckout: ${await Deno.realPath(root)}\n`,
        );
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});
