import { expect } from '@std/expect';

import { compileRules } from '../../../src/commands/verify/compile-rules.ts';
import { executeCommand, runChecks } from '../../../src/commands/verify/run-checks.ts';

function command(code: string, ...args: string[]): string[] {
    return [Deno.execPath(), 'eval', code, ...args];
}

function selected(paths: string[]) {
    return paths.map((path) => ({ path, deleted: false }));
}

Deno.test('runChecks finishes each command position before advancing', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        await Deno.writeTextFile(`${root}/a`, '');
        await Deno.writeTextFile(`${root}/b`, '');
        const lint = command(
            "Deno.writeTextFileSync('order', 'lint ' + Deno.args[0] + '\\n', {append:true});",
            '${file}',
        );
        const format = command(
            "Deno.writeTextFileSync(Deno.args[0], 'formatted'); Deno.writeTextFileSync('order', 'format ' + Deno.args[0] + '\\n', {append:true});",
            '${file}',
        );
        const shared = command(
            "const files = ['a', 'b'].map(file => Deno.readTextFileSync(file)); Deno.writeTextFileSync('order', JSON.stringify(files) + '\\n', {append:true});",
        );
        const result = await runChecks(
            root,
            selected(['a', 'b']),
            compileRules([
                { name: 'Before', pattern: '*', commands: [shared] },
                { name: 'Checks', pattern: '${file:*}', commands: [lint, format, shared, shared] },
            ]),
            new AbortController().signal,
        );
        expect(result.uniqueCommands).toBe(7);
        expect(result.failedFiles).toBe(0);
        expect(await Deno.readTextFile(`${root}/order`)).toBe(
            '["",""]\nlint a\nlint b\nformat a\nformat b\n["formatted","formatted"]\n["formatted","formatted"]\n',
        );
        expect(
            result.rules
                .filter((rule) => rule.kind === 'classic')
                .map(({ name, files }) => [name, files.map(({ path, status }) => [path, status])]),
        ).toEqual([
            [
                'Before',
                [
                    ['a', 'ok'],
                    ['b', 'ok'],
                ],
            ],
            [
                'Checks',
                [
                    ['a', 'ok'],
                    ['b', 'ok'],
                ],
            ],
        ]);
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('runChecks shares failures and stops later commands only for failed paths', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        const check = command(
            "if (Deno.args[0] === 'txt') { console.error('failed'); Deno.exit(2); }",
            '${extension}',
        );
        const mark = command(
            "Deno.writeTextFileSync('order', Deno.args[0] + '\\n', {append:true});",
            '${file}',
        );
        const result = await runChecks(
            root,
            selected(['a.txt', 'b.txt', 'c.md']),
            compileRules([
                { pattern: '${file:*}.${extension:*}', commands: [check, mark] },
                { pattern: '${file:*}', commands: [mark] },
            ]),
            new AbortController().signal,
        );
        expect(result.uniqueCommands).toBe(4);
        expect(result.failedFiles).toBe(2);
        expect(await Deno.readTextFile(`${root}/order`)).toBe('c\nc.md\n');
        expect(
            result.rules
                .filter((rule) => rule.kind === 'classic')
                .map(({ files }) => files.map(({ status }) => status)),
        ).toEqual([
            ['fail', 'fail', 'ok'],
            ['skipped', 'skipped', 'ok'],
        ]);
        const [first] = result.rules;
        const [a, b] = first?.kind === 'classic' ? first.files : [];
        expect(a?.commands).toHaveLength(1);
        expect(a?.commands[0]?.output).toBe('failed\n');
        expect(a?.commands[0]).toBe(b?.commands[0]);
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('runChecks checks literal dependencies when reached and skips unsafe paths', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        await Deno.mkdir(`${root}/directory`);
        await Deno.writeTextFile(`${root}/file`, '');
        await Deno.writeTextFile(`${root}/directory/child`, '');
        await Deno.symlink(`${root}/file`, `${root}/link`);
        await Deno.symlink(`${root}/directory`, `${root}/ancestor`);
        const create = command("Deno.writeTextFileSync('literal*', '');");
        const remove = command("Deno.removeSync('literal*');");
        const rules = compileRules([
            ...['missing', 'directory', 'link', 'ancestor/child', 'file/child'].map((required) => ({
                pattern: '*',
                requires: [required],
                commands: [['unreachable']],
            })),
            { pattern: 'a', commands: [create] },
            { pattern: '*', requires: ['literal*'], commands: [remove] },
            { pattern: '*', commands: [[], []] },
            { pattern: '*', commands: [] },
        ]);
        const result = await runChecks(
            root,
            selected(['a', 'b']),
            rules,
            new AbortController().signal,
        );
        expect(result).toMatchObject({ uniqueCommands: 2, failedFiles: 0 });
        expect(result.files.map((file) => file.status)).toEqual(['ok', 'ok']);
        expect(result.rules[6]).toMatchObject({ files: [{ status: 'ok' }, { status: 'ok' }] });
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('runChecks streams complete lines from independent pipes once per command', async () => {
    const check = command(`
const encode = (text) => new TextEncoder().encode(text);
const out = encode('out 😀');
const err = encode('err é');
await Deno.stdout.write(out.subarray(0, -2));
await Deno.stderr.write(err.subarray(0, -1));
await new Promise(resolve => setTimeout(resolve, 30));
await Deno.stdout.write(out.subarray(-2));
await Deno.stderr.write(err.subarray(-1));
await Deno.stdout.write(encode('\\r'));
await new Promise(resolve => setTimeout(resolve, 30));
await Deno.stdout.write(encode('\\n\\nout two\\nout tail\\r'));
await Deno.stderr.write(encode('\\nerr two\\r\\nerr tail'));
Deno.exit(2);
`);
    const headings: string[][] = [];
    const lines: string[] = [];
    const result = await runChecks(
        '.',
        selected(['a', 'b']),
        compileRules([{ pattern: '*', commands: [check] }]),
        new AbortController().signal,
        false,
        {
            onStart: (argv) => headings.push(argv),
            onLine: (line) => {
                expect(headings).toEqual([check]);
                lines.push(line);
            },
        },
    );
    expect(result).toMatchObject({ uniqueCommands: 1, failedFiles: 2 });
    expect(headings).toEqual([check]);
    expect(lines.filter((line) => line.startsWith('out') || line === '')).toEqual([
        'out 😀',
        '',
        'out two',
        'out tail\r',
    ]);
    expect(lines.filter((line) => line.startsWith('err'))).toEqual([
        'err é',
        'err two',
        'err tail',
    ]);
    expect(lines).toHaveLength(7);
    expect(result.files.map(({ path, status }) => [path, status])).toEqual([
        ['a', 'fail'],
        ['b', 'fail'],
    ]);
    expect(result.files[0]?.commands).toEqual([{ command: check, status: 'fail', output: '' }]);
    expect(result.files[0]?.commands[0]).toBe(result.files[1]?.commands[0]);
});

Deno.test('executeCommand streams a successful command without storing its output', async () => {
    const check = command("console.log('ok');");
    const lines: string[] = [];
    expect(
        await executeCommand('.', check, new AbortController().signal, false, {
            onStart: () => {},
            onLine: (line) => lines.push(line),
        }),
    ).toEqual({ command: check, status: 'ok', output: '' });
    expect(lines).toEqual(['ok']);
});

Deno.test('runChecks preserves argument boundaries and complete output, including launch errors', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        const code =
            "console.log(JSON.stringify(Deno.args)); console.log('😀'.repeat(20000)); console.error('end');";
        const commands = [command(code, 'a b', 'c'), command(code, 'a', 'b c')];
        const missing = [`${root}/missing`];
        const result = await runChecks(
            root,
            selected(['a', 'b']),
            compileRules([{ pattern: '*', commands: [...commands, missing] }]),
            new AbortController().signal,
        );
        expect(result).toMatchObject({ uniqueCommands: 3, failedFiles: 2 });
        expect(result.files[0]?.commands).toEqual(result.files[1]?.commands);
        expect(result.files[0]?.commands[0]?.output).toBe(
            '["a b","c"]\n' + '😀'.repeat(20000) + '\nend\n',
        );
        expect(result.files[0]?.commands[1]?.output).toBe(
            '["a","b c"]\n' + '😀'.repeat(20000) + '\nend\n',
        );
        expect(result.files[0]?.commands[2]?.status).toBe('fail');
        expect(result.files[0]?.commands[2]?.output).toContain('missing');
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('runChecks propagates dependency I/O errors', async () => {
    const original = Deno.lstat;
    const error = new Deno.errors.PermissionDenied('denied');
    Deno.lstat = () => Promise.reject(error);
    try {
        await expect(
            runChecks(
                '.',
                selected(['a']),
                compileRules([{ pattern: '*', requires: ['file'], commands: [] }]),
                new AbortController().signal,
            ),
        ).rejects.toBe(error);
    } finally {
        Deno.lstat = original;
    }
});

Deno.test('runChecks propagates cancellation before execution and during a command', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(runChecks('.', [], [], controller.signal)).rejects.toBe(controller.signal.reason);
    const root = await Deno.realPath(await Deno.makeTempDir());
    const running = new AbortController();
    const timer = setTimeout(() => running.abort(), 100);
    try {
        await expect(
            runChecks(
                root,
                selected(['a']),
                compileRules([
                    {
                        pattern: '*',
                        commands: [
                            command('await new Promise(resolve => setTimeout(resolve, 10000));'),
                        ],
                    },
                ]),
                running.signal,
            ),
        ).rejects.toThrow('aborted');
        expect(running.signal.aborted).toBe(true);
    } finally {
        clearTimeout(timer);
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('runChecks skips filesystem roots, non-directory errors, and uncompiled empty commands', async () => {
    const result = await runChecks(
        '.',
        selected(['a']),
        [
            { kind: 'classic', match: () => ({ requires: ['/'], commands: [['unreachable']] }) },
            { kind: 'classic', match: () => ({ requires: [], commands: [[]] }) },
        ],
        new AbortController().signal,
    );
    expect(result).toMatchObject({ uniqueCommands: 0, failedFiles: 0 });
    expect(result.files).toEqual([{ path: 'a', status: 'skipped', commands: [] }]);
    const original = Deno.lstat;
    Deno.lstat = () => Promise.reject(new Deno.errors.NotADirectory());
    try {
        const result = await runChecks(
            '.',
            selected(['a']),
            compileRules([{ pattern: '*', requires: ['file/child'], commands: [['unreachable']] }]),
            new AbortController().signal,
        );
        expect(result).toMatchObject({ uniqueCommands: 0, failedFiles: 0 });
    } finally {
        Deno.lstat = original;
    }
});

Deno.test('executeCommand rejects an empty command', async () => {
    await expect(executeCommand('.', [], new AbortController().signal)).rejects.toThrow(
        'Cannot execute an empty command',
    );
});

Deno.test('executeCommand settles a streaming child after cancellation or a listener error', async () => {
    const check = command(
        "console.log('started'); await new Promise(resolve => setTimeout(resolve, 5000));",
    );
    const cancelled = new AbortController();
    const error = new Error('stop streaming');
    const lines: string[] = [];
    await expect(
        executeCommand('.', check, cancelled.signal, false, {
            onStart: () => {},
            onLine: (line) => {
                lines.push(line);
                cancelled.abort(error);
            },
        }),
    ).rejects.toBe(error);
    expect(lines).toEqual(['started']);

    expect(
        await executeCommand('.', check, new AbortController().signal, false, {
            onStart: () => {},
            onLine: () => {
                throw error;
            },
        }),
    ).toEqual({ command: check, status: 'fail', output: String(error) });
});

Deno.test('runChecks dry run expands rules, checks required files, and reuses planned commands', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        await Deno.writeTextFile(`${root}/a.required`, '');
        const shared = command("Deno.writeTextFileSync('marker', '')");
        const result = await runChecks(
            root,
            selected(['a.ts', 'b.ts', 'other']),
            compileRules([
                {
                    pattern: '${file:*}.ts',
                    requires: ['${file}.required'],
                    commands: [['test', '${file}']],
                },
                { pattern: '*.ts', commands: [shared] },
                { pattern: '*', requires: ['missing'], commands: [['unreachable']] },
            ]),
            new AbortController().signal,
            true,
            {
                onStart: () => {
                    throw new Error('unexpected dry-run heading');
                },
                onLine: () => {
                    throw new Error('unexpected dry-run output');
                },
            },
        );
        expect(result).toMatchObject({ uniqueCommands: 2, failedFiles: 0 });
        expect(result.files).toEqual([
            {
                path: 'a.ts',
                status: 'planned',
                commands: [
                    { command: ['test', 'a'], status: 'planned', output: '' },
                    { command: shared, status: 'planned', output: '' },
                ],
            },
            {
                path: 'b.ts',
                status: 'planned',
                commands: [{ command: shared, status: 'planned', output: '' }],
            },
            { path: 'other', status: 'skipped', commands: [] },
        ]);
        expect(result.files[0]?.commands[1]).toBe(result.files[1]?.commands[0]);
        await expect(Deno.stat(`${root}/marker`)).rejects.toThrow();
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test('runChecks interleaves batches with classic rules and isolates their failures', async () => {
    const root = await Deno.realPath(await Deno.makeTempDir());
    try {
        await Deno.writeTextFile(`${root}/b b.txt`, 'initial');
        const record = command(
            "const [phase, ...paths] = Deno.args; const contents = Deno.readTextFileSync('b b.txt'); Deno.writeTextFileSync('order', JSON.stringify([phase, contents, ...paths]) + String.fromCharCode(10), {append:true});",
        );
        const batch = {
            kind: 'batch' as const,
            patterns: ['${path:*}.txt', '${path:*}'],
            argsPerPath: ['${@path}', '${path}'],
        };
        const failed = command("console.error('batch diagnostic'); Deno.exit(2)");
        const result = await runChecks(
            root,
            [...selected(['a.txt', 'b b.txt', 'c.txt']), { path: 'gone.txt', deleted: true }],
            compileRules([
                {
                    ...batch,
                    commands: [
                        [...record, 'first'],
                        [...record, 'second'],
                    ],
                },
                {
                    pattern: 'b b.txt',
                    commands: [command("Deno.writeTextFileSync('b b.txt', 'formatted');")],
                },
                { pattern: '?.txt', commands: [command('Deno.exit(1)')] },
                { ...batch, commands: [['unreachable']] },
                {
                    ...batch,
                    patterns: ['b ${path:*}.txt'],
                    commands: [[...record, 'after'], failed, ['unreachable']],
                },
                { ...batch, patterns: ['other/${path:**}'], commands: [['unreachable']] },
                { pattern: 'b b.txt', commands: [[...record, 'last']] },
            ]),
            new AbortController().signal,
        );
        const order = (await Deno.readTextFile(`${root}/order`))
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line));
        expect(order).toEqual([
            ['first', 'initial', 'a.txt', 'a', 'b b.txt', 'b b', 'c.txt', 'c', 'gone.txt', 'gone'],
            ['second', 'initial', 'a.txt', 'a', 'b b.txt', 'b b', 'c.txt', 'c', 'gone.txt', 'gone'],
            ['after', 'formatted', 'b b.txt', 'b'],
            ['last', 'formatted'],
        ]);
        expect(result).toMatchObject({ uniqueCommands: 7, failedFiles: 2, failedBatches: 1 });
        expect(result.rules[3]).toMatchObject({
            kind: 'batch',
            status: 'skipped',
            paths: ['a.txt', 'b b.txt', 'c.txt', 'gone.txt'],
            blockedBy: ['a.txt', 'c.txt'],
            commands: [],
        });
        expect(result.rules[4]).toMatchObject({
            kind: 'batch',
            status: 'fail',
            paths: ['b b.txt'],
            blockedBy: [],
            commands: [
                { status: 'ok' },
                {
                    command: [...failed, 'b b.txt', 'b'],
                    status: 'fail',
                    output: 'batch diagnostic\n',
                },
            ],
        });
        expect(result.rules[5]).toMatchObject({
            kind: 'batch',
            status: 'skipped',
            paths: [],
            blockedBy: [],
            commands: [],
        });
    } finally {
        await Deno.remove(root, { recursive: true });
    }
});
