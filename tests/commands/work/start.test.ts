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
                'cr work start [--no-worktree | --yes | --no] <work-name>',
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
        await commit(repo, 'initial');
        const slug = 'some-work-title';
        const branch = `coderail/work/${slug}`;
        const checkout = join(root, 'repo.worktrees', slug);
        expect(await cli(repo, 'start', 'Some work TITLe!')).toEqual({
            code: 0,
            stdout: `Started work on ${branch}.\nCheckout: ${checkout}\n`,
            stderr: '',
        });
        expect(await git(checkout, 'branch', '--show-current')).toBe(branch);
        expect(await git(repo, 'branch', '--show-current')).toBe('main');

        await write(repo, 'src/pending.txt', 'pending');
        const before = await snapshot(repo);
        const failure = await cli(repo, 'start', 'No decision');
        expect(failure).toMatchObject({ code: 1, stdout: '' });
        expect(failure.stderr).toContain('Use --yes to carry them or --no');
        expect(await snapshot(repo)).toEqual(before);
        await expect(Deno.stat(join(root, 'repo.worktrees', 'no-decision'))).rejects.toBeInstanceOf(
            Deno.errors.NotFound,
        );

        for (const [flag, carries] of [
            ['--no', false],
            ['--yes', true],
        ] as const) {
            const name = carries ? 'carry' : 'without';
            const path = join(root, 'repo.worktrees', name);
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
                expect(message).toContain('entire checkout');
                prompted += 1;
                return carries;
            };
            const path = join(root, 'repo.worktrees', name);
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

Deno.test('work start carries ideas and discovers tickets in the linked checkout', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        const repo = join(root, 'repo');
        await git(root, 'init', '--initial-branch=main', repo);
        await write(repo, '.coderail/.gitignore', projectIgnoreLines.join('\n') + '\n');
        expect((await crOutput(repo, 'ticket', 'create', 'Committed ticket')).success).toBe(true);
        await git(repo, 'add', '--all');
        await commit(repo, 'initialize project');
        expect((await crOutput(repo, 'idea', 'create', 'Carried idea')).success).toBe(true);

        const linked = await cli(repo, 'start', '--yes', 'New project work');
        expect(linked).toMatchObject({ code: 0, stderr: '' });
        const path = join(root, 'repo.worktrees', 'new-project-work');
        expect(linked.stdout).toContain(`Checkout: ${path}`);
        const ideas = await crOutput(path, 'idea', '--json');
        expect(ideas.success).toBe(true);
        expect(new TextDecoder().decode(ideas.stdout)).toContain('Carried idea');
        const status = await cli(path, '--json');
        expect(JSON.parse(status.stdout).branch).toBe('coderail/work/new-project-work');
        expect((await crOutput(path, 'ticket', 'create', 'Linked ticket')).success).toBe(true);
        const localTickets = await crOutput(path, 'ticket', 'next', '--json');
        const sourceTickets = await crOutput(repo, 'ticket', 'next', '--json');
        const titles = (output: Deno.CommandOutput): string[] => {
            expect(output.success).toBe(true);
            return JSON.parse(new TextDecoder().decode(output.stdout)).map(
                (ticket: { title: string }) => ticket.title,
            );
        };
        expect(titles(localTickets)).toEqual(['Committed ticket', 'Linked ticket']);
        expect(titles(sourceTickets)).toEqual(['Committed ticket']);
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
