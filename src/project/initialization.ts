import { Fs } from '@fs';
import { Log } from '@log';
import { join, resolve } from '@std/path';
import { type ApplyOptions, type TemplateReport, Templates } from '@templates';

export const projectIgnoreLines = [
    '*',
    '!.gitignore',
    '!config',
    '!plans/',
    '!plans/**',
    '!tickets/',
    '!tickets/**',
] as const;

type CollectedInput = { original: string | undefined };

const generatedAttribute = '/.coderail/** linguist-generated';

async function ensureConfig(
    projectRoot: string,
    signal: AbortSignal,
    collected?: CollectedInput,
    preview?: Map<string, Uint8Array | null>,
): Promise<void> {
    signal.throwIfAborted();
    const filePath = join(projectRoot, '.coderail', 'config');
    if (collected) {
        await writeInitialization(filePath, defaultConfigContent(), signal, collected, preview);
        return;
    }
    try {
        const fileInfo = await Deno.lstat(filePath);
        if (!fileInfo.isFile && !fileInfo.isSymlink) {
            throw new Error(`Expected "${filePath}" to be a file or a symlink.`);
        }
        Log.notice(`Found existing configuration file at "${filePath}".`);
    } catch (error) {
        signal.throwIfAborted();
        if (!(error instanceof Deno.errors.NotFound)) {
            throw error;
        }
        signal.throwIfAborted();
        await writeInitialization(filePath, defaultConfigContent(), signal, collected, preview);
        if (!preview) {
            Log.notice(`Created new configuration file at "${filePath}".`);
        }
    }
    signal.throwIfAborted();
}

async function ensureIgnoreRules(
    projectRoot: string,
    signal: AbortSignal,
    collected?: CollectedInput,
    preview?: Map<string, Uint8Array | null>,
): Promise<void> {
    signal.throwIfAborted();
    const ignorePath = join(projectRoot, '.coderail', '.gitignore');
    let original: string;
    if (collected) {
        original = collected.original ?? '';
    } else {
        try {
            original = await Deno.readTextFile(ignorePath, { signal });
        } catch (error) {
            signal.throwIfAborted();
            if (!(error instanceof Deno.errors.NotFound)) {
                throw error;
            }
            original = '';
        }
    }
    const lines = original.split(/\r?\n/);
    let repaired = lines[0] === '*' ? original : '*\n' + original;
    for (const line of projectIgnoreLines.slice(1)) {
        if (!lines.includes(line)) {
            if (!repaired.endsWith('\n')) {
                repaired += '\n';
            }
            repaired += line + '\n';
        }
    }
    signal.throwIfAborted();
    if (repaired !== original) {
        await writeInitialization(
            ignorePath,
            new Blob([repaired]).stream(),
            signal,
            collected,
            preview,
        );
    }
    signal.throwIfAborted();
}

/** Init retains its replacement behavior; doctor writes only against its collected input. */
async function writeInitialization(
    path: string,
    content: ReadableStream<Uint8Array>,
    signal: AbortSignal,
    collected: CollectedInput | undefined,
    preview?: Map<string, Uint8Array | null>,
): Promise<void> {
    if (preview) {
        const bytes = new Uint8Array(await new Response(content).arrayBuffer());
        signal.throwIfAborted();
        preview.set(path, bytes);
        return;
    }
    if (!collected) {
        await Fs.write(path, content);
        return;
    }
    const bytes = new Uint8Array(await new Response(content).arrayBuffer());
    signal.throwIfAborted();
    // Exclusive creation makes publication fail even if the destination appears during preparation.
    using file = await Deno.open(path, {
        read: true,
        write: true,
        createNew: collected.original === undefined,
    });
    signal.throwIfAborted();
    if (collected.original !== undefined) {
        // Recheck after preparation and opening. Keep the check and descriptor write synchronous,
        // so asynchronous work cannot intervene and a replaced path is never overwritten by rename.
        const info = Deno.lstatSync(path);
        const opened = file.statSync();
        if (
            !info.isFile ||
            info.ino !== opened.ino ||
            info.dev !== opened.dev ||
            Deno.readTextFileSync(path) !== collected.original
        ) {
            throw new Error(`Collected input changed at "${path}"`);
        }
    }
    let written = 0;
    while (written < bytes.length) {
        written += file.writeSync(bytes.subarray(written));
    }
    file.truncateSync(bytes.length);
}

async function isGitWorktreeRoot(projectRoot: string, signal: AbortSignal): Promise<boolean> {
    try {
        // Discover the target independently of the caller's repository environment.
        const env = Object.fromEntries(
            Object.entries(Deno.env.toObject()).filter(
                ([name]) => !name.toUpperCase().startsWith('GIT_'),
            ),
        );
        const result = await new Deno.Command('git', {
            args: ['rev-parse', '--show-prefix', '--is-inside-work-tree'],
            clearEnv: true,
            cwd: projectRoot,
            env,
            signal,
            stdin: 'null',
        }).output();
        signal.throwIfAborted();
        return result.success && /^\r?\ntrue\r?\n$/.test(new TextDecoder().decode(result.stdout));
    } catch (error) {
        signal.throwIfAborted();
        if (!(error instanceof Deno.errors.NotFound)) {
            throw error;
        }
        return false;
    }
}

async function installGeneratedAttribute(
    projectRoot: string,
    signal: AbortSignal,
    preview?: Map<string, Uint8Array | null>,
): Promise<boolean> {
    const path = join(projectRoot, '.gitattributes');
    let original = preview?.get(path);
    if (original === undefined) {
        try {
            const info = await Deno.lstat(path);
            if (!info.isFile) {
                throw new Error(`Expected "${path}" to be a regular file.`);
            }
            original = await Deno.readFile(path, { signal });
        } catch (error) {
            signal.throwIfAborted();
            if (!(error instanceof Deno.errors.NotFound)) {
                throw error;
            }
            original = new Uint8Array();
        }
    }
    if (original === null) {
        throw new Error(`Expected "${path}" to be a regular file.`);
    }
    const content = new TextDecoder().decode(original);
    const alreadyPresent = content.split(/\r?\n/).some((line) => {
        const [pattern, ...attributes] = line.trim().split(/[ \t]+/);
        return (
            (pattern === '/.coderail/**' || pattern === '"/.coderail/**"') &&
            attributes.includes('linguist-generated')
        );
    });
    if (alreadyPresent) {
        return false;
    }
    // Keep an existing BOM first and preserve the original attribute bytes.
    const bomLength =
        new TextDecoder('utf-8', { ignoreBOM: true }).decode(original.subarray(0, 3)) === '\uFEFF'
            ? 3
            : 0;
    const updated = new Blob([
        original.slice(0, bomLength),
        `${generatedAttribute}\n`,
        original.slice(bomLength),
    ]);
    await writeInitialization(path, updated.stream(), signal, undefined, preview);
    return true;
}

async function initialize(options: ApplyOptions): Promise<TemplateReport> {
    options.signal.throwIfAborted();
    const projectRoot = resolve(options.projectRoot);
    const preview = options.mode === 'preview' ? new Map<string, Uint8Array | null>() : undefined;
    const directory = join(projectRoot, '.coderail');
    if (preview) {
        try {
            const info = await Deno.stat(directory);
            if (!info.isDirectory) {
                throw new Error(`Expected "${directory}" to be a directory.`);
            }
        } catch (error) {
            if (!(error instanceof Deno.errors.NotFound)) {
                throw error;
            }
        }
    } else {
        await Fs.makeDirectory(directory);
    }
    await ensureConfig(projectRoot, options.signal, undefined, preview);
    await ensureIgnoreRules(projectRoot, options.signal, undefined, preview);
    const actions = [...(preview?.keys() ?? [])].map((path) => ({ kind: 'copy' as const, path }));
    if (preview) {
        preview.set(directory, null);
    }
    const report = await Templates.apply({ ...options, projectRoot }, preview);
    const allActions = [...actions, ...report.actions];
    if (
        report.conflicts.length === 0 &&
        (await isGitWorktreeRoot(projectRoot, options.signal)) &&
        (await installGeneratedAttribute(projectRoot, options.signal, preview))
    ) {
        allActions.push({ kind: 'copy', path: join(projectRoot, '.gitattributes') });
    }
    return { actions: allActions, conflicts: report.conflicts };
}

export const ProjectInitialization = { initialize, ensureConfig, ensureIgnoreRules };

function defaultConfigContent(): ReadableStream<Uint8Array> {
    const configContentLines = [
        '# Coderail configuration file, lines starting with "#" are comments.',
        '# Example:',
        '# default_harness = codex',
        '',
        '# Add your verification configuration here.',
        '# Example:',
        '# Optional global actions (place before rule entries):',
        '# [verify]',
        '# pre = [["mkdir", "-p", "coverage"]]',
        '# post = [["rm", "-rf", ".mutation-tmp"]]',
        '#',
        '# [[verify.rules]]',
        '# pattern = src/${path:**}/${file:*}.ts',
        '# commands = [',
        '#   ["command", "argument_1", "argument_2"]',
        '# ]',
    ];
    const encoder = new TextEncoder();
    return new ReadableStream({
        start(controller): void {
            for (const line of configContentLines) {
                controller.enqueue(encoder.encode(line + '\n'));
            }
            controller.close();
        },
    });
}
