import { join } from '@std/path';
import { Text } from '@utils';

export type WorkStatus = {
    work: string | null;
    branch: string | null;
    upstream: string | null;
    baseRef: string | null;
    baseCommit: string | null;
    headCommit: string | null;
    reviewRange: string | null;
};

export type WorkMergeResult =
    | { branch: string; mainCommit: string; complete: true }
    | {
          branch: string;
          mainCommit: string;
          complete: false;
          remaining: string;
          error: unknown;
          localBranchDeleted?: true;
      }
    | { branch: string; mainCommit: null; complete: false; error: unknown };

const workPrefix = 'coderail/work/';
const mainBranchRef = 'refs/heads/main';
const originMainRef = 'refs/remotes/origin/main';
const decoder = new TextDecoder();

async function git(
    cwd: string,
    signal: AbortSignal,
    args: string[],
    mode: 'allow-missing',
): Promise<string | null>;
async function git(
    cwd: string,
    signal: AbortSignal,
    args: string[],
    mode?: 'allow-stderr',
): Promise<string>;
async function git(
    cwd: string,
    signal: AbortSignal,
    args: string[],
    mode?: 'allow-missing' | 'allow-stderr',
): Promise<string | null> {
    signal.throwIfAborted();
    const result = await new Deno.Command('git', {
        cwd,
        args,
        signal,
        env: { GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1' },
        stdin: 'null',
    }).output();
    signal.throwIfAborted();

    const stderr = decoder.decode(result.stderr).trim();
    if (result.success && (stderr === '' || mode === 'allow-stderr')) {
        return decoder.decode(result.stdout).trimEnd();
    }
    if (mode === 'allow-missing' && result.code === 1 && stderr === '') {
        return null;
    }
    throw new Error(`Git ${args[0]} failed (exit ${result.code}): ${stderr}`);
}

function isWorkBranch(branch: string): boolean {
    return branch.startsWith(workPrefix);
}

async function requireWorkingTree(
    cwd: string,
    signal: AbortSignal,
    operation: string,
): Promise<void> {
    if ((await git(cwd, signal, ['rev-parse', '--is-inside-work-tree'])) !== 'true') {
        throw new Error(`${operation} requires a Git working tree.`);
    }
}

async function requireCleanWorkingTree(
    cwd: string,
    signal: AbortSignal,
    operation: string,
): Promise<void> {
    const changes = await git(cwd, signal, [
        'status',
        '--porcelain=v1',
        '--untracked-files=normal',
        '--ignore-submodules=none',
    ]);
    if (changes !== '') {
        throw new Error(`${operation} requires a clean working tree.`);
    }
}

async function getUpstream(
    cwd: string,
    signal: AbortSignal,
    branchRef: string,
    headCommit: string | null,
): Promise<string | null> {
    if (headCommit === null) {
        // An unborn branch has no ref for for-each-ref to inspect.
        const status = await git(cwd, signal, [
            'status',
            '--porcelain=v2',
            '--branch',
            '--no-ahead-behind',
            '--untracked-files=no',
            '--ignore-submodules=all',
        ]);
        return /^# branch\.upstream (.+)$/m.exec(status)?.[1] ?? null;
    }

    const upstream = await git(cwd, signal, [
        'for-each-ref',
        '--format=%(upstream:short)',
        branchRef,
    ]);
    return upstream || null;
}

export async function getWorkStatus(cwd: string, signal: AbortSignal): Promise<WorkStatus> {
    await requireWorkingTree(cwd, signal, 'Work status');

    const branchRef = await git(cwd, signal, ['symbolic-ref', '--quiet', 'HEAD'], 'allow-missing');
    const branch = branchRef === null ? null : branchRef.slice('refs/heads/'.length);
    const work = branch !== null && isWorkBranch(branch) ? branch.slice(workPrefix.length) : null;
    const headCommit = await git(
        cwd,
        signal,
        ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'],
        'allow-missing',
    );
    const upstream =
        branchRef === null ? null : await getUpstream(cwd, signal, branchRef, headCommit);

    const comparisonRefs =
        work !== null
            ? ([
                  ['origin/main', originMainRef],
                  ['main', mainBranchRef],
              ] as const)
            : headCommit !== null && upstream !== null
              ? ([[upstream, '@{upstream}']] as const)
              : [];
    let baseRef = null;
    let baseCommit = null;
    for (const [name, ref] of comparisonRefs) {
        if (
            work !== null &&
            (await git(cwd, signal, ['show-ref', '--verify', '--quiet', ref], 'allow-missing')) ===
                null
        ) {
            continue;
        }
        const comparisonCommit = await git(
            cwd,
            signal,
            ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`],
            'allow-missing',
        );
        if (comparisonCommit === null) {
            continue;
        }
        baseRef = name;
        if (headCommit !== null) {
            baseCommit = await git(
                cwd,
                signal,
                ['merge-base', comparisonCommit, headCommit],
                'allow-missing',
            );
        }
        break;
    }

    const reviewRange = baseCommit === null ? null : `${baseCommit}..${headCommit}`;
    return { work, branch, upstream, baseRef, baseCommit, headCommit, reviewRange };
}

export async function startWork(
    cwd: string,
    workName: string,
    signal: AbortSignal,
): Promise<string> {
    await requireWorkingTree(cwd, signal, 'Starting work');
    const slug = Text.slugify(workName);
    if (slug === '') {
        throw new Error('The work name normalizes to an empty slug.');
    }

    const branchRef = await git(cwd, signal, ['symbolic-ref', '--quiet', 'HEAD'], 'allow-missing');
    if (branchRef !== mainBranchRef) {
        throw new Error('Starting work requires local main. Run "git switch main" first.');
    }
    const head = await git(
        cwd,
        signal,
        ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'],
        'allow-missing',
    );
    if (head === null) {
        throw new Error('Starting work requires at least one commit on the current branch.');
    }
    const branch = `${workPrefix}${slug}`;
    const existing = await git(
        cwd,
        signal,
        ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`],
        'allow-missing',
    );
    if (existing !== null) {
        throw new Error(`Branch "${branch}" already exists.`);
    }
    await requireCleanWorkingTree(cwd, signal, 'Starting work');

    await git(
        cwd,
        signal,
        ['switch', '--create', branch, '--track=direct', branchRef],
        'allow-stderr',
    );
    return branch;
}

async function branchTip(cwd: string, signal: AbortSignal, ref: string): Promise<string | null> {
    const refs = await git(cwd, signal, ['for-each-ref', '--format=%(refname) %(objectname)', ref]);
    return (
        refs
            .split('\n')
            .find((entry) => entry.startsWith(`${ref} `))
            ?.slice(ref.length + 1) ?? null
    );
}

async function readWorktreeState(path: string): Promise<string> {
    try {
        return (await Deno.readTextFile(path)).trim();
    } catch (error) {
        if (error instanceof Deno.errors.NotFound) {
            return '';
        }
        throw error;
    }
}

async function branchInUse(cwd: string, signal: AbortSignal, ref: string): Promise<boolean> {
    const listing = await git(cwd, signal, ['worktree', 'list', '--porcelain', '-z']);
    const fields = listing.split('\0');
    if (fields.includes(`branch ${ref}`)) {
        return true;
    }
    if (!fields.includes('detached')) {
        return false;
    }

    // A rebase or bisect can reserve a branch while the worktree has detached HEAD.
    const commonDir = await git(cwd, signal, [
        'rev-parse',
        '--path-format=absolute',
        '--git-common-dir',
    ]);
    const linkedDir = join(commonDir, 'worktrees');
    const worktreeDirs = [commonDir];
    for await (const entry of Deno.readDir(linkedDir)) {
        if (entry.isDirectory) {
            worktreeDirs.push(join(linkedDir, entry.name));
        }
    }
    const branch = ref.slice('refs/heads/'.length);
    for (const dir of worktreeDirs) {
        const [apply, merge, bisect, updates] = await Promise.all([
            readWorktreeState(join(dir, 'rebase-apply', 'head-name')),
            readWorktreeState(join(dir, 'rebase-merge', 'head-name')),
            readWorktreeState(join(dir, 'BISECT_START')),
            readWorktreeState(join(dir, 'rebase-merge', 'update-refs')),
        ]);
        if (
            [apply, merge].includes(ref) ||
            bisect === branch ||
            updates.split('\n').includes(ref)
        ) {
            return true;
        }
    }
    return false;
}

async function isAncestor(
    cwd: string,
    signal: AbortSignal,
    ancestor: string,
    descendant: string,
): Promise<boolean> {
    return (
        (await git(
            cwd,
            signal,
            [
                '-c',
                'core.useReplaceRefs=false',
                'merge-base',
                '--is-ancestor',
                ancestor,
                descendant,
            ],
            'allow-missing',
        )) !== null
    );
}

async function fetchMain(cwd: string, signal: AbortSignal, source: string): Promise<string> {
    await git(
        cwd,
        signal,
        [
            'fetch',
            '--no-tags',
            '--no-recurse-submodules',
            '--no-write-fetch-head',
            '--refmap=',
            '--',
            source,
            `+${mainBranchRef}:${originMainRef}`,
        ],
        'allow-stderr',
    );
    return await git(cwd, signal, ['show-ref', '--verify', '--hash', originMainRef]);
}

async function remoteBranchTip(
    cwd: string,
    signal: AbortSignal,
    source: string,
    ref: string,
): Promise<string | undefined> {
    const refs = await git(
        cwd,
        signal,
        ['ls-remote', '--refs', '--', source, ref],
        'allow-stderr',
    );
    return refs
        .split('\n')
        .map((entry) => entry.split('\t'))
        .find(([, name]) => name === ref)?.[0];
}

export async function mergeWork(directory: string, signal: AbortSignal): Promise<WorkMergeResult> {
    await requireWorkingTree(directory, signal, 'Merging work');
    const cwd = await git(directory, signal, ['rev-parse', '--show-toplevel']);
    const workRef = await git(cwd, signal, ['symbolic-ref', '--quiet', 'HEAD'], 'allow-missing');
    if (workRef === null || !workRef.startsWith(`refs/heads/${workPrefix}`)) {
        throw new Error('Merging work requires a checked-out coderail work branch.');
    }
    const branch = workRef.slice('refs/heads/'.length);
    const workTip = await branchTip(cwd, signal, workRef);
    if (workTip === null) {
        throw new Error('Merging work requires at least one commit on the current work branch.');
    }
    await requireCleanWorkingTree(cwd, signal, 'Merging work');

    const localMain = await branchTip(cwd, signal, mainBranchRef);
    if (localMain === null) {
        throw new Error('Merging work requires a local main branch.');
    }
    if (await branchInUse(cwd, signal, mainBranchRef)) {
        throw new Error(
            'Local main is checked out in another worktree or reserved by a Git operation. Free that branch first.',
        );
    }

    const pushUrls = await git(cwd, signal, ['remote', 'get-url', '--push', '--all', 'origin']);
    if (pushUrls.includes('\n')) {
        throw new Error('Merging work requires origin to have a single push destination.');
    }
    const fetchUrl = await git(cwd, signal, ['remote', 'get-url', 'origin']);
    // Read the same repository that will receive the main update and work branch deletion.
    const source = pushUrls === fetchUrl ? 'origin' : pushUrls;
    const remoteMain = await fetchMain(cwd, signal, source);
    const publishedWork = await remoteBranchTip(cwd, signal, source, workRef);
    if (publishedWork !== undefined && publishedWork !== workTip) {
        throw new Error(
            `The published work branch "${branch}" differs from the local branch. Reconcile their tips first.`,
        );
    }

    const integrated = await isAncestor(cwd, signal, workTip, remoteMain);
    if (!integrated && !(await isAncestor(cwd, signal, remoteMain, workTip))) {
        throw new Error(
            'Origin main cannot fast-forward to the work tip. Integrate the current origin/main into the work branch first.',
        );
    }
    const intendedMain = integrated ? remoteMain : workTip;
    if (!(await isAncestor(cwd, signal, localMain, intendedMain))) {
        throw new Error(
            'Local main contains commits outside the intended result. Reconcile local main first.',
        );
    }

    const push = ['push', '--no-mirror', '--no-follow-tags', '--recurse-submodules=no'];
    if (!integrated) {
        await git(cwd, signal, [...push, 'origin', `${workTip}:${mainBranchRef}`], 'allow-stderr');
    }

    let mainCommit: string;
    try {
        mainCommit = await fetchMain(cwd, signal, source);
        if (!(await isAncestor(cwd, signal, workTip, mainCommit))) {
            throw new Error('The current origin/main tip does not contain the work tip.');
        }
    } catch (error) {
        return { branch, mainCommit: null, complete: false, error };
    }

    let remaining = 'synchronize local main and clean up the work branches';
    try {
        const currentMain = await branchTip(cwd, signal, mainBranchRef);
        if (currentMain === null || !(await isAncestor(cwd, signal, currentMain, mainCommit))) {
            throw new Error('Local main can no longer fast-forward to the published result.');
        }
        await git(
            cwd,
            signal,
            ['switch', '--no-guess', '--no-overwrite-ignore', 'main'],
            'allow-stderr',
        );
        await git(
            cwd,
            signal,
            ['merge', '--ff-only', '--no-autostash', '--no-overwrite-ignore', mainCommit],
            'allow-stderr',
        );
        if (
            (await git(cwd, signal, ['symbolic-ref', '--quiet', 'HEAD'], 'allow-missing')) !==
                mainBranchRef ||
            (await branchTip(cwd, signal, mainBranchRef)) !== mainCommit
        ) {
            throw new Error('Local main did not reach the published result.');
        }
        remaining = 'remove the remote and local work branches';
        if (publishedWork === undefined) {
            if ((await remoteBranchTip(cwd, signal, source, workRef)) !== undefined) {
                throw new Error('The work branch was published during finalization.');
            }
        } else {
            await git(
                cwd,
                signal,
                [
                    ...push,
                    `--force-with-lease=${workRef}:${publishedWork}`,
                    'origin',
                    `:${workRef}`,
                ],
                'allow-stderr',
            );
        }
        remaining = 'remove the local work branch';
        if (await branchInUse(cwd, signal, workRef)) {
            throw new Error(
                'The work branch is checked out in another worktree or reserved by a Git operation.',
            );
        }
        await git(cwd, signal, ['update-ref', '--no-deref', '-d', workRef, workTip]);
    } catch (error) {
        return { branch, mainCommit, complete: false, remaining, error };
    }

    // update-ref leaves branch settings in place, so remove them after the guarded deletion.
    const section = `branch.${branch}`;
    try {
        const keys = await git(
            cwd,
            signal,
            ['config', '--local', '--name-only', '--get-regexp', '^branch\\.'],
            'allow-missing',
        );
        if (keys?.split('\n').some((key) => key.slice(0, key.lastIndexOf('.')) === section)) {
            if ((await branchTip(cwd, signal, workRef)) !== null) {
                throw new Error('The local work branch was recreated during cleanup.');
            }
            await git(cwd, signal, ['config', '--local', '--remove-section', section]);
        }
    } catch (error) {
        return {
            branch,
            mainCommit,
            complete: false,
            remaining: 'remove the local work branch configuration',
            error,
            localBranchDeleted: true,
        };
    }
    return { branch, mainCommit, complete: true };
}

export async function abbreviateWorkCommit(
    cwd: string,
    signal: AbortSignal,
    commit: string | null,
): Promise<string | null> {
    return commit === null ? null : await git(cwd, signal, ['rev-parse', '--short', commit]);
}
