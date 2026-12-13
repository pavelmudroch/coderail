import { Log } from '@log';
import { join, parse, resolve, SEPARATOR } from '@std/path';

import type { CompiledBatchRule, CompiledRule } from './compile-rules.ts';
import type { SelectedPath } from './select-files.ts';

export type CommandResult = {
    command: string[];
    status: 'ok' | 'fail' | 'planned';
    output: string;
};

export type FileResult = {
    path: string;
    status: CommandResult['status'] | 'skipped';
    commands: CommandResult[];
};

export type CommandNotifications = {
    onStart: (command: string[]) => void;
    onLine: (line: string) => void;
};

async function isRequiredFile(path: string, signal: AbortSignal): Promise<boolean> {
    const root = parse(path).root;
    const parts = path.slice(root.length).split(SEPARATOR).filter(Boolean);
    let current = root;
    try {
        for (const [index, part] of parts.entries()) {
            signal.throwIfAborted();
            current = join(current, part);
            const info = await Deno.lstat(current);
            signal.throwIfAborted();
            if (index === parts.length - 1) {
                return info.isFile;
            }
            if (!info.isDirectory) {
                return false;
            }
        }
        return false;
    } catch (error) {
        signal.throwIfAborted();
        if (error instanceof Deno.errors.NotFound || error instanceof Deno.errors.NotADirectory) {
            return false;
        }
        throw error;
    }
}

type ClassicResult = {
    kind: 'classic';
    name?: string;
    files: FileResult[];
};

type BatchResult = {
    kind: 'batch';
    name?: string;
    status: FileResult['status'];
    paths: string[];
    blockedBy: string[];
    commands: CommandResult[];
};

type RuleResult = ClassicResult | BatchResult;

type CheckResults = {
    rules: RuleResult[];
    files: FileResult[];
    uniqueCommands: number;
    failedFiles: number;
    failedBatches: number;
};

export async function runChecks(
    root: string,
    paths: SelectedPath[],
    rules: CompiledRule[],
    signal: AbortSignal,
    dry = false,
    notifications?: CommandNotifications,
): Promise<CheckResults> {
    signal.throwIfAborted();
    const files: FileResult[] = [];
    const batchFiles = paths.map(({ path, deleted }): FileResult => {
        Log.debug(`Checking file "${path}"`);
        const file: FileResult = { path, status: 'skipped', commands: [] };
        if (!deleted) {
            files.push(file);
        }
        return file;
    });
    const results: RuleResult[] = [];
    let uniqueCommands = 0;
    let failedFiles = 0;
    let failedBatches = 0;
    for (const rule of rules) {
        if (rule.kind === 'batch') {
            const result = await runBatch(root, batchFiles, rule, signal, dry, notifications);
            results.push(result);
            uniqueCommands += result.commands.length;
            if (result.status === 'fail') {
                failedBatches++;
            }
            continue;
        }

        const result: ClassicResult = { kind: 'classic', name: rule.name, files: [] };
        results.push(result);
        const eligible: { file: FileResult; row: FileResult; commands: string[][] }[] = [];
        for (const file of files) {
            signal.throwIfAborted();
            const expanded = rule.match(file.path);
            if (!expanded) {
                continue;
            }

            const row: FileResult = { path: file.path, status: 'skipped', commands: [] };
            result.files.push(row);
            if (file.status === 'fail') {
                continue;
            }

            let available = true;
            for (const required of expanded.requires) {
                if (!(await isRequiredFile(resolve(root, required), signal))) {
                    available = false;
                    break;
                }
            }
            if (available) {
                eligible.push({ file, row, commands: expanded.commands });
            }
        }

        // Every match of a compiled rule expands the same command positions.
        for (const position of eligible[0]?.commands.keys() ?? []) {
            const cache = new Map<string, CommandResult>();
            for (const { file, row, commands } of eligible) {
                signal.throwIfAborted();
                const command = commands[position];
                if (!command?.length || file.status === 'fail') {
                    continue;
                }

                const key = JSON.stringify(command);
                let outcome = cache.get(key);
                if (!outcome) {
                    outcome = await executeCommand(root, command, signal, dry, notifications);
                    cache.set(key, outcome);
                    uniqueCommands++;
                }
                file.commands.push(outcome);
                file.status = outcome.status;
                row.commands.push(outcome);
                row.status = outcome.status;
                if (outcome.status === 'fail') {
                    failedFiles++;
                }
            }
        }
    }
    signal.throwIfAborted();
    return { rules: results, files, uniqueCommands, failedFiles, failedBatches };
}

async function runBatch(
    root: string,
    files: FileResult[],
    rule: CompiledBatchRule,
    signal: AbortSignal,
    dry: boolean,
    notifications?: CommandNotifications,
): Promise<BatchResult> {
    const result: BatchResult = {
        kind: 'batch',
        name: rule.name,
        status: 'skipped',
        paths: [],
        blockedBy: [],
        commands: [],
    };
    const groups: string[][] = [];
    for (const file of files) {
        signal.throwIfAborted();
        const args = rule.match(file.path);
        if (!args) {
            continue;
        }
        result.paths.push(file.path);
        if (file.status === 'fail') {
            result.blockedBy.push(file.path);
        }
        groups.push(args);
    }

    if (result.paths.length === 0 || result.blockedBy.length > 0) {
        return result;
    }

    const suffix = groups.flat();
    for (const command of rule.commands) {
        const outcome = await executeCommand(
            root,
            [...command, ...suffix],
            signal,
            dry,
            notifications,
        );
        result.commands.push(outcome);
        result.status = outcome.status;
        if (outcome.status === 'fail') {
            break;
        }
    }
    return result;
}

export async function executeCommand(
    root: string,
    command: string[],
    signal: AbortSignal,
    dry = false,
    notifications?: CommandNotifications,
): Promise<CommandResult> {
    signal.throwIfAborted();
    const [executable, ...args] = command;
    if (executable === undefined) {
        throw new Error('Cannot execute an empty command');
    }
    if (dry) {
        return { command, status: 'planned', output: '' };
    }
    try {
        const options = {
            args,
            cwd: root,
            stdin: 'null',
            stdout: 'piped',
            stderr: 'piped',
        } as const satisfies Deno.CommandOptions;
        if (notifications) {
            const streaming = new AbortController();
            const childSignal = AbortSignal.any([signal, streaming.signal]);
            notifications.onStart(command);
            signal.throwIfAborted();
            const child = new Deno.Command(executable, { ...options, signal: childSignal }).spawn();
            const completion = [
                child.status,
                streamLines(child.stdout, notifications.onLine, childSignal),
                streamLines(child.stderr, notifications.onLine, childSignal),
            ] as const;
            try {
                const [status] = await Promise.all(completion);
                signal.throwIfAborted();
                return { command, status: status.success ? 'ok' : 'fail', output: '' };
            } catch (error) {
                streaming.abort();
                await Promise.allSettled(completion);
                throw error;
            }
        }
        const output = await new Deno.Command(executable, { ...options, signal }).output();
        signal.throwIfAborted();
        const decoder = new TextDecoder();
        return {
            command,
            status: output.success ? 'ok' : 'fail',
            output: decoder.decode(output.stdout) + decoder.decode(output.stderr),
        };
    } catch (error) {
        signal.throwIfAborted();
        return { command, status: 'fail', output: String(error) };
    }
}

function streamLines(
    pipe: ReadableStream<Uint8Array>,
    onLine: CommandNotifications['onLine'],
    signal: AbortSignal,
): Promise<void> {
    let pending = '';
    return pipe.pipeThrough(new TextDecoderStream()).pipeTo(
        new WritableStream<string>({
            write(chunk) {
                let start = 0;
                for (let end = chunk.indexOf('\n'); end !== -1; end = chunk.indexOf('\n', start)) {
                    const line = pending + chunk.slice(start, end);
                    onLine(line.replace(/\r$/, ''));
                    pending = '';
                    start = end + 1;
                }
                pending += chunk.slice(start);
            },
            close() {
                if (pending.length > 0) {
                    onLine(pending);
                }
            },
        }),
        { signal },
    );
}
