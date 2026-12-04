import { expect } from '@std/expect';
import { dirname, join } from '@std/path';

import {
    abbreviateWorkCommit,
    getManagedProjectWorktree,
    getWorkMergeContext,
    getWorkStatus,
    gitCheckoutEnvironment,
    mergeWork,
    startWork,
    type WorkMergeResult,
} from '../src/work.ts';
import { fixtureGit as git } from './archive/fixtures.ts';

const signal = new AbortController().signal;
const inPlace = { mode: 'in-place' } as const;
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

Deno.test('getManagedProjectWorktree verifies the active checkout and its project owner', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    const primary = join(root, 'primary');
    const project = join(primary, '.coderail', 'worktrees', 'host');
    await Deno.mkdir(project, { recursive: true });
    try {
        expect(await getManagedProjectWorktree(primary, primary, signal)).toBeUndefined();
        expect(await getManagedProjectWorktree(primary, project, signal)).toBeUndefined();
        await expect(
            getManagedProjectWorktree(primary, project, AbortSignal.abort(new Error('cancelled'))),
        ).rejects.toThrow('cancelled');

        await git(primary, 'init', '--initial-branch=main');
        await commit(primary, 'initial');
        await git(primary, 'worktree', 'add', '-b', 'host', project);
        expect(await getManagedProjectWorktree(primary, project, signal)).toBeUndefined();
        const { path } = await startWork(
            project,
            'verify topic',
            { mode: 'linked', carry: false, projectRoot: project },
            signal,
        );
        const source = join(path, 'src');
        await Deno.mkdir(source);
        expect(await getManagedProjectWorktree(project, source, signal)).toBe(path);
        expect(await getManagedProjectWorktree(primary, source, signal)).toBeUndefined();
        await git(path, 'switch', '--detach');
        expect(await getManagedProjectWorktree(project, source, signal)).toBe(path);
        expect((await getWorkMergeContext(source, signal)).current).toBeUndefined();
        await git(project, 'switch', '--detach');
        expect(await getManagedProjectWorktree(primary, project, signal)).toBeUndefined();
        const invalidSlug = join(primary, '.coderail', 'worktrees', 'Invalid Slug');
        await git(primary, 'worktree', 'add', '--detach', invalidSlug);
        expect(await getManagedProjectWorktree(primary, invalidSlug, signal)).toBeUndefined();

        await Deno.rename(join(project, '.git'), join(root, 'host-git'));
        expect(await getManagedProjectWorktree(project, source, signal)).toBeUndefined();
        await git(project, 'init', '--initial-branch=main');
        expect(await getManagedProjectWorktree(project, source, signal)).toBeUndefined();
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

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

Deno.test('getWorkStatus compares work with cached origin/main or local main independently of tracking', async () => {
    const root = await Deno.makeTempDir();
    try {
        const origin = join(root, 'origin');
        const checkout = join(root, 'checkout');
        await git(root, 'init', '--bare', '--initial-branch=main', origin);
        await git(root, 'clone', origin, checkout);
        const remoteMain = await commit(checkout, 'initial');
        await git(checkout, 'push', 'origin', 'main');
        const localMain = await commit(checkout, 'local main advance');
        const branch = (await startWork(checkout, 'topic', inPlace, signal)).branch;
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
});

Deno.test('getWorkStatus honors an already aborted signal', async () => {
    const reason = new Error('cancel status');
    await expect(getWorkStatus('.', AbortSignal.abort(reason))).rejects.toBe(reason);
});

Deno.test('startWork validates the checkout and tracks local main', async () => {
    const root = await Deno.makeTempDir();
    try {
        await git(root, 'init', '--initial-branch=main');
        const start = async (name: string): Promise<string> =>
            (await startWork(root, name, inPlace, signal)).branch;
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

Deno.test('startWork links from local main using the primary checkout location', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        const repo = join(root, 'repo');
        const linked = join(root, 'another checkout');
        await git(root, 'init', '--initial-branch=main', repo);
        const main = await commit(repo, 'initial');
        await git(repo, 'worktree', 'add', '-b', 'another', linked, 'HEAD');
        const other = await commit(linked, 'another branch only');
        await Deno.writeTextFile(join(linked, 'untracked.txt'), 'keep here');
        const index = await git(
            linked,
            'rev-parse',
            '--path-format=absolute',
            '--git-path',
            'index',
        );
        const before = await Deno.readFile(index);

        const branch = 'coderail/work/some-work-title';
        const path = join(repo, '.coderail', 'worktrees', 'some-work-title');
        expect(
            await startWork(linked, 'Some work TITLe!', { mode: 'linked', carry: false }, signal),
        ).toEqual({ branch, path });
        expect(await getWorkStatus(path, signal)).toEqual({
            work: 'some-work-title',
            branch,
            upstream: 'main',
            baseRef: 'main',
            baseCommit: main,
            headCommit: main,
            reviewRange: `${main}..${main}`,
        });
        expect(await git(repo, 'branch', '--show-current')).toBe('main');
        expect(await git(linked, 'branch', '--show-current')).toBe('another');
        expect(await git(linked, 'rev-parse', 'HEAD')).toBe(other);
        expect(await Deno.readFile(index)).toEqual(before);
        expect(await Deno.readTextFile(join(linked, 'untracked.txt'))).toBe('keep here');
        await expect(Deno.stat(join(path, 'untracked.txt'))).rejects.toBeInstanceOf(
            Deno.errors.NotFound,
        );
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('startWork falls back when a registered project path is no longer its checkout', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        const primary = join(root, 'primary');
        const registered = join(primary, 'registered');
        const invoking = join(registered, 'invoking');
        const reserved = join(registered, '.coderail', 'worktrees');
        await git(root, 'init', '--initial-branch=main', primary);
        const main = await commit(primary, 'initial');
        await git(primary, 'worktree', 'add', '-b', 'registered', registered, 'main');
        await git(primary, 'worktree', 'add', '-b', 'invoking', invoking, 'main');
        await Deno.mkdir(join(registered, '.coderail'));
        await Deno.rename(join(registered, '.git'), join(root, 'saved.gitfile'));
        const linked = { mode: 'linked', carry: false, projectRoot: registered } as const;
        expect(await git(registered, 'rev-parse', '--show-toplevel')).toBe(primary);
        expect(await startWork(invoking, 'Wrong checkout root', linked, signal)).toEqual({
            branch: 'coderail/work/wrong-checkout-root',
            path: join(primary, '.coderail', 'worktrees', 'wrong-checkout-root'),
        });

        await git(registered, 'init', '--initial-branch=main');
        await git(registered, 'fetch', primary, 'main');
        await git(registered, 'reset', '--hard', 'FETCH_HEAD');
        expect(await git(registered, 'rev-parse', 'HEAD')).toBe(main);
        const exclude = join(registered, '.git', 'info', 'exclude');
        const originalExclude = await Deno.readTextFile(exclude);
        expect(await startWork(invoking, 'Wrong repository', linked, signal)).toEqual({
            branch: 'coderail/work/wrong-repository',
            path: join(primary, '.coderail', 'worktrees', 'wrong-repository'),
        });
        expect(await Deno.readTextFile(exclude)).toBe(originalExclude);
        await expect(Deno.stat(reserved)).rejects.toBeInstanceOf(Deno.errors.NotFound);
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('startWork uses the invoking checkout when a bare repository owns the registrations', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        const seed = join(root, 'seed');
        const bare = join(root, 'bare.git');
        const invoking = join(root, 'invoking');
        await git(root, 'init', '--initial-branch=main', seed);
        await Deno.writeTextFile(join(seed, 'tracked.txt'), 'original\n');
        await git(seed, 'add', 'tracked.txt');
        const main = await commit(seed, 'initial');
        await git(root, 'clone', '--bare', seed, bare);
        await git(bare, 'worktree', 'add', '-b', 'invoking', invoking, 'main');
        const branch = 'coderail/work/bare-owner';
        const path = join(invoking, '.coderail', 'worktrees', 'bare-owner');
        expect(
            await startWork(invoking, 'Bare owner', { mode: 'linked', carry: false }, signal),
        ).toEqual({
            branch,
            path,
        });
        expect(await git(invoking, 'status', '--porcelain=v1', '-uall')).toBe('');
        expect(await git(path, 'rev-parse', 'HEAD')).toBe(main);
        expect(await git(bare, 'worktree', 'list', '--porcelain')).toContain(`worktree ${path}`);
        expect(await Deno.readTextFile(join(path, 'tracked.txt'))).toBe('original\n');
        await expect(Deno.stat(join(bare, '.coderail'))).rejects.toBeInstanceOf(
            Deno.errors.NotFound,
        );
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('startWork preserves staging and copies only changes pending in the source checkout', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        const repo = join(root, 'repo');
        await git(root, 'init', '--initial-branch=main', repo);
        await Deno.writeTextFile(join(repo, 'partially-staged'), 'original\n');
        await Deno.writeTextFile(join(repo, 'staged-deletion'), 'remove\n');
        await Deno.writeTextFile(join(repo, 'unstaged-deletion'), 'remove\n');
        await Deno.writeTextFile(join(repo, '.gitignore'), 'ignored\n');
        const sharedMetadata = join(repo, '.coderail', 'config');
        await Deno.mkdir(dirname(sharedMetadata));
        await Deno.writeTextFile(sharedMetadata, 'shared base\n');
        await git(repo, 'add', '--all');
        await commit(repo, 'initial');
        await git(repo, 'switch', '-c', 'another');
        await Deno.writeTextFile(join(repo, 'another-branch-only'), 'committed elsewhere\n');
        await git(repo, 'add', '--all');
        await commit(repo, 'another branch only');

        const version = join(repo, 'partially-staged');
        await Deno.writeTextFile(version, 'staged\n');
        await git(repo, 'rm', 'staged-deletion');
        await git(repo, 'add', 'partially-staged');
        await Deno.writeTextFile(version, 'unstaged\n');
        await Deno.remove(join(repo, 'unstaged-deletion'));
        await Deno.writeTextFile(sharedMetadata, 'shared staged\n');
        await git(repo, 'add', '.coderail/config');
        await Deno.writeTextFile(sharedMetadata, 'shared unstaged\n');
        const idea = '.coderail/plans/carried-idea/IDEA.md';
        await Deno.mkdir(join(repo, dirname(idea)), { recursive: true });
        await Deno.writeTextFile(join(repo, idea), '# Carry me\n');
        const binary = new Uint8Array([0, 1, 200, 255]);
        await Deno.writeFile(join(repo, 'binary file'), binary);
        await Deno.symlink('binary file', join(repo, 'binary link'));
        await Deno.writeTextFile(join(repo, 'ignored'), 'leave here');

        const base = await git(repo, 'rev-parse', 'main');
        const status = await git(repo, 'status', '--porcelain=v1', '-uall');
        const index = join(repo, '.git', 'index');
        const before = await Deno.readFile(index);
        const indexOverride = Deno.env.get('GIT_INDEX_FILE');
        let destination: Awaited<ReturnType<typeof startWork>>;
        try {
            Deno.env.set('GIT_INDEX_FILE', index);
            destination = await startWork(repo, 'carried', { mode: 'linked', carry: true }, signal);
        } finally {
            if (indexOverride === undefined) {
                Deno.env.delete('GIT_INDEX_FILE');
            } else {
                Deno.env.set('GIT_INDEX_FILE', indexOverride);
            }
        }
        const { path } = destination;

        expect(await git(path, 'rev-parse', 'HEAD')).toBe(base);
        expect(await git(path, 'show', ':partially-staged')).toBe('staged');
        expect(await Deno.readTextFile(join(path, 'partially-staged'))).toBe('unstaged\n');
        expect(await git(path, 'status', '--porcelain=v1', '-uall')).toBe(
            status
                .split('\n')
                .filter((line) => !line.includes('.coderail/'))
                .join('\n'),
        );
        await expect(Deno.stat(join(path, '.coderail'))).rejects.toBeInstanceOf(
            Deno.errors.NotFound,
        );
        expect(await Deno.readTextFile(join(repo, idea))).toBe('# Carry me\n');
        expect(await git(path, 'show', ':.coderail/config')).toBe('shared base');
        expect(await git(repo, 'show', ':.coderail/config')).toBe('shared staged');
        expect(await Deno.readTextFile(sharedMetadata)).toBe('shared unstaged\n');
        expect(await Deno.readFile(join(path, 'binary file'))).toEqual(binary);
        expect(await Deno.readLink(join(path, 'binary link'))).toBe('binary file');
        for (const file of [
            'another-branch-only',
            'ignored',
            'staged-deletion',
            'unstaged-deletion',
        ]) {
            await expect(Deno.stat(join(path, file))).rejects.toBeInstanceOf(Deno.errors.NotFound);
        }
        expect(await Deno.readFile(index)).toEqual(before);
        expect(await git(repo, 'status', '--porcelain=v1', '-uall')).toBe(status);
        expect(await Deno.readTextFile(version)).toBe('unstaged\n');
        expect(await Deno.readTextFile(join(repo, 'ignored'))).toBe('leave here');
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('startWork preserves untracked bytes and intent-to-add with Git line ending conversions', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    const lstat = Deno.lstat;
    try {
        const repo = join(root, 'repo');
        await git(root, 'init', '--initial-branch=main', repo);
        await git(repo, 'config', 'core.autocrlf', 'true');
        await Deno.writeTextFile(join(repo, '.gitattributes'), 'crlf.txt text eol=lf\n');
        await git(repo, 'add', '.gitattributes');
        await commit(repo, 'configure line endings');
        const intent = 'intent [literal].txt';
        await Deno.writeTextFile(join(repo, intent), 'pending text\n');
        await git(repo, 'add', '-N', '--', intent);
        const paths = { 'lf.txt': 'first\nsecond\n', 'crlf.txt': 'first\r\nsecond\r\n' };
        for (const [file, contents] of Object.entries(paths)) {
            await Deno.writeTextFile(join(repo, file), contents);
        }
        await Deno.chmod(join(repo, 'crlf.txt'), 0o755);
        const index = join(repo, '.git', 'index');
        const before = await Deno.readFile(index);

        Deno.lstat = async (path) => {
            const info = await lstat(path);
            return path === join(repo, 'lf.txt') ? { ...info, mode: null } : info;
        };
        const { path } = await startWork(
            repo,
            'line endings',
            { mode: 'linked', carry: true },
            signal,
        );
        Deno.lstat = lstat;
        expect(await Deno.readFile(index)).toEqual(before);
        for (const [file, contents] of Object.entries(paths)) {
            expect(await Deno.readTextFile(join(path, file))).toEqual(contents);
            expect(await Deno.readTextFile(join(repo, file))).toEqual(contents);
        }
        expect(Number((await Deno.stat(join(path, 'crlf.txt'))).mode) & 0o100).toBe(0o100);
        const status = await git(path, 'status', '--porcelain=v1', '-uall');
        expect(status).toEqual(await git(repo, 'status', '--porcelain=v1', '-uall'));
        expect(status).toContain(`A "${intent}"\n`);
        expect(await git(path, 'diff', '--name-only')).toBe(intent);
        expect(await git(path, 'diff', '--cached', '--name-only')).toBe('');
    } finally {
        Deno.lstat = lstat;
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('startWork reports untracked paths ignored by the destination and retains the checkout', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        const repo = join(root, 'repo');
        await git(root, 'init', '--initial-branch=main', repo);
        await commit(repo, 'initial');
        await git(repo, 'branch', 'other');
        const file = 'pending [literal].txt';
        await Deno.writeTextFile(join(repo, '.gitignore'), 'pending*\n');
        await git(repo, 'add', '.gitignore');
        await commit(repo, 'ignore pending files on main');
        await git(repo, 'switch', 'other');
        await Deno.writeTextFile(join(repo, file), 'pending\n');
        const branch = 'coderail/work/ignored';
        const path = join(repo, '.coderail', 'worktrees', 'ignored');
        const failure = await startWork(
            repo,
            'ignored',
            { mode: 'linked', carry: true },
            signal,
        ).catch((error: unknown) => error);

        expect(String(failure)).toContain(`"${branch}" at "${path}"`);
        expect(String((failure as Error).cause)).toContain(
            `Carried file "${file}" is ignored in the new checkout.`,
        );
        expect(await git(path, 'branch', '--show-current')).toBe(branch);
        expect(await git(repo, 'branch', '--show-current')).toBe('other');
        expect(await Deno.readTextFile(join(repo, file))).toBe('pending\n');
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('startWork does not traverse a destination symlink while carrying an untracked file', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        const repo = join(root, 'repo');
        const external = join(root, 'outside');
        await Deno.mkdir(external);
        await git(root, 'init', '--initial-branch=main', repo);
        await commit(repo, 'initial');
        await git(repo, 'branch', 'other');
        await Deno.symlink(external, join(repo, 'notes'));
        await git(repo, 'add', 'notes');
        await commit(repo, 'add a link on main');
        await git(repo, 'switch', 'other');
        await Deno.mkdir(join(repo, 'notes'));
        await Deno.writeTextFile(join(repo, 'notes', 'plan.md'), 'pending\n');

        const failure = await startWork(
            repo,
            'plan',
            { mode: 'linked', carry: true },
            signal,
        ).catch((error: unknown) => error);
        expect(String((failure as Error).cause)).toContain('Cannot carry "notes/plan.md"');
        await expect(Deno.stat(join(external, 'plan.md'))).rejects.toBeInstanceOf(
            Deno.errors.NotFound,
        );
        expect(await Deno.readTextFile(join(repo, 'notes', 'plan.md'))).toBe('pending\n');
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('startWork rejects missing main, existing branches, and occupied paths', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        const repo = join(root, 'repo');
        await git(root, 'init', '--initial-branch=main', repo);
        const linked = { mode: 'linked', carry: false } as const;
        const start = () => startWork(repo, 'topic', linked, signal);
        await expect(start()).rejects.toThrow('requires a committed local main branch');
        const main = await commit(repo, 'initial');
        await git(repo, 'branch', '-m', 'other');
        await expect(start()).rejects.toThrow('requires a committed local main branch');
        await git(repo, 'branch', 'main');
        await git(repo, 'branch', 'coderail/work/topic');
        await expect(start()).rejects.toThrow('Branch "coderail/work/topic" already exists');
        expect(await git(repo, 'rev-parse', 'coderail/work/topic')).toBe(main);
        await git(repo, 'branch', '-D', 'coderail/work/topic');
        const path = join(repo, '.coderail', 'worktrees', 'topic');
        await Deno.mkdir(join(repo, '.coderail'));
        const otherParent = join(root, 'user-owned');
        await Deno.mkdir(otherParent);
        const parent = dirname(path);
        await Deno.symlink(otherParent, parent);
        await expect(start()).rejects.toThrow(`Worktree parent "${parent}" is not a directory`);
        await expect(Deno.stat(join(otherParent, 'topic'))).rejects.toBeInstanceOf(
            Deno.errors.NotFound,
        );
        await Deno.remove(parent);
        await Deno.mkdir(path, { recursive: true });
        await expect(start()).rejects.toThrow(`Worktree destination "${path}" must be unoccupied`);
        await Deno.writeTextFile(join(path, 'user-owned'), 'do not overwrite');
        await expect(start()).rejects.toThrow(`Worktree destination "${path}" must be unoccupied`);
        expect(await Deno.readTextFile(join(path, 'user-owned'))).toBe('do not overwrite');
        expect(await git(repo, 'branch', '--show-current')).toBe('other');
        expect(await git(repo, 'for-each-ref', 'refs/heads/coderail')).toBe('');
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('startWork checks reserved worktree content before adding an exclusion', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        await git(root, 'init', '--initial-branch=main');
        await commit(root, 'initial');
        const mode = { mode: 'linked', carry: false } as const;
        const start = () => startWork(root, 'topic', mode, signal);
        const parent = join(root, '.coderail', 'worktrees');
        const owned = join(parent, 'owned');
        const exclude = join(root, '.git', 'info', 'exclude');
        const original = await Deno.readTextFile(exclude);
        await Deno.mkdir(parent, { recursive: true });
        await Deno.writeTextFile(owned, 'keep me');

        await expect(start()).rejects.toThrow('tracked or unignored content');
        expect(await Deno.readTextFile(exclude)).toBe(original);
        expect(await Deno.readTextFile(owned)).toBe('keep me');
        await git(root, 'add', '.coderail/worktrees/owned');
        await expect(start()).rejects.toThrow('tracked or unignored content');

        await git(root, 'branch', 'without-reserved-content');
        await commit(root, 'tracked worktree content');
        await git(root, 'switch', 'without-reserved-content');
        await expect(start()).rejects.toThrow('tracked or unignored content');
        expect(await Deno.readTextFile(exclude)).toBe(original);

        await git(root, 'branch', '-f', 'main', 'HEAD');
        await Deno.writeTextFile(join(root, '.gitignore'), '!/.coderail/worktrees/\n');
        await expect(start()).rejects.toThrow('Git ignore rules must exclude');
        await expect(Deno.stat(join(parent, 'topic'))).rejects.toBeInstanceOf(Deno.errors.NotFound);
        expect(await git(root, 'for-each-ref', 'refs/heads/coderail')).toBe('');
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('startWork reports retained worktrees and branches after creation or carry failures', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        const repo = join(root, 'repo');
        await git(root, 'init', '--initial-branch=main', repo);
        const file = join(repo, 'tracked');
        await Deno.writeTextFile(file, 'original\n');
        await git(repo, 'add', 'tracked');
        await commit(repo, 'initial');
        await git(repo, 'switch', '-c', 'another');
        await Deno.writeTextFile(file, 'branch-specific\n');
        await git(repo, 'add', 'tracked');
        await commit(repo, 'another branch only');
        await Deno.writeTextFile(file, 'pending\n');

        const branch = 'coderail/work/conflict';
        const path = join(repo, '.coderail', 'worktrees', 'conflict');
        const conflict = await startWork(
            repo,
            'conflict',
            { mode: 'linked', carry: true },
            signal,
        ).catch((error: unknown) => error);
        expect(String(conflict)).toContain(`"${branch}" at "${path}"`);
        expect(String((conflict as Error).cause)).toContain('patch failed: tracked');
        expect(await git(path, 'branch', '--show-current')).toBe(branch);
        expect(await Deno.readTextFile(file)).toBe('pending\n');
        expect(await git(repo, 'status', '--porcelain=v1')).toBe('M tracked');

        const hooks = join(root, 'hooks');
        await Deno.mkdir(hooks);
        const hook = join(hooks, 'post-checkout');
        await Deno.writeTextFile(hook, '#!/bin/sh\necho checkout-hook-failed >&2\nexit 1\n');
        await Deno.chmod(hook, 0o755);
        await git(repo, 'config', 'core.hooksPath', hooks);
        const retainedBranch = 'coderail/work/hook-failure';
        const retainedPath = join(repo, '.coderail', 'worktrees', 'hook-failure');
        const failure = await startWork(
            repo,
            'hook failure',
            { mode: 'linked', carry: false },
            signal,
        ).catch((error: unknown) => error);
        expect(String(failure)).toContain(`"${retainedBranch}" at "${retainedPath}"`);
        expect(String((failure as Error).cause)).toContain('checkout-hook-failed');
        expect(await git(retainedPath, 'branch', '--show-current')).toBe(retainedBranch);
        expect(await git(repo, 'branch', '--show-current')).toBe('another');
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('startWork refuses carry when the source has unresolved conflicts or unstaged submodule changes', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        const repo = join(root, 'repo');
        const origin = join(root, 'submodule-origin');
        await git(root, 'init', '--initial-branch=main', repo);
        await git(root, 'init', '--initial-branch=main', origin);
        await Deno.writeTextFile(join(origin, 'file'), 'initial\n');
        await git(origin, 'add', '--all');
        await commit(origin, 'initial submodule');
        await git(repo, '-c', 'protocol.file.allow=always', 'submodule', 'add', origin, 'sub');
        const file = join(repo, 'conflict');
        await Deno.writeTextFile(file, 'original\n');
        await git(repo, 'add', '--all');
        await commit(repo, 'initial repo');
        const start = () => startWork(repo, 'carry', { mode: 'linked', carry: true }, signal);
        const embedded = join(repo, 'embedded');
        await git(repo, 'init', embedded);
        await expect(start()).rejects.toThrow('Cannot carry untracked path "embedded/"');
        await Deno.remove(embedded, { recursive: true });

        await Deno.writeTextFile(join(repo, 'sub', 'file'), 'inside submodule\n');
        await expect(start()).rejects.toThrow('Cannot carry unstaged changes in submodule "sub"');
        await git(join(repo, 'sub'), 'restore', 'file');

        await git(repo, 'switch', '-c', 'other');
        await Deno.writeTextFile(file, 'other\n');
        await git(repo, 'add', 'conflict');
        await commit(repo, 'other');
        await git(repo, 'switch', 'main');
        await Deno.writeTextFile(file, 'main\n');
        await git(repo, 'add', 'conflict');
        await commit(repo, 'main');
        await expect(git(repo, 'merge', 'other')).rejects.toThrow();
        await expect(start()).rejects.toThrow('Resolve pending merge conflicts');
        expect(await git(repo, 'for-each-ref', 'refs/heads/coderail')).toBe('');
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

const workBranch = 'coderail/work/topic';
const workRef = `refs/heads/${workBranch}`;
const mainRef = 'refs/heads/main';
const pendingTicketPath = '.coderail/tickets/open/0001-topic.md';
const pendingIdeaPath = '.coderail/plans/topic/IDEA.md';

async function withMergeFixture(
    run: (fixture: {
        root: string;
        checkout: string;
        origin: string;
        base: string;
        work: string;
    }) => Promise<void>,
    metadata = false,
): Promise<void> {
    const root = await Deno.makeTempDir();
    try {
        const origin = join(root, 'origin');
        const checkout = join(root, 'checkout');
        await git(root, 'init', '--bare', '--initial-branch=main', origin);
        await git(root, 'clone', origin, checkout);
        await git(origin, 'config', 'core.hooksPath', join(origin, 'hooks'));
        if (metadata) {
            for (const path of [pendingTicketPath, pendingIdeaPath]) {
                const file = join(checkout, path);
                await Deno.mkdir(dirname(file), { recursive: true });
                await Deno.writeTextFile(file, 'original metadata\n');
            }
            await git(checkout, 'add', '.coderail');
        }
        const base = await commit(checkout, 'initial');
        await git(checkout, 'push', 'origin', 'main');
        expect((await startWork(checkout, 'topic', inPlace, signal)).branch).toBe(workBranch);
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

async function commitOn(repo: string, parent: string, message: string): Promise<string> {
    const tree = await git(repo, 'rev-parse', `${parent}^{tree}`);
    return await git(repo, 'commit-tree', tree, '-p', parent, '-m', message);
}

Deno.test('mergeWork declines a rebase if local and remote main diverge or approval changes the target', async () => {
    await withMergeFixture(async ({ checkout, origin, base, work }) => {
        const remote = await commitOn(checkout, base, 'remote main advance');
        const local = await commitOn(checkout, base, 'local main advance');
        await git(checkout, 'push', 'origin', `${remote}:${mainRef}`);
        await git(checkout, 'update-ref', mainRef, local, base);
        const unexpected = () => {
            throw new Error('Unexpected rebase approval');
        };
        const run = (approve: () => boolean) =>
            mergeWork(checkout, signal, undefined, undefined, approve);
        await expect(run(unexpected)).rejects.toThrow('Local main and origin/main have diverged');
        await git(checkout, 'update-ref', mainRef, base, local);

        await git(checkout, 'push', 'origin', `${remote}:${workRef}`);
        await expect(run(unexpected)).rejects.toThrow('differs from the local branch');
        await git(checkout, 'push', 'origin', `:${workRef}`);

        const update = (repo: string, ref: string, commitId: string): boolean =>
            new Deno.Command('git', { cwd: repo, args: ['update-ref', ref, commitId] }).outputSync()
                .success;
        await expect(run(() => update(checkout, mainRef, local))).rejects.toThrow(
            'Main or the origin push destination changed',
        );
        await git(checkout, 'update-ref', mainRef, base, local);
        const runGit = (...args: string[]): boolean =>
            new Deno.Command('git', { cwd: checkout, args }).outputSync().success;
        const other = join(checkout, '..', 'reserved-main');
        await expect(run(() => runGit('worktree', 'add', other, 'main'))).rejects.toThrow(
            'Local main is now checked out or reserved',
        );
        await git(checkout, 'worktree', 'remove', other);
        await expect(run(() => runGit('switch', '--detach'))).rejects.toThrow(
            'The work checkout or branch tip changed',
        );
        await git(checkout, 'switch', workBranch);
        await expect(run(() => update(origin, workRef, remote))).rejects.toThrow(
            'changed during approval',
        );
        expect(await tip(checkout, workRef)).toBe(work);
        expect(await tip(origin, mainRef)).toBe(remote);
        expect(await tip(origin, workRef)).toBe(remote);
    });
});

Deno.test('mergeWork preserves ignored files that overlap a rebase and leaves other ignored files in place', async () => {
    await withMergeFixture(async ({ checkout, origin, base, work }) => {
        await git(checkout, 'config', 'user.name', 'Coderail Tests');
        await git(checkout, 'config', 'user.email', 'coderail@example.test');
        await git(checkout, 'switch', 'main');
        const incoming = join(checkout, 'settings.txt');
        await Deno.writeTextFile(incoming, 'incoming\n');
        await git(checkout, 'add', 'settings.txt');
        const main = await commit(checkout, 'add settings');
        await git(checkout, 'push', 'origin', 'main');
        await git(checkout, 'switch', workBranch);
        await Deno.writeTextFile(join(checkout, '.git', 'info', 'exclude'), '*.txt\n');
        await Deno.writeTextFile(incoming, 'ignored settings\n');
        const unrelated = join(checkout, 'unrelated.txt');
        await Deno.writeTextFile(unrelated, 'keep\n');
        const run = () => mergeWork(checkout, signal, undefined, undefined, () => true);
        await expect(run()).rejects.toThrow('could overwrite the ignored path "settings.txt"');
        expect(await Deno.readTextFile(incoming)).toBe('ignored settings\n');
        expect(await tip(checkout, workRef)).toBe(work);
        expect(await tip(origin, mainRef)).toBe(main);
        await Deno.remove(incoming);

        expect(await run()).toMatchObject({ complete: true, branch: workBranch });
        expect(await Deno.readTextFile(incoming)).toBe('incoming\n');
        expect(await Deno.readTextFile(unrelated)).toBe('keep\n');
        expect(await git(origin, 'merge-base', main, 'main')).toBe(main);
        expect(await tip(origin, mainRef)).not.toBe(base);
    });
});

Deno.test({
    name: 'mergeWork preserves a rebase when publication races change either work ref',
    ignore: Deno.build.os === 'windows',
    async fn() {
        for (const race of [
            'published-lease',
            'new-publication',
            'after-receive',
            'post-rewrite',
        ]) {
            await withMergeFixture(async ({ checkout, origin, base, work }) => {
                await git(checkout, 'config', 'user.name', 'Coderail Tests');
                await git(checkout, 'config', 'user.email', 'coderail@example.test');
                const main = await commitOn(checkout, base, 'remote main advance');
                await git(checkout, 'push', 'origin', `${main}:${mainRef}`);
                if (race !== 'new-publication') {
                    await git(checkout, 'push', 'origin', `HEAD:${workRef}`);
                }
                const afterReceive = race === 'after-receive';
                const hooks = afterReceive
                    ? join(origin, 'hooks')
                    : join(checkout, '.git', 'hooks');
                if (!afterReceive) {
                    await git(checkout, 'config', 'core.hooksPath', hooks);
                }
                const resetWork = race === 'post-rewrite';
                const hook = afterReceive
                    ? 'post-receive'
                    : resetWork
                      ? 'post-rewrite'
                      : 'pre-rebase';
                const gitDir = resetWork ? join(checkout, '.git') : origin;
                await Deno.writeTextFile(
                    join(hooks, hook),
                    `#!/bin/sh\ngit --git-dir="${gitDir}" update-ref "${workRef}" "${resetWork ? work : main}"\n`,
                    { mode: 0o755 },
                );
                const run = () => mergeWork(checkout, signal, undefined, undefined, () => true);
                if (race === 'new-publication') {
                    await expect(run()).rejects.toThrow('work branch was published during rebase');
                } else if (resetWork) {
                    await expect(run()).rejects.toThrow(
                        'The rebased work tip does not contain the approved main commit',
                    );
                } else {
                    const result = await run();
                    expect(result).toMatchObject({
                        complete: false,
                        mainCommit: null,
                        rebase: { stage: 'push', plan: { publishedTip: work } },
                    });
                    expect('error' in result && String(result.error)).toContain(
                        race === 'published-lease'
                            ? 'stale info'
                            : 'changed during the guarded push',
                    );
                }
                const rebased = await tip(checkout, workRef);
                if (resetWork) {
                    expect(rebased).toBe(work);
                } else {
                    expect(rebased).not.toBe(work);
                    expect(await git(checkout, 'merge-base', main, rebased)).toBe(main);
                }
                expect(await tip(checkout, mainRef)).toBe(base);
                expect(await tip(origin, mainRef)).toBe(main);
                expect(await tip(origin, workRef)).toBe(resetWork ? work : main);
            });
        }
    },
});

Deno.test('mergeWork keeps the verified rebase destination if origin changes at publication', async () => {
    for (const published of [false, true]) {
        await withMergeFixture(async ({ root, checkout, origin, base, work }) => {
            await git(checkout, 'config', 'user.name', 'Coderail Tests');
            await git(checkout, 'config', 'user.email', 'coderail@example.test');
            const verified = join(root, 'verified=origin');
            await Deno.rename(origin, verified);
            await git(checkout, 'remote', 'set-url', 'origin', verified);
            const main = await commitOn(checkout, base, 'remote main advance');
            await git(checkout, 'push', 'origin', `${main}:${mainRef}`);
            const other = join(root, 'other');
            await git(root, 'init', '--bare', '--initial-branch=main', other);
            await git(checkout, 'push', other, `${main}:${mainRef}`);
            if (published) {
                await git(checkout, 'push', 'origin', `HEAD:${workRef}`);
                await git(checkout, 'push', other, `HEAD:${workRef}`);
            }

            const alias = 'fixture:verified';
            await git(checkout, 'remote', 'set-url', 'origin', alias);
            await git(checkout, 'config', `url.${verified}.insteadOf`, alias);
            await git(checkout, 'config', `url.${other}.insteadOf`, verified);
            await git(checkout, 'config', `url.${other}.pushInsteadOf`, 'coderail-pinned:');
            expect(await git(checkout, 'remote', 'get-url', '--push', 'origin')).toBe(verified);

            const Command = Deno.Command;
            let changes = 0;
            let result: WorkMergeResult;
            try {
                Deno.Command = class extends Command {
                    readonly publishing: boolean;

                    constructor(...args: ConstructorParameters<typeof Command>) {
                        super(...args);
                        this.publishing = args[0] === 'git' && args[1]?.args?.[0] === 'push';
                    }

                    override async output(): Promise<Deno.CommandOutput> {
                        if (this.publishing) {
                            const changed = await new Command('git', {
                                cwd: checkout,
                                args: ['remote', 'set-url', 'origin', other],
                            }).output();
                            expect(changed.success).toBe(true);
                            changes += 1;
                        }
                        return await super.output();
                    }
                };
                result = await mergeWork(checkout, signal, undefined, undefined, () => true);
            } finally {
                Deno.Command = Command;
            }

            expect(changes).toBe(1);
            expect(await git(checkout, 'remote', 'get-url', '--push', 'origin')).toBe(other);
            expect(await tip(other, mainRef)).toBe(main);
            expect(await tip(other, workRef)).toBe(published ? work : '');
            if (published) {
                const rebased = await tip(checkout, workRef);
                expect(result).toMatchObject({ complete: false, reviewCommit: rebased });
                expect(rebased).not.toBe(work);
                expect(await tip(verified, workRef)).toBe(rebased);
                expect(await tip(verified, mainRef)).toBe(main);
            } else {
                const integrated = await tip(checkout, mainRef);
                expect(result).toMatchObject({ complete: true, mainCommit: integrated });
                expect(integrated).not.toBe(main);
                expect(await tip(verified, mainRef)).toBe(integrated);
                expect(await tip(verified, workRef)).toBe('');
                expect(await tip(checkout, workRef)).toBe('');
            }
        });
    }
});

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
            expect((await startWork(checkout, 'topic', inPlace, signal)).branch).toBe(workBranch);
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

async function withLinkedMergeFixture(
    run: (fixture: {
        root: string;
        checkout: string;
        origin: string;
        base: string;
        work: string;
        path: string;
    }) => Promise<void>,
    metadata = false,
): Promise<void> {
    await withMergeFixture(async ({ root, checkout, origin, base, work }) => {
        await git(checkout, 'switch', 'main');
        const path = join(await Deno.realPath(root), 'checkout.worktrees', 'topic');
        await git(checkout, 'worktree', 'add', path, workBranch);
        await run({ root, checkout, origin, base, work, path });
    }, metadata);
}

async function selectLinked(checkout: string) {
    const { candidates } = await getWorkMergeContext(checkout, signal);
    expect(candidates).toHaveLength(1);
    const [candidate] = candidates;
    if (candidate === undefined) {
        throw new Error('Expected a managed test worktree.');
    }
    return candidate;
}

Deno.test('linked merge discovers only matching attached registrations and publishes the selected tip', async () => {
    await withLinkedMergeFixture(async ({ root, checkout, origin, base, work, path }) => {
        const primary = await Deno.realPath(checkout);
        const wrongPath = join(root, 'other');
        const wrongBranch = join(await Deno.realPath(root), 'checkout.worktrees', 'wrong-branch');
        const detached = join(await Deno.realPath(root), 'checkout.worktrees', 'detached');
        await git(checkout, 'worktree', 'add', '-b', 'coderail/work/other', wrongPath, base);
        await git(checkout, 'worktree', 'add', '-b', 'ordinary', wrongBranch, base);
        await git(checkout, 'worktree', 'add', '--detach', detached, base);
        const candidate = { slug: 'topic', branch: workBranch, path, tip: work };
        expect(await getWorkMergeContext(checkout, signal)).toEqual({
            onMain: true,
            mainPath: primary,
            current: undefined,
            candidates: [candidate],
        });
        expect(await getWorkMergeContext(join(path, 'changes'), signal)).toEqual({
            onMain: false,
            mainPath: primary,
            current: candidate,
            candidates: [candidate],
        });
        await expect(mergeWork(path, signal)).rejects.toThrow(
            `Run "cr work merge topic" from "${primary}"`,
        );
        await expect(mergeWork(path, signal, candidate)).rejects.toThrow(
            'requires a checkout on local main',
        );
        await git(checkout, 'switch', '-c', 'temporary');
        await expect(mergeWork(path, signal)).rejects.toThrow(
            'Run "cr work merge topic" from a checkout on local main.',
        );
        await git(checkout, 'switch', 'main');
        await git(path, 'push', 'origin', 'HEAD');
        expect(await mergeWork(checkout, signal, candidate)).toEqual({
            branch: workBranch,
            mainCommit: work,
            complete: true,
        });
        expect(await tip(origin, mainRef)).toBe(work);
        expect(await tip(checkout, mainRef)).toBe(work);
        expect(await tip(origin, workRef)).toBe('');
        expect(await tip(checkout, workRef)).toBe('');
        expect(await git(checkout, 'symbolic-ref', 'HEAD')).toBe(mainRef);
        expect(await git(checkout, 'status', '--porcelain')).toBe('');
        await expect(Deno.lstat(path)).rejects.toBeInstanceOf(Deno.errors.NotFound);
        for (const unrelated of [wrongPath, wrongBranch, detached]) {
            expect(await git(unrelated, 'rev-parse', 'HEAD')).toBe(base);
        }
    });
});

Deno.test('linked merge rejects changed selections, dirty checkouts and unsafe tips before publication', async () => {
    await withLinkedMergeFixture(async ({ checkout, origin, base, work, path }) => {
        const selected = await selectLinked(checkout);
        const file = join(path, 'pending');
        await Deno.writeTextFile(file, 'pending');
        await expect(mergeWork(checkout, signal, selected)).rejects.toThrow('clean working tree');
        await Deno.remove(file);
        await expect(mergeWork(checkout, signal, { ...selected, path: checkout })).rejects.toThrow(
            'work branch',
        );
        await git(path, 'switch', '--detach');
        await expect(mergeWork(checkout, signal, selected)).rejects.toThrow('selected worktree');
        await expect(
            mergeWork(checkout, signal, { slug: '../topic', expectedTip: work }),
        ).rejects.toThrow('valid Coderail work slug');
        await git(path, 'switch', workBranch);
        const advanced = await commit(path, 'advanced');
        await expect(mergeWork(checkout, signal, selected)).rejects.toThrow('work branch');
        await expect(
            mergeWork(checkout, signal, { slug: 'topic', expectedTip: work }),
        ).rejects.toThrow('work branch');
        await expect(
            mergeWork(checkout, signal, { slug: 'topic', expectedTip: advanced }),
        ).rejects.toThrow('not integrated');
        await git(checkout, 'push', 'origin', `${work}:${workRef}`);
        await expect(mergeWork(checkout, signal, await selectLinked(checkout))).rejects.toThrow(
            'differs from the local branch',
        );
        expect(await tip(origin, mainRef)).toBe(base);
        expect(await tip(checkout, mainRef)).toBe(base);
        expect(await tip(origin, workRef)).toBe(work);
        await git(checkout, 'push', 'origin', `:${workRef}`);
        await git(checkout, 'switch', '-c', 'diverged');
        const diverged = await commit(checkout, 'remote divergence');
        await git(checkout, 'push', 'origin', `${diverged}:${mainRef}`);
        await git(checkout, 'switch', 'main');
        await expect(mergeWork(checkout, signal, await selectLinked(checkout))).rejects.toThrow(
            'cannot fast-forward',
        );
        expect(await tip(origin, mainRef)).toBe(diverged);
        expect(await tip(checkout, mainRef)).toBe(base);
        expect(await tip(checkout, workRef)).toBe(advanced);
    });
});

Deno.test('linked fast-forward preserves the primary index, worktree and untracked metadata', async () => {
    await withLinkedMergeFixture(async ({ checkout, origin, work, path }) => {
        const ticket = join(checkout, pendingTicketPath);
        const idea = join(checkout, pendingIdeaPath);
        const untracked = '.coderail/tickets/open/0002-untracked.md';
        const newTicket = join(checkout, untracked);
        await Deno.writeTextFile(ticket, 'staged ticket\n');
        await git(checkout, 'add', pendingTicketPath);
        await Deno.writeTextFile(ticket, 'unstaged ticket\n');
        await Deno.writeTextFile(idea, 'unstaged idea\n');
        await Deno.writeTextFile(newTicket, 'untracked ticket\n');
        await Deno.mkdir(join(checkout, 'changes'));
        await Deno.writeTextFile(join(checkout, 'changes', 'ignored'), 'ignored sibling');
        await Deno.writeTextFile(join(checkout, '.git', 'info', 'exclude'), 'changes/\n', {
            append: true,
        });
        const status = await git(checkout, 'status', '--porcelain', '--untracked-files=all');
        const index = await git(checkout, 'diff', '--cached');
        const unstaged = await git(checkout, 'diff');

        const environment = await gitCheckoutEnvironment(checkout, signal);
        const selection = await selectLinked(checkout);
        expect(await mergeWork(checkout, signal, selection, environment)).toEqual({
            branch: workBranch,
            mainCommit: work,
            complete: true,
        });
        expect(await git(checkout, 'status', '--porcelain', '--untracked-files=all')).toBe(status);
        expect(await git(checkout, 'diff', '--cached')).toBe(index);
        expect(await git(checkout, 'diff')).toBe(unstaged);
        expect(await Deno.readTextFile(ticket)).toBe('unstaged ticket\n');
        expect(await Deno.readTextFile(idea)).toBe('unstaged idea\n');
        expect(await Deno.readTextFile(newTicket)).toBe('untracked ticket\n');
        expect(await Deno.readTextFile(join(checkout, 'changes', 'ignored'))).toBe(
            'ignored sibling',
        );
        expect(await Deno.readTextFile(join(checkout, 'changes', 'work.txt'))).toBe(
            'original work\n',
        );
        expect(await tip(checkout, mainRef)).toBe(work);
        expect(await tip(origin, mainRef)).toBe(work);
        await expect(Deno.lstat(path)).rejects.toBeInstanceOf(Deno.errors.NotFound);
    }, true);
});

Deno.test('linked merge reports colliding primary changes before publishing', async () => {
    await withLinkedMergeFixture(async ({ checkout, origin, base, work, path }) => {
        const incomingPath = 'changes/work.txt';
        const incoming = join(checkout, incomingPath);
        const exclude = join(checkout, '.git', 'info', 'exclude');
        const selected = await selectLinked(checkout);
        const mergeHead = join(checkout, '.git', 'MERGE_HEAD');
        await Deno.writeTextFile(mergeHead, `${work}\n`);
        await expect(mergeWork(checkout, signal, selected)).rejects.toThrow('active Git operation');
        expect(await tip(origin, mainRef)).toBe(base);
        await Deno.remove(mergeHead);
        await Deno.mkdir(dirname(incoming));
        await Deno.writeTextFile(incoming, 'original work\n');
        await git(checkout, 'add', incomingPath);
        await expect(mergeWork(checkout, signal, selected)).rejects.toThrow(incomingPath);
        expect(await git(checkout, 'status', '--porcelain')).toBe(`A  ${incomingPath}`);

        await git(checkout, 'reset', 'HEAD', '--', incomingPath);
        await Deno.writeTextFile(incoming, 'untracked work\n');
        await expect(mergeWork(checkout, signal, selected)).rejects.toThrow(incomingPath);
        for (const pattern of [incomingPath, 'changes/']) {
            await Deno.writeTextFile(exclude, `${pattern}\n`);
            expect(await git(checkout, 'status', '--porcelain')).toBe('');
            await expect(mergeWork(checkout, signal, selected)).rejects.toThrow(incomingPath);
        }
        expect(await Deno.readTextFile(incoming)).toBe('untracked work\n');
        expect(await tip(origin, mainRef)).toBe(base);
        expect(await tip(checkout, mainRef)).toBe(base);
        expect(await git(path, 'rev-parse', 'HEAD')).toBe(work);
    });
    await withLinkedMergeFixture(async ({ checkout, origin, base, path }) => {
        const ticket = join(checkout, pendingTicketPath);
        await Deno.writeTextFile(join(path, pendingTicketPath), 'incoming ticket\n');
        await git(path, 'add', pendingTicketPath);
        const work = await commit(path, 'incoming metadata');
        const selected = await selectLinked(checkout);
        await Deno.writeTextFile(ticket, 'pending ticket\n');
        await expect(mergeWork(checkout, signal, selected)).rejects.toThrow(pendingTicketPath);
        expect(await Deno.readTextFile(ticket)).toBe('pending ticket\n');
        await git(checkout, 'add', pendingTicketPath);
        const main = await commit(checkout, 'main-only metadata');
        await expect(mergeWork(checkout, signal, selected)).rejects.toThrow(
            'Local main contains commits outside the intended result',
        );
        expect(await tip(origin, mainRef)).toBe(base);
        expect(await tip(checkout, mainRef)).toBe(main);
        expect(await git(path, 'rev-parse', 'HEAD')).toBe(work);
        await git(checkout, 'reset', '--hard', base);
        await git(checkout, 'read-tree', '--empty');
        await git(checkout, 'read-tree', '-i', '-m', base, main, work);
        await git(checkout, 'update-index', '--force-remove', '--', 'changes/work.txt');
        expect(await git(checkout, 'status', '--porcelain')).toContain(`UU ${pendingTicketPath}`);
        await expect(mergeWork(checkout, signal, selected)).rejects.toThrow(pendingTicketPath);
        expect(await tip(origin, mainRef)).toBe(base);
        expect(await tip(checkout, mainRef)).toBe(base);
    }, true);
});

Deno.test({
    name: 'linked merge reports and retries a primary collision introduced during publication',
    ignore: Deno.build.os === 'windows',
    fn: async () => {
        await withLinkedMergeFixture(async ({ checkout, origin, base, work, path }) => {
            const hooks = join(checkout, '.git', 'hooks');
            const prePush = join(hooks, 'pre-push');
            const incomingPath = 'changes/work.txt';
            const incoming = join(checkout, incomingPath);
            await git(checkout, 'config', 'core.hooksPath', hooks);
            await Deno.writeTextFile(
                prePush,
                `#!/bin/sh\nmkdir changes && printf pending > "${incomingPath}"\n`,
                { mode: 0o755 },
            );
            const recovery = { slug: 'topic', expectedTip: work };
            expect(await mergeWork(checkout, signal, await selectLinked(checkout))).toMatchObject({
                branch: workBranch,
                mainCommit: work,
                complete: false,
                remaining: 'synchronize local main and clean up the work branches',
                error: expect.objectContaining({ message: expect.stringContaining(incomingPath) }),
                recovery: { ...recovery, path },
            });
            expect(await tip(origin, mainRef)).toBe(work);
            expect(await tip(checkout, mainRef)).toBe(base);
            expect(await git(path, 'rev-parse', 'HEAD')).toBe(work);
            expect(await Deno.readTextFile(incoming)).toBe('pending');
            await Deno.remove(prePush);
            await Deno.remove(incoming);
            expect(await mergeWork(checkout, signal, recovery)).toEqual({
                branch: workBranch,
                mainCommit: work,
                complete: true,
            });
            expect(await Deno.readTextFile(incoming)).toBe('original work\n');
            await expect(Deno.lstat(path)).rejects.toBeInstanceOf(Deno.errors.NotFound);
        });
    },
});

Deno.test({
    name: 'linked merge retains cleanup blockers introduced before and during publication',
    ignore: Deno.build.os === 'windows',
    fn: async () => {
        for (const blocker of [
            'ignored',
            'staged',
            'unstaged',
            'untracked',
            'locked',
            'operation',
            'switched',
            'duplicated',
        ]) {
            await withLinkedMergeFixture(async ({ checkout, origin, base, work, path }) => {
                const gitDir = await git(path, 'rev-parse', '--absolute-git-dir');
                const selected = await selectLinked(checkout);
                const pending = join(path, 'keep');
                const hooks = join(checkout, '.git', 'hooks');
                const postMerge = join(hooks, 'post-merge');
                const alternate = join(
                    await Deno.realPath(checkout),
                    '.coderail',
                    'worktrees',
                    'topic',
                );
                const command: Record<string, string> = {
                    ignored: ':',
                    staged: 'printf keep > keep && git add keep',
                    unstaged: 'printf keep > changes/work.txt',
                    untracked: 'printf keep > keep',
                    locked: ':',
                    operation: `printf '%s' "${base}" > "${join(gitDir, 'MERGE_HEAD')}"`,
                    switched: 'git switch --detach',
                    duplicated: `git worktree add --force "${alternate}" "${workBranch}"`,
                };
                await git(checkout, 'config', 'core.hooksPath', hooks);
                if (blocker === 'ignored') {
                    await Deno.writeTextFile(join(checkout, '.git', 'info', 'exclude'), 'keep\n');
                    await Deno.writeTextFile(pending, 'keep');
                } else if (blocker === 'locked') {
                    await git(checkout, 'worktree', 'lock', '--reason', 'preserve checkout', path);
                } else if (blocker === 'duplicated') {
                    await Deno.writeTextFile(
                        join(checkout, '.git', 'info', 'exclude'),
                        '/.coderail/worktrees/\n',
                        { append: true },
                    );
                }
                await Deno.writeTextFile(
                    postMerge,
                    `#!/bin/sh\nunset GIT_INDEX_FILE\ncd "${path}"\n${command[blocker]}\n`,
                    { mode: 0o755 },
                );
                const partial = await mergeWork(checkout, signal, selected);
                expect(partial).toMatchObject({
                    branch: workBranch,
                    mainCommit: work,
                    complete: false,
                    remaining: 'remove the linked worktree and local work branch',
                    recovery: { slug: 'topic', expectedTip: work },
                });
                if (!partial.complete && partial.mainCommit !== null) {
                    const error = String(partial.error);
                    expect(partial.recovery?.path).toBe(
                        blocker === 'switched' || blocker === 'duplicated' ? undefined : path,
                    );
                    expect(error).toContain(
                        blocker === 'locked'
                            ? 'is locked'
                            : blocker === 'operation'
                              ? 'active Git operation'
                              : blocker === 'switched'
                                ? 'changed'
                                : blocker === 'duplicated'
                                  ? 'Multiple managed worktrees'
                                  : 'has changes or ignored files',
                    );
                }
                expect(await tip(origin, mainRef)).toBe(work);
                expect(await tip(checkout, mainRef)).toBe(work);
                expect(await tip(checkout, workRef)).toBe(work);
                expect(await Deno.stat(path)).toMatchObject({ isDirectory: true });
                if (blocker === 'ignored' || blocker === 'staged' || blocker === 'untracked') {
                    expect(await Deno.readTextFile(pending)).toBe('keep');
                }
                if (blocker === 'ignored') {
                    await Deno.remove(pending);
                    expect(
                        await mergeWork(checkout, signal, { slug: 'topic', expectedTip: work }),
                    ).toEqual({
                        branch: workBranch,
                        mainCommit: work,
                        complete: true,
                    });
                    await expect(Deno.stat(path)).rejects.toBeInstanceOf(Deno.errors.NotFound);
                }
            });
        }
    },
});

Deno.test('linked cleanup retries after worktree removal and guards the retained ref and configuration', async () => {
    await withLinkedMergeFixture(async ({ checkout, origin, base, work, path }) => {
        const selected = await selectLinked(checkout);
        const gitDir = join(checkout, '.git');
        const refLock = join(gitDir, `${workRef}.lock`);
        await Deno.writeTextFile(refLock, '');
        const recovery = { slug: 'topic', expectedTip: work };
        const partial = await mergeWork(checkout, signal, selected);
        expect(partial).toMatchObject({
            branch: workBranch,
            mainCommit: work,
            complete: false,
            remaining: 'remove the local work branch',
        });
        expect(partial).toHaveProperty('recovery', recovery);
        await expect(Deno.lstat(path)).rejects.toBeInstanceOf(Deno.errors.NotFound);
        expect(await tip(origin, mainRef)).toBe(work);
        expect(await tip(checkout, workRef)).toBe(work);
        await Deno.remove(refLock);
        await git(checkout, 'update-ref', workRef, base, work);
        await expect(mergeWork(checkout, signal, recovery)).rejects.toThrow('work branch');
        expect(await tip(checkout, workRef)).toBe(base);
        await git(checkout, 'update-ref', workRef, work, base);

        const lstat = Deno.lstat;
        const denied = new Deno.errors.PermissionDenied('fixture cannot inspect destination');
        try {
            Deno.lstat = (filename) =>
                filename === path ? Promise.reject(denied) : lstat(filename);
            await expect(mergeWork(checkout, signal, recovery)).rejects.toBe(denied);
        } finally {
            Deno.lstat = lstat;
        }
        await Deno.mkdir(path);
        await Deno.writeTextFile(join(path, 'keep'), 'user-owned');
        await expect(mergeWork(checkout, signal, recovery)).rejects.toThrow('selected worktree');
        expect(await Deno.readTextFile(join(path, 'keep'))).toBe('user-owned');
        expect(await tip(checkout, workRef)).toBe(work);
        await Deno.remove(path, { recursive: true });

        const configLock = join(gitDir, 'config.lock');
        await Deno.writeTextFile(configLock, '');
        expect(await mergeWork(checkout, signal, recovery)).toMatchObject({
            branch: workBranch,
            mainCommit: work,
            complete: false,
            localBranchDeleted: true,
            remaining: 'remove the local work branch configuration',
            recovery,
        });
        expect(await tip(checkout, workRef)).toBe('');
        expect(await git(checkout, 'config', `branch.${workBranch}.merge`)).toBe(mainRef);
        await Deno.remove(configLock);
        expect(await mergeWork(checkout, signal, recovery)).toEqual({
            branch: workBranch,
            mainCommit: work,
            complete: true,
        });
        expect(await git(checkout, 'config', '--get-regexp', '^branch\\.')).not.toContain(
            workBranch,
        );
    });
});

Deno.test('project-local cleanup rejects ambiguous registrations and protects reused paths', async () => {
    await withLinkedMergeFixture(async ({ checkout, origin, base, work, path: sibling }) => {
        await Deno.writeTextFile(
            join(checkout, '.git', 'info', 'exclude'),
            '/.coderail/worktrees/\n',
            { append: true },
        );
        const path = join(await Deno.realPath(checkout), '.coderail', 'worktrees', 'topic');
        await git(checkout, 'worktree', 'add', '--force', path, workBranch);
        const recovery = { slug: 'topic', expectedTip: work };
        const candidate = { slug: 'topic', branch: workBranch, path, tip: work };
        await expect(mergeWork(checkout, signal, candidate)).rejects.toThrow('Multiple');
        expect(await tip(origin, mainRef)).toBe(base);
        expect(await git(sibling, 'rev-parse', 'HEAD')).toBe(work);
        expect(await git(path, 'rev-parse', 'HEAD')).toBe(work);
        await git(checkout, 'worktree', 'remove', sibling);
        await git(path, 'sparse-checkout', 'set', '--no-cone', '/*', '!/.coderail/');

        await Deno.rename(path, `${path}.original`);
        await git(checkout, 'init', '--initial-branch=main', path);
        const keep = join(path, 'keep');
        await Deno.writeTextFile(keep, 'unrelated checkout');
        await expect(mergeWork(checkout, signal, candidate)).rejects.toThrow('selected worktree');
        expect(await Deno.readTextFile(keep)).toBe('unrelated checkout');
        await Deno.remove(path, { recursive: true });
        await Deno.rename(`${path}.original`, path);

        const lock = join(checkout, '.git', `${workRef}.lock`);
        await Deno.writeTextFile(lock, '');
        const partial = await mergeWork(checkout, signal, candidate);
        expect(partial).toMatchObject({
            complete: false,
            mainCommit: work,
        });
        expect(partial).toHaveProperty('recovery', recovery);
        await Deno.remove(lock);
        await expect(Deno.lstat(path)).rejects.toBeInstanceOf(Deno.errors.NotFound);
        await git(checkout, 'init', '--initial-branch=main', path);
        await Deno.writeTextFile(keep, 'reused checkout');
        await expect(mergeWork(checkout, signal, recovery)).rejects.toThrow('selected worktree');
        expect(await Deno.readTextFile(keep)).toBe('reused checkout');
        await Deno.remove(path, { recursive: true });
        await git(checkout, 'update-ref', workRef, base, work);
        await expect(mergeWork(checkout, signal, recovery)).rejects.toThrow('work branch');
        expect(await tip(checkout, workRef)).toBe(base);
        await git(checkout, 'update-ref', workRef, work, base);
        expect(await mergeWork(checkout, signal, recovery)).toEqual({
            branch: workBranch,
            mainCommit: work,
            complete: true,
        });
    });
});

Deno.test({
    name: 'linked merge retains a worktree moved between managed paths during publication',
    ignore: Deno.build.os === 'windows',
    fn: async () => {
        await withLinkedMergeFixture(async ({ checkout, origin, work, path }) => {
            const newPath = join(await Deno.realPath(checkout), '.coderail', 'worktrees', 'topic');
            await Deno.mkdir(dirname(newPath), { recursive: true });
            await Deno.writeTextFile(
                join(checkout, '.git', 'info', 'exclude'),
                '/.coderail/worktrees/\n',
                { append: true },
            );
            const hooks = join(checkout, '.git', 'hooks');
            const hook = join(hooks, 'post-merge');
            await git(checkout, 'config', 'core.hooksPath', hooks);
            await Deno.writeTextFile(
                hook,
                `#!/bin/sh\ngit worktree move "${path}" "${newPath}"\n`,
                { mode: 0o755 },
            );
            const selected = await selectLinked(checkout);
            const partial = await mergeWork(checkout, signal, selected);
            expect(partial).toMatchObject({
                complete: false,
                mainCommit: work,
                remaining: 'remove the linked worktree and local work branch',
                recovery: { slug: 'topic', path: newPath, expectedTip: work },
            });
            expect(await tip(origin, mainRef)).toBe(work);
            expect(await tip(checkout, workRef)).toBe(work);
            expect(await git(newPath, 'rev-parse', 'HEAD')).toBe(work);
            await Deno.remove(hook);

            const recovery = { slug: 'topic', expectedTip: work };
            const pending = join(newPath, 'keep');
            await Deno.writeTextFile(pending, 'keep');
            const Command = Deno.Command;
            let listCalls = 0;
            try {
                Deno.Command = class extends Command {
                    readonly listWorktrees: boolean;

                    constructor(...args: ConstructorParameters<typeof Command>) {
                        super(...args);
                        this.listWorktrees =
                            args[1]?.args?.join(' ') === 'worktree list --porcelain -z';
                    }

                    override output(): Promise<Deno.CommandOutput> {
                        if (this.listWorktrees && ++listCalls === 4) {
                            return Promise.reject(new Error('Cannot list worktrees'));
                        }
                        return super.output();
                    }
                };
                const unavailable = await mergeWork(checkout, signal, recovery);
                expect(unavailable).toMatchObject({ complete: false, mainCommit: work });
                expect(unavailable).toHaveProperty('recovery', recovery);
                expect(unavailable).toHaveProperty(
                    'error.message',
                    `Worktree "${newPath}" has changes or ignored files:\n?? keep`,
                );
            } finally {
                Deno.Command = Command;
            }
            await Deno.remove(pending);
            expect(await mergeWork(checkout, signal, recovery)).toEqual({
                branch: workBranch,
                mainCommit: work,
                complete: true,
            });
            await expect(Deno.lstat(newPath)).rejects.toBeInstanceOf(Deno.errors.NotFound);
        });
    },
});

Deno.test('a linked start reuses the primary checkout directory and asks about pending work', async () => {
    await withLinkedMergeFixture(async ({ checkout }) => {
        let prompted = false;
        const started = await startWork(
            checkout,
            'No prompt',
            {
                mode: 'linked',
                carry: () => {
                    prompted = true;
                    return true;
                },
            },
            signal,
        );
        expect(prompted).toBe(false);
        expect(started.path).toBe(join(checkout, '.coderail', 'worktrees', 'no-prompt'));
        const pending = join(checkout, 'pending');
        await Deno.writeTextFile(pending, 'stay on main');
        const declined = await startWork(
            checkout,
            '-declined',
            {
                mode: 'linked',
                carry: () => {
                    prompted = true;
                    return false;
                },
            },
            signal,
        );
        expect(prompted).toBe(true);
        expect(await Deno.readTextFile(pending)).toBe('stay on main');
        expect(await git(declined.path, 'status', '--porcelain')).toBe('');
        await expect(mergeWork(declined.path, signal)).rejects.toThrow(
            'Run "cr work merge -- -declined"',
        );
    });
});

Deno.test({
    name: 'linked merge reports a changed invoking checkout after remote publication',
    ignore: Deno.build.os === 'windows',
    fn: async () => {
        await withLinkedMergeFixture(async ({ checkout, origin, base, work, path }) => {
            const selected = await selectLinked(checkout);
            await git(checkout, 'branch', 'other');
            const hooks = join(checkout, '.git', 'hooks');
            await git(checkout, 'config', 'core.hooksPath', hooks);
            const hook = join(hooks, 'pre-push');
            await Deno.writeTextFile(hook, '#!/bin/sh\ngit switch other\n', { mode: 0o755 });
            expect(await mergeWork(checkout, signal, selected)).toMatchObject({
                branch: workBranch,
                mainCommit: work,
                complete: false,
                remaining: 'synchronize local main and clean up the work branches',
                recovery: { slug: 'topic', path, expectedTip: work },
                error: expect.objectContaining({
                    message: 'The invoking checkout is no longer on local main.',
                }),
            });
            expect(await tip(origin, mainRef)).toBe(work);
            expect(await tip(checkout, mainRef)).toBe(base);
            expect(await git(checkout, 'branch', '--show-current')).toBe('other');
            expect(await git(path, 'rev-parse', 'HEAD')).toBe(work);
            await Deno.remove(hook);
            await git(checkout, 'switch', 'main');
            expect(await mergeWork(checkout, signal, { slug: 'topic', expectedTip: work })).toEqual(
                {
                    branch: workBranch,
                    mainCommit: work,
                    complete: true,
                },
            );
            expect(await tip(checkout, mainRef)).toBe(work);
        });
    },
});

Deno.test('linked merge rejects a foreign checkout at a registered path', async () => {
    await withLinkedMergeFixture(async ({ checkout, origin, base, path }) => {
        const selected = await selectLinked(checkout);
        const replacement = `${path}.original`;
        await Deno.rename(path, replacement);
        await git(checkout, 'init', '--initial-branch=main', path);
        await Deno.writeTextFile(join(path, 'keep'), 'foreign checkout');
        await expect(mergeWork(checkout, signal, selected)).rejects.toThrow('selected worktree');
        expect(await Deno.readTextFile(join(path, 'keep'))).toBe('foreign checkout');
        expect(await tip(checkout, mainRef)).toBe(base);
        expect(await tip(origin, mainRef)).toBe(base);
    });
});

Deno.test({
    name: 'linked merge revalidates the invoking checkout after remote preflight',
    ignore: Deno.build.os === 'windows',
    fn: async () => {
        for (const change of ['dirty', 'branch', 'tip']) {
            await withLinkedMergeFixture(async ({ root, checkout, origin, base, work, path }) => {
                const alternate = 'other';
                await git(checkout, 'branch', alternate);
                const otherTip = await git(
                    checkout,
                    'commit-tree',
                    `${base}^{tree}`,
                    '-p',
                    base,
                    '-m',
                    'Concurrent main',
                );
                const uploadPack = join(root, 'upload-pack');
                const pending = join(checkout, 'changes', 'work.txt');
                const action: Record<string, string> = {
                    dirty: `mkdir "${dirname(pending)}" && printf pending > "${pending}"`,
                    branch: `git -C "${checkout}" switch "${alternate}"`,
                    tip: `git -C "${checkout}" update-ref "${mainRef}" "${otherTip}" "${base}"`,
                };
                await Deno.writeTextFile(
                    uploadPack,
                    `#!/bin/sh\nif mkdir "${join(root, 'exchanged')}" 2>/dev/null; then\n{ ${action[change]}; } >&2 || exit 1\nfi\nexec git-upload-pack "$@"\n`,
                    { mode: 0o755 },
                );
                await git(checkout, 'config', 'remote.origin.uploadpack', uploadPack);
                const message: Record<string, string> = {
                    dirty: 'changes/work.txt',
                    branch: 'The invoking checkout is no longer on local main',
                    tip: 'The local main tip changed',
                };
                await expect(
                    mergeWork(checkout, signal, await selectLinked(checkout)),
                ).rejects.toThrow(message[change]);
                expect(await tip(origin, mainRef)).toBe(base);
                expect(await tip(checkout, mainRef)).toBe(change === 'tip' ? otherTip : base);
                expect(await git(checkout, 'branch', '--show-current')).toBe(
                    change === 'branch' ? alternate : 'main',
                );
                expect(await git(path, 'rev-parse', 'HEAD')).toBe(work);
                if (change === 'dirty') {
                    expect(await Deno.readTextFile(pending)).toBe('pending');
                }
            });
        }
    },
});

Deno.test('linked merge protects edits hidden by assume-unchanged or skip-worktree', async () => {
    await withLinkedMergeFixture(async ({ checkout, origin, base, work, path }) => {
        const file = 'changes/work.txt';
        const filename = join(path, file);
        const selected = await selectLinked(checkout);
        for (const flag of ['assume-unchanged', 'skip-worktree']) {
            await git(path, 'update-index', `--${flag}`, '--', file);
            await Deno.writeTextFile(filename, `keep ${flag}\n`);
            expect(await git(path, 'status', '--porcelain')).toBe('');
            await expect(mergeWork(checkout, signal, selected)).rejects.toThrow(
                '"changes/work.txt"\nInspect and save any edits',
            );
            expect(await tip(origin, mainRef)).toBe(base);
            expect(await Deno.readTextFile(filename)).toBe(`keep ${flag}\n`);
            await git(path, 'update-index', `--no-${flag}`, '--', file);
            await git(path, 'restore', '--', file);
        }

        const undecodablePath = 'replacement-�';
        await Deno.writeTextFile(join(path, undecodablePath), 'preserve');
        await git(path, 'add', '--', undecodablePath);
        const flaggedTip = await commit(path, 'Replacement character in an index path');
        await git(path, 'update-index', '--skip-worktree', '--', undecodablePath);
        await expect(mergeWork(checkout, signal, await selectLinked(checkout))).rejects.toThrow(
            undecodablePath,
        );
        expect(await Deno.readTextFile(join(path, undecodablePath))).toBe('preserve');
        expect(await tip(origin, mainRef)).toBe(base);
        await git(path, 'update-index', '--no-skip-worktree', '--', undecodablePath);
        await git(path, 'reset', '--hard', work);
        expect(await tip(checkout, workRef)).not.toBe(flaggedTip);

        await git(path, 'sparse-checkout', 'set', '--no-cone', '/unrelated');
        expect(await git(path, 'ls-files', '-v')).toBe(`S ${file}`);
        await expect(Deno.lstat(filename)).rejects.toBeInstanceOf(Deno.errors.NotFound);
        expect(await mergeWork(checkout, signal, selected)).toEqual({
            branch: workBranch,
            mainCommit: work,
            complete: true,
        });
        expect(await tip(origin, mainRef)).toBe(work);
        await expect(Deno.lstat(path)).rejects.toBeInstanceOf(Deno.errors.NotFound);
    });
});

Deno.test({
    name: 'linked cleanup keeps edits hidden by an index flag introduced after publication',
    ignore: Deno.build.os === 'windows',
    fn: async () => {
        await withLinkedMergeFixture(async ({ checkout, origin, work, path }) => {
            const file = 'changes/work.txt';
            const filename = join(path, file);
            const hooks = join(checkout, '.git', 'hooks');
            await git(checkout, 'config', 'core.hooksPath', hooks);
            const postMerge = join(hooks, 'post-merge');
            await Deno.writeTextFile(
                postMerge,
                `#!/bin/sh\nunset GIT_INDEX_FILE\ncd "${path}" && git update-index --assume-unchanged -- "${file}" && printf keep > "${file}"\n`,
                { mode: 0o755 },
            );
            const result = await mergeWork(checkout, signal, await selectLinked(checkout));
            expect(result).toMatchObject({
                branch: workBranch,
                mainCommit: work,
                complete: false,
                remaining: 'remove the linked worktree and local work branch',
                recovery: { slug: 'topic', path, expectedTip: work },
                error: expect.objectContaining({
                    message: expect.stringContaining(`"${file}"\nInspect and save any edits`),
                }),
            });
            expect(await tip(origin, mainRef)).toBe(work);
            expect(await tip(checkout, mainRef)).toBe(work);
            expect(await tip(checkout, workRef)).toBe(work);
            expect(await git(path, 'status', '--porcelain')).toBe('');
            const recovery = { slug: 'topic', expectedTip: work };
            expect(await mergeWork(checkout, signal, recovery)).toMatchObject({
                complete: false,
                recovery: { ...recovery, path },
            });
            expect(await Deno.readTextFile(filename)).toBe('keep');
            await Deno.remove(postMerge);
            await git(path, 'update-index', '--no-assume-unchanged', '--', file);
            expect(await git(path, 'status', '--porcelain')).toBe(`M ${file}`);
            await git(path, 'restore', '--', file);
            expect(await mergeWork(checkout, signal, recovery)).toEqual({
                branch: workBranch,
                mainCommit: work,
                complete: true,
            });
            await expect(Deno.lstat(path)).rejects.toBeInstanceOf(Deno.errors.NotFound);
        });
    },
});
