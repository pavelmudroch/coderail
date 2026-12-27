[Wiki home](../README.md) / [Reference](README.md) / Tool libraries

# Tool libraries

The Deno workspace provides two import aliases for shared tool code: `@cr/async` and `@cr/log`.

## How do I report unreachable code?

`tools/libs/errors/unreachable-code.ts` exports `UnreachableCodeError` and the `UnreachableCause` type. Construct the error with `{ cause }` to retain the unexpected value as its standard error cause. This module does not currently have a workspace import alias.

```ts
import { UnreachableCodeError } from './libs/errors/unreachable-code.ts';

throw new UnreachableCodeError({ cause: {} });
```

The import path in this example is relative to a file in `tools`.

## How do I serialize asynchronous work?

Import `Lock` from `@cr/async`. Each call to `acquire()` waits for the previous holder to release the lock and returns a disposable. Dispose it even if the protected work fails; `using` does this automatically when the scope exits.

```ts
import { Lock } from '@cr/async';

const lock = new Lock();

async function update(): Promise<void> {
    using guard = await lock.acquire();
    // Work that must not overlap with another holder.
}
```

## How do I print messages?

Import functions from `@cr/log`. Message arguments are converted to strings and concatenated without separators. Errors include their cause chain; circular error causes are marked `[Circular]`.

| Function | Behavior |
| --- | --- |
| `output(...messages)` | Writes to standard output. |
| `error(...messages)` | Writes an `Error:` prefix and the message to standard error. |
| `warn(...messages)` | Writes a `Warn:` prefix and the message to standard error, unless quiet mode is enabled. |
| `info(...messages)` | Writes to standard error only in verbose mode. |
| `trace(...messages)` | Calls `console.trace` only when `ENABLE_TRACE` is nonempty. |

`enableQuiet()` and `enableVerbose()` select mutually exclusive modes. By default, neither is enabled. These settings are shared by all imports of the module.

The logger reads `NO_COLOR`, `NON_INTERACTIVE`, and `ENABLE_TRACE` when the module loads, so Deno must be granted access to those environment variables. A nonempty `NO_COLOR` disables color formatting; a nonempty `ENABLE_TRACE` enables traces. `NON_INTERACTIVE` is currently read but does not change the exported logging functions.

## How do I format terminal text?

`@cr/log` exports `cyan`, `dim`, `green`, `magenta`, `yellow`, `orange`, `gray`, and `red`. Each accepts a string and returns it wrapped in the corresponding ANSI style, or unchanged when `NO_COLOR` is nonempty. `clear()` returns the ANSI sequence to erase from the cursor to the end of the line, and `erase()` returns the sequence to erase from the cursor to the end of the display. These two sequences are returned even when `NO_COLOR` is set.
