# Schema generation: Acceptance Criteria

Serves a CLI user, MCP client, or library caller generating structured fake data from a recursive schema template. The
journey starts when an actor requests `generate schema` with a JSON-compatible schema template and generation options,
and ends when the system returns deterministic, isolated serialized output or a concise refusal. Currently implemented
as the harness ([plan](plan.md)).

System-wide rules and all referenced decisions (`D#`), open questions (`U#`), and invariants (`I#`) live in
[`REQUIREMENTS.md`](../../../REQUIREMENTS.md). These criteria describe observable behavior for CLI users, MCP clients,
and library callers in Terminology, citing rules in `@` tags rather than restating them or repeating inline `(D#)`
suffixes. Keep internal file paths, code identifiers, test-runner commands, and unverifiable aesthetic prose out of
scenarios.

Each criterion consists of one or more Gherkin scenarios tagged with its id (`@SG-1`) and the decisions, questions, and
invariants it references. Keep each scenario to one `Given`/`When`/`Then` behavior, writing separate scenarios sharing
the same id for distinct cases or refusal reasons.

## Steps

1. **Validate schema request:** Verify nesting depth, directive shapes, method references, literal escapes, cross-field syntax, and generation options against the catalog and active limits.
2. **Prepare isolated Faker instance:** Configure a fresh Faker instance for the request from its locale chain, optional seed, and resolved reference date.
3. **Resolve schema records:** Evaluate literals, Faker calls, array repetitions, and lexically scoped dependency-ordered cross-field references for each record while enforcing the resolved-node cap.
4. **Serialize output:** Compute serialized output in JSON, NDJSON, or RFC 4180 CSV with safe handling of dates, arbitrary-precision integers, and nested structures.
5. **Return isolated result:** Return the serialized output without leaking Faker or record state across records or across sequential and concurrent requests.

## 1. Validate schema request

```gherkin
@SG-1 @D3 @D4 @D10 @D16
Scenario: Reject a schema string with a known module prefix and an unknown method
  Given the catalog is loaded
  When an actor runs generate schema with a template containing "person.notAMethod"
  Then the request is refused with a concise message naming the unknown method

@SG-1 @D3 @D4 @D10 @D16
Scenario: Reject a schema string with a known module prefix and an invalid method path shape
  Given the catalog is loaded
  When an actor runs generate schema with a template containing "person.first.name"
  Then the request is refused with an actionable message explaining the expected method path format

@SG-1 @D3 @D4 @D10 @D16
Scenario: Reject a schema string naming an excluded callback-only helper method
  Given the catalog is loaded
  When an actor runs generate schema with a template containing "helpers.multiple"
  Then the request is refused because callback-only helper methods are not callable

@SG-1 @D3 @D16 @D22 @I1
Scenario: Reject a non-JSON-compatible value passed programmatically inside a schema template
  Given the catalog is loaded
  When a library caller runs generate schema with a template containing undefined, NaN, a function, a symbol, or a non-plain object
  Then the request is refused because schema templates must contain only JSON-compatible values

@SG-2 @D3 @D4 @D16
Scenario: Reject a schema string with an unclosed call parenthesis on a known module
  Given the catalog is loaded
  When an actor runs generate schema with a template containing "number.int(5"
  Then the request is refused with a concise message identifying the malformed call syntax

@SG-2 @D3 @D4 @D16
Scenario: Reject a schema string with malformed arguments inside a method call
  Given the catalog is loaded
  When an actor runs generate schema with a template containing "number.int({bad json})"
  Then the request is refused with a concise message identifying the invalid argument syntax

@SG-2 @D3 @D4 @D16
Scenario: Reject a schema string with an unknown-module dotted call
  Given the catalog is loaded
  When an actor runs generate schema with a template containing "persn.firstName()"
  Then the request is refused with a concise message naming the unknown module

@SG-3 @D3 @D16 @D20
Scenario: Reject a structured call directive with an invalid or non-string method path
  Given the catalog is loaded
  When an actor runs generate schema with a structured call directive whose target is not a valid method path
  Then the request is refused with a concise message identifying the invalid call directive

@SG-3 @D3 @D16 @D20
Scenario: Reject a structured call directive with non-array arguments
  Given the catalog is loaded
  When an actor runs generate schema with a structured call directive whose arguments value is not a JSON array
  Then the request is refused because structured call arguments must be an array

@SG-3 @D3 @D20
Scenario: Reject an orphan call arguments key without a call directive
  Given the catalog is loaded
  When an actor runs generate schema with an object containing only an arguments directive key
  Then the request is refused with a concise message identifying the invalid directive object

@SG-3 @D3 @D20
Scenario: Reject extra keys mixed with a call directive
  Given the catalog is loaded
  When an actor runs generate schema with an object containing extra properties alongside a call directive
  Then the request is refused with a concise message identifying the invalid directive object

@SG-4 @D3 @D17 @D20
Scenario: Reject a repeat directive missing an item template
  Given the catalog is loaded
  When an actor runs generate schema with a repeat directive lacking an item template
  Then the request is refused with a concise message identifying the invalid repeat directive

@SG-4 @D3 @D17 @D20
Scenario: Reject a repeat directive mixed with extra keys
  Given the catalog is loaded
  When an actor runs generate schema with a repeat directive containing extra properties
  Then the request is refused with a concise message identifying the invalid repeat directive

@SG-4 @D3 @D20
Scenario: Reject an orphan repeat item key without a repeat count
  Given the catalog is loaded
  When an actor runs generate schema with an object containing a repeat item key without a repeat count
  Then the request is refused with a concise message identifying the invalid repeat directive

@SG-4 @D3 @D17 @D21 @I7
Scenario: Reject a repeat directive with a negative count
  Given the catalog is loaded
  When an actor runs generate schema with a repeat directive whose count is negative
  Then the request is refused because repeat counts must be non-negative integers

@SG-4 @D3 @D17 @D21 @I7
Scenario: Reject a repeat directive with a non-integer count
  Given the catalog is loaded
  When an actor runs generate schema with a repeat directive whose count is a non-integer
  Then the request is refused because repeat counts must be non-negative integers

@SG-4 @D3 @D17 @D21 @I7
Scenario: Reject a repeat directive whose count or range maximum exceeds the active count cap
  Given the catalog is loaded and the active count cap is 10
  When an actor runs generate schema with a repeat directive requesting 11 items
  Then the request is refused because the repeat count exceeds the active count cap

@SG-4 @D3 @D17 @D21 @I7
Scenario: Reject a repeat range where minimum exceeds maximum
  Given the catalog is loaded
  When an actor runs generate schema with a repeat range whose minimum is greater than its maximum
  Then the request is refused because the repeat minimum must not exceed the maximum

@SG-5 @D3 @D9 @D21 @I7
Scenario: Reject a schema template exceeding the active maximum nesting depth
  Given the catalog is loaded and the maximum nesting depth is 4
  When an actor runs generate schema with a template nested 5 levels deep
  Then the request is refused because the schema exceeds the maximum nesting depth

@SG-6 @D3 @D18
Scenario: Reject an empty cross-field reference
  Given the catalog is loaded
  When an actor runs generate schema with a template containing "{{}}"
  Then the request is refused with a concise message identifying the malformed cross-field reference

@SG-6 @D3 @D18
Scenario: Reject an unclosed cross-field reference
  Given the catalog is loaded
  When an actor runs generate schema with a template containing "hello {{firstName"
  Then the request is refused with a concise message identifying the malformed cross-field reference

@SG-7 @D3 @D9 @I7
Scenario: Reject a schema batch count below one
  Given the catalog is loaded
  When an actor runs generate schema with count 0
  Then the request is refused because count must be a positive integer

@SG-7 @D3 @D9 @I7
Scenario: Reject a schema batch count above the active count cap
  Given the catalog is loaded and the active count cap is 10
  When an actor runs generate schema with count 11
  Then the request is refused because count exceeds the active count cap

@SG-7 @D3 @D13
Scenario: Reject an invalid seed on generate schema
  Given the catalog is loaded
  When an actor runs generate schema with a non-integer or out-of-range seed
  Then the request is refused because seeds must be safe integers

@SG-7 @D3 @D12
Scenario: Reject an empty locale chain on generate schema
  Given the catalog is loaded
  When an actor runs generate schema with an empty locale chain
  Then the request is refused because a locale chain must contain at least one locale code

@SG-7 @D3 @D12
Scenario: Reject an unknown locale in a locale chain on generate schema
  Given the catalog is loaded
  When an actor runs generate schema with locale chain "de,xx_FAKE"
  Then the request is refused with a concise message naming the unknown locale

@SG-7 @D3 @D5
Scenario: Reject an unparseable reference date on generate schema
  Given the catalog is loaded
  When an actor runs generate schema with reference date "not-a-date"
  Then the request is refused because the reference date must be a valid ISO 8601 timestamp

@SG-7 @D2 @D3
Scenario: Reject an unsupported output format on generate schema
  Given the catalog is loaded
  When an actor runs generate schema with output format "yaml"
  Then the request is refused with a concise message listing the supported formats
```

## 2. Prepare isolated Faker instance

```gherkin
@SG-8 @D5 @D8 @D13 @I1
Scenario: Produce identical schema output for repeated requests with the same single-integer seed
  Given the catalog is loaded
  When an actor runs generate schema twice with the same template and seed 12345
  Then both requests return the exact same serialized output

@SG-8 @D5 @D8 @D13 @I1
Scenario: Produce identical schema output for repeated requests with the same multi-integer seed
  Given the catalog is loaded
  When an actor runs generate schema twice with the same template and seed list [12, 34, 56]
  Then both requests return the exact same serialized output

@SG-9 @D5 @D12
Scenario: Generate localized schema values with automatic English and base fallback
  Given the catalog is loaded
  When an actor runs generate schema with locale chain "ja" and seed 12345
  Then localized fields resolve from the Japanese locale with automatic fallback for untranslated methods

@SG-10 @D5 @D8 @I1
Scenario: Anchor relative dates inside a schema to Clock when no reference date is specified
  Given Clock is set to "2025-01-01T00:00:00.000Z"
  When an actor runs generate schema containing "date.past" without an explicit reference date
  Then the generated date is computed relative to Clock and shifts when Clock advances

@SG-10 @D5 @D8 @I1
Scenario: Anchor relative dates inside a schema to an explicit ISO 8601 reference date
  Given Clock is set to "2026-01-05T09:00:00.000Z"
  When an actor runs generate schema containing "date.past" with seed 12345 and reference date "2025-01-01T00:00:00.000Z"
  Then the generated date is computed relative to the explicit reference date rather than Clock
```

## 3. Resolve schema records

```gherkin
@SG-11 @D4 @D10 @D16
Scenario: Resolve a nested object and array schema template with zero-argument method calls and literals
  Given the catalog is loaded
  When an actor runs generate schema with nested objects, arrays, method paths, and plain literal values
  Then every method path resolves to generated fake data while literal strings, numbers, booleans, and null pass through unchanged

@SG-11 @D4 @D16 @D20
Scenario: Pass through plain non-call dotted strings, prose with parentheses, and unrelated dollar-prefixed keys as literals
  Given the catalog is loaded
  When an actor runs generate schema with values like "hello.world", "Acme (US)", and an object key named "$id"
  Then those values and keys pass through unchanged as literals

@SG-11 @D10 @D16
Scenario: Resolve a non-object root schema template such as a bare method string, array, or scalar literal
  Given the catalog is loaded
  When an actor runs generate schema with a bare string "person.firstName" as the root template
  Then serialized output is a generated string value

@SG-12 @D4 @D16
Scenario: Unescape a backslash-escaped string matching a known module prefix
  Given the catalog is loaded
  When an actor runs generate schema with a field set to "\person.firstName"
  Then the field resolves to the literal string "person.firstName"

@SG-12 @D4 @D16
Scenario: Preserve a literal backslash before a known module prefix when doubled
  Given the catalog is loaded
  When an actor runs generate schema with a field set to "\\person.firstName"
  Then the field resolves to the literal string "\person.firstName"

@SG-13 @D5 @D10 @D16
Scenario: Resolve string method calls with single and multiple positional arguments
  Given the catalog is loaded
  When an actor runs generate schema with single-argument and multi-argument parenthesized method calls
  Then each method is invoked with its parsed positional arguments and returns generated data

@SG-13 @D5 @D10 @D16
Scenario: Resolve a single bare-string argument inside a string method call
  Given the catalog is loaded
  When an actor runs generate schema with "helpers.fromRegExp([A-Z]{5})"
  Then the field resolves to a five-letter uppercase string matching the pattern

@SG-13 @D5 @D10 @D16
Scenario: Resolve a structured call directive with complex typed arguments
  Given the catalog is loaded
  When an actor runs generate schema with a structured call directive passing multiple arguments
  Then the target method is invoked with the provided arguments and returns generated data

@SG-13 @D3 @D10 @D16
Scenario: Reject helpers.uniqueArray inside a schema when its first argument is not a JSON array
  Given the catalog is loaded
  When an actor runs generate schema invoking "helpers.uniqueArray" with a non-array first argument
  Then the request is refused because helpers.uniqueArray requires a JSON array source

@SG-14 @D3
Scenario: Refuse cleanly when a schema method call triggers a Faker runtime error
  Given the catalog is loaded
  When an actor runs generate schema containing "date.between" with missing required arguments
  Then the request is refused with a concise error naming "date.between" and the failure reason

@SG-14 @D3
Scenario: Refuse cleanly when the Faker engine fails unexpectedly during schema resolution
  Given the Faker engine is configured to fail on the next execution
  When an actor runs generate schema with a template containing "person.firstName"
  Then the request is refused with a concise single-line error message

@SG-15 @D17 @D21 @I7
Scenario: Resolve a fixed-count repeat directive into an array of freshly generated items
  Given the catalog is loaded
  When an actor runs generate schema with a repeat directive of count 3 over a nested item template
  Then the field resolves to a three-element array where each item is generated freshly

@SG-15 @D17 @D21 @I7
Scenario: Resolve a zero-count repeat directive into an empty array
  Given the catalog is loaded
  When an actor runs generate schema with a repeat directive of count 0
  Then the field resolves to an empty array

@SG-15 @D17 @D21 @I7
Scenario: Resolve a range repeat directive into an array whose length lies within the configured bounds
  Given the catalog is loaded
  When an actor runs generate schema with a repeat directive using a minimum and maximum range
  Then the field resolves to an array whose length is between the minimum and maximum inclusive

@SG-16 @D9 @D21 @I7
Scenario: Refuse when schema expansion exceeds the per-request resolved-node cap
  Given the catalog is loaded and the per-request resolved-node cap is 20
  When an actor runs generate schema with nested repeat directives that expand past 20 nodes
  Then the request is refused because schema expansion exceeds the per-request resolved-node cap

@SG-17 @D18 @D19
Scenario: Copy a referenced field's exact typed value with a bare cross-field reference
  Given the catalog is loaded
  When an actor runs generate schema where one field is a bare reference to a generated numeric or object field
  Then the referencing field receives the exact value and type of the target field

@SG-17 @D18 @D19 @I3
Scenario: Interpolate cross-field references safely inside a larger string
  Given the catalog is loaded
  When an actor runs generate schema with embedded cross-field references pointing to strings, dates, arbitrary-precision integers, null, and nested objects
  Then embedded references interpolate cleanly as strings, ISO 8601 dates, decimal strings, "null", or JSON strings without emitting "[object Object]"

@SG-17 @D18 @D19
Scenario: Resolve cross-field references passed inside method call arguments
  Given the catalog is loaded
  When an actor runs generate schema invoking "internet.email" with arguments referencing generated first and last name fields
  Then the method receives the resolved field values as its arguments

@SG-17 @D18 @D19
Scenario: Resolve forward cross-field references in dependency order
  Given the catalog is loaded
  When an actor runs generate schema where an earlier field references a field declared later in the object
  Then the referenced field resolves first and the earlier field receives its generated value

@SG-17 @D18 @D19
Scenario: Resolve lexically scoped cross-field references inside nested objects and repeated items
  Given the catalog is loaded
  When an actor runs generate schema where a repeated item references both its own sibling field and an outer root field
  Then the sibling reference resolves from the current repeated item while the outer reference resolves from the enclosing record

@SG-17 @D18
Scenario: Unescape a backslash-escaped cross-field brace literal
  Given the catalog is loaded
  When an actor runs generate schema with a field set to "Hello \{{name}}"
  Then the field resolves to the literal string "Hello {{name}}"

@SG-18 @D3 @D18 @D19
Scenario: Refuse when a cross-field reference targets a missing field or invalid segment
  Given the catalog is loaded
  When an actor runs generate schema with a reference to a path that does not exist in scope
  Then the request is refused with a concise message naming the unresolved reference path

@SG-18 @D3 @D18 @D19
Scenario: Refuse when cross-field references form a circular dependency
  Given the catalog is loaded
  When an actor runs generate schema where field "a" references "{{b}}" and field "b" references "{{a}}"
  Then the request is refused with a concise message identifying the circular reference
```

## 4. Serialize output

```gherkin
@SG-19 @D2 @D13 @I3
Scenario: Serialize a single-record JSON schema request as a bare value
  Given the catalog is loaded
  When an actor runs generate schema with an object template, count 1, and format "json"
  Then serialized output is a bare JSON object rather than a one-element array

@SG-19 @D2 @D13 @I3
Scenario: Serialize a multi-record JSON schema request as a JSON array
  Given the catalog is loaded
  When an actor runs generate schema with an object template, count 3, and format "json"
  Then serialized output is a JSON array containing three generated objects

@SG-19 @D2 @I3
Scenario: Serialize nested dates and arbitrary-precision integers safely inside schema records
  Given the catalog is loaded
  When an actor runs generate schema with nested "date.past" and "number.bigInt" fields
  Then dates serialize as ISO 8601 strings and arbitrary-precision integers serialize as JSON decimal strings

@SG-20 @D2 @I3
Scenario: Serialize batch schema output in NDJSON format
  Given the catalog is loaded
  When an actor runs generate schema with count 3 and format "ndjson"
  Then serialized output contains three lines where each line is a valid JSON record

@SG-21 @D2 @D14 @I3
Scenario: Serialize batch schema output as RFC 4180 CSV with JSON-encoded nested fields
  Given the catalog is loaded
  When an actor runs generate schema with top-level scalar fields and nested object or array fields, count 2, and format "csv"
  Then serialized output has a header row followed by two RFC 4180 escaped rows with nested objects and arrays encoded as JSON strings
```

## 5. Return isolated result

```gherkin
@SG-22 @D8 @I1 @I2
Scenario: Keep sequential schema requests isolated across different seeds, locales, and reference dates
  Given the catalog is loaded
  When an actor runs generate schema with seed 12345, then runs a request with locale "de" and seed 99999, then repeats the first request
  Then the first and third requests produce identical serialized output
```
