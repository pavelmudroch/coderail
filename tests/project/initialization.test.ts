import { expect } from '@std/expect';
import { join } from '@std/path';
import { Templates } from '@templates';

import { projectIgnoreLines, ProjectInitialization } from '../../src/project/initialization.ts';

const generatedAttribute = '** linguist-generated\n';
const installedIgnoreLines = [...projectIgnoreLines, '!/.gitattributes'];

async function git(cwd: string, ...args: string[]): Promise<string> {
    const result = await new Deno.Command('git', { cwd, args }).output();
    expect(new TextDecoder().decode(result.stderr)).toBe('');
    expect(result.success).toBe(true);
    return new TextDecoder().decode(result.stdout);
}

Deno.test('initialization helpers cancel before I/O and after pending reads', async () => {
    const root = await Deno.makeTempDir();
    const read = Deno.readTextFile;
    const lstat = Deno.lstat;
    try {
        await Deno.mkdir(join(root, '.coderail'));
        for (const helper of [
            ProjectInitialization.ensureConfig,
            ProjectInitialization.ensureIgnoreRules,
        ]) {
            const controller = new AbortController();
            controller.abort(new Error('cancelled'));
            await expect(helper(root, controller.signal)).rejects.toThrow('cancelled');
        }
        for (const failure of [false, true]) {
            const controller = new AbortController();
            Deno.lstat = () => {
                controller.abort(new Error('cancelled stat'));
                return failure ? Promise.reject(new Deno.errors.NotFound()) : lstat(root);
            };
            await expect(
                ProjectInitialization.ensureConfig(root, controller.signal),
            ).rejects.toThrow();
            Deno.lstat = lstat;
            const ignoreController = new AbortController();
            Deno.readTextFile = () => {
                ignoreController.abort(new Error('cancelled read'));
                return failure ? Promise.reject(new Deno.errors.NotFound()) : Promise.resolve('*');
            };
            await expect(
                ProjectInitialization.ensureIgnoreRules(root, ignoreController.signal),
            ).rejects.toThrow('cancelled read');
            Deno.readTextFile = read;
        }
        await ProjectInitialization.ensureIgnoreRules(root, new AbortController().signal);
        expect(
            (await Deno.readTextFile(join(root, '.coderail', '.gitignore'))).trim().split('\n'),
        ).toEqual(installedIgnoreLines);
    } finally {
        Deno.readTextFile = read;
        Deno.lstat = lstat;
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test(
    'shared initialization preserves configurations and repairs ignore rules idempotently',
    async () => {
        const root = await Deno.makeTempDir();
        const marker = join(root, '.coderail');
        const signal = new AbortController().signal;
        const config = join(marker, 'config');
        const ignore = join(marker, '.gitignore');
        try {
            await Deno.mkdir(marker);
            await ProjectInitialization.ensureConfig(root, signal);
            expect(await Deno.readTextFile(config)).toContain('# Coderail configuration file');
            await Deno.writeTextFile(config, 'custom config');
            await ProjectInitialization.ensureConfig(root, signal);
            expect(await Deno.readTextFile(config)).toBe('custom config');
            await Deno.remove(config);
            await Deno.mkdir(config);
            await expect(ProjectInitialization.ensureConfig(root, signal)).rejects.toThrow(
                'Expected',
            );
            await Deno.remove(config);
            await Deno.symlink(join(marker, 'absent'), config);
            await ProjectInitialization.ensureConfig(root, signal);
            expect((await Deno.lstat(config)).isSymlink).toBe(true);
            for (const original of [
                '',
                '# custom',
                '*\n!config\n',
                '*\r\n' + projectIgnoreLines.slice(1).join('\r\n'),
            ]) {
                await Deno.writeTextFile(ignore, original);
                await ProjectInitialization.ensureIgnoreRules(root, signal);
                const repaired = await Deno.readTextFile(ignore);
                expect(repaired.startsWith('*\n') || repaired.startsWith('*\r\n')).toBe(true);
                expect(
                    installedIgnoreLines.every((line) => repaired.split(/\r?\n/).includes(line)),
                ).toBe(true);
                expect(repaired).toContain(original);
                const before = await Deno.stat(ignore);
                await ProjectInitialization.ensureIgnoreRules(root, signal);
                expect(await Deno.stat(ignore)).toEqual(before);
                expect(await Deno.readTextFile(ignore)).toBe(repaired);
            }
            await Deno.remove(ignore);
            await Deno.mkdir(ignore);
            await expect(ProjectInitialization.ensureIgnoreRules(root, signal)).rejects.toThrow();
        } finally {
            await Deno.remove(root, { recursive: true });
        }
    },
);

Deno.test(
    'guarded initialization checks opened destinations and handles short writes',
    async () => {
        const root = await Deno.makeTempDir();
        const open = Deno.open;
        const signal = new AbortController().signal;
        const marker = join(root, '.coderail');
        const path = join(marker, '.gitignore');
        try {
            await Deno.mkdir(marker);
            for (const change of ['content', 'replacement', 'symlink', 'cancel', 'none']) {
                await Deno.writeTextFile(path, '# original');
                const controller = new AbortController();
                Deno.open = async (...args) => {
                    const file = await open(...args);
                    if (change === 'content') {
                        await Deno.writeTextFile(path, 'changed after opening');
                    } else if (change === 'replacement' || change === 'symlink') {
                        await Deno.rename(path, `${path}.old`);
                        if (change === 'symlink') {
                            await Deno.symlink(`${path}.old`, path);
                        } else {
                            await Deno.writeTextFile(path, '# original');
                        }
                    } else if (change === 'cancel') {
                        controller.abort(new Error('cancelled after opening'));
                    } else {
                        const write = file.writeSync.bind(file);
                        file.writeSync = (bytes) => write(bytes.subarray(0, 3));
                    }
                    return file;
                };
                const result = ProjectInitialization.ensureIgnoreRules(root, controller.signal, {
                    original: '# original',
                });
                if (change === 'none') {
                    await result;
                    expect(await Deno.readTextFile(path)).toContain('!tickets/**');
                } else {
                    await expect(result).rejects.toThrow(
                        change === 'cancel' ? 'cancelled' : 'changed',
                    );
                    expect(await Deno.readTextFile(path)).toBe(
                        change === 'content' ? 'changed after opening' : '# original',
                    );
                }
                Deno.open = open;
                await Deno.remove(path);
            }
            await ProjectInitialization.ensureConfig(root, signal, { original: undefined });
            expect(await Deno.readTextFile(join(marker, 'config'))).toContain(
                '# Coderail configuration',
            );
            await ProjectInitialization.ensureIgnoreRules(root, signal, { original: undefined });
            expect(await Deno.readTextFile(path)).toBe(installedIgnoreLines.join('\n') + '\n');
        } finally {
            Deno.open = open;
            await Deno.remove(root, { recursive: true });
        }
    },
);

Deno.test('initialize owns base setup and rejects cancellation before writes', async () => {
    const root = await Deno.makeTempDir();
    const options = {
        projectRoot: root,
        installRoot: root,
        names: [],
        mode: 'apply' as const,
        overwrite: 'error' as const,
        signal: new AbortController().signal,
    };
    try {
        for (const overrides of [{ signal: AbortSignal.abort() }]) {
            await expect(
                ProjectInitialization.initialize({ ...options, ...overrides }),
            ).rejects.toThrow();
            await expect(Deno.stat(join(root, '.coderail'))).rejects.toThrow();
        }
        expect(
            await ProjectInitialization.initialize({
                ...options,
                overwrite: () => Promise.resolve(false),
            }),
        ).toEqual({
            actions: [],
            conflicts: [],
        });
        expect(await Deno.readTextFile(join(root, '.coderail', 'config'))).toContain(
            '# Coderail configuration',
        );
        expect(await Deno.readTextFile(join(root, '.coderail', '.gitignore'))).toContain(
            '!tickets/**',
        );
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('preview plans missing base files without creating a project', async () => {
    const root = await Deno.makeTempDir();
    try {
        const target = join(root, 'missing', 'project');
        const report = await ProjectInitialization.initialize({
            installRoot: root,
            projectRoot: target,
            names: [],
            mode: 'preview',
            overwrite: 'error',
            signal: new AbortController().signal,
        });
        expect(report.conflicts).toEqual([]);
        expect(report.actions).toEqual([
            { kind: 'copy', path: join(target, '.coderail', 'config') },
            { kind: 'copy', path: join(target, '.coderail', '.gitignore') },
        ]);
        await expect(Deno.stat(join(root, 'missing'))).rejects.toThrow();
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test(
    'preview preserves existing base files and validates a blocked base directory',
    async () => {
        const root = await Deno.makeTempDir();
        const options = {
            installRoot: root,
            projectRoot: root,
            names: [],
            mode: 'preview' as const,
            overwrite: 'error' as const,
            signal: new AbortController().signal,
        };
        try {
            const marker = join(root, '.coderail');
            await Deno.writeTextFile(marker, 'blocked');
            await expect(ProjectInitialization.initialize(options)).rejects.toThrow('Expected');
            await Deno.remove(marker);
            await Deno.mkdir(marker);
            await Deno.writeTextFile(join(marker, 'config'), 'no_color = true');
            await Deno.writeTextFile(join(marker, '.gitignore'), '# custom');
            const report = await ProjectInitialization.initialize(options);
            expect(report.actions).toEqual([{ kind: 'copy', path: join(marker, '.gitignore') }]);
            expect(await Deno.readTextFile(join(marker, 'config'))).toBe('no_color = true');
            expect(await Deno.readTextFile(join(marker, '.gitignore'))).toBe('# custom');
        } finally {
            await Deno.remove(root, { recursive: true });
        }
    },
);

Deno.test('initialization installs local attributes and preserves existing rules and bytes', async () => {
    const root = await Deno.makeTempDir();
    const path = join(root, '.coderail', '.gitattributes');
    const options = {
        projectRoot: root,
        installRoot: root,
        names: [],
        mode: 'apply' as const,
        overwrite: 'error' as const,
        signal: new AbortController().signal,
    };
    try {
        await ProjectInitialization.initialize(options);
        await expect(Deno.stat(path)).rejects.toBeInstanceOf(Deno.errors.NotFound);
        await git(root, 'init', '-q');
        expect(
            (await ProjectInitialization.initialize({ ...options, mode: 'preview' })).actions,
        ).toEqual([{ kind: 'copy', path }]);
        await expect(Deno.stat(path)).rejects.toBeInstanceOf(Deno.errors.NotFound);
        await ProjectInitialization.initialize(options);
        expect(await Deno.readTextFile(path)).toBe(generatedAttribute);
        await ProjectInitialization.initialize(options);
        expect(await Deno.readTextFile(path)).toBe(generatedAttribute);

        const rootAttributes = join(root, '.gitattributes');
        const rootRules = new TextEncoder().encode(
            '\uFEFF# legacy root rules\r\n/.coderail/** linguist-generated',
        );
        await Deno.writeFile(rootAttributes, rootRules);
        const original = '# existing rules\r\n*.ts text\r\n/config -linguist-generated';
        const bom = '\uFEFF';
        const encoder = new TextEncoder();
        await Deno.writeFile(path, encoder.encode(bom + original));
        expect(
            (await ProjectInitialization.initialize({ ...options, mode: 'preview' })).actions,
        ).toEqual([{ kind: 'copy', path }]);
        expect(await Deno.readFile(path)).toEqual(encoder.encode(bom + original));
        await ProjectInitialization.initialize(options);
        expect(await Deno.readFile(path)).toEqual(
            encoder.encode(bom + generatedAttribute + original),
        );
        expect(await Deno.readFile(rootAttributes)).toEqual(rootRules);
        expect(
            await git(
                root,
                'check-attr',
                'linguist-generated',
                '--',
                '.coderail/.gitignore',
                '.coderail/tickets/open/example.md',
                'src/main.ts',
                '.coderail/config',
            ),
        ).toBe(
            [
                '.coderail/.gitignore: linguist-generated: set',
                '.coderail/tickets/open/example.md: linguist-generated: set',
                'src/main.ts: linguist-generated: unspecified',
                '.coderail/config: linguist-generated: unset',
                '',
            ].join('\n'),
        );

        for (const rule of [generatedAttribute, ' "**"\ttext linguist-generated\r\n']) {
            const present = `# keep first\n${rule}${original}`;
            await Deno.writeTextFile(path, present);
            expect((await ProjectInitialization.initialize(options)).actions).toEqual([]);
            expect(
                (await ProjectInitialization.initialize({ ...options, mode: 'preview' })).actions,
            ).toEqual([]);
            expect(await Deno.readTextFile(path)).toBe(present);
        }
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('initialization preserves existing and planned non-file attributes', async () => {
    const root = await Deno.makeTempDir();
    const path = join(root, '.coderail', '.gitattributes');
    const options = {
        projectRoot: root,
        installRoot: root,
        names: [],
        mode: 'apply' as const,
        overwrite: 'error' as const,
        signal: new AbortController().signal,
    };
    const message = `Expected "${path}" to be a regular file.`;
    try {
        await git(root, 'init', '-q');
        await Deno.mkdir(path, { recursive: true });
        await expect(ProjectInitialization.initialize(options)).rejects.toThrow(message);
        expect((await Deno.lstat(path)).isDirectory).toBe(true);
        await Deno.remove(path);
        const template = await Templates.create(root, 'example', '', options.signal);
        await Deno.mkdir(join(template.path, 'assets', '.coderail', '.gitattributes'), {
            recursive: true,
        });
        await expect(
            ProjectInitialization.initialize({
                ...options,
                mode: 'preview',
                names: ['example'],
            }),
        ).rejects.toThrow(message);
        await expect(Deno.stat(path)).rejects.toBeInstanceOf(Deno.errors.NotFound);
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('initialization tolerates a missing Git binary and reports other launch errors', async () => {
    const root = await Deno.makeTempDir();
    const command = Deno.Command;
    const options = {
        projectRoot: root,
        installRoot: root,
        names: [],
        mode: 'apply' as const,
        overwrite: 'error' as const,
        signal: new AbortController().signal,
    };
    try {
        let error: Error = new Deno.errors.NotFound();
        Deno.Command = class extends command {
            override output(): Promise<Deno.CommandOutput> {
                return Promise.reject(error);
            }
        };
        expect((await ProjectInitialization.initialize(options)).actions).toEqual([]);
        expect((await Deno.lstat(join(root, '.coderail', 'config'))).isFile).toBe(true);
        error = new Deno.errors.PermissionDenied('Git launch denied');
        await expect(ProjectInitialization.initialize(options)).rejects.toThrow(
            'Git launch denied',
        );
        await expect(Deno.stat(join(root, '.coderail', '.gitattributes'))).rejects.toBeInstanceOf(
            Deno.errors.NotFound,
        );
    } finally {
        Deno.Command = command;
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('initialization installs attributes in linked worktree roots only', async () => {
    const root = await Deno.makeTempDir();
    const primary = join(root, 'primary');
    const linked = join(root, 'linked');
    const nested = join(linked, 'nested');
    const options = {
        installRoot: root,
        names: [],
        mode: 'apply' as const,
        overwrite: 'error' as const,
        signal: new AbortController().signal,
    };
    try {
        await Deno.mkdir(primary);
        await git(primary, 'init', '-q');
        await git(
            primary,
            '-c',
            'user.name=Coderail',
            '-c',
            'user.email=coderail@example.test',
            '-c',
            'commit.gpgsign=false',
            'commit',
            '-q',
            '--allow-empty',
            '-m',
            'Initial commit',
        );
        await git(primary, 'worktree', 'add', '-q', '--detach', linked);
        await Deno.mkdir(nested);
        await ProjectInitialization.initialize({ ...options, projectRoot: linked });
        await ProjectInitialization.initialize({ ...options, projectRoot: nested });
        expect(await Deno.readTextFile(join(linked, '.coderail', '.gitattributes'))).toBe(
            generatedAttribute,
        );
        for (const target of [primary, nested]) {
            await expect(
                Deno.stat(join(target, '.coderail', '.gitattributes')),
            ).rejects.toBeInstanceOf(Deno.errors.NotFound);
        }
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('initialization ignores Git environment overrides when discovering the target', async () => {
    const root = await Deno.makeTempDir();
    const repo = join(root, 'repo');
    const unrelated = join(root, 'unrelated');
    const previous = Deno.env.get('GIT_DIR');
    const options = {
        installRoot: root,
        names: [],
        mode: 'apply' as const,
        overwrite: 'error' as const,
        signal: new AbortController().signal,
    };
    try {
        await Deno.mkdir(repo);
        await Deno.mkdir(unrelated);
        await git(repo, 'init', '-q');
        Deno.env.set('GIT_DIR', join(repo, '.git'));
        const unrelatedAttributes = join(unrelated, '.coderail', '.gitattributes');
        const report = await ProjectInitialization.initialize({
            ...options,
            projectRoot: unrelated,
            mode: 'preview',
        });
        expect(report.actions.map((action) => action.path)).not.toContain(unrelatedAttributes);
        await ProjectInitialization.initialize({ ...options, projectRoot: unrelated });
        await expect(Deno.stat(unrelatedAttributes)).rejects.toBeInstanceOf(Deno.errors.NotFound);

        Deno.env.set('GIT_DIR', join(root, 'missing-git-dir'));
        await ProjectInitialization.initialize({ ...options, projectRoot: repo });
        expect(await Deno.readTextFile(join(repo, '.coderail', '.gitattributes'))).toBe(
            generatedAttribute,
        );
    } finally {
        if (previous === undefined) {
            Deno.env.delete('GIT_DIR');
        } else {
            Deno.env.set('GIT_DIR', previous);
        }
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('initialization plans template attributes and installs the default after startup', async () => {
    const root = await Deno.makeTempDir();
    const path = join(root, '.coderail', '.gitattributes');
    const started = join(root, 'started');
    const options = {
        projectRoot: root,
        installRoot: root,
        names: ['example'],
        mode: 'apply' as const,
        overwrite: 'error' as const,
        signal: new AbortController().signal,
    };
    try {
        await git(root, 'init', '-q');
        const template = await Templates.create(root, 'example', '', options.signal);
        const assetDirectory = join(template.path, 'assets', '.coderail');
        await Deno.mkdir(assetDirectory);
        const asset = join(assetDirectory, '.gitattributes');
        const startup = join(template.path, 'startup.ts');
        const custom = '*.ts text\n';
        await Deno.writeTextFile(
            startup,
            "await Deno.writeTextFile('started', await Deno.readTextFile('.coderail/.gitattributes'));",
        );
        for (const content of [generatedAttribute + custom, custom]) {
            await Deno.writeTextFile(asset, content);
            const report = await ProjectInitialization.initialize({ ...options, mode: 'preview' });
            expect(report.conflicts).toEqual([]);
            expect(
                report.actions.filter((action) => action.path === path || action.path === startup),
            ).toEqual([
                { kind: 'copy', path },
                { kind: 'startup', path: startup, details: 'example' },
                ...(content === custom ? [{ kind: 'copy', path }] : []),
            ]);
            for (const target of [path, started, join(root, '.coderail')]) {
                await expect(Deno.stat(target)).rejects.toBeInstanceOf(Deno.errors.NotFound);
            }
        }
        await ProjectInitialization.initialize(options);
        expect(await Deno.readTextFile(started)).toBe(custom);
        const installed = generatedAttribute + custom;
        expect(await Deno.readTextFile(path)).toBe(installed);
        const report = await ProjectInitialization.initialize({ ...options, mode: 'preview' });
        expect(report.conflicts).toEqual([path]);
        expect(report.actions.filter((action) => action.path === path)).toEqual([
            { kind: 'conflict', path },
        ]);
        await expect(ProjectInitialization.initialize(options)).rejects.toMatchObject({
            cause: new Error(`Template asset conflict at "${path}".`),
        });
        expect(await Deno.readTextFile(path)).toBe(installed);
        expect(await Deno.readTextFile(started)).toBe(custom);
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});
