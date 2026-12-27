import * as ANSI from './ansi.ts';
import { ENABLE_TRACE } from './environment.ts';
import { level } from './level.ts';

/**
 * Log message types used by the logging functions.
 */
export type Message =
    | string
    | number
    | boolean
    | null
    | undefined
    | Error
    | Record<string, string | number | boolean | null | undefined>;

/**
 * Logs trace messages to the console if tracing is enabled. Outputs to standard error.
 * @param messages The messages to log.
 * @returns void
 */
export function trace(...messages: Message[]): void {
    if (!ENABLE_TRACE) {
        return;
    }

    const messageParts: string[] = [];
    for (const message of messages) {
        messageParts.push(stringifyMessage(message));
    }
    console.trace(messageParts.join(''));
}

/**
 * Logs informational messages to the console if verbose logging is enabled. Outputs to standard error.
 * @param messages The messages to log.
 * @returns void
 */
export function info(...messages: Message[]): void {
    if (!level.verbose) {
        return;
    }

    const messageParts: string[] = [];
    for (const message of messages) {
        messageParts.push(stringifyMessage(message));
    }
    console.warn(messageParts.join(''));
}

/**
 * Logs warning messages to the console if quiet logging is not enabled. Outputs to standard error.
 * @param messages The messages to log.
 * @returns void
 */
export function warn(...messages: Message[]): void {
    if (level.quiet) {
        return;
    }

    const messageParts = [ANSI.orange('Warn: ')];
    for (const message of messages) {
        messageParts.push(stringifyMessage(message));
    }
    console.warn(messageParts.join(''));
}

/**
 * Logs error messages to the console. Outputs to standard error.
 * @param messages The messages to log.
 * @returns void
 */
export function error(...messages: Message[]): void {
    const messageParts = [ANSI.red('Error: ')];
    for (const message of messages) {
        messageParts.push(stringifyMessage(message));
    }
    console.error(messageParts.join(''));
}

/**
 * Logs output messages to the console. Outputs to standard output.
 * @param messages The messages to log.
 * @returns void
 */
export function output(...messages: Message[]): void {
    const messageParts: string[] = [];
    for (const message of messages) {
        messageParts.push(stringifyMessage(message));
    }
    console.log(messageParts.join(''));
}

function stringifyMessage(message: unknown): string {
    switch (typeof message) {
        case 'string':
            return message;
        case 'number':
            return ANSI.cyan(String(message));
        case 'boolean':
            return ANSI.magenta(String(message));
        case 'undefined':
            return ANSI.gray(String(message));
        case 'object':
            if (message === null) {
                return ANSI.gray(String(message));
            }
            if (message instanceof Error) {
                return getErrorChain(message).join(': ');
            }
            return JSON.stringify(message);
        default: {
            return String(message);
        }
    }
}

function getErrorChain(error: Error): string[] {
    const chain: string[] = [error.message];
    const seen = new Set<unknown>();
    seen.add(error);
    let nextError: unknown = error.cause;
    while (nextError !== undefined) {
        if (seen.has(nextError)) {
            chain.push('[Circular]');
            break;
        }
        seen.add(nextError);

        if (nextError instanceof Error) {
            chain.push(nextError.message);
            nextError = nextError.cause;
            continue;
        }

        chain.push(stringifyMessage(nextError));
        break;
    }
    return chain;
}
