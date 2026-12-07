import { homedir } from 'node:os';

import { Md, type Markdown } from '@md';
import { basename, extname, isAbsolute, join, resolve } from '@std/path';

import type { ConnectorFile, HarnessConnector, InstallationTarget } from './connector.ts';

export class CopilotConnector implements HarnessConnector {
    readonly name = 'copilot';
    readonly home: string;

    constructor(target: InstallationTarget) {
        if (target.scope === 'local') {
            this.home = resolve(target.projectRoot, '.github');
        } else {
            const override = Deno.env.get('COPILOT_HOME');
            if (override && !isAbsolute(override)) {
                throw new Error('COPILOT_HOME must be an absolute path.');
            }
            this.home = resolve(override || join(homedir(), '.copilot'));
        }
    }

    translatePrompt(prompt: string): string {
        return prompt.replaceAll(/<skill>([^<]+)<\/skill>/g, '/$1');
    }

    async translateSkill(name: string, files: ConnectorFile[]): Promise<ConnectorFile[]> {
        const prefix = `skills/${name}/`;
        const root = files.find((file) => file.path === 'SKILL.md');
        if (!root) {
            throw new Error(`${prefix}SKILL.md: missing root SKILL.md.`);
        }
        const source = { ...root, path: `${prefix}SKILL.md` };
        const { frontmatter, content } = await parseMetadata(
            decodeMarkdown(source),
            source.path,
            name,
        );
        await content.cancel();
        const flag = frontmatter['disable-model-invocation'];
        if (flag !== undefined && typeof flag !== 'boolean') {
            throw new Error(`${source.path}: disable-model-invocation must be a boolean.`);
        }
        return files.map((file) => {
            const path = prefix + file.path;
            if (extname(file.path).toLowerCase() === '.md') {
                return {
                    path,
                    content: new TextEncoder().encode(
                        this.translatePrompt(decodeMarkdown({ ...file, path })),
                    ),
                };
            }
            return { path, content: this.#translateSupport(file.content) };
        });
    }

    translateGlobalInstructions(file: ConnectorFile): Promise<ConnectorFile[]> {
        return Promise.resolve().then(() => [
            {
                path: 'copilot-instructions.md',
                content: new TextEncoder().encode(this.translatePrompt(decodeMarkdown(file))),
            },
        ]);
    }

    async translateSubagent(file: ConnectorFile): Promise<ConnectorFile[]> {
        const name = basename(file.path, '.md');
        const { frontmatter, content } = await parseMetadata(decodeMarkdown(file), file.path, name);
        const profile = Md.toStream({
            frontmatter: { name, description: frontmatter.description },
            content,
        });
        let text = '';
        for await (const chunk of profile) {
            text += chunk;
        }
        return [
            {
                path: `agents/${name}.agent.md`,
                content: new TextEncoder().encode(this.translatePrompt(text)),
            },
        ];
    }

    #translateSupport(content: Uint8Array): Uint8Array {
        try {
            const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(content);
            if (!text.includes('\0')) {
                return new TextEncoder().encode(this.translatePrompt(text));
            }
        } catch {
            // Non-UTF-8 supporting files are copied as binary assets.
        }
        return content.slice();
    }

    [Symbol.dispose](): void {}
}

function decodeMarkdown(file: ConnectorFile): string {
    try {
        return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(file.content);
    } catch (cause) {
        throw new Error(`${file.path}: invalid UTF-8 Markdown.`, { cause });
    }
}

async function parseMetadata(text: string, path: string, name: string): Promise<Markdown> {
    const markdown = await Md.parse(
        new ReadableStream<string>({
            start(controller): void {
                controller.enqueue(text.replace(/^\uFEFF/, ''));
                controller.close();
            },
        }),
    ).catch((cause) => {
        throw new Error(`${path}: ${String(cause)}`, { cause });
    });
    for (const property of ['name', 'description']) {
        const value = markdown.frontmatter[property];
        if (typeof value !== 'string' || value.trim() === '') {
            await markdown.content.cancel();
            throw new Error(`${path}: frontmatter ${property} must be a nonblank string.`);
        }
    }
    if (markdown.frontmatter.name !== name) {
        await markdown.content.cancel();
        throw new Error(`${path}: frontmatter name must equal "${name}".`);
    }
    return markdown;
}
