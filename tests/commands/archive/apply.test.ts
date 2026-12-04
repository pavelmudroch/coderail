import { projectIgnoreLines } from '@project';
import { expect } from '@std/expect';
import { join } from '@std/path';

import { ARCHIVE_REF, readArchivedFile } from '../../../src/archive/history.ts';
import { Apply } from '../../../src/commands/archive/apply.ts';
import { fixtureGit } from '../../archive/fixtures.ts';
import { captureOutput } from '../../log/helpers.ts';
import { cli, cliWithEnv, crOutput, write } from './fixtures.ts';

Deno.test('archive apply parses approval, JSON, and positional arguments', () => {
    const apply = new Apply();
    expect(apply.requiresInit).toBe(true);
    expect(apply.getSubcommand()).toBeUndefined();
    expect(apply.getUsage()).toContain(
        'cr archive apply [--help] [--json] [--yes] <batch-name> <description>',
    );
    for (const flag of ['-h', '--help']) {
        expect(apply.shouldHandleHelp(apply.parseArguments([flag]))).toBe(true);
    }
    expect(apply.shouldHandleHelp(apply.parseArguments(['name', 'description']))).toBe(false);
    expect(
        apply.parseArguments(['--json', '--yes', '--', 'first-batch', '--quoted description']),
    ).toEqual({
        args: { help: false, json: true, yes: true },
        rest: ['first-batch', '--quoted description'],
    });
    expect(() => apply.parseArguments(['--yes=false'])).toThrow(
        'Option "--yes" does not take a value.',
    );
});

Deno.test('archive apply reports recovery coordinates even when interrupted', async () => {
    const root = await Deno.makeTempDir();
    const ideaPath = '.coderail/plans/an-idea/IDEA.md';
    const idea = '---\ntitle: "An idea"\nstatus: "archived"\n---\n';
    try {
        await fixtureGit(root, 'init', '-q');
        await fixtureGit(root, 'config', 'user.name', 'Archive Tests');
        await fixtureGit(root, 'config', 'user.email', 'archive@example.test');
        await write(root, ideaPath, idea);
        await write(root, '.coderail/plans/an-idea/notes.txt', 'Original notes');
        await fixtureGit(root, 'add', '.');
        await fixtureGit(root, 'commit', '--no-gpg-sign', '-qm', 'Apply fixture');
        const command = new Apply();
        const controller = new AbortController();
        const remove = Deno.remove;
        Deno.remove = async (path, options) => {
            await remove(path, options);
            if (path === join(root, ideaPath)) {
                controller.abort();
            }
        };
        using captured = captureOutput();
        try {
            await expect(
                command.run({
                    context: { currentWorkingDirectory: root, installRoot: root },
                    configuration: {
                        logLevel: 'normal',
                        noColor: true,
                        nonInteractive: true,
                        verify: { rules: [] },
                    },
                    signal: controller.signal,
                    parsedArguments: command.parseArguments([
                        '--yes',
                        'interrupted',
                        'Description',
                    ]),
                }),
            ).rejects.toThrow('Archive source removal failed');
        } finally {
            Deno.remove = remove;
        }
        expect(captured.stderr.join('')).toMatch(
            /Rollback succeeded.*Batch: .*_interrupted.*Source commit: .*Archive commit: /s,
        );
        expect(await Deno.readTextFile(join(root, ideaPath))).toBe(idea);
        expect(await fixtureGit(root, 'for-each-ref', ARCHIVE_REF)).toBe('');
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test(
    'archive apply CLI requires approval, emits valid JSON, and handles empty selections',
    async () => {
        const root = await Deno.makeTempDir();
        const ideaPath = '.coderail/plans/an-idea/IDEA.md';
        const idea = '---\ntitle: "An idea"\nstatus: "archived"\n---\n';
        try {
            await fixtureGit(root, 'init', '-q');
            await fixtureGit(root, 'config', 'user.name', 'Archive Tests');
            await fixtureGit(root, 'config', 'user.email', 'archive@example.test');
            await write(root, '.coderail/.gitignore', projectIgnoreLines.join('\n') + '\n');
            await fixtureGit(root, 'add', '.');
            await fixtureGit(root, 'commit', '--no-gpg-sign', '-qm', 'Empty fixture');
            const emptyJson = await cli(root, 'apply', '--json', '--yes', 'empty', 'No work');
            expect(emptyJson.code).toBe(0);
            expect(JSON.parse(emptyJson.stdout)).toMatchObject({ status: 'empty' });
            const empty = await cli(root, 'apply', '--yes', 'empty', 'No work');
            expect(empty.code).toBe(0);
            expect(empty.stdout).toContain('No eligible files to archive.');
            await write(root, ideaPath, idea);
            await fixtureGit(root, 'add', '.');
            await fixtureGit(root, 'commit', '--no-gpg-sign', '-qm', 'Apply fixture');
            const sourceCommit = await fixtureGit(root, 'rev-parse', 'HEAD');
            const index = await Deno.readFile(join(root, '.git/index'));
            const denied = await cli(root, '--json', 'apply', 'test', 'Description');
            expect(denied.code).toBe(1);
            expect(denied.stderr).toContain('Pause source edits and ticket or plan updates');
            expect(denied.stderr).toContain('use --yes after approval');
            expect(denied.stdout).toBe('');

            const nested = join(root, 'nested-checkout');
            await Deno.mkdir(nested);
            await fixtureGit(nested, 'init', '-q');
            const wrongCheckout = await cliWithEnv(
                nested,
                { GIT_DIR: join(root, '.git'), GIT_WORK_TREE: root },
                'apply',
                '--yes',
                'wrong-checkout',
                'Description',
            );
            expect(wrongCheckout.code).toBe(1);
            expect(wrongCheckout.stderr).toContain('current Git checkout does not contain');
            expect(wrongCheckout.stderr).not.toContain('Pause source edits');

            const command = new Apply();
            const currentWorkingDirectory = join(root, '.coderail');
            const context = { currentWorkingDirectory, repositoryRoot: root, installRoot: root };
            const configuration = {
                logLevel: 'normal' as const,
                noColor: true,
                nonInteractive: false,
                verify: { rules: [] },
            };
            const signal = new AbortController().signal;
            const run = (args: string[]): Promise<void> =>
                command.run({
                    context,
                    configuration,
                    signal,
                    parsedArguments: command.parseArguments(args),
                });
            const captured = captureOutput();
            const readSync = Deno.stdin.readSync;
            Deno.stdin.readSync = (buffer): number => {
                buffer.set([10]);
                return 1;
            };
            try {
                await run(['test', 'Description']);
                expect(captured.stderr.join('')).toContain(
                    `Archive target checkout: "${await Deno.realPath(root)}"`,
                );
                expect(captured.stderr.join('')).toContain('eligible archive files? [y/N]');
                expect(captured.stdout.join('')).toContain('Archive apply declined.');
                await expect(
                    command.run({
                        context,
                        configuration: { ...configuration, nonInteractive: true },
                        signal,
                        parsedArguments: command.parseArguments(['test', 'Description']),
                    }),
                ).rejects.toThrow('use --yes after approval');
            } finally {
                Deno.stdin.readSync = readSync;
                captured[Symbol.dispose]();
            }
            expect(await fixtureGit(root, 'for-each-ref', ARCHIVE_REF)).toBe('');
            expect(await Deno.readTextFile(join(root, ideaPath))).toBe(idea);
            expect(await Deno.readFile(join(root, '.git/index'))).toEqual(index);

            const applied = await cli(root, '--json', 'apply', '--yes', 'test', 'Description');
            expect(applied.code).toBe(0);
            expect(applied.stderr).toContain('Pause source edits and ticket or plan updates');
            const batchId = `${new Date().toISOString().slice(0, 10)}_test`;
            const archiveCommit = await fixtureGit(root, 'rev-parse', ARCHIVE_REF);
            expect(JSON.parse(applied.stdout)).toEqual({
                status: 'applied',
                sourceCommit,
                batchId,
                archiveCommit,
                paths: [ideaPath],
            });
            expect(
                new TextDecoder().decode(
                    await readArchivedFile(root, `${batchId}/plans/an-idea/IDEA.md`, signal),
                ),
            ).toBe(idea);
            await expect(Deno.lstat(join(root, ideaPath))).rejects.toBeInstanceOf(
                Deno.errors.NotFound,
            );
            expect(await Deno.readFile(join(root, '.git/index'))).toEqual(index);
            expect(await fixtureGit(root, 'rev-parse', 'HEAD')).toBe(sourceCommit);

            await write(root, ideaPath, idea);
            using humanOutput = captureOutput();
            await run(['--yes', 'second', 'Description']);
            expect(humanOutput.stdout.join('')).toMatch(
                /Recorded archive batch [\d-]+_second at [a-f\d]+\. Removed 1 source files\./,
            );
        } finally {
            await Deno.remove(root, { recursive: true });
        }
    },
);

Deno.test('archive preview and apply use shared records from a managed sparse worktree', async () => {
    const temporary = await Deno.realPath(await Deno.makeTempDir());
    const root = join(temporary, 'project');
    const legacy = join(temporary, 'legacy');
    const sparse = join(root, '.coderail', 'worktrees', 'archive-topic');
    const subdirectory = join(sparse, 'src');
    const legacyPath = '.coderail/plans/legacy/IDEA.md';
    const primaryPath = '.coderail/plans/primary/IDEA.md';
    const idea = '---\ntitle: "An idea"\nstatus: "archived"\n---\n';
    try {
        await Deno.mkdir(root);
        await fixtureGit(root, 'init', '-q', '-b', 'main');
        await fixtureGit(root, 'config', 'user.name', 'Archive Tests');
        await fixtureGit(root, 'config', 'user.email', 'archive@example.test');
        await write(root, '.coderail/.gitignore', `${projectIgnoreLines.join('\n')}\n`);
        await write(root, 'src/main.txt', 'Initial source');
        await write(root, legacyPath, idea);
        await fixtureGit(root, 'add', '.');
        await fixtureGit(root, 'commit', '--no-gpg-sign', '-qm', 'Initial fixture');
        const legacyHead = await fixtureGit(root, 'rev-parse', 'HEAD');
        await fixtureGit(root, 'worktree', 'add', '-b', 'legacy', legacy);
        const start = await crOutput(root, 'work', 'start', '--no', 'Archive topic');
        expect(start.code).toBe(0);
        await expect(Deno.lstat(join(sparse, '.coderail'))).rejects.toBeInstanceOf(
            Deno.errors.NotFound,
        );

        await fixtureGit(root, 'rm', legacyPath);
        await write(root, primaryPath, idea);
        await fixtureGit(root, 'add', primaryPath);
        await fixtureGit(root, 'commit', '--no-gpg-sign', '-qm', 'Primary archive source');
        const primaryHead = await fixtureGit(root, 'rev-parse', 'HEAD');
        expect(await fixtureGit(sparse, 'rev-parse', 'HEAD')).toBe(legacyHead);
        expect(primaryHead).not.toBe(legacyHead);
        await write(sparse, 'src/main.txt', 'Staged sparse source');
        await fixtureGit(sparse, 'add', 'src/main.txt');
        const sparseIndex = await fixtureGit(sparse, 'ls-files', '--stage');
        const gitDir = await fixtureGit(sparse, 'rev-parse', '--absolute-git-dir');
        const inherited = {
            GIT_DIR: gitDir,
            GIT_WORK_TREE: sparse,
            GIT_INDEX_FILE: join(gitDir, 'index'),
        };
        const cleanIndex = join(temporary, 'clean-primary-index');
        await Deno.copyFile(join(root, '.git', 'index'), cleanIndex);

        const sameCheckout = await cliWithEnv(
            join(root, 'src'),
            { GIT_INDEX_FILE: inherited.GIT_INDEX_FILE },
            'preview',
            '--json',
        );
        expect(sameCheckout.code).toBe(1);
        expect(sameCheckout.stderr).toContain(`differs in the index: "${primaryPath}"`);

        const inheritedCleanIndex = { ...inherited, GIT_INDEX_FILE: cleanIndex };

        await write(root, primaryPath, `${idea}\nStaged primary record`);
        await fixtureGit(root, 'add', primaryPath);
        await write(root, primaryPath, idea);
        const staged = await cliWithEnv(subdirectory, inheritedCleanIndex, 'preview', '--json');
        expect(staged.code).toBe(1);
        expect(staged.stderr).toContain(`differs in the index: "${primaryPath}"`);
        const stagedApply = await cliWithEnv(
            subdirectory,
            inheritedCleanIndex,
            'apply',
            '--yes',
            'staged',
            'Description',
        );
        expect(stagedApply.code).toBe(1);
        expect(stagedApply.stderr).toContain(`differs in the index: "${primaryPath}"`);
        await fixtureGit(root, 'add', primaryPath);
        await write(root, primaryPath, `${idea}\nModified primary record`);
        const modified = await cliWithEnv(
            subdirectory,
            inherited,
            'apply',
            '--yes',
            'modified',
            'Description',
        );
        expect(modified.code).toBe(1);
        expect(modified.stderr).toContain(`differs in the working tree: "${primaryPath}"`);
        await write(root, primaryPath, idea);
        expect(await fixtureGit(root, 'for-each-ref', ARCHIVE_REF)).toBe('');

        const index = await Deno.readFile(join(root, '.git', 'index'));
        const preview = await cliWithEnv(subdirectory, inherited, 'preview', '--json');
        expect(preview.code).toBe(0);
        expect(JSON.parse(preview.stdout)).toMatchObject({
            sourceCommit: primaryHead,
            eligible: [{ paths: [primaryPath] }],
        });
        const applied = await cliWithEnv(
            subdirectory,
            inherited,
            'apply',
            '--yes',
            '--json',
            'shared',
            'Description',
        );
        expect(applied.code).toBe(0);
        expect(applied.stderr).toContain(`Archive target checkout: "${root}"`);
        const recorded = JSON.parse(applied.stdout);
        expect(recorded).toMatchObject({
            status: 'applied',
            sourceCommit: primaryHead,
            paths: [primaryPath],
        });
        expect(await fixtureGit(root, 'rev-parse', ARCHIVE_REF)).toBe(recorded.archiveCommit);
        await expect(Deno.lstat(join(root, primaryPath))).rejects.toBeInstanceOf(
            Deno.errors.NotFound,
        );
        expect(await Deno.readFile(join(root, '.git', 'index'))).toEqual(index);
        expect(await fixtureGit(sparse, 'ls-files', '--stage')).toBe(sparseIndex);
        expect(await Deno.readTextFile(join(sparse, 'src', 'main.txt'))).toBe(
            'Staged sparse source',
        );
        expect(await Deno.readTextFile(join(legacy, legacyPath))).toBe(idea);

        const history = await cli(subdirectory, 'list', '--json');
        expect(history.code).toBe(0);
        expect(JSON.parse(history.stdout)).toEqual([recorded.batchId]);

        const ownArchive = await cli(
            join(legacy, 'src'),
            'apply',
            '--yes',
            '--json',
            'own',
            'Description',
        );
        expect(ownArchive.code).toBe(0);
        expect(ownArchive.stderr).toContain(`Archive target checkout: "${legacy}"`);
        expect(JSON.parse(ownArchive.stdout)).toMatchObject({
            status: 'applied',
            sourceCommit: legacyHead,
            paths: [legacyPath],
        });
        await expect(Deno.lstat(join(legacy, legacyPath))).rejects.toBeInstanceOf(
            Deno.errors.NotFound,
        );
    } finally {
        await Deno.remove(temporary, { recursive: true });
    }
});
