# Value generation: Acceptance Criteria

Serves a CLI user, MCP client, or library caller generating realistic fake data from any callable method path in the
catalog. The journey starts when an actor requests `generate` with a method path, optional positional arguments, and
generation options, and ends when the system returns deterministic, isolated serialized output or a concise refusal.
Currently implemented as the harness ([plan](plan.md)).

System-wide rules and all referenced decisions (`D#`), open questions (`U#`), and invariants (`I#`) live in
[`REQUIREMENTS.md`](../../../REQUIREMENTS.md). These criteria describe observable behavior for CLI users, MCP clients,
and library callers in Terminology, citing rules in `@` tags rather than restating them or repeating inline `(D#)`
suffixes. Keep internal file paths, code identifiers, test-runner commands, and unverifiable aesthetic prose out of
scenarios.

Each criterion consists of one or more Gherkin scenarios tagged with its id (`@VG-1`) and the decisions, questions, and
invariants it references. Keep each scenario to one `Given`/`When`/`Then` behavior, writing separate scenarios sharing
the same id for distinct cases or refusal reasons.

## Steps

1. **Validate generation request:** Verify that the method path is callable in the catalog and that arguments and generation options satisfy all rules and bounds.
2. **Prepare isolated Faker instance:** Configure a fresh Faker instance for the request from its locale chain, optional seed, and resolved reference date.
3. **Generate values:** Invoke the method path with its positional arguments for the requested count, turning any engine failure into a concise refusal.
4. **Serialize output:** Compute serialized output in JSON, NDJSON, or RFC 4180 CSV with safe handling of dates, arbitrary-precision integers, and nested structures.
5. **Return isolated result:** Return the serialized output without leaking state across sequential or concurrent requests.

## 1. Validate generation request

```gherkin
@VG-1 @D3 @D10
Scenario: Reject a method path without a module and method separator
  Given the catalog is loaded
  When an actor runs generate with method path "person"
  Then the request is refused with an actionable message explaining the expected method path format

@VG-1 @D3 @D10
Scenario: Reject a method path naming an unknown module
  Given the catalog is loaded
  When an actor runs generate with method path "unknown.firstName"
  Then the request is refused with a concise message naming the unknown module

@VG-1 @D3 @D10
Scenario: Reject a method path naming an unknown method on a valid module
  Given the catalog is loaded
  When an actor runs generate with method path "person.notAMethod"
  Then the request is refused with a concise message naming the unknown method

@VG-1 @D3 @D10
Scenario: Reject an excluded callback-only helper method
  Given the catalog is loaded
  When an actor runs generate with method path "helpers.multiple"
  Then the request is refused because callback-only helper methods are not callable

@VG-2 @D3 @D10
Scenario: Reject helpers.uniqueArray when its first argument is not a JSON array
  Given the catalog is loaded
  When an actor runs generate with method path "helpers.uniqueArray" and first argument "not-an-array"
  Then the request is refused because helpers.uniqueArray requires a JSON array source

@VG-3 @D3 @D9 @I7
Scenario: Reject a batch count below one
  Given the catalog is loaded
  When an actor runs generate with method path "person.firstName" and count 0
  Then the request is refused because count must be a positive integer

@VG-3 @D3 @D9 @I7
Scenario: Reject a non-integer batch count
  Given the catalog is loaded
  When an actor runs generate with method path "person.firstName" and count 2.5
  Then the request is refused because count must be a positive integer

@VG-3 @D3 @D9 @I7
Scenario: Reject a batch count exceeding the active count cap
  Given the catalog is loaded and the active count cap is 10
  When an actor runs generate with method path "person.firstName" and count 11
  Then the request is refused because count exceeds the active count cap

@VG-4 @D3 @D13
Scenario: Reject a non-integer floating-point seed
  Given the catalog is loaded
  When an actor runs generate with method path "person.firstName" and seed 1.5
  Then the request is refused because seeds must be safe integers

@VG-4 @D3 @D13
Scenario: Reject an empty multi-integer seed list
  Given the catalog is loaded
  When an actor runs generate with method path "person.firstName" and an empty seed list
  Then the request is refused because a seed list must contain at least one safe integer

@VG-4 @D3 @D13
Scenario: Reject an out-of-range unsafe integer seed
  Given the catalog is loaded
  When an actor runs generate with method path "person.firstName" and seed 9007199254740993
  Then the request is refused because seeds must be safe base-10 integers

@VG-4 @D3 @D13
Scenario: Reject non-base-10 seed literals at a text boundary
  Given the catalog is loaded
  When an actor runs generate with method path "person.firstName" and raw seed "0x10"
  Then the request is refused because text-boundary seeds must be base-10 safe integers

@VG-5 @D3 @D12
Scenario: Reject a locale chain containing an unknown locale code
  Given the catalog is loaded
  When an actor runs generate with method path "person.firstName" and locale chain "de,xx_FAKE"
  Then the request is refused with a concise message naming the unknown locale

@VG-5 @D3 @D12
Scenario: Reject an empty locale chain
  Given the catalog is loaded
  When an actor runs generate with method path "person.firstName" and an empty locale chain
  Then the request is refused because the locale chain must not be empty

@VG-6 @D3 @D5
Scenario: Reject an unparseable reference date
  Given the catalog is loaded
  When an actor runs generate with method path "date.past" and reference date "not-a-date"
  Then the request is refused because the reference date must be a valid ISO 8601 timestamp

@VG-7 @D2 @D3
Scenario: Reject an unsupported output format
  Given the catalog is loaded
  When an actor runs generate with method path "person.firstName" and output format "yaml"
  Then the request is refused with a concise message listing the supported formats
```

## 2. Prepare isolated Faker instance

```gherkin
@VG-8 @D5 @D8 @D13 @I1
Scenario: Produce identical output for repeated requests with the same single integer seed
  Given the catalog is loaded
  When an actor runs generate for "person.firstName" twice with seed 12345
  Then both requests return the exact same serialized output

@VG-8 @D5 @D8 @D13 @I1
Scenario: Produce identical output for repeated requests with the same multi-integer seed
  Given the catalog is loaded
  When an actor runs generate for "person.firstName" twice with seed list [12, 34, 56]
  Then both requests return the exact same serialized output

@VG-9 @D5 @D12
Scenario: Generate localized values for a specified locale
  Given the catalog is loaded
  When an actor runs generate for "person.firstName" with locale chain "ja" and seed 12345
  Then the generated name comes from the Japanese locale data

@VG-9 @D5 @D12
Scenario: Fall back through the locale chain and automatically to English and base definitions
  Given the catalog is loaded
  When an actor runs generate for a method without localized data in "de_CH,de" with seed 12345
  Then the request resolves cleanly through the fallback chain instead of failing

@VG-10 @D5 @D8 @I1
Scenario: Anchor relative dates to Clock when no reference date is specified
  Given Clock is set to "2025-01-01T00:00:00.000Z"
  When an actor runs generate for "date.past" without an explicit reference date
  Then the generated date is computed relative to Clock and shifts when Clock advances

@VG-10 @D5 @D8 @I1
Scenario: Anchor relative dates to an explicit ISO 8601 reference date
  Given Clock is set to "2026-01-05T09:00:00.000Z"
  When an actor runs generate for "date.past" with seed 12345 and reference date "2025-01-01T00:00:00.000Z"
  Then the generated date is computed relative to the explicit reference date rather than Clock
```

## 3. Generate values

```gherkin
@VG-11 @D10
Scenario: Generate a single scalar value with zero arguments
  Given the catalog is loaded
  When an actor runs generate for "person.firstName"
  Then a valid serialized string value is returned

@VG-11 @D10
Scenario: Generate a structured object value with zero arguments
  Given the catalog is loaded
  When an actor runs generate for "airline.airline"
  Then a valid serialized JSON object containing airline fields is returned

@VG-12 @D5 @D10 @D15
Scenario: Generate a value using a JSON options argument
  Given the catalog is loaded
  When an actor runs generate for "number.int" with argument '{"min":1,"max":10}'
  Then the generated integer lies between 1 and 10 inclusive

@VG-12 @D5 @D10 @D15
Scenario: Generate a value using a bare string or regex pattern at a text boundary
  Given the catalog is loaded
  When an actor runs generate for "helpers.fromRegExp" with raw argument "[A-Z]{5}"
  Then the generated string matches the five uppercase letter pattern

@VG-12 @D5 @D10 @D15
Scenario: Generate values using multiple positional arguments
  Given the catalog is loaded
  When an actor runs generate for "helpers.arrayElements" with arguments '["cat","dog","mouse"]' and 2
  Then the generated JSON array contains two elements drawn from the input array

@VG-12 @D5 @D10 @D15
Scenario: Generate unique array elements with helpers.uniqueArray given a JSON array source
  Given the catalog is loaded
  When an actor runs generate for "helpers.uniqueArray" with arguments '["red","green","blue"]' and 2
  Then the generated JSON array contains two distinct elements from the input array

@VG-13 @D3
Scenario: Refuse cleanly when the Faker engine throws a runtime error for missing or invalid arguments
  Given the catalog is loaded
  When an actor runs generate for "date.between" with no arguments
  Then the request is refused with a concise error naming "date.between" and the failure reason

@VG-13 @D3
Scenario: Refuse cleanly when the Faker engine fails unexpectedly
  Given the Faker engine is configured to fail on the next execution
  When an actor runs generate for "person.firstName"
  Then the request is refused with a concise single-line error message
```

## 4. Serialize output

```gherkin
@VG-14 @D2 @D13 @I3
Scenario: Serialize a single-item JSON request as a bare value
  Given the catalog is loaded
  When an actor runs generate for "person.firstName" with count 1 and format "json"
  Then serialized output is a bare JSON string rather than a one-element array

@VG-14 @D2 @D13 @I3
Scenario: Serialize a multi-item JSON request as a JSON array
  Given the catalog is loaded
  When an actor runs generate for "person.firstName" with count 3 and format "json"
  Then serialized output is a JSON array containing three strings

@VG-14 @D2 @I3
Scenario: Serialize arbitrary-precision integer return values safely in JSON
  Given the catalog is loaded
  When an actor runs generate for "number.bigInt"
  Then the arbitrary-precision integer serializes as a JSON decimal string

@VG-14 @D2 @I3
Scenario: Serialize date return values safely in JSON
  Given the catalog is loaded
  When an actor runs generate for "date.past"
  Then the date serializes as an ISO 8601 JSON string

@VG-15 @D2 @I3
Scenario: Serialize NDJSON output with one JSON value per line
  Given the catalog is loaded
  When an actor runs generate for "person.firstName" with count 3 and format "ndjson"
  Then serialized output contains three lines where each line is a valid JSON string

@VG-16 @D2 @D14 @I3
Scenario: Serialize an object batch as RFC 4180 CSV with a header row
  Given the catalog is loaded
  When an actor runs generate for "airline.airline" with count 2 and format "csv"
  Then serialized output uses LF row separators with a header row followed by two properly escaped data rows

@VG-16 @D2 @D14 @I3
Scenario: Serialize a scalar batch as headerless CSV lines
  Given the catalog is loaded
  When an actor runs generate for "person.firstName" with count 2 and format "csv"
  Then serialized output contains two lines with no header row

@VG-16 @D2 @D14 @I3
Scenario: Quote CSV fields containing special RFC 4180 characters
  Given a batch contains values with commas, double quotes, carriage returns, or line feeds
  When serialized output is computed in "csv" format
  Then fields containing special characters are wrapped in double quotes with internal quotes doubled

@VG-16 @D2 @D14 @I3
Scenario: Render null and missing values as empty cells in CSV
  Given a batch contains null or missing object fields
  When serialized output is computed in "csv" format
  Then null and missing fields serialize as empty CSV cells

@VG-16 @D2 @D14 @I3
Scenario: Build CSV headers from the union of all row keys in first-seen order
  Given an object batch has rows with differing key sets
  When serialized output is computed in "csv" format
  Then the header row contains the union of all row keys in first-seen order

@VG-16 @D2 @D14 @I3
Scenario: Serialize nested objects and arrays as JSON strings in CSV cells
  Given an object batch contains nested objects or arrays
  When serialized output is computed in "csv" format
  Then nested objects and arrays serialize as JSON strings inside their CSV cells
```

## 5. Return isolated result

```gherkin
@VG-17 @D8 @I1 @I2
Scenario: Keep sequential requests isolated across different seeds, locales, and reference dates
  Given the catalog is loaded
  When an actor runs generate for "person.firstName" with seed 12345, then runs a request with locale "de" and seed 99999, then repeats the first request
  Then the first and third requests produce identical serialized output
```
