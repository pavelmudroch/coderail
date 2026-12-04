import { expect } from '@std/expect';
import { join } from '@std/path';

import { Log } from '@log';
import { Merge } from '../../../src/commands/work/merge.ts';
import { captureOutput } from '../../log/helpers.ts';
import { crOutput, git, runArchiveCommand } from '../archive/fixtures.ts';

async function cli(
    cwd: string,
    ...args: string[]
): Promise<{ code: number; stdout: string; stderr: string }> {
    const { code, stdout, stderr } = await crOutput(cwd, 'work', ...args);
    const decoder = new TextDecoder();
    return { code, stdout: decoder.decode(stdout), stderr: decoder.decode(stderr) };
}

Deno.test('work merge handles help and rejects unexpected arguments', async () => {
    const root = await Deno.makeTempDir();
    try {
        const command = new Merge();
        expect(command.requiresInit).toBe(false);
        expect(command.getSubcommand()).toBeUndefined();
        for (const flag of ['-h', '--help']) {
            const args = [flag, '--bad'];
            expect(command.shouldHandleHelp(command.parseArguments(args))).toBe(true);
            expect(await cli(root, 'merge', ...args)).toEqual({
                code: 0,
                stdout: `${command.getUsage()}\n`,
                stderr: '',
            });
        }
        for (const args of [[], ['--']]) {
            expect(command.parseArguments(args)).toEqual({ args: { help: false }, rest: [] });
            expect(command.shouldHandleHelp(command.parseArguments(args))).toBe(false);
        }
        for (const [args, message] of [
            [['--help=true'], 'Option "--help" does not take a value.'],
            [['--bad'], 'Unknown option "--bad".'],
            [['--', 'topic', 'other'], 'Unexpected arguments: other'],
            [['topic', 'other'], 'Unexpected arguments: other'],
            [['--cleanup=main', 'topic'], 'full commit ID'],
            [[`--cleanup=${'1'.repeat(40)}`], 'with a worktree slug'],
        ] as const) {
            expect(() => command.parseArguments(args)).toThrow(message);
            const result = await cli(root, 'merge', ...args);
            expect(result).toMatchObject({ code: 2, stdout: '' });
            expect(result.stderr).toContain(message);
            expect(result.stderr).toContain('cr work merge [--help]');
        }
        expect(command.parseArguments(['--', 'topic'])).toEqual({
            args: { help: false, slug: 'topic' },
            rest: [],
        });
        const outside = await cli(root, 'merge');
        expect(outside).toMatchObject({ code: 1, stdout: '' });
        expect(outside.stderr).toContain('not a git repository');
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('work merge reports outstanding cleanup and succeeds on retry', async () => {
    const root = await Deno.makeTempDir();
    try {
        const origin = join(root, 'origin');
        const checkout = join(root, 'checkout');
        await git(root, 'init', '--bare', '--initial-branch=main', origin);
        await git(root, 'clone', origin, checkout);
        await git(checkout, 'config', 'user.name', 'Coderail Tests');
        await git(checkout, 'config', 'user.email', 'coderail@example.test');
        await git(checkout, 'config', 'core.hooksPath', join(root, 'no-hooks'));
        await git(checkout, 'commit', '--no-gpg-sign', '--allow-empty', '-m', 'Initial');
        await git(checkout, 'push', 'origin', 'main');
        const branch = 'coderail/work/topic';
        const workRef = `refs/heads/${branch}`;
        await git(checkout, 'switch', '-c', branch);
        await git(checkout, 'commit', '--no-gpg-sign', '--allow-empty', '-m', 'Work');
        await git(checkout, 'push', 'origin', 'HEAD');
        const work = await git(checkout, 'rev-parse', 'HEAD');
        await git(origin, 'config', 'receive.denyDeletes', 'true');

        const command = new Merge();
        using captured = captureOutput();
        const message =
            `Work "${branch}" was integrated into origin/main at ${work}. ` +
            'Still to do: remove the remote and local work branches.';
        await expect(runArchiveCommand(command, checkout, [])).rejects.toThrow(message);
        expect(captured.stdout).toEqual([]);
        expect(await git(origin, 'rev-parse', 'refs/heads/main')).toBe(work);
        expect(await git(checkout, 'branch', '--show-current')).toBe('main');
        expect(await git(checkout, 'rev-parse', 'HEAD')).toBe(work);
        expect(await git(origin, 'rev-parse', workRef)).toBe(work);
        expect(await git(checkout, 'rev-parse', workRef)).toBe(work);

        await git(checkout, 'switch', branch);
        const partial = await cli(root, 'merge', '--cwd', checkout);
        expect(partial).toMatchObject({ code: 1, stdout: '' });
        expect(partial.stderr).toContain(message);
        expect(partial.stderr).toContain('switch back to the retained work branch');

        await git(origin, 'config', 'receive.denyDeletes', 'false');
        await git(checkout, 'switch', branch);
        const success = `Merged ${branch} into main at ${work} and cleaned up the work branches.\n`;
        await runArchiveCommand(command, checkout, []);
        expect(captured.stdout.join('').replaceAll('\x1b[0K', '')).toBe(success);
        expect(await git(checkout, 'branch', '--show-current')).toBe('main');
        expect(await git(checkout, 'for-each-ref', workRef)).toBe('');
        expect(await git(origin, 'for-each-ref', workRef)).toBe('');
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('work merge reports configuration cleanup after deleting the local branch', async () => {
    const root = await Deno.makeTempDir();
    try {
        const origin = join(root, 'origin');
        const checkout = join(root, 'checkout');
        await git(root, 'init', '--bare', '--initial-branch=main', origin);
        await git(root, 'clone', origin, checkout);
        await git(checkout, 'config', 'user.name', 'Coderail Tests');
        await git(checkout, 'config', 'user.email', 'coderail@example.test');
        await git(checkout, 'config', 'core.hooksPath', join(root, 'no-hooks'));
        await git(checkout, 'commit', '--no-gpg-sign', '--allow-empty', '-m', 'Initial');
        await git(checkout, 'push', 'origin', 'main');
        const branch = 'coderail/work/topic';
        const section = `branch.${branch}`;
        await git(checkout, 'switch', '-c', branch, '--track=direct', 'main');
        const lock = join(checkout, '.git', 'config.lock');
        await Deno.writeTextFile(lock, '');

        const partial = await cli(root, 'merge', '--cwd', checkout);
        expect(partial).toMatchObject({ code: 1, stdout: '' });
        expect(partial.stderr).toContain(
            'Still to do: remove the local work branch configuration.',
        );
        expect(partial.stderr).toContain(`remove the local Git configuration section "${section}"`);
        expect(partial.stderr).not.toContain('switch back to the retained work branch');
        expect(await git(checkout, 'branch', '--show-current')).toBe('main');
        expect(await git(checkout, 'for-each-ref', `refs/heads/${branch}`)).toBe('');
        expect(await git(checkout, 'config', `${section}.merge`)).toBe('refs/heads/main');
        await Deno.remove(lock);
        await git(checkout, 'config', '--local', '--remove-section', section);
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test({
    name: 'work merge reports unconfirmed integration and retains work after remote rollback',
    ignore: Deno.build.os === 'windows',
    fn: async () => {
        const root = await Deno.makeTempDir();
        try {
            const origin = join(root, 'origin');
            const checkout = join(root, 'checkout');
            await git(root, 'init', '--bare', '--initial-branch=main', origin);
            await git(root, 'clone', origin, checkout);
            await git(checkout, 'config', 'user.name', 'Coderail Tests');
            await git(checkout, 'config', 'user.email', 'coderail@example.test');
            await git(checkout, 'config', 'core.hooksPath', join(root, 'no-hooks'));
            await git(origin, 'config', 'core.hooksPath', join(origin, 'hooks'));
            await git(checkout, 'commit', '--no-gpg-sign', '--allow-empty', '-m', 'Initial');
            await git(checkout, 'push', 'origin', 'main');
            const base = await git(checkout, 'rev-parse', 'HEAD');
            const branch = 'coderail/work/topic';
            await git(checkout, 'switch', '-c', branch);
            await git(checkout, 'commit', '--no-gpg-sign', '--allow-empty', '-m', 'Work');
            await git(checkout, 'push', 'origin', 'HEAD');
            const work = await git(checkout, 'rev-parse', 'HEAD');
            const hook = join(origin, 'hooks', 'post-receive');
            await Deno.writeTextFile(
                hook,
                `#!/bin/sh\ngit update-ref refs/heads/main "${base}" "${work}"\n`,
                { mode: 0o755 },
            );
            const result = await cli(root, 'merge', '--cwd', checkout);
            expect(result).toMatchObject({ code: 1, stdout: '' });
            expect(result.stderr).toContain(`Could not confirm integration of "${branch}"`);
            expect(result.stderr).toContain(
                'The current origin/main tip does not contain the work tip.',
            );
            expect(result.stderr).toContain('rerun "cr work merge"');
            expect(result.stderr).not.toContain('was integrated into');
            expect(await git(origin, 'rev-parse', 'refs/heads/main')).toBe(base);
            expect(await git(origin, 'rev-parse', `refs/heads/${branch}`)).toBe(work);
            expect(await git(checkout, 'branch', '--show-current')).toBe(branch);
            expect(await git(checkout, 'rev-parse', 'HEAD')).toBe(work);
        } finally {
            await Deno.remove(root, { recursive: true });
        }
    },
});

async function withLinkedFixture(
    run: (
        checkout: string,
        origin: string,
        base: string,
        start: (slug: string, projectLocal?: boolean) => Promise<{ path: string; tip: string }>,
    ) => Promise<void>,
): Promise<void> {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        const origin = join(root, 'origin');
        const checkout = join(root, 'checkout');
        await git(root, 'init', '--bare', '--initial-branch=main', origin);
        await git(root, 'clone', origin, checkout);
        await git(checkout, 'config', 'user.name', 'Coderail Tests');
        await git(checkout, 'config', 'user.email', 'coderail@example.test');
        await git(checkout, 'config', 'core.hooksPath', join(root, 'no-hooks'));
        await git(checkout, 'commit', '--no-gpg-sign', '--allow-empty', '-m', 'Initial');
        await git(checkout, 'push', 'origin', 'main');
        const base = await git(checkout, 'rev-parse', 'HEAD');
        const start = async (slug: string, projectLocal = false) => {
            const path = projectLocal
                ? join(checkout, '.coderail', 'worktrees', slug)
                : join(root, 'checkout.worktrees', slug);
            if (projectLocal) {
                await Deno.writeTextFile(
                    join(checkout, '.git', 'info', 'exclude'),
                    '/.coderail/worktrees/\n',
                    { append: true },
                );
                await git(
                    checkout,
                    'worktree',
                    'add',
                    '--track',
                    '-b',
                    `coderail/work/${slug}`,
                    path,
                    'main',
                );
                await git(path, 'sparse-checkout', 'set', '--no-cone', '/*', '!/.coderail/');
            } else {
                await git(
                    checkout,
                    'worktree',
                    'add',
                    '--track',
                    '-b',
                    `coderail/work/${slug}`,
                    path,
                    'main',
                );
            }
            await git(path, 'commit', '--no-gpg-sign', '--allow-empty', '-m', slug);
            const tip = await git(path, 'rev-parse', 'HEAD');
            return { path, tip };
        };
        await run(checkout, origin, base, start);
    } finally {
        await Deno.remove(root, { recursive: true });
    }
}

Deno.test('work merge selects the single linked worktree from main and guides linked checkout users', async () => {
    await withLinkedFixture(async (checkout, origin, base, start) => {
        expect((await cli(checkout, 'merge')).stderr).toContain('No managed linked worktrees');
        expect((await cli(checkout, 'merge', 'missing')).stderr).toContain(
            'No managed worktree named "missing"',
        );
        const { path, tip } = await start('topic', true);
        for (const args of [[], ['topic']]) {
            const linked = await cli(path, 'merge', ...args);
            expect(linked).toMatchObject({ code: 1, stdout: '' });
            expect(linked.stderr).toContain(`Run "cr work merge topic" from "${checkout}"`);
        }
        await git(checkout, 'switch', '-c', 'other');
        expect((await cli(checkout, 'merge', 'topic')).stderr).toContain(
            'from the checkout on local main',
        );
        await git(checkout, 'switch', 'main');
        expect(await git(origin, 'rev-parse', 'main')).toBe(base);
        expect(await cli(checkout, 'merge')).toMatchObject({
            code: 0,
            stdout: `Merged coderail/work/topic into main at ${tip} and cleaned up the linked worktree and work branches.\n`,
        });
        expect(await git(origin, 'rev-parse', 'main')).toBe(tip);
    });
});

Deno.test('work merge lists competing linked worktrees and accepts an interactive slug', async () => {
    const prompt = globalThis.prompt;
    const isTerminal = Deno.stdin.isTerminal;
    try {
        await withLinkedFixture(async (checkout, origin, base, start) => {
            const first = await start('first');
            const second = await start('second', true);
            const command = new Merge();
            const run = (nonInteractive: boolean) =>
                command.run({
                    context: { currentWorkingDirectory: checkout, installRoot: checkout },
                    configuration: {
                        logLevel: 'normal',
                        noColor: true,
                        nonInteractive,
                        verify: { rules: [] },
                    },
                    parsedArguments: command.parseArguments([]),
                    signal: new AbortController().signal,
                });
            const ambiguous = await cli(checkout, 'merge');
            expect(ambiguous).toMatchObject({ code: 1, stdout: '' });
            expect(ambiguous.stderr).toContain(`first  ${first.path}`);
            expect(ambiguous.stderr).toContain(`second  ${second.path}`);
            Deno.stdin.isTerminal = () => true;
            globalThis.prompt = () => {
                throw new Error('Unexpected prompt');
            };
            await expect(run(true)).rejects.toThrow('Select a worktree with');
            Log.nonInteractive = true;
            await expect(run(false)).rejects.toThrow('Select a worktree with');
            Log.nonInteractive = false;
            globalThis.prompt = () => null;
            await expect(run(false)).rejects.toThrow('No managed worktree was selected');
            expect(await git(origin, 'rev-parse', 'main')).toBe(base);
            globalThis.prompt = (message) => {
                expect(message).toContain(`first  ${first.path}`);
                expect(message).toContain(`second  ${second.path}`);
                return ' second ';
            };
            using captured = captureOutput();
            await run(false);
            expect(captured.stdout.join('')).toContain('Merged coderail/work/second');
            expect(await git(origin, 'rev-parse', 'main')).toBe(second.tip);
            expect(await git(first.path, 'rev-parse', 'HEAD')).toBe(first.tip);
        });
    } finally {
        globalThis.prompt = prompt;
        Deno.stdin.isTerminal = isTerminal;
        Log.nonInteractive = false;
    }
});

Deno.test('work merge with an explicit slug reports and retries only outstanding cleanup', async () => {
    await withLinkedFixture(async (checkout, origin, _base, start) => {
        const first = await start('first');
        const second = await start('second', true);
        const retained = join(second.path, 'ignored.txt');
        await Deno.writeTextFile(join(checkout, '.git', 'info', 'exclude'), 'ignored.txt\n', {
            append: true,
        });
        await Deno.writeTextFile(retained, 'keep');
        const partial = await cli(checkout, 'merge', 'second');
        expect(partial).toMatchObject({ code: 1, stdout: '' });
        expect(partial.stderr).toContain(`was integrated into origin/main at ${second.tip}`);
        expect(partial.stderr).toContain(
            'Still to do: remove the linked worktree and local work branch.',
        );
        expect(partial.stderr).toContain('has changes or ignored files');
        expect(partial.stderr).toContain(`Linked checkout: "${second.path}"`);
        expect(partial.stderr).toContain('refs/heads/coderail/work/second');
        expect(partial.stderr).toContain('branch.coderail/work/second');
        expect(partial.stderr).toContain(`cr work merge --cleanup=${second.tip} second`);
        expect(await git(origin, 'rev-parse', 'main')).toBe(second.tip);
        expect(await Deno.readTextFile(retained)).toBe('keep');
        await Deno.remove(retained);
        const cleanup = ['merge', `--cleanup=${second.tip}`, 'second'];
        const configLock = join(checkout, '.git', 'config.lock');
        await Deno.writeTextFile(configLock, '');
        const afterRemoval = await cli(checkout, ...cleanup);
        expect(afterRemoval).toMatchObject({ code: 1, stdout: '' });
        expect(afterRemoval.stderr).toContain(
            'Still to do: remove the local work branch configuration.',
        );
        expect(afterRemoval.stderr).not.toContain('Linked checkout:');
        await expect(Deno.lstat(second.path)).rejects.toBeInstanceOf(Deno.errors.NotFound);
        const remaining = await cli(checkout, ...cleanup);
        expect(remaining).toMatchObject({ code: 1, stdout: '' });
        expect(remaining.stderr).toContain(
            'Still to do: remove the local work branch configuration.',
        );
        expect(remaining.stderr).toContain(`cr work merge --cleanup=${second.tip} second`);
        expect(remaining.stderr).not.toContain('Linked checkout:');
        await Deno.remove(configLock);
        expect(await cli(checkout, ...cleanup)).toMatchObject({ code: 0 });
        expect(await git(first.path, 'rev-parse', 'HEAD')).toBe(first.tip);
    });
});

Deno.test({
    name: 'work merge retains a linked checkout when remote publication cannot be confirmed',
    ignore: Deno.build.os === 'windows',
    fn: async () => {
        await withLinkedFixture(async (checkout, origin, base, start) => {
            const { path, tip } = await start('topic');
            const hooks = join(origin, 'hooks');
            await git(origin, 'config', 'core.hooksPath', hooks);
            const hook = join(hooks, 'post-receive');
            await Deno.writeTextFile(
                hook,
                `#!/bin/sh\ngit update-ref refs/heads/main "${base}" "${tip}"\n`,
                { mode: 0o755 },
            );
            const result = await cli(checkout, 'merge', 'topic');
            expect(result).toMatchObject({ code: 1, stdout: '' });
            expect(result.stderr).toContain('Could not confirm integration');
            expect(result.stderr).toContain('The linked worktree was retained.');
            expect(result.stderr).toContain('retrying "cr work merge topic" from local main.');
            expect(await git(origin, 'rev-parse', 'main')).toBe(base);
            expect(await git(checkout, 'rev-parse', 'main')).toBe(base);
            expect(await git(path, 'rev-parse', 'HEAD')).toBe(tip);
        });
    },
});

Deno.test('work merge guidance preserves a slug beginning with a hyphen', async () => {
    await withLinkedFixture(async (checkout, origin, _base, start) => {
        const { path, tip } = await start('-topic');
        expect((await cli(path, 'merge')).stderr).toContain('Run "cr work merge -- -topic"');
        const result = await cli(checkout, 'merge', '--', '-topic');
        expect(result).toMatchObject({ code: 0 });
        expect(await git(origin, 'rev-parse', 'main')).toBe(tip);
    });
});
