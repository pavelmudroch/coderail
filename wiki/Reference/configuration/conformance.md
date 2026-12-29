[Wiki home](../../README.md) / [Reference](../README.md) / [Configuration](../configuration.md) / Conformance

# CINI conformance suite

This draft defines a shared set of test files for [CINI](../configuration.md). Each parser supplies its own runner. The examples below illustrate the planned suite.

## Conformance criteria

An implementation conforms to CINI when it passes every case in the shared suite. For each valid document, the parsed root object must equal the expected JSON object. For each invalid document, parsing must fail. A skipped case does not count as a pass.

## Case layout

Discover cases recursively under `valid/` and `invalid/`. Each directory containing an `input.cini` file is a case. Its relative directory path identifies it. Inputs use UTF-8. Only valid cases include an expected JSON object.

```text
conformance/
  valid/
    simple-object/
      input.cini
      expected.json
  invalid/
    duplicate-key/
      input.cini
```

Read each input as written. Preserve tabs, line endings, and the presence or absence of a final newline. Parse each case independently, without applying application defaults or schema validation.

## Test coverage

Test each [grammar rule](../configuration.md#formal-grammar) and its alternatives in isolation before combining them. Cover both accepted forms and invalid variations. Give each invalid case a single cause of failure.

Include deeply nested objects, implicit parents, arrays of objects, and objects containing arrays at multiple levels. Vary spaces, tabs, line endings, final newlines, and standalone and trailing comments. Test each string escape separately and in combination, including escaped quotes next to a literal `#` inside a string.

Use only numbers that all supported implementations can represent exactly in shared valid cases. Test [number syntax](../configuration.md#numbers) with small integers, whole values such as `42.0`, and fractions such as `2.5`. Cover digit separators, malformed numbers, and negative zero.

## Checking results

### Valid documents

For `valid/simple-object/input.cini`, use the following document.

```ini
name = "Store"
enabled = true

[database]
port = 5432
```

The corresponding `expected.json` contains the complete root object.

```json
{
  "name": "Store",
  "enabled": true,
  "database": {
    "port": 5432
  }
}
```

Compare values recursively. Objects must have exactly the same properties in any order. Arrays must have the same length and item order. Compare strings without Unicode normalization. Compare numbers by value and keep booleans distinct from numbers. A missing property, `null`, and `""` are distinct. Ignore source metadata.

### Invalid documents

For `invalid/duplicate-key/input.cini`, use a single conflict.

```ini
name = "Store"
name = "Shop"
```

The case passes if the parser rejects the entire document through its documented error mechanism. A generic parse error is sufficient. Crashes, timeouts, and unexpected runtime exceptions fail the case.

## Parser-specific tests

Each implementation tests its own numeric limits, including integer range, fractional rounding, overflow, and underflow. It also tests any diagnostic details it provides, such as error messages, source locations, or references to earlier declarations.

Where supported, test metadata preservation, error accumulation, and recovery after invalid declarations. Use documents with multiple independent errors to check that the parser reports them together. Test rejection of unpaired surrogates directly in runtimes that can represent them in strings, since valid UTF-8 cannot encode them.
