import { expect } from '@std/expect';
import { dirname, join } from '@std/path';

import { abbreviateWorkCommit, getWorkStatus, mergeWork, startWork } from '../src/work.ts';
import { fixtureGit as git } from './archive/fixtures.ts';

const signal = new AbortController().signal;
const missing = {
    work: null,
    branch: null,
    upstream: null,
    baseRef: null,
    baseCommit: null,
    headCommit: null,
    reviewRange: null,
};

async function commit(root: string, message: string): Promise<string> {
    await git(
        root,
        '-c',
        'core.hooksPath=.git/no-hooks',
        'commit',
        '--no-gpg-sign',
        '--allow-empty',
        '-m',
        message,
    );
    return await git(root, 'rev-parse', 'HEAD');
}

Deno.test('getWorkStatus separates missing comparisons from Git errors', async () => {
    const root = await Deno.makeTempDir();
    try {
        await expect(getWorkStatus(root, signal)).rejects.toThrow('Git rev-parse failed');
        await git(root, 'init', '--bare', '.');
        await expect(getWorkStatus(root, signal)).rejects.toThrow('requires a Git working tree');
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('getWorkStatus keeps the tracking comparison for ordinary branches', async () => {
    const root = await Deno.makeTempDir();
    try {
        await git(root, 'init', '--initial-branch=main');
        expect(await getWorkStatus(root, signal)).toEqual({ ...missing, branch: 'main' });
        await git(root, 'config', 'branch.main.remote', '.');
        await git(root, 'config', 'branch.main.merge', 'refs/heads/base');
        expect(await getWorkStatus(root, signal)).toEqual({
            ...missing,
            branch: 'main',
            upstream: 'base',
        });

        const base = await commit(root, 'initial');
        await git(root, 'switch', '-c', 'topic');
        const head = await commit(root, 'topic change');
        const status = {
            ...missing,
            branch: 'topic',
            headCommit: head,
        };
        expect(await getWorkStatus(root, signal)).toEqual(status);

        await git(root, 'config', 'branch.topic.remote', 'origin');
        await git(root, 'config', 'branch.topic.merge', 'refs/heads/main');
        await git(root, 'config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/snapshot/*');
        const upstream = 'snapshot/main';
        expect(await getWorkStatus(root, signal)).toEqual({ ...status, upstream });

        await git(root, 'update-ref', 'refs/remotes/snapshot/main', base);
        expect(await getWorkStatus(root, signal)).toEqual({
            ...status,
            upstream,
            baseRef: upstream,
            baseCommit: base,
            reviewRange: `${base}..${head}`,
        });
        expect(await abbreviateWorkCommit(root, signal, head)).toBe(
            await git(root, 'rev-parse', '--short', 'HEAD'),
        );
        expect(await abbreviateWorkCommit(root, signal, null)).toBeNull();

        await git(root, 'switch', '--detach');
        expect(await getWorkStatus(root, signal)).toEqual({ ...missing, headCommit: head });

        await git(root, 'switch', '--orphan', 'unrelated');
        await commit(root, 'unrelated');
        await git(root, 'update-ref', 'refs/remotes/snapshot/main', 'HEAD');
        await git(root, 'switch', 'topic');
        expect(await getWorkStatus(root, signal)).toEqual({
            ...status,
            upstream,
            baseRef: upstream,
        });
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test(
    'getWorkStatus compares work with cached origin/main or local main independently of tracking',
    async () => {
        const root = await Deno.makeTempDir();
        try {
            const origin = join(root, 'origin');
            const checkout = join(root, 'checkout');
            await git(root, 'init', '--bare', '--initial-branch=main', origin);
            await git(root, 'clone', origin, checkout);
            const remoteMain = await commit(checkout, 'initial');
            await git(checkout, 'push', 'origin', 'main');
            const localMain = await commit(checkout, 'local main advance');
            const branch = await startWork(checkout, 'topic', signal);
            const head = await commit(checkout, 'topic change');
            const expected = {
                ...missing,
                work: 'topic',
                branch,
                upstream: 'main',
                baseRef: 'origin/main',
                baseCommit: remoteMain,
                headCommit: head,
                reviewRange: `${remoteMain}..${head}`,
            };
            expect(await getWorkStatus(checkout, signal)).toEqual(expected);

            await git(checkout, 'push', 'origin', 'HEAD');
            expect(await getWorkStatus(checkout, signal)).toEqual(expected);
            await git(checkout, 'push', '-u', 'origin', 'HEAD');
            const upstream = `origin/${branch}`;
            expect(await getWorkStatus(checkout, signal)).toEqual({ ...expected, upstream });

            await git(checkout, 'tag', '--no-sign', 'refs/remotes/origin/main', remoteMain);
            await git(checkout, 'update-ref', '-d', 'refs/remotes/origin/main');
            expect(await getWorkStatus(checkout, signal)).toEqual({
                ...expected,
                upstream,
                baseRef: 'main',
                baseCommit: localMain,
                reviewRange: `${localMain}..${head}`,
            });

            await git(checkout, 'tag', '--no-sign', 'refs/heads/main', localMain);
            await git(checkout, 'update-ref', '-d', 'refs/heads/main');
            expect(await getWorkStatus(checkout, signal)).toEqual({
                ...missing,
                work: 'topic',
                branch,
                upstream,
                headCommit: head,
            });

            await git(checkout, 'switch', '--orphan', 'coderail/work/unborn');
            await git(checkout, 'update-ref', 'refs/remotes/origin/main', remoteMain);
            expect(await getWorkStatus(checkout, signal)).toEqual({
                ...missing,
                work: 'unborn',
                branch: 'coderail/work/unborn',
                baseRef: 'origin/main',
            });
        } finally {
            await Deno.remove(root, { recursive: true });
        }
    },
);

Deno.test('getWorkStatus honors an already aborted signal', async () => {
    const reason = new Error('cancel status');
    await expect(getWorkStatus('.', AbortSignal.abort(reason))).rejects.toBe(reason);
});

Deno.test('startWork validates the checkout and tracks local main', async () => {
    const root = await Deno.makeTempDir();
    try {
        await git(root, 'init', '--initial-branch=main');
        const start = (name: string): Promise<string> => startWork(root, name, signal);
        await expect(start('topic')).rejects.toThrow('at least one commit');

        const tip = await commit(root, 'initial');
        await expect(start('!')).rejects.toThrow('empty slug');
        await git(root, 'switch', '--detach');
        await expect(start('topic')).rejects.toThrow('git switch main');
        await git(root, 'switch', 'main');

        await git(root, 'branch', 'coderail/work/conflict/child');
        await expect(start('conflict')).rejects.toThrow('Git switch failed');
        expect(await git(root, 'branch', '--show-current')).toBe('main');
        await expect(start('conflict/child')).resolves.toBe('coderail/work/conflict-child');
        await expect(start('topic')).rejects.toThrow('git switch main');
        expect(await git(root, 'config', 'branch.coderail/work/conflict-child.merge')).toBe(
            'refs/heads/main',
        );
        expect(await git(root, 'rev-parse', 'HEAD')).toBe(tip);

        await git(root, 'switch', 'main');
        await expect(start('conflict-child')).rejects.toThrow('already exists');
        await Deno.writeTextFile(`${root}/untracked`, 'untracked');
        await expect(start('topic')).rejects.toThrow('clean working tree');
        expect(await git(root, 'branch', '--show-current')).toBe('main');
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

const workBranch = 'coderail/work/topic';
const workRef = `refs/heads/${workBranch}`;
const mainRef = 'refs/heads/main';

async function withMergeFixture(
    run: (fixture: {
        root: string;
        checkout: string;
        origin: string;
        base: string;
        work: string;
    }) => Promise<void>,
): Promise<void> {
    const root = await Deno.makeTempDir();
    try {
        const origin = join(root, 'origin');
        const checkout = join(root, 'checkout');
        await git(root, 'init', '--bare', '--initial-branch=main', origin);
        await git(root, 'clone', origin, checkout);
        await git(origin, 'config', 'core.hooksPath', join(origin, 'hooks'));
        const base = await commit(checkout, 'initial');
        await git(checkout, 'push', 'origin', 'main');
        expect(await startWork(checkout, 'topic', signal)).toBe(workBranch);
        await Deno.mkdir(join(checkout, 'changes'));
        await Deno.writeTextFile(join(checkout, 'changes', 'work.txt'), 'original work\n');
        await git(checkout, 'add', 'changes/work.txt');
        const work = await commit(checkout, 'work change');
        await run({ root, checkout, origin, base, work });
    } finally {
        await Deno.remove(root, { recursive: true });
    }
}

function tip(repo: string, ref: string): Promise<string> {
    return git(repo, 'for-each-ref', '--format=%(objectname)', ref);
}

Deno.test('mergeWork publishes original commits and removes eligible work refs', async () => {
    for (const published of [false, true]) {
        await withMergeFixture(async ({ checkout, origin, work }) => {
            const section = `branch.${workBranch}`;
            await git(checkout, 'config', `${section}.pushRemote`, 'old-origin');
            await git(checkout, 'config', `${section}.rebase`, 'true');
            await git(checkout, 'config', `${section}.mergeOptions`, '--no-ff');
            await git(checkout, 'config', `${section}.other.pushRemote`, 'different-origin');
            if (published) {
                await git(checkout, 'push', '-u', 'origin', 'HEAD');
            } else {
                const suffixRef = `refs/heads/another/${workRef}`;
                await git(checkout, 'push', 'origin', `refs/heads/main:${suffixRef}`);
                expect(await tip(origin, suffixRef)).not.toBe('');
            }
            expect(await mergeWork(join(checkout, 'changes'), signal)).toEqual({
                branch: workBranch,
                mainCommit: work,
                complete: true,
            });
            expect(await git(checkout, 'symbolic-ref', 'HEAD')).toBe(mainRef);
            expect(await Deno.readTextFile(join(checkout, 'changes', 'work.txt'))).toBe(
                'original work\n',
            );
            expect(await tip(checkout, mainRef)).toBe(work);
            expect(await tip(checkout, 'refs/remotes/origin/main')).toBe(work);
            expect(await tip(origin, mainRef)).toBe(work);
            expect(await tip(checkout, workRef)).toBe('');
            expect(await tip(origin, workRef)).toBe('');
            expect(
                await git(
                    checkout,
                    'config',
                    '--local',
                    '--name-only',
                    '--get-regexp',
                    '^branch\\.',
                ),
            ).toEqual(
                ['branch.main.remote', 'branch.main.merge', `${section}.other.pushremote`].join(
                    '\n',
                ),
            );
            if (!published) {
                expect(await tip(origin, `refs/heads/another/${workRef}`)).not.toBe('');
            }
            expect(await startWork(checkout, 'topic', signal)).toBe(workBranch);
            expect(await git(checkout, 'config', `${section}.remote`)).toBe('.');
            expect(await git(checkout, 'config', `${section}.merge`)).toBe(mainRef);
        });
    }
});

Deno.test('mergeWork catches up local main when origin already contains the work', async () => {
    await withMergeFixture(async ({ checkout, origin, base, work }) => {
        await git(checkout, 'push', 'origin', 'HEAD');
        const nextMain = await commit(checkout, 'additional main change');
        await git(checkout, 'push', 'origin', `${nextMain}:${mainRef}`);
        await git(checkout, 'reset', '--hard', work);
        expect(await tip(checkout, mainRef)).toBe(base);
        expect(await mergeWork(checkout, signal)).toEqual({
            branch: workBranch,
            mainCommit: nextMain,
            complete: true,
        });
        expect(await tip(origin, mainRef)).toBe(nextMain);
        expect(await tip(checkout, mainRef)).toBe(nextMain);
        expect(await git(checkout, 'symbolic-ref', 'HEAD')).toBe(mainRef);
        expect(await tip(checkout, workRef)).toBe('');
        expect(await tip(origin, workRef)).toBe('');
    });
});

Deno.test('mergeWork rejects ineligible checkouts before publication', async () => {
    await withMergeFixture(async ({ root, checkout, origin, base, work }) => {
        await expect(mergeWork(root, signal)).rejects.toThrow('not a git repository');
        await expect(mergeWork(origin, signal)).rejects.toThrow('requires a Git working tree');
        await git(checkout, 'switch', 'main');
        await expect(mergeWork(checkout, signal)).rejects.toThrow(
            'checked-out coderail work branch',
        );
        expect(await git(checkout, 'symbolic-ref', 'HEAD')).toBe(mainRef);
        await git(checkout, 'switch', '--detach');
        await expect(mergeWork(checkout, signal)).rejects.toThrow(
            'checked-out coderail work branch',
        );
        await git(checkout, 'switch', '--orphan', 'coderail/work/unborn');
        await expect(mergeWork(checkout, signal)).rejects.toThrow('at least one commit');

        await git(checkout, 'switch', workBranch);
        const untracked = join(checkout, 'untracked.txt');
        await Deno.writeTextFile(untracked, 'local content');
        await expect(mergeWork(checkout, signal)).rejects.toThrow('clean working tree');
        expect(await Deno.readTextFile(untracked)).toBe('local content');
        await Deno.remove(untracked);

        await git(checkout, 'update-ref', '-d', mainRef);
        await git(checkout, 'tag', '--no-sign', 'refs/heads/main', base);
        await expect(mergeWork(checkout, signal)).rejects.toThrow('requires a local main branch');
        await git(checkout, 'update-ref', mainRef, base);
        const mainWorktree = join(root, 'main-checkout');
        await git(checkout, 'worktree', 'add', mainWorktree, 'main');
        await expect(mergeWork(checkout, signal)).rejects.toThrow(
            'checked out in another worktree',
        );

        expect(await git(checkout, 'symbolic-ref', 'HEAD')).toBe(workRef);
        expect(await tip(checkout, workRef)).toBe(work);
        expect(await tip(origin, mainRef)).toBe(base);
    });
});

Deno.test({
    name: 'mergeWork blocks publication while detached worktrees reserve main',
    ignore: Deno.build.os === 'windows',
    fn: async () => {
        await withMergeFixture(async ({ root, checkout, origin, base, work }) => {
            const result = await commit(checkout, 'second work change');
            await git(checkout, 'update-ref', mainRef, work, base);
            const linked = join(root, 'main-checkout');
            await git(checkout, 'worktree', 'add', linked, 'main');
            await expect(
                git(linked, '-c', 'commit.gpgsign=false', 'rebase', '--exec', 'false', base),
            ).rejects.toThrow('execution failed');
            expect(await git(linked, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('HEAD');
            await expect(mergeWork(checkout, signal)).rejects.toThrow(
                'reserved by a Git operation',
            );
            expect(await tip(origin, mainRef)).toBe(base);
            await git(linked, 'rebase', '--abort');

            await git(linked, 'reset', '--hard', result);
            await git(linked, 'bisect', 'start', result, base);
            expect(await git(linked, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('HEAD');
            await expect(mergeWork(checkout, signal)).rejects.toThrow(
                'reserved by a Git operation',
            );
            expect(await tip(origin, mainRef)).toBe(base);
            expect(await tip(checkout, workRef)).toBe(result);
            expect(await git(checkout, 'symbolic-ref', 'HEAD')).toBe(workRef);
            await git(linked, 'bisect', 'reset');
            await git(linked, 'switch', '-c', 'another-rebase');
            await expect(
                git(
                    linked,
                    '-c',
                    'commit.gpgsign=false',
                    'rebase',
                    '--update-refs',
                    '--exec',
                    'false',
                    base,
                ),
            ).rejects.toThrow('execution failed');
            await expect(mergeWork(checkout, signal)).rejects.toThrow(
                'reserved by a Git operation',
            );
            expect(await tip(origin, mainRef)).toBe(base);
            await git(linked, 'rebase', '--abort');
            await git(linked, 'switch', '--detach');

            const metadata = await git(linked, 'rev-parse', '--absolute-git-dir');
            await Deno.writeTextFile(join(dirname(metadata), 'marker'), 'fixture marker');
            const unreadableState = join(metadata, 'BISECT_START');
            await Deno.mkdir(unreadableState);
            await expect(mergeWork(checkout, signal)).rejects.toBeInstanceOf(
                Deno.errors.IsADirectory,
            );
            expect(await tip(origin, mainRef)).toBe(base);
            await Deno.remove(unreadableState);

            expect(await mergeWork(checkout, signal)).toEqual({
                branch: workBranch,
                mainCommit: result,
                complete: true,
            });
        });
    },
});

Deno.test('mergeWork preserves refs on preflight and push failures', async () => {
    await withMergeFixture(async ({ checkout, origin, base, work }) => {
        await git(checkout, 'push', 'origin', `main:${workRef}`);
        await expect(mergeWork(checkout, signal)).rejects.toThrow('differs from the local branch');
        expect(await tip(origin, workRef)).toBe(base);
        await git(checkout, 'push', 'origin', 'HEAD');

        await git(checkout, 'switch', 'main');
        const divergent = await commit(checkout, 'independent main change');
        await git(checkout, 'switch', workBranch);
        await expect(mergeWork(checkout, signal)).rejects.toThrow('Local main contains commits');
        expect(await tip(checkout, mainRef)).toBe(divergent);
        await git(checkout, 'push', 'origin', 'main');
        await expect(mergeWork(checkout, signal)).rejects.toThrow(
            'cannot fast-forward to the work tip',
        );
        expect(await tip(origin, mainRef)).toBe(divergent);
        await git(checkout, 'push', '--force', 'origin', `${base}:${mainRef}`);
        await git(checkout, 'update-ref', mainRef, base);

        await git(origin, 'update-ref', '-d', mainRef);
        await expect(mergeWork(checkout, signal)).rejects.toThrow("couldn't find remote ref");
        expect(await tip(checkout, 'refs/remotes/origin/main')).toBe(base);
        await git(origin, 'update-ref', mainRef, base);
        await git(origin, 'config', 'receive.procReceiveRefs', 'refs/heads/main');
        await expect(mergeWork(checkout, signal)).rejects.toThrow('Git push failed');
        expect(await tip(origin, mainRef)).toBe(base);
        expect(await tip(checkout, mainRef)).toBe(base);
        expect(await tip(origin, workRef)).toBe(work);
        expect(await tip(checkout, workRef)).toBe(work);
        expect(await git(checkout, 'symbolic-ref', 'HEAD')).toBe(workRef);
    });
});

Deno.test('mergeWork retains local work when another worktree still holds it', async () => {
    await withMergeFixture(async ({ root, checkout, origin, work }) => {
        await git(checkout, 'push', 'origin', 'HEAD');
        const linked = join(root, 'work-checkout');
        await git(checkout, 'worktree', 'add', '--force', linked, workBranch);
        const partial = await mergeWork(checkout, signal);
        expect(partial).toMatchObject({
            branch: workBranch,
            mainCommit: work,
            complete: false,
            remaining: 'remove the local work branch',
            error: expect.any(Error),
        });
        expect(await tip(origin, mainRef)).toBe(work);
        expect(await tip(checkout, mainRef)).toBe(work);
        expect(await git(checkout, 'symbolic-ref', 'HEAD')).toBe(mainRef);
        expect(await git(linked, 'symbolic-ref', 'HEAD')).toBe(workRef);
        expect(await tip(checkout, workRef)).toBe(work);
        expect(await git(checkout, 'config', `branch.${workBranch}.merge`)).toBe(mainRef);
        expect(await tip(origin, workRef)).toBe('');
        await git(checkout, 'worktree', 'remove', linked);
        await git(checkout, 'switch', workBranch);
        expect(await mergeWork(checkout, signal)).toEqual({
            branch: workBranch,
            mainCommit: work,
            complete: true,
        });
    });
});

Deno.test({
    name: 'mergeWork preserves configuration if expected-tip deletion fails or the branch is recreated',
    ignore: Deno.build.os === 'windows',
    fn: async () => {
        for (const recreate of [false, true]) {
            await withMergeFixture(async ({ checkout, base, work }) => {
                const hooks = join(checkout, '.git', 'hooks');
                await git(checkout, 'config', 'core.hooksPath', hooks);
                const hook = recreate ? 'reference-transaction' : 'post-merge';
                const script = recreate
                    ? `if [ "$1" = committed ]; then\n` +
                      `    while read -r old new ref; do\n` +
                      `        if [ "$ref" = "${workRef}" ] && [ "$old" = "${work}" ]; then\n` +
                      `            git update-ref "${workRef}" "${base}"\n` +
                      `        fi\n` +
                      `    done\n` +
                      `fi`
                    : `git update-ref "${workRef}" "${base}" "${work}"`;
                await Deno.writeTextFile(join(hooks, hook), `#!/bin/sh\n${script}\n`, {
                    mode: 0o755,
                });
                expect(await mergeWork(checkout, signal)).toMatchObject({
                    complete: false,
                    remaining: recreate
                        ? 'remove the local work branch configuration'
                        : 'remove the local work branch',
                    error: expect.objectContaining({
                        message: expect.stringContaining(
                            recreate ? 'was recreated' : 'Git update-ref failed',
                        ),
                    }),
                });
                expect(await tip(checkout, workRef)).toBe(base);
                expect(await git(checkout, 'config', `branch.${workBranch}.merge`)).toBe(mainRef);
            });
        }
    },
});

Deno.test({
    name: 'mergeWork retains a local work ref reserved by a detached worktree rebase',
    ignore: Deno.build.os === 'windows',
    fn: async () => {
        await withMergeFixture(async ({ root, checkout, origin, base, work }) => {
            await git(checkout, 'push', 'origin', 'HEAD');
            const linked = join(root, 'work-checkout');
            await git(checkout, 'worktree', 'add', '--force', linked, workBranch);
            await expect(
                git(linked, '-c', 'commit.gpgsign=false', 'rebase', '--exec', 'false', base),
            ).rejects.toThrow('execution failed');
            expect(await git(linked, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('HEAD');
            expect(await mergeWork(checkout, signal)).toMatchObject({
                branch: workBranch,
                mainCommit: work,
                complete: false,
                remaining: 'remove the local work branch',
                error: expect.objectContaining({ message: expect.stringContaining('reserved') }),
            });
            expect(await tip(checkout, workRef)).toBe(work);
            expect(await tip(origin, mainRef)).toBe(work);
        });
    },
});

Deno.test('mergeWork uses the push repository when origin has a different fetch URL', async () => {
    await withMergeFixture(async ({ root, checkout, origin, base, work }) => {
        const destination = join(root, 'push-origin');
        await git(root, 'clone', '--bare', origin, destination);
        await git(checkout, 'config', 'remote.origin.pushurl', destination);
        await git(checkout, 'push', 'origin', 'HEAD');
        expect(await tip(origin, workRef)).toBe('');
        expect(await tip(destination, workRef)).toBe(work);
        await git(checkout, 'config', '--add', 'remote.origin.pushurl', origin);
        await expect(mergeWork(checkout, signal)).rejects.toThrow('a single push destination');
        expect(await tip(destination, mainRef)).toBe(base);
        await git(checkout, 'config', '--unset-all', 'remote.origin.pushurl');
        await git(checkout, 'config', 'remote.origin.pushurl', destination);

        const result = await mergeWork(checkout, signal);
        expect(result).toEqual({ branch: workBranch, mainCommit: work, complete: true });
        expect(await tip(origin, mainRef)).toBe(base);
        expect(await tip(destination, mainRef)).toBe(work);
        expect(await tip(destination, workRef)).toBe('');
    });
});

Deno.test({
    name: 'mergeWork preserves a concurrent remote work tip and can retry cleanup',
    ignore: Deno.build.os === 'windows',
    fn: async () => {
        await withMergeFixture(async ({ checkout, origin, work }) => {
            await git(checkout, 'push', 'origin', 'HEAD');
            const concurrentWork = await commit(checkout, 'concurrent work change');
            await git(checkout, 'push', 'origin', 'HEAD:refs/heads/concurrent');
            await git(checkout, 'reset', '--hard', work);
            const hook = join(origin, 'hooks', 'post-receive');
            await Deno.writeTextFile(
                hook,
                [
                    '#!/bin/sh',
                    'while read -r old new ref; do',
                    `  if [ "$ref" = "${mainRef}" ]; then`,
                    `    git update-ref "${workRef}" "${concurrentWork}" "${work}" || exit 1`,
                    '  fi',
                    'done',
                    '',
                ].join('\n'),
                { mode: 0o755 },
            );

            const partial = await mergeWork(checkout, signal);
            expect(partial).toMatchObject({
                branch: workBranch,
                mainCommit: work,
                complete: false,
                remaining: 'remove the remote and local work branches',
            });
            expect(await tip(origin, mainRef)).toBe(work);
            expect(await tip(checkout, mainRef)).toBe(work);
            expect(await git(checkout, 'symbolic-ref', 'HEAD')).toBe(mainRef);
            expect(await tip(origin, workRef)).toBe(concurrentWork);
            expect(await tip(checkout, workRef)).toBe(work);

            await git(checkout, 'switch', workBranch);
            await expect(mergeWork(checkout, signal)).rejects.toThrow(
                'differs from the local branch',
            );
            await git(origin, 'update-ref', workRef, work, concurrentWork);
            const rejectMain = join(origin, 'hooks', 'update');
            await Deno.writeTextFile(rejectMain, '#!/bin/sh\n[ "$1" != "refs/heads/main" ]\n', {
                mode: 0o755,
            });
            expect(await mergeWork(checkout, signal)).toEqual({
                branch: workBranch,
                mainCommit: work,
                complete: true,
            });
            expect(await tip(origin, workRef)).toBe('');
            expect(await tip(checkout, workRef)).toBe('');
        });
    },
});

Deno.test({
    name: 'mergeWork preserves a work branch first published during finalization',
    ignore: Deno.build.os === 'windows',
    fn: async () => {
        await withMergeFixture(async ({ checkout, origin, work }) => {
            const hook = join(origin, 'hooks', 'post-receive');
            await Deno.writeTextFile(
                hook,
                [
                    '#!/bin/sh',
                    'while read -r old new ref; do',
                    `  if [ "$ref" = "${mainRef}" ]; then`,
                    `    git update-ref "${workRef}" "$new" || exit 1`,
                    '  fi',
                    'done',
                    '',
                ].join('\n'),
                { mode: 0o755 },
            );
            expect(await mergeWork(checkout, signal)).toMatchObject({
                branch: workBranch,
                mainCommit: work,
                complete: false,
                remaining: 'remove the remote and local work branches',
            });
            expect(await tip(origin, workRef)).toBe(work);
            expect(await tip(checkout, workRef)).toBe(work);
            expect(await tip(origin, mainRef)).toBe(work);
        });
    },
});

Deno.test({
    name: 'mergeWork preserves both work refs if remote main is rolled back or deleted before confirmation',
    ignore: Deno.build.os === 'windows',
    fn: async () => {
        for (const rollback of [true, false]) {
            await withMergeFixture(async ({ checkout, origin, base, work }) => {
                await git(checkout, 'push', 'origin', 'HEAD');
                const update = rollback
                    ? `"${mainRef}" "${base}" "${work}"`
                    : `-d "${mainRef}" "${work}"`;
                await Deno.writeTextFile(
                    join(origin, 'hooks', 'post-receive'),
                    `#!/bin/sh\ngit update-ref ${update}\n`,
                    { mode: 0o755 },
                );
                expect(await mergeWork(checkout, signal)).toMatchObject({
                    branch: workBranch,
                    mainCommit: null,
                    complete: false,
                    error: expect.objectContaining({
                        message: expect.stringContaining(
                            rollback
                                ? 'The current origin/main tip does not contain the work tip.'
                                : 'Git fetch failed',
                        ),
                    }),
                });
                expect(await git(checkout, 'symbolic-ref', 'HEAD')).toBe(workRef);
                expect(await tip(origin, mainRef)).toBe(rollback ? base : '');
                expect(await tip(origin, workRef)).toBe(work);
                expect(await tip(checkout, workRef)).toBe(work);
            });
        }
    },
});

Deno.test({
    name: 'mergeWork preserves changes to local main during publication and checkout',
    ignore: Deno.build.os === 'windows',
    fn: async () => {
        for (const phase of ['pre-push', 'post-merge']) {
            await withMergeFixture(async ({ checkout, origin, base, work }) => {
                await git(checkout, 'push', 'origin', 'HEAD');
                const hooks = join(checkout, '.git', 'hooks');
                await git(checkout, 'config', 'core.hooksPath', hooks);
                const command =
                    phase === 'pre-push'
                        ? `git update-ref -d "${mainRef}" "${base}"`
                        : `git update-ref "${mainRef}" "${base}" "${work}"`;
                await Deno.writeTextFile(join(hooks, phase), `#!/bin/sh\n${command}\n`, {
                    mode: 0o755,
                });
                expect(await mergeWork(checkout, signal)).toMatchObject({
                    branch: workBranch,
                    mainCommit: work,
                    complete: false,
                    remaining: 'synchronize local main and clean up the work branches',
                    error: expect.objectContaining({
                        message:
                            phase === 'pre-push'
                                ? 'Local main can no longer fast-forward to the published result.'
                                : 'Local main did not reach the published result.',
                    }),
                });
                expect(await git(checkout, 'symbolic-ref', 'HEAD')).toBe(
                    phase === 'pre-push' ? workRef : mainRef,
                );
                expect(await tip(checkout, mainRef)).toBe(phase === 'pre-push' ? '' : base);
                expect(await tip(origin, mainRef)).toBe(work);
                expect(await tip(origin, workRef)).toBe(work);
                expect(await tip(checkout, workRef)).toBe(work);
            });
        }
    },
});
