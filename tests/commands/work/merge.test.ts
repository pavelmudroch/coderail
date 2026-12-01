import { expect } from '@std/expect';
import { join } from '@std/path';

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
            [['--', '--bad'], 'Unexpected arguments: --bad'],
            [['topic', 'other'], 'Unexpected arguments: topic other'],
        ] as const) {
            expect(() => command.parseArguments(args)).toThrow(message);
            const result = await cli(root, 'merge', ...args);
            expect(result).toMatchObject({ code: 2, stdout: '' });
            expect(result.stderr).toContain(message);
            expect(result.stderr).toContain('cr work merge [--help]');
        }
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
