import { isAbsolute, join, relative, resolve, SEPARATOR } from '@std/path';
import { worktreeDirectory } from '@work';

export type SelectedPath = { path: string; deleted: boolean };

export async function selectFiles(
    root: string,
    cwd: string,
    paths: string[],
    changed: boolean,
    signal: AbortSignal,
): Promise<SelectedPath[]> {
    root = resolve(root);
    const worktrees = join(root, worktreeDirectory);
    const files = new Map<string, boolean>();
    async function walk(path: string): Promise<void> {
        signal.throwIfAborted();
        const info = await Deno.lstat(path);
        signal.throwIfAborted();
        if (info.isFile) {
            files.set(relative(root, path).split(SEPARATOR).join('/'), false);
        } else if (info.isDirectory) {
            for await (const entry of Deno.readDir(path)) {
                const child = join(path, entry.name);
                if (child !== worktrees) {
                    await walk(child);
                }
            }
        }
    }
    async function select(
        input: string,
        kind: 'explicit' | 'changed' | 'deleted' = 'explicit',
    ): Promise<void> {
        signal.throwIfAborted();
        const path = resolve(cwd, input);
        const local = relative(root, path);
        if (isAbsolute(local) || local === '..' || local.startsWith(`..${SEPARATOR}`)) {
            if (kind !== 'explicit') {
                return;
            }
            throw new Error(`Path is outside the project: ${input}`);
        }
        const selected = local.split(SEPARATOR).join('/');
        if (kind === 'deleted') {
            if (!files.has(selected)) {
                files.set(selected, true);
            }
            return;
        }
        let ancestor = root;
        let symlink = false;
        for (const part of local ? local.split(SEPARATOR) : []) {
            signal.throwIfAborted();
            ancestor = join(ancestor, part);
            const info = await Deno.lstat(ancestor);
            if (info.isSymlink) {
                symlink = true;
                break;
            }
        }
        if (!symlink) {
            if (kind === 'changed') {
                if ((await Deno.lstat(path)).isFile) {
                    files.set(selected, false);
                }
            } else {
                await walk(path);
            }
        }
    }
    for (const input of paths) {
        await select(input);
    }
    if (changed) {
        const git = async (args: string[], directory: string): Promise<string> => {
            signal.throwIfAborted();
            const result = await new Deno.Command('git', {
                args,
                cwd: directory,
                signal,
                stdout: 'piped',
                stderr: 'piped',
            }).output();
            signal.throwIfAborted();
            if (!result.success) {
                throw new Error(new TextDecoder().decode(result.stderr));
            }
            return new TextDecoder().decode(result.stdout);
        };
        const worktree = (await git(['rev-parse', '--show-toplevel'], cwd)).replace(/\r?\n$/, '');
        const project = await Deno.realPath(root);
        const projectPath = (path: string): string =>
            resolve(root, relative(project, resolve(worktree, path)));
        const records = (
            await git(['status', '--porcelain=v1', '-z', '--untracked-files=all'], worktree)
        ).split('\0');
        for (let index = 0; index < records.length; index++) {
            signal.throwIfAborted();
            const record = records[index];
            if (!record) {
                continue;
            }
            const status = record.slice(0, 2);
            if (/[RC]/.test(status)) {
                const source = records[++index];
                if (source && status.includes('R')) {
                    await select(projectPath(source), 'deleted');
                }
            }
            try {
                await select(
                    projectPath(record.slice(3)),
                    status.includes('D') ? 'deleted' : 'changed',
                );
            } catch (error) {
                if (!(error instanceof Deno.errors.NotFound)) {
                    throw error;
                }
            }
        }
    }
    signal.throwIfAborted();
    return [...files.keys()].sort().map((path) => ({ path, deleted: files.get(path) === true }));
}
