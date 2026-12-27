import { NO_COLOR } from './environment.ts';

const ANSI = {
    cyan: '\x1b[36m',
    dim: '\x1b[2m',
    green: '\x1b[32m',
    magenta: '\x1b[35m',
    reset: '\x1b[0m',
    yellow: '\x1b[93m',
    orange: '\x1b[33m',
    red: '\x1b[31m',
    gray: '\x1b[90m',
    el: '\x1b[0K',
    ed: '\x1b[0J',
};

/**
 * Returns the ANSI escape code string to clear the current line.
 * @returns The ANSI escape code string to clear the current line.
 */
export function clear(): string {
    return ANSI.el;
}

/**
 * Returns the ANSI escape code string to clear the screen from the cursor down.
 * @returns The ANSI escape code string to clear the screen from the cursor down.
 */
export function erase(): string {
    return ANSI.ed;
}

/**
 * Returns the ANSI escape code string to color the text cyan.
 * @param value The text to color.
 * @returns The ANSI escape code string to color the text cyan.
 */
export function cyan(value: string): string {
    if (NO_COLOR) {
        return value;
    }

    return `${ANSI.cyan}${value}${ANSI.reset}`;
}

/**
 * Returns the ANSI escape code string to color the text dim.
 * @param value The text to color.
 * @returns The ANSI escape code string to color the text dim.
 */
export function dim(value: string): string {
    if (NO_COLOR) {
        return value;
    }

    return `${ANSI.dim}${value}${ANSI.reset}`;
}

/**
 * Returns the ANSI escape code string to color the text green.
 * @param value The text to color.
 * @returns The ANSI escape code string to color the text green.
 */
export function green(value: string): string {
    if (NO_COLOR) {
        return value;
    }

    return `${ANSI.green}${value}${ANSI.reset}`;
}

/**
 * Returns the ANSI escape code string to color the text magenta.
 * @param value The text to color.
 * @returns The ANSI escape code string to color the text magenta.
 */
export function magenta(value: string): string {
    if (NO_COLOR) {
        return value;
    }

    return `${ANSI.magenta}${value}${ANSI.reset}`;
}

/**
 * Returns the ANSI escape code string to color the text yellow.
 * @param value The text to color.
 * @returns The ANSI escape code string to color the text yellow.
 */
export function yellow(value: string): string {
    if (NO_COLOR) {
        return value;
    }

    return `${ANSI.yellow}${value}${ANSI.reset}`;
}

/**
 * Returns the ANSI escape code string to color the text orange.
 * @param value The text to color.
 * @returns The ANSI escape code string to color the text orange.
 */
export function orange(value: string): string {
    if (NO_COLOR) {
        return value;
    }

    return `${ANSI.orange}${value}${ANSI.reset}`;
}

/**
 * Returns the ANSI escape code string to color the text gray.
 * @param value The text to color.
 * @returns The ANSI escape code string to color the text gray.
 */
export function gray(value: string): string {
    if (NO_COLOR) {
        return value;
    }

    return `${ANSI.gray}${value}${ANSI.reset}`;
}

/**
 * Returns the ANSI escape code string to color the text red.
 * @param value The text to color.
 * @returns The ANSI escape code string to color the text red.
 */
export function red(value: string): string {
    if (NO_COLOR) {
        return value;
    }

    return `${ANSI.red}${value}${ANSI.reset}`;
}
