/**
 * Represents code that should never be executed.
 */
export type UnreachableCause = Record<string, never>;

/**
 * Represents an error thrown when unreachable code is executed.
 */
export class UnreachableCodeError extends Error {
    override readonly name = 'UnreachableCodeError';

    /**
     * Constructs a new `UnreachableCodeError` instance.
     * @param options The options object containing the cause of the unreachable code.
     */
    constructor(options: { cause: UnreachableCause }) {
        super(`Unreachable code reached`, options);
    }
}
