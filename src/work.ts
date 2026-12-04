import { basename, dirname, join, normalize, relative, SEPARATOR } from '@std/path';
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

export type WorkStartOptions =
    | { mode: 'in-place' }
    | { mode: 'linked'; carry: boolean | (() => boolean); projectRoot?: string };

export type WorkStartResult = { branch: string; path: string };

export type ManagedWorktree = {
    slug: string;
    branch: string;
    path: string;
    tip: string;
};

export type WorkMergeSelection = ManagedWorktree | { slug: string; expectedTip: string };

type WorkMergeRecovery = { slug: string; path?: string; expectedTip: string };

export type WorkRebasePlan = {
    branch: string;
    checkout: string;
    target: string;
    targetName: 'local main' | 'origin/main';
    publishedTip?: string;
};

type WorkRebaseApproval = (plan: WorkRebasePlan) => boolean;

type WorkRebaseResult =
    | { branch: string; mainCommit: null; complete: false; reviewCommit: string; error?: never }
    | {
          branch: string;
          mainCommit: null;
          complete: false;
          rebase: { plan: WorkRebasePlan; stage: 'rebase' | 'push' };
          error: unknown;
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
          recovery?: WorkMergeRecovery;
      }
    | { branch: string; mainCommit: null; complete: false; error: unknown }
    | WorkRebaseResult;

type LinkedMerge = {
    recovery: WorkMergeRecovery;
    environment: Record<string, string>;
    expectedPath?: string | null;
};

const workPrefix = 'coderail/work/';
const mainBranchRef = 'refs/heads/main';
const originMainRef = 'refs/remotes/origin/main';
const safePush = ['push', '--no-mirror', '--no-follow-tags', '--recurse-submodules=no'];
export const worktreeDirectory = '.coderail/worktrees';
const commonDirArguments = ['rev-parse', '--path-format=absolute', '--git-common-dir'];
const carryPathspec = ['--', '.', ':(top,exclude).coderail'];
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

type WorktreeRegistration = {
    path: string;
    ref?: string;
    tip?: string;
    detached: boolean;
    locked: boolean;
};

type GitMode = 'allow-missing' | 'allow-stderr';

async function gitOutput(
    cwd: string,
    signal: AbortSignal,
    args: string[],
    mode?: Exclude<GitMode, 'allow-missing'>,
    environment?: Record<string, string>,
): Promise<Uint8Array>;
async function gitOutput(
    cwd: string,
    signal: AbortSignal,
    args: string[],
    mode?: GitMode,
    environment?: Record<string, string>,
): Promise<Uint8Array | null>;
async function gitOutput(
    cwd: string,
    signal: AbortSignal,
    args: string[],
    mode?: GitMode,
    environment?: Record<string, string>,
): Promise<Uint8Array | null> {
    signal.throwIfAborted();
    const result = await new Deno.Command('git', {
        cwd,
        args,
        signal,
        clearEnv: environment !== undefined,
        env: { ...environment, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1' },
        stdin: 'null',
    }).output();
    signal.throwIfAborted();

    const stderr = decoder.decode(result.stderr).trim();
    if (mode === 'allow-missing' && result.code === 1 && stderr === '') {
        return null;
    }
    if (result.success && (stderr === '' || mode === 'allow-stderr')) {
        return result.stdout;
    }
    throw new Error(`Git ${args[0]} failed (exit ${result.code}): ${stderr}`);
}

async function git(
    cwd: string,
    signal: AbortSignal,
    args: string[],
    mode: 'allow-missing',
    environment?: Record<string, string>,
): Promise<string | null>;
async function git(
    cwd: string,
    signal: AbortSignal,
    args: string[],
    mode?: 'allow-stderr',
    environment?: Record<string, string>,
): Promise<string>;
async function git(
    cwd: string,
    signal: AbortSignal,
    args: string[],
    mode?: 'allow-missing' | 'allow-stderr',
    environment?: Record<string, string>,
): Promise<string | null> {
    const output = await gitOutput(cwd, signal, args, mode, environment);
    return output === null ? null : decoder.decode(output).trimEnd();
}

function isWorkBranch(branch: string): boolean {
    return branch.startsWith(workPrefix);
}

async function requireWorkingTree(
    cwd: string,
    signal: AbortSignal,
    operation: string,
    environment?: Record<string, string>,
): Promise<void> {
    if (
        (await git(cwd, signal, ['rev-parse', '--is-inside-work-tree'], undefined, environment)) !==
        'true'
    ) {
        throw new Error(`${operation} requires a Git working tree.`);
    }
}

export async function checkoutRoot(
    cwd: string,
    signal: AbortSignal,
    environment?: Record<string, string>,
): Promise<string> {
    const root = await gitOutput(
        cwd,
        signal,
        ['rev-parse', '--show-toplevel'],
        undefined,
        environment,
    );
    return normalize(decoder.decode(root).slice(0, -1));
}

export async function gitCheckoutEnvironment(
    cwd: string,
    signal: AbortSignal,
): Promise<Record<string, string>> {
    // Repository-local variables can point Git back at the invoking checkout or index.
    const environment = Deno.env.toObject();
    const localVariables = await git(cwd, signal, ['rev-parse', '--local-env-vars']);
    for (const variable of localVariables.split('\n')) {
        delete environment[variable];
    }
    return environment;
}

async function worktreeRegistrations(
    cwd: string,
    signal: AbortSignal,
    environment?: Record<string, string>,
): Promise<{ primary: string; registrations: WorktreeRegistration[] }> {
    const listing = await git(
        cwd,
        signal,
        ['worktree', 'list', '--porcelain', '-z'],
        undefined,
        environment,
    );
    const primary = normalize(listing.slice('worktree '.length, listing.indexOf('\0')));
    const registrations = listing
        .slice(0, -2)
        .split('\0\0')
        .map((record) => {
            const fields = record.split('\0').slice(1);
            return {
                path: normalize(record.slice('worktree '.length, record.indexOf('\0'))),
                ref: fields.find((field) => field.startsWith('branch '))?.slice('branch '.length),
                tip: fields.find((field) => field.startsWith('HEAD '))?.slice('HEAD '.length),
                detached: fields.includes('detached'),
                locked: fields.some((field) => field === 'locked' || field.startsWith('locked ')),
            };
        });
    return { primary, registrations };
}

function managedPath(primary: string, slug: string): string {
    return join(`${primary}.worktrees`, slug);
}

function managedPaths(
    primary: string,
    registrations: WorktreeRegistration[],
    slug: string,
): string[] {
    return [
        managedPath(primary, slug),
        ...registrations.map(({ path }) => join(path, worktreeDirectory, slug)),
    ];
}

function managedWorktrees(
    primary: string,
    registrations: WorktreeRegistration[],
): ManagedWorktree[] {
    return registrations.flatMap(({ path, ref, tip }) => {
        const branch = ref?.slice('refs/heads/'.length) ?? '';
        const slug = branch.slice(workPrefix.length);
        return isWorkBranch(branch) &&
            slug !== '' &&
            Text.slugify(slug) === slug &&
            managedPaths(primary, registrations, slug).includes(path) &&
            tip
            ? [{ path, slug, branch, tip }]
            : [];
    });
}

export async function getWorkMergeContext(
    cwd: string,
    signal: AbortSignal,
    environment?: Record<string, string>,
): Promise<{
    onMain: boolean;
    mainPath?: string;
    current?: ManagedWorktree;
    candidates: ManagedWorktree[];
}> {
    await requireWorkingTree(cwd, signal, 'Merging work', environment);
    const [root, ref, { primary, registrations }] = await Promise.all([
        checkoutRoot(cwd, signal, environment),
        git(cwd, signal, ['symbolic-ref', '--quiet', 'HEAD'], 'allow-missing', environment),
        worktreeRegistrations(cwd, signal, environment),
    ]);
    const candidates = managedWorktrees(primary, registrations);
    return {
        onMain: ref === mainBranchRef,
        mainPath: registrations.find((registration) => registration.ref === mainBranchRef)?.path,
        current: candidates.find(
            ({ path, branch }) => path === root && `refs/heads/${branch}` === ref,
        ),
        candidates,
    };
}

/** Finds the active project-local worktree when it belongs to the project checkout. */
export async function getManagedProjectWorktree(
    project: string,
    cwd: string,
    signal: AbortSignal,
): Promise<string | undefined> {
    const parent = `${join(project, worktreeDirectory)}${SEPARATOR}`;
    if (!cwd.startsWith(parent)) {
        return undefined;
    }

    try {
        const environment = await gitCheckoutEnvironment(cwd, signal);
        const projectPath = normalize(await Deno.realPath(project));
        const path = await checkoutRoot(cwd, signal, environment);
        const slug = basename(path);
        if (dirname(path) !== join(projectPath, worktreeDirectory) || Text.slugify(slug) !== slug) {
            return undefined;
        }

        const { registrations } = await worktreeRegistrations(path, signal, environment);
        const registration = registrations.find((entry) => entry.path === path);
        const managed = registration?.detached
            ? (await git(
                  path,
                  signal,
                  ['config', '--worktree', '--type=bool', '--get', 'core.sparseCheckout'],
                  'allow-missing',
                  environment,
              )) === 'true'
            : registration?.ref === `refs/heads/${workPrefix}${slug}`;
        if (!managed) {
            return undefined;
        }

        const [projectTop, projectCommonDir, worktreeCommonDir] = await Promise.all([
            checkoutRoot(projectPath, signal, environment),
            git(projectPath, signal, commonDirArguments, undefined, environment),
            git(path, signal, commonDirArguments, undefined, environment),
        ]);
        if (projectTop === projectPath && projectCommonDir === worktreeCommonDir) {
            return join(project, worktreeDirectory, slug);
        }
    } catch {
        // A non-Git directory or stale registration has no shared worktree relationship.
        signal.throwIfAborted();
    }
    return undefined;
}

export function workMergeSlugArgument(slug: string): string {
    return slug.startsWith('-') ? `-- ${slug}` : slug;
}

async function requireCleanWorkingTree(
    cwd: string,
    signal: AbortSignal,
    operation: string,
    environment?: Record<string, string>,
): Promise<void> {
    const changes = await git(
        cwd,
        signal,
        ['status', '--porcelain=v1', '--untracked-files=normal', '--ignore-submodules=none'],
        undefined,
        environment,
    );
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
    directory: string,
    workName: string,
    options: WorkStartOptions,
    signal: AbortSignal,
): Promise<WorkStartResult> {
    await requireWorkingTree(directory, signal, 'Starting work');
    const slug = Text.slugify(workName);
    if (slug === '') {
        throw new Error('The work name normalizes to an empty slug.');
    }
    const cwd = await checkoutRoot(directory, signal);
    const branch = `${workPrefix}${slug}`;
    if (options.mode === 'linked') {
        return await startLinkedWork(cwd, branch, slug, options, signal);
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
    await requireNewWorkBranch(cwd, branch, signal);
    await requireCleanWorkingTree(cwd, signal, 'Starting work');

    await git(
        cwd,
        signal,
        ['switch', '--create', branch, '--track=direct', branchRef],
        'allow-stderr',
    );
    return { branch, path: cwd };
}

async function requireNewWorkBranch(
    cwd: string,
    branch: string,
    signal: AbortSignal,
): Promise<void> {
    const existing = await git(
        cwd,
        signal,
        ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`],
        'allow-missing',
    );
    if (existing !== null) {
        throw new Error(`Branch "${branch}" already exists.`);
    }
}

async function startLinkedWork(
    cwd: string,
    branch: string,
    slug: string,
    { carry, projectRoot }: Extract<WorkStartOptions, { mode: 'linked' }>,
    signal: AbortSignal,
): Promise<WorkStartResult> {
    const main = await git(
        cwd,
        signal,
        ['rev-parse', '--verify', '--quiet', `${mainBranchRef}^{commit}`],
        'allow-missing',
    );
    if (main === null) {
        throw new Error('Starting linked work requires a committed local main branch.');
    }
    await requireNewWorkBranch(cwd, branch, signal);
    const shouldCarry =
        typeof carry === 'boolean'
            ? carry
            : (await git(cwd, signal, [
                  'status',
                  '--porcelain=v1',
                  '-z',
                  '--untracked-files=normal',
                  '--ignore-submodules=none',
                  ...carryPathspec,
              ])) !== '' && carry();
    const pending = shouldCarry ? await readPendingWork(cwd, signal) : null;
    const environment = await gitCheckoutEnvironment(cwd, signal);
    const project = await resolveStartProject(cwd, projectRoot, environment, signal);
    const path = join(project, worktreeDirectory, slug);

    await prepareWorktreeDirectory(project, main, environment, signal);
    // Reserve the destination since Git accepts an existing empty directory.
    await Deno.mkdir(path).catch((error: unknown) => {
        throw new Error(`Worktree destination "${path}" must be unoccupied and writable.`, {
            cause: error,
        });
    });

    try {
        await git(
            cwd,
            signal,
            [
                'worktree',
                'add',
                '--no-checkout',
                '--track',
                '-b',
                branch,
                '--',
                path,
                mainBranchRef,
            ],
            'allow-stderr',
            environment,
        );
        await git(
            path,
            signal,
            ['sparse-checkout', 'set', '--no-cone', '/*', '!/.coderail/'],
            'allow-stderr',
            environment,
        );
        await git(path, signal, ['checkout', branch], 'allow-stderr', environment);
        if (pending !== null) {
            await applyPendingWork(path, pending, environment, signal);
        }
    } catch (error) {
        throw new Error(
            `Could not finish starting linked work on "${branch}" at "${path}". ` +
                'Inspect that path and branch for retained work before retrying.',
            { cause: error },
        );
    }
    return { branch, path };
}

async function resolveStartProject(
    cwd: string,
    projectRoot: string | undefined,
    environment: Record<string, string>,
    signal: AbortSignal,
): Promise<string> {
    const { primary, registrations } = await worktreeRegistrations(cwd, signal);
    const commonDir = await git(cwd, signal, commonDirArguments, undefined, environment);
    for (const candidate of [projectRoot, primary]) {
        if (candidate === undefined) {
            continue;
        }
        try {
            const path = normalize(await Deno.realPath(candidate));
            if (
                registrations.some((registration) => registration.path === path) &&
                (await checkoutRoot(path, signal, environment)) === path &&
                (await git(path, signal, commonDirArguments, undefined, environment)) === commonDir
            ) {
                return path;
            }
        } catch {
            // Stale registrations and bare repositories may have no working tree at this path.
            signal.throwIfAborted();
        }
    }
    return cwd;
}

async function prepareWorktreeDirectory(
    project: string,
    main: string,
    environment: Record<string, string>,
    signal: AbortSignal,
): Promise<void> {
    const parent = join(project, worktreeDirectory);
    for (const directory of [dirname(parent), parent]) {
        if ((await pathExists(directory)) && !(await Deno.lstat(directory)).isDirectory) {
            throw new Error(`Worktree parent "${directory}" is not a directory.`);
        }
    }

    const current = await git(
        project,
        signal,
        ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', worktreeDirectory],
        undefined,
        environment,
    );
    const committed = await git(
        project,
        signal,
        ['ls-tree', '-r', '--name-only', '-z', main, '--', worktreeDirectory],
        undefined,
        environment,
    );
    if (current !== '' || committed !== '') {
        throw new Error(`Worktree directory "${parent}" contains tracked or unignored content.`);
    }

    const isIgnored = () =>
        git(
            project,
            signal,
            ['check-ignore', '--quiet', '--', `${worktreeDirectory}/`],
            'allow-missing',
            environment,
        );
    if ((await isIgnored()) === null) {
        const exclude = await git(
            project,
            signal,
            ['rev-parse', '--path-format=absolute', '--git-path', 'info/exclude'],
            undefined,
            environment,
        );
        await Deno.mkdir(dirname(exclude), { recursive: true });
        await Deno.writeTextFile(exclude, `\n/${worktreeDirectory}/\n`, { append: true });
        if ((await isIgnored()) === null) {
            throw new Error(`Git ignore rules must exclude the worktree directory "${parent}".`);
        }
    }
    await Deno.mkdir(parent, { recursive: true });
}

type UntrackedWorkFile = { path: string } & (
    | { contents: Uint8Array; mode: number | null }
    | { link: string }
);

type PendingWork = {
    patches: { bytes: Uint8Array; staged: boolean }[];
    intentToAdd: string[];
    untracked: UntrackedWorkFile[];
};

async function readPendingWork(cwd: string, signal: AbortSignal): Promise<PendingWork> {
    const status = await git(cwd, signal, [
        'status',
        '--porcelain=v2',
        '-z',
        '--no-renames',
        '--untracked-files=no',
        '--ignore-submodules=none',
        ...carryPathspec,
    ]);
    const intentToAdd: string[] = [];
    for (const entry of status.split('\0')) {
        if (entry.startsWith('u ')) {
            throw new Error('Resolve pending merge conflicts before carrying changes.');
        }
        const submodule = /^1 .[^.] S... (?:\S+ ){5}(.+)$/s.exec(entry);
        if (submodule !== null) {
            throw new Error(`Cannot carry unstaged changes in submodule "${submodule[1]}".`);
        }
        const intent = /^1 \.A \S+ (?:\S+ ){5}(.+)$/s.exec(entry);
        if (intent?.[1] !== undefined) {
            intentToAdd.push(intent[1]);
        }
    }
    const diff = [
        'diff',
        '--binary',
        '--full-index',
        '--no-renames',
        '--no-color',
        '--no-ext-diff',
        '--no-textconv',
        '--no-relative',
        '--src-prefix=a/',
        '--dst-prefix=b/',
        '--submodule=short',
        '--ignore-submodules=none',
        '--ita-invisible-in-index',
    ];
    const patches: { bytes: Uint8Array; staged: boolean }[] = [];
    for (const staged of [true, false]) {
        const args = staged ? [...diff, '--cached', ...carryPathspec] : [...diff, ...carryPathspec];
        const bytes = await gitOutput(cwd, signal, args, 'allow-stderr');
        if (bytes.length > 0) {
            patches.push({ bytes, staged });
        }
    }
    const paths = await git(cwd, signal, [
        'ls-files',
        '--others',
        '--exclude-standard',
        '-z',
        ...carryPathspec,
    ]);
    const untracked: UntrackedWorkFile[] = [];
    for (const path of paths.split('\0').filter(Boolean)) {
        signal.throwIfAborted();
        const source = join(cwd, path);
        const info = await Deno.lstat(source);
        if (info.isSymlink) {
            untracked.push({ path, link: await Deno.readLink(source) });
        } else if (info.isFile) {
            untracked.push({ path, mode: info.mode, contents: await Deno.readFile(source) });
        } else {
            throw new Error(`Cannot carry untracked path "${path}". Expected a file or symlink.`);
        }
    }
    return { patches, intentToAdd, untracked };
}

async function applyPendingWork(
    cwd: string,
    pending: PendingWork,
    environment: Record<string, string>,
    signal: AbortSignal,
): Promise<void> {
    for (const { bytes, staged } of pending.patches) {
        const file = await Deno.makeTempFile();
        try {
            await Deno.writeFile(file, bytes);
            const index = staged ? ['--index'] : [];
            await git(
                cwd,
                signal,
                ['apply', '--whitespace=nowarn', ...index, '--', file],
                'allow-stderr',
                environment,
            );
        } finally {
            await Deno.remove(file);
        }
    }
    if (pending.intentToAdd.length > 0) {
        await git(
            cwd,
            signal,
            [
                '--literal-pathspecs',
                'add',
                '--intent-to-add',
                '--force',
                '--',
                ...pending.intentToAdd,
            ],
            'allow-stderr',
            environment,
        );
    }
    for (const file of pending.untracked) {
        signal.throwIfAborted();
        await writeUntrackedWorkFile(cwd, file);
    }
    for (const { path } of pending.untracked) {
        const ignored = await git(
            cwd,
            signal,
            ['check-ignore', '--quiet', '--', `./${path}`],
            'allow-missing',
            environment,
        );
        if (ignored !== null) {
            throw new Error(`Carried file "${path}" is ignored in the new checkout.`);
        }
    }
}

async function writeUntrackedWorkFile(cwd: string, file: UntrackedWorkFile): Promise<void> {
    const target = join(cwd, file.path);
    const parent = relative(cwd, dirname(target));
    let directory = cwd;
    for (const part of parent.split(SEPARATOR).filter(Boolean)) {
        directory = join(directory, part);
        await Deno.mkdir(directory, { recursive: true });
        if (!(await Deno.lstat(directory)).isDirectory) {
            throw new Error(
                `Cannot carry "${file.path}" through "${directory}". Expected a directory.`,
            );
        }
    }
    if ('link' in file) {
        await Deno.symlink(file.link, target);
    } else {
        await Deno.writeFile(target, file.contents, {
            createNew: true,
            mode: file.mode ?? undefined,
        });
    }
}

async function branchTip(
    cwd: string,
    signal: AbortSignal,
    ref: string,
    environment?: Record<string, string>,
): Promise<string | null> {
    const refs = await git(
        cwd,
        signal,
        ['for-each-ref', '--format=%(refname) %(objectname)', ref],
        undefined,
        environment,
    );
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

async function branchInUse(
    cwd: string,
    signal: AbortSignal,
    ref: string,
    environment?: Record<string, string>,
): Promise<boolean> {
    const listing = await git(
        cwd,
        signal,
        ['worktree', 'list', '--porcelain', '-z'],
        undefined,
        environment,
    );
    const fields = listing.split('\0');
    if (fields.includes(`branch ${ref}`)) {
        return true;
    }
    if (!fields.includes('detached')) {
        return false;
    }

    // A rebase or bisect can reserve a branch while the worktree has detached HEAD.
    const commonDir = await git(cwd, signal, commonDirArguments, undefined, environment);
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
    environment?: Record<string, string>,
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
            environment,
        )) !== null
    );
}

async function fetchMain(
    cwd: string,
    signal: AbortSignal,
    source: string,
    environment?: Record<string, string>,
): Promise<string> {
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
        environment,
    );
    return await git(
        cwd,
        signal,
        ['show-ref', '--verify', '--hash', originMainRef],
        undefined,
        environment,
    );
}

async function remoteBranchTip(
    cwd: string,
    signal: AbortSignal,
    source: string,
    ref: string,
    environment?: Record<string, string>,
): Promise<string | undefined> {
    const refs = await git(
        cwd,
        signal,
        ['ls-remote', '--refs', '--', source, ref],
        'allow-stderr',
        environment,
    );
    return refs
        .split('\n')
        .map((entry) => entry.split('\t'))
        .find(([, name]) => name === ref)?.[0];
}

async function pathExists(path: string): Promise<boolean> {
    try {
        await Deno.lstat(path);
        return true;
    } catch (error) {
        if (error instanceof Deno.errors.NotFound) {
            return false;
        }
        throw error;
    }
}

async function requireVisibleWorktreeChanges(
    cwd: string,
    signal: AbortSignal,
    environment?: Record<string, string>,
): Promise<void> {
    const index = await git(
        cwd,
        signal,
        ['ls-files', '-v', '-z', '--cached'],
        undefined,
        environment,
    );
    const hidden = [];
    for (const entry of index.split('\0').slice(0, -1)) {
        const path = entry.slice(2);
        // Sparse entries are safe when we can verify they are absent from disk.
        if (
            /^[a-z] /.test(entry) ||
            (entry.startsWith('S ') && (/\uFFFD/.test(path) || (await pathExists(join(cwd, path)))))
        ) {
            hidden.push(JSON.stringify(path));
        }
    }
    if (hidden.length > 0) {
        throw new Error(
            `Worktree "${cwd}" has files hidden from Git status by index flags:\n${hidden.join('\n')}\n` +
                'Inspect and save any edits, then clear the assume-unchanged or skip-worktree flags for these files before retrying.',
        );
    }
}

function pathsOverlap(first: string, second: string): boolean {
    return first === second || first.startsWith(`${second}/`) || second.startsWith(`${first}/`);
}

async function ignoredUpdateCollision(
    cwd: string,
    signal: AbortSignal,
    ignored: string,
    incoming: string[],
    environment: Record<string, string>,
): Promise<string | undefined> {
    const directory = ignored.endsWith('/');
    const path = directory ? ignored.slice(0, -1) : ignored;
    const overlap = incoming.find((file) => pathsOverlap(file, path));
    if (overlap === undefined || !directory) {
        return overlap;
    }
    // Status collapses an ignored directory. Look at its files so an unrelated ignored sibling
    // does not prevent an incoming update that adds a different file in the same directory.
    const files = (
        await git(
            cwd,
            signal,
            ['--literal-pathspecs', 'ls-files', '--others', '-z', '--', path],
            undefined,
            environment,
        )
    )
        .split('\0')
        .slice(0, -1);
    return incoming.find((file) =>
        files.some((entry) => pathsOverlap(file, entry.replace(/\/$/, ''))),
    );
}

async function requirePreservingLinkedMainUpdate(
    cwd: string,
    signal: AbortSignal,
    expectedTip: string,
    target: string,
    environment: Record<string, string>,
): Promise<void> {
    await requireNoWorktreeOperation(cwd, signal, environment);
    await requireVisibleWorktreeChanges(cwd, signal, environment);
    const status = (
        await git(
            cwd,
            signal,
            [
                'status',
                '--porcelain=v2',
                '--branch',
                '--no-ahead-behind',
                '--no-renames',
                '-z',
                '--untracked-files=normal',
                '--ignored=matching',
                '--ignore-submodules=none',
            ],
            undefined,
            environment,
        )
    )
        .slice(0, -1)
        .split('\0');
    if (!status.includes('# branch.head main')) {
        throw new Error('The invoking checkout is no longer on local main.');
    }
    if (!status.includes(`# branch.oid ${expectedTip}`)) {
        throw new Error('The local main tip changed. Inspect it before retrying.');
    }
    const incoming = (
        await git(
            cwd,
            signal,
            [
                'diff',
                '--name-only',
                '--no-renames',
                '--ignore-submodules=none',
                '-z',
                expectedTip,
                target,
                '--',
            ],
            undefined,
            environment,
        )
    )
        .split('\0')
        .slice(0, -1);
    const incomingPaths = new Set(incoming);
    for (const entry of status) {
        let collision: string | undefined;
        if (entry.startsWith('1 ')) {
            const path = entry.split(' ').slice(8).join(' ');
            if (incomingPaths.has(path)) {
                collision = path;
            }
        } else if (entry.startsWith('u ')) {
            collision = entry.split(' ').slice(10).join(' ');
        } else if (entry.startsWith('! ')) {
            collision = await ignoredUpdateCollision(
                cwd,
                signal,
                entry.slice(2),
                incoming,
                environment,
            );
        }
        if (collision !== undefined) {
            throw new Error(
                `Pending changes in local main at ${JSON.stringify(collision)} would be affected by the fast-forward.`,
            );
        }
    }
    // Git's two-tree update catches working tree and index collisions, including file/directory
    // conflicts, without writing either. The checks above also protect ignored paths and staged
    // changes that already match the incoming commit and would otherwise stop being staged.
    await git(
        cwd,
        signal,
        ['read-tree', '-n', '-m', '-u', expectedTip, target],
        undefined,
        environment,
    );
}

async function validateManagedWorktree(
    cwd: string,
    signal: AbortSignal,
    recovery: WorkMergeRecovery,
    // Undefined discovers a checkout on retry. Null preserves a confirmed absence.
    expectedPath: string | null | undefined,
    environment: Record<string, string>,
    allowRemoved: boolean,
): Promise<WorktreeRegistration | undefined> {
    const { primary, registrations } = await worktreeRegistrations(cwd, signal, environment);
    const paths = managedPaths(primary, registrations, recovery.slug);
    const ref = `refs/heads/${workPrefix}${recovery.slug}`;
    const matches = registrations.filter(
        (entry) => entry.ref === ref && paths.includes(entry.path),
    );
    const [registration] = matches;
    if (matches.length > 1) {
        throw new Error(`Multiple managed worktrees are registered for "${recovery.slug}".`);
    }
    if (registration === undefined) {
        if (allowRemoved) {
            for (const path of paths) {
                if (
                    registrations.some((entry) => entry.path === path) ||
                    (await pathExists(path))
                ) {
                    throw changedWorktree(path);
                }
            }
            return undefined;
        }
        throw new Error(
            `The selected worktree for "${recovery.slug}" changed. Check its registered path and branch.`,
        );
    }
    const { path } = registration;
    if (
        (expectedPath !== undefined && expectedPath !== path) ||
        registration.tip !== recovery.expectedTip ||
        (await checkoutRoot(path, signal, environment)) !== path ||
        (await git(
            path,
            signal,
            ['rev-parse', '--path-format=absolute', '--git-common-dir'],
            undefined,
            environment,
        )) !==
            (await git(
                cwd,
                signal,
                ['rev-parse', '--path-format=absolute', '--git-common-dir'],
                undefined,
                environment,
            )) ||
        (await git(
            path,
            signal,
            ['symbolic-ref', '--quiet', 'HEAD'],
            'allow-missing',
            environment,
        )) !== ref ||
        (await git(path, signal, ['rev-parse', '--verify', 'HEAD'], undefined, environment)) !==
            recovery.expectedTip
    ) {
        throw changedWorktree(path);
    }
    return registration;
}

function changedWorktree(path: string): Error {
    return new Error(
        `The selected worktree at "${path}" changed. Inspect its path, branch and tip.`,
    );
}

async function currentWorkRecovery(
    cwd: string,
    signal: AbortSignal,
    recovery: WorkMergeRecovery,
    environment: Record<string, string>,
): Promise<WorkMergeRecovery> {
    try {
        const { primary, registrations } = await worktreeRegistrations(cwd, signal, environment);
        const [candidate, duplicate] = managedWorktrees(primary, registrations).filter(
            ({ slug }) => slug === recovery.slug,
        );
        if (candidate !== undefined && duplicate === undefined) {
            return { ...recovery, path: candidate.path };
        }
    } catch {
        // A failed lookup must not mask the error that interrupted finalization.
    }
    return recovery;
}

async function requireNoWorktreeOperation(
    path: string,
    signal: AbortSignal,
    environment?: Record<string, string>,
): Promise<void> {
    const dir = await git(
        path,
        signal,
        ['rev-parse', '--absolute-git-dir'],
        undefined,
        environment,
    );
    const operations = [
        'MERGE_HEAD',
        'CHERRY_PICK_HEAD',
        'REVERT_HEAD',
        'BISECT_START',
        'rebase-apply',
        'rebase-merge',
        'sequencer',
    ];
    for (const operation of operations) {
        if (await pathExists(join(dir, operation))) {
            throw new Error(`Worktree "${path}" has an active Git operation (${operation}).`);
        }
    }
}

async function removeManagedWorktree(
    cwd: string,
    signal: AbortSignal,
    worktree: WorktreeRegistration,
    environment: Record<string, string>,
): Promise<void> {
    const { path, locked } = worktree;
    if (locked) {
        throw new Error(`Worktree "${path}" is locked.`);
    }
    await requireNoWorktreeOperation(path, signal, environment);
    await requireVisibleWorktreeChanges(path, signal, environment);
    const changes = await git(
        path,
        signal,
        [
            'status',
            '--porcelain=v1',
            '--ignored=matching',
            '--untracked-files=normal',
            '--ignore-submodules=none',
        ],
        undefined,
        environment,
    );
    if (changes !== '') {
        throw new Error(`Worktree "${path}" has changes or ignored files:\n${changes}`);
    }
    await git(cwd, signal, ['worktree', 'remove', '--', path], 'allow-stderr', environment);
}

type WorkMergeRemote = {
    read: string;
    push: string;
    environment?: Record<string, string>;
};

function pinWorkMergeRemote(url: string, environment?: Record<string, string>): WorkMergeRemote {
    // Git rewrites a destination once. Bind a unique URL to the effective push URL so neither
    // a later change to origin nor a second insteadOf/pushInsteadOf rule can redirect it.
    const pinned = `coderail-pinned:${crypto.randomUUID()}`;
    const config = { ...(environment ?? Deno.env.toObject()) };
    const count = Number(config.GIT_CONFIG_COUNT ?? 0);
    config.GIT_CONFIG_COUNT = String(count + 2);
    config[`GIT_CONFIG_KEY_${count}`] = `url.${url}.insteadOf`;
    config[`GIT_CONFIG_VALUE_${count}`] = pinned;
    config[`GIT_CONFIG_KEY_${count + 1}`] = `url.${url}.pushInsteadOf`;
    config[`GIT_CONFIG_VALUE_${count + 1}`] = pinned;
    return { read: pinned, push: pinned, environment: config };
}

type RebaseWorkOptions = {
    cwd: string;
    signal: AbortSignal;
    environment?: Record<string, string>;
    linked?: LinkedMerge;
    workRef: string;
    workTip: string;
    localMain: string;
    remoteMain: string;
    publishedWork?: string;
    pushUrl: string;
    approve: WorkRebaseApproval;
    reason: string;
};

async function requireSafeRebaseFiles(
    cwd: string,
    signal: AbortSignal,
    target: string,
    workTip: string,
    environment?: Record<string, string>,
): Promise<void> {
    const ignored = await git(
        cwd,
        signal,
        ['ls-files', '--others', '--ignored', '--exclude-standard', '-z'],
        undefined,
        environment,
    );
    if (ignored === '') {
        return;
    }

    // Checkout of the new base and replay of intermediate commits can each overwrite ignored files.
    const diffPaths = ['--name-only', '--no-renames', '-z'];
    const [baseChanges, replayChanges] = await Promise.all([
        git(cwd, signal, ['diff', ...diffPaths, workTip, target, '--'], undefined, environment),
        git(
            cwd,
            signal,
            [
                'log',
                '--format=',
                '--diff-merges=first-parent',
                ...diffPaths,
                `${target}..${workTip}`,
                '--',
            ],
            undefined,
            environment,
        ),
    ]);
    const affected = (baseChanges + replayChanges).split('\0').slice(0, -1);
    const collision = ignored
        .split('\0')
        .slice(0, -1)
        .find((path) => affected.some((file) => pathsOverlap(path, file)));
    if (collision !== undefined) {
        throw new Error(
            `Rebasing work could overwrite the ignored path ${JSON.stringify(collision)} in "${cwd}". Move it out of the checkout before retrying.`,
        );
    }
}

async function rebaseWork({
    cwd,
    signal,
    environment,
    linked,
    workRef,
    workTip,
    localMain,
    remoteMain,
    publishedWork,
    pushUrl,
    approve,
    reason,
}: RebaseWorkOptions): Promise<WorkRebaseResult | { tip: string; remote: WorkMergeRemote }> {
    const remoteIsLatest = await isAncestor(cwd, signal, localMain, remoteMain, environment);
    if (!remoteIsLatest && !(await isAncestor(cwd, signal, remoteMain, localMain, environment))) {
        throw new Error('Local main and origin/main have diverged. Reconcile them before merging.');
    }
    const target = remoteIsLatest ? remoteMain : localMain;
    const remote = pinWorkMergeRemote(pushUrl, environment);
    const workEnvironment = linked?.environment ?? environment;
    const requireCheckout = async (tip: string): Promise<string> => {
        const path =
            linked === undefined
                ? cwd
                : (
                      await validateManagedWorktree(
                          cwd,
                          signal,
                          { ...linked.recovery, expectedTip: tip },
                          linked.expectedPath,
                          linked.environment,
                          false,
                      )
                  )?.path;
        if (
            path === undefined ||
            (await git(
                path,
                signal,
                ['symbolic-ref', '--quiet', 'HEAD'],
                'allow-missing',
                workEnvironment,
            )) !== workRef ||
            (await git(
                path,
                signal,
                ['rev-parse', '--verify', 'HEAD'],
                undefined,
                workEnvironment,
            )) !== tip
        ) {
            throw new Error('The work checkout or branch tip changed. Inspect it before retrying.');
        }
        if (linked === undefined && (await branchInUse(cwd, signal, mainBranchRef, environment))) {
            throw new Error(
                'Local main is now checked out or reserved by a Git operation. Free that branch before retrying.',
            );
        }
        await requireNoWorktreeOperation(path, signal, workEnvironment);
        await requireVisibleWorktreeChanges(path, signal, workEnvironment);
        await requireCleanWorkingTree(path, signal, 'Rebasing work', workEnvironment);
        return path;
    };
    const commonDir = await git(cwd, signal, commonDirArguments, undefined, environment);
    const requireTarget = async (): Promise<void> => {
        const currentPushUrl = await git(
            cwd,
            signal,
            ['remote', 'get-url', '--push', '--all', 'origin'],
            undefined,
            environment,
        );
        if (
            currentPushUrl !== pushUrl ||
            (await git(cwd, signal, commonDirArguments, undefined, environment)) !== commonDir ||
            (await branchTip(cwd, signal, mainBranchRef, environment)) !== localMain ||
            (await fetchMain(cwd, signal, remote.read, remote.environment)) !== remoteMain
        ) {
            throw new Error(
                'Main or the origin push destination changed. Inspect it before retrying.',
            );
        }
    };
    const checkout = await requireCheckout(workTip);
    const plan: WorkRebasePlan = {
        branch: workRef.slice('refs/heads/'.length),
        checkout,
        target,
        targetName: remoteIsLatest ? 'origin/main' : 'local main',
        publishedTip: publishedWork,
    };
    if (!approve(plan)) {
        throw new Error(
            `${reason} Rebase was not approved. Review the plan and rerun with --yes to proceed.`,
        );
    }
    await requireTarget();
    if (
        (await remoteBranchTip(cwd, signal, remote.read, workRef, remote.environment)) !==
        publishedWork
    ) {
        throw new Error(
            'The published work branch changed during approval. Reconcile its tip before retrying.',
        );
    }
    if (linked !== undefined) {
        await requirePreservingLinkedMainUpdate(cwd, signal, localMain, target, linked.environment);
    }
    await requireSafeRebaseFiles(checkout, signal, target, workTip, workEnvironment);
    await requireCheckout(workTip);
    try {
        await git(
            checkout,
            signal,
            [
                '-c',
                'core.useReplaceRefs=false',
                '-c',
                'rebase.updateRefs=false',
                'rebase',
                '--no-autostash',
                '--no-fork-point',
                '--rebase-merges',
                target,
            ],
            'allow-stderr',
            workEnvironment,
        );
    } catch (error) {
        return {
            branch: plan.branch,
            mainCommit: null,
            complete: false,
            rebase: { plan, stage: 'rebase' },
            error,
        };
    }
    const rebased = await git(
        checkout,
        signal,
        ['rev-parse', '--verify', 'HEAD'],
        undefined,
        workEnvironment,
    );
    await requireTarget();
    await requireCheckout(rebased);
    if (!(await isAncestor(cwd, signal, target, rebased, environment))) {
        throw new Error(
            'The rebased work tip does not contain the approved main commit. Inspect the work branch.',
        );
    }
    if (publishedWork === undefined) {
        if (
            (await remoteBranchTip(cwd, signal, remote.read, workRef, remote.environment)) !==
            undefined
        ) {
            throw new Error(
                'The work branch was published during rebase. Reconcile its tip before merging.',
            );
        }
        return { tip: rebased, remote };
    }
    // Publishing the work ref leaves main untouched. The reviewed rerun preflights its new tip.
    try {
        await git(
            cwd,
            signal,
            [
                ...safePush,
                `--force-with-lease=${workRef}:${publishedWork}`,
                remote.push,
                `${rebased}:${workRef}`,
            ],
            'allow-stderr',
            remote.environment,
        );
        if (
            (await remoteBranchTip(cwd, signal, remote.read, workRef, remote.environment)) !==
            rebased
        ) {
            throw new Error('The published work tip changed during the guarded push.');
        }
    } catch (error) {
        return {
            branch: plan.branch,
            mainCommit: null,
            complete: false,
            rebase: { plan, stage: 'push' },
            error,
        };
    }
    return { branch: plan.branch, mainCommit: null, complete: false, reviewCommit: rebased };
}

export async function mergeWork(
    directory: string,
    signal: AbortSignal,
    selection?: WorkMergeSelection,
    environment?: Record<string, string>,
    approveRebase?: WorkRebaseApproval,
): Promise<WorkMergeResult> {
    await requireWorkingTree(directory, signal, 'Merging work', environment);
    const cwd = await checkoutRoot(directory, signal, environment);
    const currentRef = await git(
        cwd,
        signal,
        ['symbolic-ref', '--quiet', 'HEAD'],
        'allow-missing',
        environment,
    );
    const cleanup = selection !== undefined && 'expectedTip' in selection;
    const workRef =
        selection === undefined ? currentRef : `refs/heads/${workPrefix}${selection.slug}`;
    if (workRef === null || !workRef.startsWith(`refs/heads/${workPrefix}`)) {
        throw new Error('Merging work requires a checked-out coderail work branch.');
    }
    const branch = workRef.slice('refs/heads/'.length);
    let localWorkTip = await branchTip(cwd, signal, workRef, environment);
    let workTip = cleanup ? selection.expectedTip : localWorkTip;
    if (workTip === null) {
        throw new Error('Merging work requires at least one commit on the current work branch.');
    }
    let linked: LinkedMerge | undefined;
    if (selection !== undefined) {
        if (currentRef !== mainBranchRef) {
            throw new Error('Merging linked work requires a checkout on local main.');
        }
        const linkedEnvironment = environment ?? (await gitCheckoutEnvironment(cwd, signal));
        const { primary, registrations } = await worktreeRegistrations(
            cwd,
            signal,
            linkedEnvironment,
        );
        if (selection.slug === '' || Text.slugify(selection.slug) !== selection.slug) {
            throw new Error('Specify a valid Coderail work slug.');
        }
        if (
            cleanup
                ? localWorkTip !== null && localWorkTip !== workTip
                : !managedPaths(primary, registrations, selection.slug).includes(selection.path) ||
                  selection.tip !== workTip
        ) {
            throw new Error(
                `The selected work branch "${branch}" changed. Inspect its path, branch and tip.`,
            );
        }
        linked = {
            recovery: { slug: selection.slug, expectedTip: workTip },
            environment: linkedEnvironment,
            expectedPath: cleanup ? undefined : selection.path,
        };
    } else {
        const { current, mainPath } = await getWorkMergeContext(cwd, signal, environment);
        if (current !== undefined) {
            const destination =
                mainPath === undefined ? 'from a checkout on local main' : `from "${mainPath}"`;
            throw new Error(
                `Run "cr work merge ${workMergeSlugArgument(current.slug)}" ${destination}.`,
            );
        }
        await requireCleanWorkingTree(cwd, signal, 'Merging work', environment);
    }

    const localMain = await branchTip(cwd, signal, mainBranchRef, environment);
    if (localMain === null) {
        throw new Error('Merging work requires a local main branch.');
    }
    if (linked === undefined && (await branchInUse(cwd, signal, mainBranchRef, environment))) {
        throw new Error(
            'Local main is checked out in another worktree or reserved by a Git operation. Free that branch first.',
        );
    }

    const pushUrls = await git(
        cwd,
        signal,
        ['remote', 'get-url', '--push', '--all', 'origin'],
        undefined,
        environment,
    );
    if (pushUrls.includes('\n')) {
        throw new Error('Merging work requires origin to have a single push destination.');
    }
    const fetchUrl = await git(
        cwd,
        signal,
        ['remote', 'get-url', 'origin'],
        undefined,
        environment,
    );
    // Read the same repository that will receive the main update and work branch deletion.
    let remote: WorkMergeRemote = {
        read: pushUrls === fetchUrl ? 'origin' : pushUrls,
        push: 'origin',
        environment,
    };
    const remoteMain = await fetchMain(cwd, signal, remote.read, remote.environment);
    const publishedWork = await remoteBranchTip(
        cwd,
        signal,
        remote.read,
        workRef,
        remote.environment,
    );
    if (publishedWork !== undefined && publishedWork !== workTip) {
        throw new Error(
            `The published work branch "${branch}" differs from the local branch. Reconcile their tips first.`,
        );
    }

    const integrated = await isAncestor(cwd, signal, workTip, remoteMain, environment);
    if (cleanup && !integrated) {
        throw new Error(
            'The expected work tip is not integrated into origin/main. Check the published commit before retrying cleanup.',
        );
    }
    const reason =
        !integrated && !(await isAncestor(cwd, signal, remoteMain, workTip, environment))
            ? 'Origin main cannot fast-forward to the work tip.'
            : !(await isAncestor(
                    cwd,
                    signal,
                    localMain,
                    integrated ? remoteMain : workTip,
                    environment,
                ))
              ? 'Local main contains commits outside the intended result.'
              : undefined;
    if (reason !== undefined) {
        if (integrated || approveRebase === undefined) {
            throw new Error(`${reason} Reconcile the main and work histories before retrying.`);
        }
        const rebase = await rebaseWork({
            cwd,
            signal,
            environment,
            linked,
            workRef,
            workTip,
            localMain,
            remoteMain,
            publishedWork,
            pushUrl: pushUrls,
            approve: approveRebase,
            reason,
        });
        if (!('tip' in rebase)) {
            return rebase;
        }
        remote = rebase.remote;
        workTip = rebase.tip;
        localWorkTip = workTip;
        if (linked !== undefined) {
            linked.recovery.expectedTip = workTip;
        }
    }
    const intendedMain = integrated ? remoteMain : workTip;
    if (linked !== undefined) {
        const selected = await validateManagedWorktree(
            cwd,
            signal,
            linked.recovery,
            linked.expectedPath,
            linked.environment,
            cleanup,
        );
        linked.expectedPath = selected?.path ?? null;
        if (selected !== undefined && !cleanup) {
            await requireVisibleWorktreeChanges(selected.path, signal, linked.environment);
            await requireCleanWorkingTree(
                selected.path,
                signal,
                'Merging linked work',
                linked.environment,
            );
        }
        await requirePreservingLinkedMainUpdate(
            cwd,
            signal,
            localMain,
            intendedMain,
            linked.environment,
        );
    }
    if (!integrated) {
        await git(
            cwd,
            signal,
            [...safePush, remote.push, `${workTip}:${mainBranchRef}`],
            'allow-stderr',
            remote.environment,
        );
    }

    let mainCommit: string;
    try {
        mainCommit = await fetchMain(cwd, signal, remote.read, remote.environment);
        if (!(await isAncestor(cwd, signal, workTip, mainCommit, environment))) {
            throw new Error('The current origin/main tip does not contain the work tip.');
        }
    } catch (error) {
        return { branch, mainCommit: null, complete: false, error };
    }

    let remaining = 'synchronize local main and clean up the work branches';
    let worktreeCleanupFinished = false;
    try {
        const currentMain = await branchTip(cwd, signal, mainBranchRef, environment);
        if (
            currentMain === null ||
            !(await isAncestor(cwd, signal, currentMain, mainCommit, environment))
        ) {
            throw new Error('Local main can no longer fast-forward to the published result.');
        }
        if (linked === undefined) {
            await git(
                cwd,
                signal,
                ['switch', '--no-guess', '--no-overwrite-ignore', 'main'],
                'allow-stderr',
                environment,
            );
        } else {
            await requirePreservingLinkedMainUpdate(
                cwd,
                signal,
                currentMain,
                mainCommit,
                linked.environment,
            );
        }
        await git(
            cwd,
            signal,
            ['merge', '--ff-only', '--no-autostash', '--no-overwrite-ignore', mainCommit],
            'allow-stderr',
            linked?.environment ?? environment,
        );
        if (
            (await git(
                cwd,
                signal,
                ['symbolic-ref', '--quiet', 'HEAD'],
                'allow-missing',
                environment,
            )) !== mainBranchRef ||
            (await branchTip(cwd, signal, mainBranchRef, environment)) !== mainCommit
        ) {
            throw new Error('Local main did not reach the published result.');
        }
        remaining =
            linked === undefined
                ? 'remove the remote and local work branches'
                : 'remove the remote work branch and finish linked worktree cleanup';
        if (publishedWork === undefined) {
            if (
                (await remoteBranchTip(cwd, signal, remote.read, workRef, remote.environment)) !==
                undefined
            ) {
                throw new Error('The work branch was published during finalization.');
            }
        } else {
            await git(
                cwd,
                signal,
                [
                    ...safePush,
                    `--force-with-lease=${workRef}:${publishedWork}`,
                    remote.push,
                    `:${workRef}`,
                ],
                'allow-stderr',
                remote.environment,
            );
        }
        if (linked !== undefined) {
            remaining = 'remove the linked worktree and local work branch';
            const selected = await validateManagedWorktree(
                cwd,
                signal,
                linked.recovery,
                linked.expectedPath,
                linked.environment,
                cleanup,
            );
            if (selected !== undefined) {
                await removeManagedWorktree(cwd, signal, selected, linked.environment);
            }
            worktreeCleanupFinished = true;
        }
        remaining = 'remove the local work branch';
        if (await branchInUse(cwd, signal, workRef, environment)) {
            throw new Error(
                'The work branch is checked out in another worktree or reserved by a Git operation.',
            );
        }
        if (localWorkTip !== null) {
            await git(
                cwd,
                signal,
                ['update-ref', '--no-deref', '-d', workRef, workTip],
                undefined,
                environment,
            );
        }
    } catch (error) {
        return {
            branch,
            mainCommit,
            complete: false,
            remaining,
            error,
            ...(linked && {
                recovery: worktreeCleanupFinished
                    ? linked.recovery
                    : await currentWorkRecovery(cwd, signal, linked.recovery, linked.environment),
            }),
        };
    }

    // update-ref leaves branch settings in place, so remove them after the guarded deletion.
    const section = `branch.${branch}`;
    try {
        const keys = await git(
            cwd,
            signal,
            ['config', '--local', '--name-only', '--get-regexp', '^branch\\.'],
            'allow-missing',
            environment,
        );
        if (keys?.split('\n').some((key) => key.slice(0, key.lastIndexOf('.')) === section)) {
            if ((await branchTip(cwd, signal, workRef, environment)) !== null) {
                throw new Error('The local work branch was recreated during cleanup.');
            }
            await git(
                cwd,
                signal,
                ['config', '--local', '--remove-section', section],
                undefined,
                environment,
            );
        }
    } catch (error) {
        return {
            branch,
            mainCommit,
            complete: false,
            remaining: 'remove the local work branch configuration',
            error,
            localBranchDeleted: true,
            ...(linked && { recovery: linked.recovery }),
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
