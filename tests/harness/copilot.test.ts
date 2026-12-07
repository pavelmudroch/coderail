import { homedir } from 'node:os';

import { expect } from '@std/expect';
import { join, resolve } from '@std/path';

import type { ConnectorFile } from '../../src/harness/connector.ts';
import { CopilotConnector } from '../../src/harness/copilot.ts';

const encoder = new TextEncoder();
const local = { scope: 'local', projectRoot: '/project' } as const;

function file(path: string, text: string): ConnectorFile {
    return { path, content: encoder.encode(text) };
}

Deno.test('Copilot resolves native homes and ignores global overrides for local installs', () => {
    const original = Deno.env.get('COPILOT_HOME');
    const custom = join(homedir(), 'alternate-copilot');
    try {
        for (const value of [undefined, '', custom, 'relative']) {
            if (value === undefined) {
                Deno.env.delete('COPILOT_HOME');
            } else {
                Deno.env.set('COPILOT_HOME', value);
            }
            if (value === 'relative') {
                expect(() => new CopilotConnector({ scope: 'global' })).toThrow(
                    'COPILOT_HOME must be an absolute path.',
                );
            } else {
                using connector = new CopilotConnector({ scope: 'global' });
                expect(connector.name).toBe('copilot');
                expect(connector.home).toBe(value || join(homedir(), '.copilot'));
            }
            using connector = new CopilotConnector(local);
            expect(connector.home).toBe(resolve('/project', '.github'));
        }
    } finally {
        if (original === undefined) {
            Deno.env.delete('COPILOT_HOME');
        } else {
            Deno.env.set('COPILOT_HOME', original);
        }
    }
});

Deno.test('Copilot translates skill references and preserves invocation flags and supporting files', async () => {
    using connector = new CopilotConnector(local);
    expect(
        connector.translatePrompt('Use <skill>one</skill> then <skill>two</skill> or /three.'),
    ).toBe('Use /one then /two or /three.');
    for (const flag of [
        '',
        'disable-model-invocation: true\r\n',
        'disable-model-invocation: false\r\n',
    ]) {
        const skill =
            '\uFEFF---\r\nname: sample\r\ndescription: Use <skill>one</skill>\r\n' +
            flag +
            '---\r\nTry <skill>two</skill> 🐈';
        const binary = new Uint8Array([0x89, 0x50, 0xff]);
        const nulBinary = encoder.encode('\0<skill>keep</skill>');
        const inputs = [
            file('SKILL.md', skill),
            file('nested/NOTES.md', 'Use <skill>sample</skill>.'),
            file('nested/details.txt', '<skill>one</skill>'),
            { path: 'image.png', content: binary },
            { path: 'data.bin', content: nulBinary },
        ];
        const before = structuredClone(inputs);
        const outputs = await connector.translateSkill('sample', inputs);
        expect(outputs).toEqual([
            file(
                'skills/sample/SKILL.md',
                skill.replace('<skill>one</skill>', '/one').replace('<skill>two</skill>', '/two'),
            ),
            file('skills/sample/nested/NOTES.md', 'Use /sample.'),
            file('skills/sample/nested/details.txt', '/one'),
            { path: 'skills/sample/image.png', content: binary },
            { path: 'skills/sample/data.bin', content: nulBinary },
        ]);
        for (const output of outputs) {
            output.content.fill(0);
        }
        expect(inputs).toEqual(before);
    }
});

Deno.test('Copilot generates a native Markdown agent profile from neutral metadata and body', async () => {
    using connector = new CopilotConnector(local);
    const input = file(
        'nested/worker.md',
        "\uFEFF---\r\nname: worker\r\ndescription: 'Run: <skill>sample</skill>'\r\nextra: data\r\n---\r\n\r\nTry <skill>sample</skill> 🐈",
    );
    const before = structuredClone(input);
    const outputs = await connector.translateSubagent(input);
    expect(outputs).toEqual([
        file(
            'agents/worker.agent.md',
            '---\nname: "worker"\ndescription: "Run: /sample"\n---\n\r\nTry /sample 🐈',
        ),
    ]);
    for (const output of outputs) {
        output.content.fill(0);
    }
    expect(input).toEqual(before);
});

Deno.test('Copilot translates general instructions to the canonical home-relative path', async () => {
    using connector = new CopilotConnector(local);
    const input = file('AGENTS.md', '\uFEFFUse <skill>sample</skill>.\r\n');
    const before = structuredClone(input);
    const output = await connector.translateGlobalInstructions(input);
    expect(output).toEqual([file('copilot-instructions.md', '\uFEFFUse /sample.\r\n')]);
    output[0]?.content.fill(0);
    expect(input).toEqual(before);
});

Deno.test('Copilot rejects invalid Markdown assets', async () => {
    using connector = new CopilotConnector(local);
    const skill = '---\nname: sample\ndescription: Example\n---\nBody';
    const invalid = (path: string): ConnectorFile => ({ path, content: new Uint8Array([255]) });
    await expect(connector.translateSkill('sample', [])).rejects.toThrow('missing root SKILL.md');
    for (const [source, error] of [
        [invalid('SKILL.md'), 'invalid UTF-8 Markdown'],
        [file('SKILL.md', '---\nname: sample'), 'SyntaxError: Unclosed frontmatter'],
        [file('SKILL.md', skill.replace('name: sample', 'name: false')), 'frontmatter name'],
        [
            file('SKILL.md', skill.replace('name: sample', 'name: wrong')),
            'frontmatter name must equal "sample"',
        ],
        [
            file('SKILL.md', skill.replace('description: Example', 'description: " "')),
            'frontmatter description',
        ],
        [
            file(
                'SKILL.md',
                skill.replace(
                    'description: Example',
                    'description: Example\ndisable-model-invocation: "true"',
                ),
            ),
            'disable-model-invocation must be a boolean',
        ],
    ] as const) {
        await expect(connector.translateSkill('sample', [source])).rejects.toThrow(
            `skills/sample/SKILL.md: ${error}`,
        );
    }
    await expect(
        connector.translateSkill('sample', [file('SKILL.md', skill), invalid('nested/bad.MD')]),
    ).rejects.toThrow('skills/sample/nested/bad.MD: invalid UTF-8 Markdown');
    await expect(connector.translateSubagent(invalid('worker.md'))).rejects.toThrow(
        'worker.md: invalid UTF-8 Markdown',
    );
    await expect(connector.translateSubagent(file('worker.md', skill))).rejects.toThrow(
        'worker.md: frontmatter name must equal "worker"',
    );
    await expect(connector.translateGlobalInstructions(invalid('AGENTS.md'))).rejects.toThrow(
        'AGENTS.md: invalid UTF-8 Markdown',
    );
});
