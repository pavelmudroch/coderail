[Wiki home](../README.md) / [Reference](README.md) / Configuration

# Configuration

## Proposed configuration format

This is a draft specification for a custom configuration format. It describes the agreed design, not an implemented parser or current Coderail behavior. Details listed as open decisions are not yet specified.

The format uses INI-style sections for objects, dotted paths for nested objects, and a consistent `[]` suffix for arrays. Each property or array item is written on its own line.

```ini
name = "Store"
description = null
enabled = true
timeout = 2.5
population = 1_000_000

ports[] = 8080
ports[] = 8081
aliases[]

[database]
host = "localhost"
port = 5432

[database.credentials]
username = "store"
password = "secret"

[servers[]]
name = "primary"
host = "10.0.0.1"
roles[] = "read"
roles[] = "write"

[servers[]]
name = "replica"
host = "10.0.0.2"
roles[] = "read"
```

### Scalar values

| Type | Example | Meaning |
| --- | --- | --- |
| String | `name = "Store"` | Quoted text; supports `\\`, `\n`, `\r`, `\t`, and `\"` escapes. |
| Number | `port = 8080`, `timeout = 2.5` | A whole or decimal number, optionally negative. Integers and floats are the same type. |
| Boolean | `enabled = true` | `true` or `false`. |
| Null | `description = null` | An explicit null value. |

An absent property, a null value, and an empty string are distinct. An application or schema decides how to interpret them; in TypeScript they can correspond to `undefined`, `null`, and `""`.

Dates, times, durations, and URLs are strings, with any further validation left to the application or schema.

### Comments and whitespace

`#` starts a comment that extends to the end of the line, including when it follows a value. Inside a quoted string, `#` is an ordinary character. Spaces and tabs are optional around `=`, at the beginning of a line, and at the end of a line. Indentation is for readability and does not determine scope.

```ini
name="Store #1" # The hash in the name is not a comment.
```

Strings support `\\` for a backslash, `\n` for a newline, `\r` for a carriage return, `\t` for a tab, and `\"` for a double quote. Literal line breaks in strings are not supported. Unicode escape syntax remains an open decision.

### Names

Keys and individual section path components are case-sensitive. Each starts with an ASCII letter (`a`–`z` or `A`–`Z`) and may continue with ASCII letters, digits, underscores, or hyphens. For example, `server_name`, `server-name`, and `Server2` are valid; `2server` and `_server` are not. Dots separate path components in section headers.

### Numbers

Ignoring optional underscores, numbers match `^-?(0|[1-9][0-9]*)(\.[0-9]+)?$`. Integers and floats may contain underscores for visual separation. Each underscore must have a digit immediately on both sides. Underscores do not affect the numeric value, and grouping is not restricted to thousands.

```ini
count = 1_000_000
price = 12_500.75
small = 0.000_001
negative = -10_000
```

Values such as `_100`, `100_`, `1__000`, `1_.5`, `1._5`, `+1`, `01`, `.5`, and `1.` are invalid. Leading zeros remain invalid when separated by underscores, so `0_1` is invalid. Exponent notation is not supported.

### Objects

Properties before the first section belong to the root object. A section declares an object, and subsequent properties belong to that section. Dots separate nested object names:

```ini
[database]
host = "localhost"

[database.credentials]
username = "store"
```

A parent object does not need its own section. A nested section creates any missing parent objects implicitly. Sections do not need to be adjacent: a path always identifies the same object regardless of other sections declared in between.

```ini
[database]
host = "localhost"

[server]
port = 8080

[database.credentials]
username = "store"
```

Here `credentials` belongs to `database`. The example would also be valid without the `[database]` section; `database` would then be created implicitly. An implicitly created object may have its own section declared later, once. A section with no properties can represent an empty object, and later nested sections may add to it. Duplicate keys and repeated explicit declarations of the same object section are errors. A path cannot be redeclared with a different type, such as a scalar used later as an object.

### Arrays

Repeat a key with the `[]` suffix to add scalar items, in order:

```ini
ports[] = 8080
ports[] = 8081
```

Repeat a section header with the `[]` suffix to add objects, in order:

```ini
[servers[]]
name = "primary"

[servers[]]
name = "replica"
```

Section paths traverse objects only, never arrays. An object in an array cannot contain a nested object or an array of objects. For example, after `[servers[]]`, neither `[servers.tls]` nor `[servers.endpoints[]]` is valid: `servers` is an array, not an object. An object array can instead be a property of an ordinary object, such as `[database.replicas[]]`.

Declare an empty array with the same suffix and no assignment:

```ini
ports[]
servers[]
```

Both parse as empty arrays; a schema can specify their intended element types. Declaring the same array empty twice, or declaring it empty and adding scalar or object items in the same document, is an error. Names are scoped to their containing object: root `servers[]` and `[object.servers[]]` declare different properties and can coexist. Empty arrays allow an application to distinguish an explicit empty collection from an absent property, for example when applying defaults or merging configuration layers. The merging behavior itself belongs to the application.

Array items are appended in document order. Scalar array entries need not be consecutive; other properties can appear between them. All items in a scalar array must have the same type: string, number, boolean, or null. Integers and floats are both numbers and may appear in the same array. Null cannot be mixed with another type; an array containing null is distinct from an empty array. Scalar and object items cannot be mixed. Arrays directly containing arrays are not supported.

### Presentation

Equivalent documents may differ in whitespace, comments, property or independent section order, numeric spelling, or optional explicit parent sections. These variations are allowed; indentation does not change scope. Array item order remains significant. A formatter may choose a preferred style without making other valid presentations invalid.

### Open decisions

The design does not yet specify Unicode escapes such as `\uXXXX`, how unsupported escapes are handled, numeric precision or range (including negative zero), whitespace inside section headers, the format name, or its file extension. The extension candidates are `.cini` and `.rail`; neither has been selected. Parsing, validation, and implementation details remain to be defined. Configuration layering and merging are application behavior, not part of the format.
