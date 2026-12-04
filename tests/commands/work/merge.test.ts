import { expect } from '@std/expect';
import { fromFileUrl, join } from '@std/path';

import { Log } from '@log';
import { Merge } from '../../../src/commands/work/merge.ts';
import { captureOutput } from '../../log/helpers.ts';
import { crOutput, git, runArchiveCommand, write } from '../archive/fixtures.ts';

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
            [['--yes=true'], 'Option "--yes" does not take a value.'],
            [['--no=false'], 'Option "--no" does not take a value.'],
            [['--yes', '--no'], 'mutually exclusive'],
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

Deno.test('work merge selects the single linked worktree when the project holds local main', async () => {
    await withLinkedFixture(async (checkout, origin, base, start) => {
        expect((await cli(checkout, 'merge')).stderr).toContain('No managed linked worktrees');
        expect((await cli(checkout, 'merge', 'missing')).stderr).toContain(
            'No managed worktree named "missing"',
        );
        const { path, tip } = await start('topic', true);
        const source = join(path, 'src');
        await Deno.mkdir(source);
        await git(checkout, 'switch', '-c', 'other');
        expect((await cli(checkout, 'merge', 'topic')).stderr).toContain(
            'from the checkout on local main',
        );
        const localMain = join(checkout, '..', 'local-main');
        await git(checkout, 'worktree', 'add', localMain, 'main');
        for (const args of [[], ['topic']]) {
            const linked = await cli(source, 'merge', ...args);
            expect(linked).toMatchObject({ code: 1, stdout: '' });
            expect(linked.stderr).toContain(`Project checkout "${checkout}" must hold local main`);
        }
        await git(checkout, 'worktree', 'remove', localMain);
        await git(checkout, 'switch', 'main');
        expect(await git(origin, 'rev-parse', 'main')).toBe(base);
        expect(await cli(checkout, 'merge')).toMatchObject({
            code: 0,
            stdout: `Merged coderail/work/topic into main at ${tip} and cleaned up the linked worktree and work branches.\n`,
        });
        expect(await git(origin, 'rev-parse', 'main')).toBe(tip);
    });
});

Deno.test('work merge from a managed source directory preserves pending shared metadata', async () => {
    await withLinkedFixture(async (checkout, origin, _base, start) => {
        const ticket = '.coderail/tickets/open/0001-metadata.md';
        const idea = '.coderail/plans/metadata/IDEA.md';
        await write(checkout, ticket, '# Shared ticket\n');
        await git(checkout, 'add', ticket);
        await git(checkout, 'commit', '--no-gpg-sign', '-m', 'Shared metadata');
        await git(checkout, 'push', 'origin', 'main');
        const base = await git(checkout, 'rev-parse', 'main');
        const { path } = await start('topic', true);
        const source = join(path, 'src');
        await write(path, 'src/work.txt', 'Linked work\n');
        await git(path, 'add', 'src/work.txt');
        await git(path, 'commit', '--no-gpg-sign', '-m', 'Linked work');
        const tip = await git(path, 'rev-parse', 'HEAD');

        await write(checkout, idea, '# Committed idea\n');
        await git(checkout, 'add', idea);
        await git(checkout, 'commit', '--no-gpg-sign', '-m', 'Main-only idea');
        expect((await cli(source, 'merge')).stderr).toContain(
            'Local main contains commits outside the intended result',
        );
        expect(await git(origin, 'rev-parse', 'main')).toBe(base);
        expect(await git(path, 'rev-parse', 'HEAD')).toBe(tip);
        const main = await git(checkout, 'rev-parse', 'main');

        await write(checkout, ticket, '# Staged ticket\n');
        await git(checkout, 'add', ticket);
        await write(checkout, ticket, '# Unstaged ticket\n');
        const draft = '.coderail/plans/draft/IDEA.md';
        await write(checkout, draft, '# Untracked idea\n');
        const status = await git(checkout, 'status', '--porcelain=v1', '-uall');
        const foreign = join(checkout, '..', 'foreign');
        await git(checkout, 'init', '--initial-branch=foreign', foreign);
        const result = await mergeWithGitCheckout(source, foreign, '--yes');
        expect(result).toMatchObject({ code: 0, stderr: '' });
        expect(result.stdout).toContain(`Rebase coderail/work/topic onto local main at ${main}`);
        const rebased = await git(origin, 'rev-parse', 'main');
        expect(rebased).not.toBe(tip);
        expect(result.stdout).toContain(`Merged coderail/work/topic into main at ${rebased}`);
        expect(await git(origin, 'merge-base', main, rebased)).toBe(main);
        await expect(Deno.lstat(path)).rejects.toBeInstanceOf(Deno.errors.NotFound);
        expect(await git(checkout, 'rev-parse', 'HEAD')).toBe(rebased);
        expect(await git(checkout, 'status', '--porcelain=v1', '-uall')).toBe(status);
        expect(await git(checkout, 'show', `:${ticket}`)).toBe('# Staged ticket');
        expect(await Deno.readTextFile(join(checkout, ticket))).toBe('# Unstaged ticket\n');
        expect(await Deno.readTextFile(join(checkout, idea))).toBe('# Committed idea\n');
        expect(await Deno.readTextFile(join(checkout, draft))).toBe('# Untracked idea\n');
    });
});

Deno.test('work merge shows the plan and pauses after rewriting published linked work', async () => {
    await withLinkedFixture(async (checkout, origin, _, start) => {
        const { path, tip } = await start('topic', true);
        const ref = 'refs/heads/coderail/work/topic';
        await git(path, 'push', 'origin', `HEAD:${ref}`);
        await git(path, 'branch', 'keep-original', tip);
        await git(path, 'config', 'rebase.updateRefs', 'true');
        await git(checkout, 'commit', '--no-gpg-sign', '--allow-empty', '-m', 'Advance main');
        const main = await git(checkout, 'rev-parse', 'main');
        await git(checkout, 'push', 'origin', 'main');

        for (const flags of [[], ['--no']]) {
            const stopped = await cli(checkout, 'merge', 'topic', ...flags);
            expect(stopped.code).toBe(1);
            expect(stopped.stdout).toContain(
                `Rebase coderail/work/topic onto origin/main at ${main}`,
            );
            expect(stopped.stdout).toContain(`${ref}:${tip}`);
            expect(stopped.stderr).toContain('rerun with --yes');
            expect(await git(path, 'rev-parse', 'HEAD')).toBe(tip);
            expect(await git(origin, 'rev-parse', ref)).toBe(tip);
        }

        const paused = await cli(checkout, 'merge', '--yes', 'topic');
        expect(paused).toMatchObject({ code: 0, stderr: '' });
        expect(paused.stdout).toContain('Review the PR, then run cr work merge topic again.');
        expect(paused.stdout).not.toContain('Merged');
        const rewritten = await git(path, 'rev-parse', 'HEAD');
        expect(rewritten).not.toBe(tip);
        expect(await git(origin, 'rev-parse', ref)).toBe(rewritten);
        expect(await git(checkout, 'rev-parse', 'keep-original')).toBe(tip);
        expect(await git(origin, 'rev-parse', 'main')).toBe(main);
        expect(await git(checkout, 'rev-parse', 'main')).toBe(main);

        const integrated = await cli(checkout, 'merge', '--no', 'topic');
        expect(integrated).toMatchObject({ code: 0, stderr: '' });
        expect(integrated.stdout).toContain(`Merged coderail/work/topic into main at ${rewritten}`);
        expect(await git(origin, 'rev-parse', 'main')).toBe(rewritten);
        expect(await git(origin, 'for-each-ref', '--format=%(refname)', ref)).toBe('');
        await expect(Deno.lstat(path)).rejects.toBeInstanceOf(Deno.errors.NotFound);
    });
});

Deno.test('work merge asks before rebasing published in-place work and pauses after approval', async () => {
    const originalConfirm = Log.confirm;
    const originalTerminal = Deno.stdin.isTerminal;
    try {
        await withLinkedFixture(async (checkout, origin, _, _start) => {
            const branch = 'coderail/work/in-place';
            const ref = `refs/heads/${branch}`;
            await git(checkout, 'switch', '-c', branch);
            await git(checkout, 'commit', '--no-gpg-sign', '--allow-empty', '-m', 'Work');
            const work = await git(checkout, 'rev-parse', 'HEAD');
            await git(checkout, 'push', 'origin', `HEAD:${ref}`);
            await git(checkout, 'switch', 'main');
            await git(checkout, 'commit', '--no-gpg-sign', '--allow-empty', '-m', 'Remote advance');
            const main = await git(checkout, 'rev-parse', 'main');
            await git(checkout, 'push', 'origin', 'main');
            await git(checkout, 'switch', branch);
            Deno.stdin.isTerminal = () => true;
            let prompts = 0;
            Log.confirm = (message, options) => {
                expect(message).toBe('Proceed with this rebase?');
                expect(options?.default).toBe(false);
                prompts += 1;
                return prompts === 2;
            };
            const command = new Merge();
            const run = () =>
                command.run({
                    context: { currentWorkingDirectory: checkout, installRoot: checkout },
                    configuration: {
                        logLevel: 'normal',
                        noColor: true,
                        nonInteractive: false,
                        verify: { rules: [] },
                    },
                    parsedArguments: command.parseArguments([]),
                    signal: new AbortController().signal,
                });
            using captured = captureOutput();
            await expect(run()).rejects.toThrow('Rebase was not approved');
            expect(await git(checkout, 'rev-parse', 'HEAD')).toBe(work);
            expect(await git(origin, 'rev-parse', ref)).toBe(work);
            await run();
            expect(captured.stdout.join('')).toContain(
                'Review the PR, then run cr work merge again.',
            );
            expect(await git(checkout, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe(branch);
            const rebased = await git(checkout, 'rev-parse', 'HEAD');
            expect(rebased).not.toBe(work);
            expect(await git(origin, 'rev-parse', ref)).toBe(rebased);
            expect(await git(origin, 'rev-parse', 'main')).toBe(main);
            await run();
            expect(prompts).toBe(2);
            expect(await git(origin, 'rev-parse', 'main')).toBe(rebased);
            expect(await git(checkout, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
        });
    } finally {
        Log.confirm = originalConfirm;
        Deno.stdin.isTerminal = originalTerminal;
    }
});

Deno.test('work merge retains conflicts and shows the verified lease for published work', async () => {
    await withLinkedFixture(async (checkout, origin, _, _start) => {
        const branch = 'coderail/work/conflict';
        const ref = `refs/heads/${branch}`;
        await git(checkout, 'switch', '-c', branch);
        await write(checkout, 'shared.txt', 'work\n');
        await git(checkout, 'add', 'shared.txt');
        await git(checkout, 'commit', '--no-gpg-sign', '-m', 'Work conflict');
        const work = await git(checkout, 'rev-parse', 'HEAD');
        await git(checkout, 'switch', 'main');
        await write(checkout, 'shared.txt', 'main\n');
        await git(checkout, 'add', 'shared.txt');
        await git(checkout, 'commit', '--no-gpg-sign', '-m', 'Main conflict');
        const main = await git(checkout, 'rev-parse', 'main');
        await git(checkout, 'push', 'origin', 'main');
        await git(checkout, 'switch', branch);
        for (const published of [false, true]) {
            if (published) {
                await git(checkout, 'push', 'origin', `HEAD:${ref}`);
            }
            const stopped = await cli(checkout, 'merge', '--yes');
            expect(stopped.code).toBe(1);
            expect(stopped.stderr).toContain('git rebase --continue');
            expect(stopped.stderr).toContain('git rebase --abort');
            if (published) {
                expect(stopped.stderr).toContain(`--force-with-lease=${ref}:${work}`);
                expect(await git(origin, 'rev-parse', ref)).toBe(work);
            } else {
                expect(stopped.stderr).not.toContain('force-with-lease');
                expect(await git(origin, 'for-each-ref', '--format=%(refname)', ref)).toBe('');
            }
            expect(await git(checkout, 'status', '--porcelain')).toContain('AA shared.txt');
            expect(await git(origin, 'rev-parse', 'main')).toBe(main);
            await git(checkout, 'rebase', '--abort');
            expect(await git(checkout, 'rev-parse', 'HEAD')).toBe(work);
        }
    });
});

Deno.test({
    name: 'work merge reports a rejected publication lease and retains the rebased worktree',
    ignore: Deno.build.os === 'windows',
    async fn() {
        await withLinkedFixture(async (checkout, origin, _, start) => {
            const { path, tip } = await start('topic', true);
            const ref = 'refs/heads/coderail/work/topic';
            await git(path, 'push', 'origin', `HEAD:${ref}`);
            await git(checkout, 'commit', '--no-gpg-sign', '--allow-empty', '-m', 'Advance main');
            const main = await git(checkout, 'rev-parse', 'main');
            await git(checkout, 'push', 'origin', 'main');
            const hooks = join(checkout, '.git', 'hooks');
            await git(checkout, 'config', 'core.hooksPath', hooks);
            await Deno.writeTextFile(
                join(hooks, 'pre-rebase'),
                `#!/bin/sh\ngit --git-dir="${origin}" update-ref "${ref}" "${main}"\n`,
                { mode: 0o755 },
            );
            const stopped = await cli(checkout, 'merge', 'topic', '--yes');
            expect(stopped.code).toBe(1);
            expect(stopped.stderr).toContain('the guarded push failed');
            expect(stopped.stderr).toContain('stale info');
            expect(stopped.stdout).not.toContain('Review the PR');
            expect(await git(origin, 'rev-parse', 'main')).toBe(main);
            expect(await git(origin, 'rev-parse', ref)).toBe(main);
            expect(await git(path, 'rev-parse', 'HEAD')).not.toBe(tip);
        });
    },
});

function mergeWithGitCheckout(
    cwd: string,
    checkout: string,
    ...args: string[]
): Promise<{ code: number; stdout: string; stderr: string }> {
    return git(checkout, 'rev-parse', '--absolute-git-dir').then((gitDir) =>
        mergeWithGitEnvironment(
            cwd,
            {
                GIT_DIR: gitDir,
                GIT_WORK_TREE: checkout,
                GIT_INDEX_FILE: join(gitDir, 'index'),
            },
            ...args,
        ),
    );
}

async function mergeWithGitEnvironment(
    cwd: string,
    env: Record<string, string>,
    ...args: string[]
): Promise<{ code: number; stdout: string; stderr: string }> {
    const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
        cwd,
        args: [
            'run',
            '-A',
            fromFileUrl(new URL('../../../src/main.ts', import.meta.url)),
            '--no-color',
            'work',
            'merge',
            ...args,
        ],
        env,
    }).output();
    const decoder = new TextDecoder();
    return { code, stdout: decoder.decode(stdout), stderr: decoder.decode(stderr) };
}

Deno.test('work merge keeps an unrelated nested checkout separate from the Coderail project', async () => {
    await withLinkedFixture(async (checkout, origin, base, start) => {
        const { path, tip } = await start('topic', true);
        const nested = join(checkout, 'unrelated');
        await git(checkout, 'init', '--initial-branch=main', nested);
        const result = await mergeWithGitCheckout(nested, checkout);
        expect(result.code).toBe(1);
        expect(result.stderr).toContain('No managed linked worktrees are available to merge');
        expect(await git(origin, 'rev-parse', 'main')).toBe(base);
        expect(await git(path, 'rev-parse', 'HEAD')).toBe(tip);
    });
});

Deno.test('work merge from an in-place source directory checks the caller’s alternate index', async () => {
    await withLinkedFixture(async (checkout, origin, base) => {
        await Deno.mkdir(join(checkout, '.coderail'));
        const source = join(checkout, 'src');
        await write(checkout, 'src/work.txt', 'Work\n');
        await write(checkout, 'src/unrelated.txt', 'Unrelated\n');
        const branch = 'coderail/work/topic';
        await git(checkout, 'switch', '-c', branch);
        await git(checkout, 'add', 'src');
        await git(checkout, 'commit', '--no-gpg-sign', '-m', 'Work');
        const tip = await git(checkout, 'rev-parse', 'HEAD');
        const alternate = join(checkout, '.git', 'alternate-index');
        await Deno.copyFile(join(checkout, '.git', 'index'), alternate);
        const env = { GIT_INDEX_FILE: alternate };
        const object = await git(checkout, 'rev-parse', 'HEAD:src/work.txt');
        const staged = await new Deno.Command('git', {
            cwd: checkout,
            args: ['update-index', '--cacheinfo', `100644,${object},src/unrelated.txt`],
            env,
        }).output();
        expect(staged.success).toBe(true);
        const indexBefore = await Deno.readFile(alternate);
        expect(await git(checkout, 'status', '--porcelain')).toBe('');

        const result = await mergeWithGitEnvironment(source, env);
        expect(result).toMatchObject({ code: 1, stdout: '' });
        expect(result.stderr).toContain('Merging work requires a clean working tree');
        expect(await git(origin, 'rev-parse', 'main')).toBe(base);
        expect(await git(checkout, 'rev-parse', 'HEAD')).toBe(tip);
        expect(await git(checkout, 'branch', '--show-current')).toBe(branch);
        expect(await Deno.readFile(alternate)).toEqual(indexBefore);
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
        const source = join(second.path, 'src');
        await Deno.mkdir(source);
        expect((await cli(source, 'merge')).stderr).toContain('Select a worktree with');
        const foreign = join(checkout, '..', 'foreign');
        await git(checkout, 'init', '--initial-branch=foreign', foreign);
        const partial = await mergeWithGitCheckout(source, foreign, 'second');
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
        const cleanup = [`--cleanup=${second.tip}`, 'second'];
        const configLock = join(checkout, '.git', 'config.lock');
        await Deno.writeTextFile(configLock, '');
        const afterRemoval = await mergeWithGitCheckout(source, foreign, ...cleanup);
        expect(afterRemoval).toMatchObject({ code: 1, stdout: '' });
        expect(afterRemoval.stderr).toContain(
            'Still to do: remove the local work branch configuration.',
        );
        expect(afterRemoval.stderr).not.toContain('Linked checkout:');
        await expect(Deno.lstat(second.path)).rejects.toBeInstanceOf(Deno.errors.NotFound);
        const remaining = await cli(checkout, 'merge', ...cleanup);
        expect(remaining).toMatchObject({ code: 1, stdout: '' });
        expect(remaining.stderr).toContain(
            'Still to do: remove the local work branch configuration.',
        );
        expect(remaining.stderr).toContain(`cr work merge --cleanup=${second.tip} second`);
        expect(remaining.stderr).not.toContain('Linked checkout:');
        await Deno.remove(configLock);
        expect(await cli(checkout, 'merge', ...cleanup)).toMatchObject({ code: 0 });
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
