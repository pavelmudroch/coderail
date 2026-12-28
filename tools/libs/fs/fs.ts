import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const temporaryResources = new Set<string>();

/**
 * Writes data to a registered temporary file beside the target, then renames it into place.
 * @param path The path to the target file.
 * @param data The data to write to the file.
 */
export async function writeFileAtomic(path: string, data: string | Uint8Array): Promise<void> {
    const target = resolve(path);
    const temporary = await Deno.makeTempFile({
        dir: dirname(target),
        prefix: `.~${basename(target)}.temp`,
    });
    temporaryResources.add(temporary);
    try {
        if (typeof data === 'string') {
            await Deno.writeTextFile(temporary, data);
        } else {
            await Deno.writeFile(temporary, data);
        }
        await replaceFile(temporary, target);
    } finally {
        await removeIfExists(temporary);
    }
}

/**
 * Creates and registers a unique temporary file under the current working directory's .coderail/temp.{PID} directory.
 * @returns The path to the created temporary file.
 */
export async function createTempFile(): Promise<string> {
    const directory = await tempDirectory();
    const path = await Deno.makeTempFile({ dir: directory });
    return path;
}

/**
 * Creates and registers a unique temporary directory under the current working directory's .coderail/temp.{PID} directory.
 * @returns The path to the created temporary directory.
 */
export async function createTempDir(): Promise<string> {
    const directory = await tempDirectory();
    const path = await Deno.makeTempDir({ dir: directory });
    return path;
}

async function tempDirectory(): Promise<string> {
    const directory = resolve('.coderail', `temp.${Deno.pid}`);
    await ensureDir(directory);
    temporaryResources.add(directory);
    return directory;
}

/**
 * Removes registered temporary resources and their temp directories.
 */
export async function cleanup(): Promise<void> {
    const errors: unknown[] = [];
    const removePromises: Promise<void>[] = [];

    for (const path of temporaryResources) {
        removePromises.push(removeIfExists(path));
    }

    temporaryResources.clear();
    const results = await Promise.allSettled(removePromises);
    for (const result of results) {
        if (result.status === 'rejected') {
            errors.push(result.reason);
        }
    }

    if (errors.length > 0) {
        throw new AggregateError(errors, 'Failed to clean up temporary resources');
    }
}

/**
 * Exclusively creates a lock file and returns a handle that removes it when disposed.
 * Rejects if the lock file already exists.
 * @param path The path to the lock file.
 */
export async function lock(path: string): Promise<AsyncDisposable> {
    const lockPath = resolve(path);
    const file = await Deno.open(lockPath, { write: true, createNew: true });
    file.close();
    temporaryResources.add(lockPath);
    let disposed = false;
    return {
        async [Symbol.asyncDispose](): Promise<void> {
            if (disposed) {
                return;
            }

            if (!temporaryResources.has(lockPath)) {
                return;
            }

            temporaryResources.delete(lockPath);
            await removeIfExists(lockPath);
            disposed = true;
        },
    };
}

/**
 * Removes a file or directory recursively, ignoring a missing path.
 * @param path The path to remove.
 */
export async function removeIfExists(path: string): Promise<void> {
    const absolutePath = resolve(path);
    try {
        await Deno.remove(absolutePath, { recursive: true });
    } catch (error) {
        if (!(error instanceof Deno.errors.NotFound)) {
            throw error;
        }
    }
    unregisterWithin(absolutePath);
}

/**
 * Creates a directory and any missing parent directories.
 * @param path The path to create.
 * @param options Optional directory permissions.
 */
export function ensureDir(path: string, options?: Pick<Deno.MkdirOptions, 'mode'>): Promise<void> {
    return Deno.mkdir(path, { recursive: true, mode: options?.mode });
}

/**
 * Returns whether the path refers to a file, following symbolic links.
 * Returns false if the path does not exist.
 * @param path The path to check.
 */
export async function isFile(path: string): Promise<boolean> {
    try {
        return (await Deno.stat(path)).isFile;
    } catch (error) {
        if (error instanceof Deno.errors.NotFound) {
            return false;
        }
        throw error;
    }
}

/**
 * Returns whether the path refers to a directory, following symbolic links.
 * Returns false if the path does not exist.
 * @param path The path to check.
 */
export async function isDir(path: string): Promise<boolean> {
    try {
        return (await Deno.stat(path)).isDirectory;
    } catch (error) {
        if (error instanceof Deno.errors.NotFound) {
            return false;
        }
        throw error;
    }
}

/**
 * Checks path containment lexically, including the root itself; symbolic links are not resolved.
 * @param path The path to check.
 * @param root The root path to check against.
 */
export function isWithin(path: string, root: string): boolean {
    const difference = relative(resolve(root), resolve(path));
    return (
        difference === '' ||
        (difference !== '..' && !difference.startsWith(`..${sep}`) && !isAbsolute(difference))
    );
}

function unregisterWithin(path: string): void {
    for (const resource of temporaryResources) {
        if (isWithin(resource, path)) {
            temporaryResources.delete(resource);
        }
    }
}

/**
 * Moves a file into place, replacing the target and consuming the source on success.
 * Source and target must be on the same filesystem.
 * @param source The path to the source file.
 * @param target The path to the target file.
 */
export async function replaceFile(source: string, target: string): Promise<void> {
    const sourcePath = resolve(source);
    const targetPath = resolve(target);
    if (sourcePath === targetPath) {
        throw new Error('Source and target must be different paths');
    }
    await Deno.rename(sourcePath, targetPath);
    unregisterWithin(sourcePath);
}

/**
 * Moves a directory into place, replacing the target and consuming the source on success.
 * Source and target must be on the same filesystem. Replacing an existing directory is not atomic.
 * The replaced directory is removed by cleanup after a successful replacement.
 * @param source The path to the source directory.
 * @param target The path to the target directory.
 */
export async function replaceDir(source: string, target: string): Promise<void> {
    const sourcePath = resolve(source);
    const targetPath = resolve(target);
    if (isWithin(sourcePath, targetPath) || isWithin(targetPath, sourcePath)) {
        throw new Error('Source and target directories must not contain one another');
    }
    if (!(await Deno.lstat(sourcePath)).isDirectory) {
        throw new Error(`Source is not a directory: ${sourcePath}`);
    }
    let targetExists = true;
    try {
        if (!(await Deno.lstat(targetPath)).isDirectory) {
            throw new Error(`Target is not a directory: ${targetPath}`);
        }
    } catch (error) {
        if (!(error instanceof Deno.errors.NotFound)) {
            throw error;
        }
        targetExists = false;
    }
    if (!targetExists) {
        await Deno.rename(sourcePath, targetPath);
        unregisterWithin(sourcePath);
        return;
    }

    const backupDirectory = await Deno.makeTempDir({
        dir: dirname(targetPath),
        prefix: `.${basename(targetPath)}-backup-`,
    });
    const backup = join(backupDirectory, 'original');
    try {
        await Deno.rename(targetPath, backup);
    } catch (error) {
        await removeIfExists(backupDirectory);
        throw error;
    }
    try {
        await Deno.rename(sourcePath, targetPath);
    } catch (error) {
        try {
            await Deno.rename(backup, targetPath);
        } catch (restoreError) {
            throw new AggregateError(
                [error, restoreError],
                `Failed to replace directory and restore original; original remains at ${backup}`,
            );
        }
        await removeIfExists(backupDirectory);
        throw error;
    }
    unregisterWithin(sourcePath);
    temporaryResources.add(backupDirectory);
}
