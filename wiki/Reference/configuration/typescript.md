[Wiki home](../../README.md) / [Reference](../README.md) / [Configuration](../configuration.md) / TypeScript

# CINI parser for TypeScript

This page describes the planned TypeScript implementation of [CINI](../configuration.md#cini-configuration-ini).

## Numbers

Use `number` for all numeric values. Accept integers only in the inclusive range from `Number.MIN_SAFE_INTEGER` (−9,007,199,254,740,991) to `Number.MAX_SAFE_INTEGER` (9,007,199,254,740,991). Reject integers outside this range even when exactly representable, such as `9007199254740992`. This limit also applies to whole values written with a decimal point, such as `9007199254740992.0`.

Determine whether the source value is whole before rounding. For fractional values, follow the [CINI rounding and conversion rules](../configuration.md#numbers).

## Object properties

Preserve the distinction between an absent property, an explicit `null`, and an empty string (`""`). Reading an absent property can yield `undefined`.

Accept valid names such as `constructor` and `prototype`. Check for duplicates using own properties so inherited names do not count as earlier declarations.

## Source metadata

Expose source metadata separately from the parsed root object so applications can show where values came from and trace their origins when merging configurations.

Record the source location of each declaration and array item. For an implicit object, identify the section that first created it and retain the location of any later explicit declaration. Preserve standalone and trailing comments with their text and locations, and associate trailing comments with their declarations.

## Diagnostics

Collect as many independent errors as possible in source order. Continue after an error when the parser can reliably interpret subsequent lines. If any errors occur, [reject the entire document](../configuration.md#parsing-and-validation) and return all collected diagnostics together so the application can display them in one pass.

Each diagnostic includes a machine-readable `type` such as `malformedLine` or `duplicateDeclaration`, a human-readable `message` explaining the failure, the `line`, and the `column` when known. Each type can carry additional details. For example, `duplicateDeclaration` also identifies the original declaration's line and column when available.

## Resource limits

The current plan sets no parser-specific limit on input size or nesting depth. Available memory and runtime limits still apply.

## Open design questions

The following proposals are for later review. They do not define the public API yet.

| Question | Proposal |
| --- | --- |
| How do callers parse a document? | Provide `parse(source, options?)` and return a discriminated union keyed by `success`. On failure, return diagnostics without partial values or metadata. |
| How do callers request metadata and identify a source file? | Make metadata opt-in and accept an optional source identifier from the caller. |
| How are source ranges measured? | Start lines and columns at one and offsets at zero. Count columns and offsets in UTF-16 code units. Exclude the end position from the range. |
| How are declarations and comments represented? | Keep declarations in source order with resolved paths, array indices, and source ranges. Preserve the original comment text, including `#` and whitespace, through source ranges. |
| Which diagnostic types and fields are public? | Define a discriminated union keyed by `type` and specify the additional fields for each error. |
| How does parsing resume after a malformed header or conflicting declaration? | Continue checking syntax. Suppress errors that depend on an uncertain scope until a valid header establishes the scope again. |
| How are parsed objects constructed? | Use objects with a null prototype to avoid inherited property collisions. |
