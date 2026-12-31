[Wiki home](../README.md) / [Reference](README.md) / Configuration

# Configuration

## CINI (Configuration INI)

CINI is a format for human-readable configuration files with the `.cini` extension. It keeps INI’s familiar `key = value` lines and `[section]` headers and adds explicit types, nested objects, and arrays. These features let you group related settings and list repeated entries while keeping values like `false` and `"false"` distinct. CINI has stricter syntax than many INI dialects, so existing INI files may need changes.

This draft describes the proposed format. It does not describe an implemented parser or current Coderail behavior.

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

An absent property, a null value, and an empty string are distinct. An application or schema decides how to interpret them.

Dates, times, durations, and URLs are strings, with any further validation left to the application or schema.

### Document structure

CINI operates on decoded Unicode text. Reject unpaired UTF-16 surrogates anywhere in the input. File readers handle byte decoding and any byte order mark. UTF-8 is recommended for interchange.

Each declaration occupies one line. Lines end with LF or CRLF. A standalone CR is invalid. The final line may omit its line ending. Empty documents and documents containing only whitespace or comments produce `{}`.

### Comments and whitespace

`#` starts a comment that extends to the end of the line, with no separating whitespace required. A comment may stand alone or follow any complete declaration. For example, `ports[]#empty` is valid, but `key = #comment` and `key #comment` are incomplete declarations. Inside a quoted string, `#` is an ordinary character. Spaces and tabs are optional around `=`, at the beginning of a line, and at the end of a line. Indentation is for readability and does not determine scope.

```ini
name="Store #1" # The hash in the name is not a comment.
```

Strings support `\\` for a backslash, `\n` for a newline, `\r` for a carriage return, `\t` for a tab, and `\"` for a double quote. Unescaped control characters from U+0000 through U+001F, including literal tabs and line breaks, are invalid in strings. Other Unicode characters may appear directly. String contents are preserved without Unicode normalization. Any other escape, including `\q` or `\u0041`, is an error. To write a literal backslash followed by `q`, use `"\\q"`.

Whitespace is allowed around a section header but nowhere inside it. Write `[database.replicas[]]`. Headers such as `[ database ]`, `[database .replicas]`, and `[database.replicas []]` are invalid.

### Names

Keys and each component of a dotted section path must start with a lowercase ASCII letter (`a`–`z`). The remaining characters may be lowercase ASCII letters, digits (`0`–`9`), or underscores. Each underscore must have a letter or digit immediately on both sides.

Names match `^[a-z][a-z0-9]*(_[a-z0-9]+)*$`. For example, `server_name`, `server2`, and `http2_enabled` are valid. Invalid names include `Server2`, `SERVER_NAME`, `server-name`, `2server`, `_server`, `server_`, and `server__name`.

These rules apply only to names. String values preserve the spelling of external identifiers such as environment variable names.

```ini
[database.credentials]
password_env = "DATABASE_PASSWORD"
```

The parser returns the literal string `"DATABASE_PASSWORD"`. The application decides whether to look up that variable and how to handle its value.

### Numbers

Ignoring optional underscores, numbers match `^-?(0|[1-9][0-9]*)(\.[0-9]+)?$`. Integers and floats may contain underscores for visual separation. Each underscore must have a digit immediately on both sides. Underscores do not affect the numeric value, and grouping is not restricted to thousands.

```ini
count = 1_000_000
price = 12_500.75
small = 0.000_001
negative = -10_000
```

Values such as `_100`, `100_`, `1__000`, `1_.5`, `1._5`, `+1`, `01`, `.5`, and `1.` are invalid. Leading zeros remain invalid when separated by underscores, so `0_1` is invalid. Exponent notation is not supported.

CINI accepts every number that follows these syntax rules except negative zero. A negative number must contain at least one nonzero digit. For example, `-0`, `-0.0`, and `-0.0_0` are invalid, while `0`, `0.0`, and `-0.1` are valid.

CINI imposes no range or precision limits. Implementations must represent integer values exactly or report an error. This rule also applies to whole numbers written with a decimal point, such as `42.0`.

Implementations may round fractional values to the nearest representable value. When two values are equally close, implementations may use their native tie-breaking rule. They must report an error if conversion produces a non-finite value or rounds a nonzero value to zero.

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

Here `credentials` belongs to `database`. Removing only the `[database]` header moves `host` to the root object. The `[database.credentials]` header then creates `database` implicitly. An implicitly created object may have its own section declared later, once. A section with no properties can represent an empty object, and later nested sections may add to it. Duplicate keys and repeated explicit declarations of the same object section are errors. A path cannot be redeclared with a different type, such as a scalar used later as an object.

### Arrays

The `[]` suffix must immediately follow the name. For example, `ports [] = 8080` is invalid.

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

Each array header appends an object even if no properties follow. On its own, `[server.ports[]]` produces `{"server":{"ports":[{}]}}`. To declare an empty array instead, write `[server]` followed by `ports[]` on the next line.

Section paths traverse objects only, never arrays. An object in an array cannot contain a nested object or an array of objects. For example, after `[servers[]]`, neither `[servers.tls]` nor `[servers.endpoints[]]` is valid: `servers` is an array, not an object. An object array can instead be a property of an ordinary object, such as `[database.replicas[]]`.

Declare an empty array with the same suffix and no assignment:

```ini
ports[]
servers[]
```

Both parse as empty arrays; a schema can specify their intended element types. Declaring the same array empty twice, or declaring it empty and adding scalar or object items in the same document, is an error. Names are scoped to their containing object: root `servers[]` and `[object.servers[]]` declare different properties and can coexist. Empty arrays allow an application to distinguish an explicit empty collection from an absent property, for example when applying defaults or merging configuration layers. The merging behavior itself belongs to the application.

Array items are appended in document order. Scalar array entries need not be consecutive; other properties can appear between them. All items in a scalar array must have the same type: string, number, boolean, or null. Integers and floats are both numbers and may appear in the same array. Null cannot be mixed with another type; an array containing null is distinct from an empty array. Scalar and object items cannot be mixed. Arrays directly containing arrays are not supported.

### Formal grammar

In this EBNF, commas join successive elements, `|` separates alternatives, brackets mark optional elements, braces mean zero or more repetitions, and parentheses group elements. Quoted text is literal, including backslashes. Text between question marks describes a single Unicode character.

```ebnf
document      = { line, newline }, line ;
line          = whitespace, [ declaration, whitespace ], [ comment ] ;
newline       = lf | cr, lf ;
whitespace    = { " " | tab } ;
comment       = "#", { ? any character except CR and LF ? } ;

declaration   = property | section ;
property      = name, ( assignment | "[]", [ assignment ] ) ;
assignment    = whitespace, "=", whitespace, value ;
section       = "[", name, { ".", name }, [ "[]" ], "]" ;

name          = letter, { [ "_" ], ( letter | digit ) } ;
letter        = ? U+0061 through U+007A ? ;

value         = string | number | boolean | "null" ;
boolean       = "true" | "false" ;
string        = quote, { plain | escape }, quote ;
plain         = ? any character except U+0000 through U+001F, U+0022 and U+005C ? ;
escape        = backslash, ( backslash | quote | "n" | "r" | "t" ) ;

number        = [ "-" ], integer, [ ".", digit, tail ] ;
integer       = "0" | nonzero, tail ;
tail          = { [ "_" ], digit } ;
digit         = "0" | nonzero ;
nonzero       = ? U+0031 through U+0039 ? ;

tab           = ? U+0009 ? ;
lf            = ? U+000A ? ;
cr            = ? U+000D ? ;
quote         = ? U+0022 ? ;
backslash     = ? U+005C ? ;
```

A document must also satisfy the rules above. For example, the grammar matches `-0.0`, but the number rules reject negative zero. Checking for conflicting declarations and consistent array item types requires tracking earlier declarations.

### Presentation

Equivalent documents may differ in whitespace, comments, property or independent section order, numeric spelling, or optional explicit parent sections. These variations are allowed; indentation does not change scope. Array item order remains significant. A formatter may choose a preferred style without making other valid presentations invalid.

### Parsing and validation

Read declarations in document order. If any line violates the syntax or conflicts with an earlier declaration, reject the entire document. Each parser decides how to signal failure and which diagnostic details, if any, to provide.

Successful parsing produces a root object. The application can then validate required properties, allowed values, and other schema constraints. It also decides how to layer or merge configurations.

### Conformance

The [CINI conformance suite](configuration/conformance.md) defines shared test cases and how to check parser results.

### CINI parsers

- [TypeScript](configuration/typescript.md) (planned)
