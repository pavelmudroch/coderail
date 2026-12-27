export const level = {
    quiet: false,
    verbose: false,
};

/**
 * Enables the quiet logging level.
 * Sets `level.quiet` to true and `level.verbose` to false.
 */
export function enableQuiet(): void {
    level.quiet = true;
    level.verbose = false;
}

/**
 * Enables the verbose logging level.
 * Sets `level.verbose` to true and `level.quiet` to false.
 */
export function enableVerbose(): void {
    level.verbose = true;
    level.quiet = false;
}
