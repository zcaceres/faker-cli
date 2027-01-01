# CLI surface: Acceptance Criteria

Serves a CLI user invoking the `faker` executable in a terminal or shell pipeline. The journey starts when the CLI user
runs `faker` with flags, arguments, environment variables, or standard input and ends when the executable writes
serialized output, help, or version text to standard output with exit code `0`, or writes a single concise error line to
standard error with empty standard output and exit code `1`. Currently implemented as the harness and CLI executable
([plan](plan.md)).

System-wide rules and all referenced decisions (`D#`), open questions (`U#`), and invariants (`I#`) live in
[`REQUIREMENTS.md`](../../../REQUIREMENTS.md). These criteria describe observable behavior for CLI users in Terminology,
citing rules in `@` tags rather than restating them or repeating inline `(D#)` suffixes. Keep internal file paths, code
identifiers, test-runner commands, and unverifiable aesthetic prose out of scenarios.

Each criterion consists of one or more Gherkin scenarios tagged with its id (`@CS-1`) and the decisions, questions, and
invariants it references. Keep each scenario to one `Given`/`When`/`Then` behavior, writing separate scenarios sharing
the same id for distinct cases or refusal reasons.

## Steps

1. **Meta commands and bare invocation:** Run `faker` for help or version output, or invoke bare `faker` with no arguments.
2. **Startup limits and flag validation:** Validate startup limit environment variables and CLI flags, rejecting invalid limits, unknown or duplicate flags, missing flag values, and mode or cross-mode conflicts before execution.
3. **Value generation via CLI:** Invoke `generate` with a method path, positional arguments, and generation options to emit serialized output on standard output.
4. **Schema generation via CLI:** Invoke `generate schema` from inline JSON, a local file path, or standard input within input size and expansion bounds to emit serialized output on standard output.
5. **Catalog discovery via CLI:** Invoke `list catalog` or `describe` to emit deterministic plain text by default or structured JSON when requested.
6. **Failure handling and stream hygiene:** Emit empty standard output, a single flattened error line on standard error, and exit code `1` whenever any CLI, input, metadata, or engine failure occurs.

## 1. Meta commands and bare invocation

```gherkin
@CS-1 @D27 @D31
Scenario: Print usage help with the long help flag
  Given the CLI is ready
  When a CLI user invokes faker with "--help"
  Then standard output contains deterministic usage, options, and environment reference text, standard error is empty, and exit code is 0

@CS-1 @D27 @D31
Scenario: Print usage help with the short help alias
  Given the CLI is ready
  When a CLI user invokes faker with "-h"
  Then standard output matches "--help", standard error is empty, and exit code is 0

@CS-2 @D27 @D31
Scenario: Print the package version with the long version flag
  Given the CLI is ready
  When a CLI user invokes faker with "--version"
  Then standard output contains the version string, standard error is empty, and exit code is 0

@CS-2 @D27 @D31
Scenario: Print the package version with the lowercase short version alias
  Given the CLI is ready
  When a CLI user invokes faker with "-v"
  Then standard output matches "--version", standard error is empty, and exit code is 0

@CS-2 @D27 @D31
Scenario: Print the package version with the uppercase short version alias
  Given the CLI is ready
  When a CLI user invokes faker with "-V"
  Then standard output matches "--version", standard error is empty, and exit code is 0

@CS-3 @D3 @D27 @D31 @I4
Scenario: Reject extra arguments or flags alongside help
  Given the CLI is ready
  When a CLI user invokes faker with "--help" and "person.firstName"
  Then the invocation fails with exit code 1, empty standard output, and a single error line on standard error

@CS-3 @D3 @D27 @D31 @I4
Scenario: Reject extra arguments or flags alongside version
  Given the CLI is ready
  When a CLI user invokes faker with "--version" and "--json"
  Then the invocation fails with exit code 1, empty standard output, and a single error line on standard error

@CS-4 @D3 @D31 @I4
Scenario: Refuse bare invocation with no arguments
  Given the CLI is ready
  When a CLI user invokes faker with no arguments
  Then the invocation fails with exit code 1, empty standard output, and a single error line on standard error pointing to "--help"
```

## 2. Startup limits and flag validation

```gherkin
@CS-5 @D9 @D29 @I7
Scenario: Apply a valid startup count limit override during value generation
  Given the startup environment sets a valid positive integer override for the count limit
  When a CLI user invokes faker for value generation within that count limit
  Then generation enforces the configured startup count cap instead of the default

@CS-5 @D21 @D29 @I7
Scenario: Apply valid startup depth and node limit overrides during schema generation
  Given the startup environment sets valid positive integer overrides for the depth and node limits
  When a CLI user invokes faker for schema generation within those limits
  Then generation enforces the configured startup depth and node caps instead of the defaults

@CS-5 @D3 @D9 @D29 @I4 @I7
Scenario: Refuse an invalid startup count limit before executing generation or discovery
  Given the startup environment sets an invalid count limit value
  When a CLI user invokes faker for "person.firstName"
  Then the invocation fails at startup with exit code 1, empty standard output, and a single error line naming the count limit variable

@CS-5 @D3 @D21 @D29 @I4 @I7
Scenario: Refuse an invalid startup depth limit before executing generation or discovery
  Given the startup environment sets an invalid depth limit value
  When a CLI user invokes faker for "person.firstName"
  Then the invocation fails at startup with exit code 1, empty standard output, and a single error line naming the depth limit variable

@CS-5 @D3 @D21 @D29 @I4 @I7
Scenario: Refuse an invalid startup node limit before executing generation or discovery
  Given the startup environment sets an invalid node limit value
  When a CLI user invokes faker for "person.firstName"
  Then the invocation fails at startup with exit code 1, empty standard output, and a single error line naming the node limit variable

@CS-5 @D29 @D31
Scenario: Allow help even when startup limit environment variables are invalid
  Given the startup environment sets invalid limit values
  When a CLI user invokes faker with "--help"
  Then the invocation succeeds with exit code 0 and prints usage help to standard output

@CS-5 @D29 @D31
Scenario: Allow version even when startup limit environment variables are invalid
  Given the startup environment sets invalid limit values
  When a CLI user invokes faker with "--version"
  Then the invocation succeeds with exit code 0 and prints the package version to standard output

@CS-6 @D3 @D27 @I4
Scenario: Refuse an unknown long flag
  Given the CLI is ready
  When a CLI user invokes faker with "person.firstName" and "--bogus"
  Then the invocation fails with exit code 1, empty standard output, and a single error line naming the unknown flag

@CS-6 @D3 @D27 @I4
Scenario: Refuse an unknown or bundled short flag
  Given the CLI is ready
  When a CLI user invokes faker with "-lh"
  Then the invocation fails with exit code 1, empty standard output, and a single error line naming the unknown flag

@CS-6 @D3 @D23 @D27 @I4
Scenario: Refuse the dropped legacy info flag
  Given the CLI is ready
  When a CLI user invokes faker with "--info"
  Then the invocation fails with exit code 1, empty standard output, and a single error line naming the unknown flag

@CS-6 @D3 @D27 @I4
Scenario: Refuse a value-taking flag whose value is missing
  Given the CLI is ready
  When a CLI user invokes faker with "person.firstName" and "--count" without a value
  Then the invocation fails with exit code 1, empty standard output, and a single error line noting the missing flag value

@CS-7 @D3 @D27 @I4
Scenario: Refuse duplicate single-value flags
  Given the CLI is ready
  When a CLI user invokes faker with "person.firstName" and two "--count" flags
  Then the invocation fails with exit code 1, empty standard output, and a single error line noting the duplicate flag

@CS-7 @D3 @D27 @I4
Scenario: Refuse conflicting execution modes
  Given the CLI is ready
  When a CLI user invokes faker combining "--schema" with a positional method path
  Then the invocation fails with exit code 1, empty standard output, and a single error line describing the mode conflict

@CS-7 @D3 @D27 @I4
Scenario: Refuse combining list catalog and describe modes
  Given the CLI is ready
  When a CLI user invokes faker combining "--list" and "--describe"
  Then the invocation fails with exit code 1, empty standard output, and a single error line describing the mode conflict

@CS-7 @D3 @D27 @I4
Scenario: Refuse generation flags passed to discovery commands
  Given the CLI is ready
  When a CLI user invokes faker with "--list" and "--seed" "42"
  Then the invocation fails with exit code 1, empty standard output, and a single error line rejecting the cross-mode flag

@CS-7 @D3 @D27 @I4
Scenario: Refuse the discovery JSON flag passed to generation commands
  Given the CLI is ready
  When a CLI user invokes faker with "person.firstName" and "--json"
  Then the invocation fails with exit code 1, empty standard output, and a single error line rejecting the cross-mode flag

@CS-7 @D3 @D27 @I4
Scenario: Refuse the generation format flag passed to discovery commands
  Given the CLI is ready
  When a CLI user invokes faker with "--describe" and "--format" "json"
  Then the invocation fails with exit code 1, empty standard output, and a single error line rejecting the cross-mode flag
```

## 3. Value generation via CLI

```gherkin
@CS-8 @D1 @D5 @D10 @D15 @D27 @I1 @I2
Scenario: Generate a single value from a method path with zero arguments
  Given the catalog and clock are ready
  When a CLI user invokes faker with "person.firstName"
  Then standard output contains the serialized JSON value, standard error is empty, and exit code is 0

@CS-8 @D5 @D10 @D15 @D27 @I1
Scenario: Pass single and multiple positional arguments with JSON-first and raw-string fallback
  Given the catalog is ready
  When a CLI user invokes faker with a method path and multiple typed JSON and raw string arguments
  Then the method receives all parsed arguments and standard output contains the serialized result with exit code 0

@CS-8 @D5 @D15 @D27 @I1
Scenario: Pass dash-prefixed positional arguments after the end-of-options separator
  Given the catalog is ready
  When a CLI user invokes faker with "helpers.fake", "--", and a dash-prefixed template argument
  Then the dash-prefixed token is passed as a positional argument rather than parsed as a flag and exit code is 0

@CS-9 @D2 @D5 @D12 @D13 @D14 @D27 @I1 @I3
Scenario: Apply long, equals-form, and short generation flags including comma-separated seeds and locales
  Given the catalog is ready
  When a CLI user invokes faker with "-n", "--seed=12,34,56", "-L", "de_CH,de", "--ref-date=2025-01-01T00:00:00.000Z", and "-f" "ndjson"
  Then standard output matches the deterministic serialized output for those generation options and exit code is 0

@CS-9 @D2 @D14 @D27 @I3
Scenario: Emit RFC 4180 CSV batches via the format flag
  Given the catalog is ready
  When a CLI user invokes faker with "airline.airline", "--count=2", and "--format=csv"
  Then standard output contains the CSV header and rows, standard error is empty, and exit code is 0

@CS-10 @D3 @D9 @D29 @I4 @I7
Scenario: Refuse a batch count exceeding the active startup cap
  Given the startup environment caps batch count at 5
  When a CLI user invokes faker with "person.firstName" and "--count" "6"
  Then the invocation fails with exit code 1, empty standard output, and a single error line naming the active count cap

@CS-10 @D3 @D10 @I4
Scenario: Refuse an excluded callback-only helper on value generation
  Given the catalog is ready
  When a CLI user invokes faker with "helpers.multiple"
  Then the invocation fails with exit code 1, empty standard output, and a single error line stating that the method is not callable

@CS-10 @D3 @D13 @I4
Scenario: Refuse an invalid seed value on value generation
  Given the catalog is ready
  When a CLI user invokes faker with "person.firstName" and "--seed" "1.5"
  Then the invocation fails with exit code 1, empty standard output, and a single error line reporting the invalid seed
```

## 4. Schema generation via CLI

```gherkin
@CS-11 @D4 @D6 @D16 @D28 @I1 @I3
Scenario: Generate structured records from an inline JSON object schema template
  Given the catalog is ready
  When a CLI user invokes faker with "--schema" containing inline JSON object text and generation options
  Then standard output contains the serialized generated records, standard error is empty, and exit code is 0

@CS-11 @D4 @D6 @D16 @D28 @I1
Scenario: Generate a value from an inline JSON quoted method call string schema template
  Given the catalog is ready
  When a CLI user invokes faker with "--schema" containing a JSON quoted method call string
  Then standard output contains the resolved value, standard error is empty, and exit code is 0

@CS-11 @D4 @D6 @D16 @D28 @I1
Scenario: Generate a value from an inline JSON literal primitive schema template
  Given the catalog is ready
  When a CLI user invokes faker with "--schema" containing a JSON literal primitive such as "-42"
  Then standard output contains the literal value, standard error is empty, and exit code is 0

@CS-12 @D4 @D6 @D28 @I1
Scenario: Load a schema template from a local UTF-8 file path
  Given a local file contains a valid JSON schema template
  When a CLI user invokes faker with "--schema" pointing to that file path
  Then standard output contains the resolved serialized output, standard error is empty, and exit code is 0

@CS-12 @D4 @D6 @D28 @I1
Scenario: Load a schema template from standard input using a single dash
  Given standard input provides a valid JSON schema template
  When a CLI user invokes faker with "--schema" "-"
  Then standard output contains the resolved serialized output, standard error is empty, and exit code is 0

@CS-13 @D3 @D6 @D28 @I4
Scenario: Refuse malformed inline JSON starting with an object or array brace when no matching file exists
  Given no local file exists at the given string
  When a CLI user invokes faker with "--schema" containing malformed JSON starting with "{"
  Then the invocation fails with exit code 1, empty standard output, and a single error line reporting invalid inline schema JSON

@CS-13 @D3 @D6 @D28 @I4
Scenario: Refuse a missing local schema file
  Given no local file exists at "missing.json"
  When a CLI user invokes faker with "--schema" "missing.json"
  Then the invocation fails with exit code 1, empty standard output, and a single error line reporting the missing file

@CS-13 @D3 @D6 @D28 @I4
Scenario: Refuse an unreadable local schema file
  Given reading a local schema file fails
  When a CLI user invokes faker with "--schema" pointing to that file
  Then the invocation fails with exit code 1, empty standard output, and a single error line reporting the file read failure

@CS-13 @D3 @D6 @D28 @I4
Scenario: Refuse a local schema file containing invalid JSON
  Given a local file contains malformed JSON text
  When a CLI user invokes faker with "--schema" pointing to that file
  Then the invocation fails with exit code 1, empty standard output, and a single error line reporting invalid JSON in the file

@CS-13 @D3 @D6 @D28 @I4
Scenario: Refuse empty standard input for schema loading
  Given standard input is empty
  When a CLI user invokes faker with "--schema" "-"
  Then the invocation fails with exit code 1, empty standard output, and a single error line reporting empty standard input

@CS-13 @D3 @D6 @D28 @I4
Scenario: Refuse a standard input read failure during schema loading
  Given reading standard input fails
  When a CLI user invokes faker with "--schema" "-"
  Then the invocation fails with exit code 1, empty standard output, and a single error line reporting the standard input read failure

@CS-13 @D3 @D6 @D28 @I4
Scenario: Refuse a local schema file exceeding the 10 MiB input limit
  Given a local schema file exceeds 10 MiB
  When a CLI user invokes faker with "--schema" pointing to that file
  Then the invocation fails before JSON parsing with exit code 1, empty standard output, and a single error line noting the input size limit

@CS-13 @D3 @D6 @D28 @I4
Scenario: Refuse a standard input schema payload exceeding the 10 MiB input limit
  Given standard input exceeds 10 MiB
  When a CLI user invokes faker with "--schema" "-"
  Then the invocation fails before JSON parsing with exit code 1, empty standard output, and a single error line noting the input size limit

@CS-14 @D3 @D21 @D29 @I4 @I7
Scenario: Enforce the startup schema nesting depth limit during CLI schema generation
  Given the startup environment sets a low schema depth limit
  When a CLI user invokes faker with "--schema" exceeding that nesting depth
  Then the invocation fails with exit code 1, empty standard output, and a single error line naming the exceeded depth limit

@CS-14 @D3 @D21 @D29 @I4 @I7
Scenario: Enforce the startup resolved-node limit during CLI schema generation
  Given the startup environment sets a low resolved-node limit
  When a CLI user invokes faker with "--schema" expanding beyond that node cap
  Then the invocation fails with exit code 1, empty standard output, and a single error line naming the exceeded node limit
```

## 5. Catalog discovery via CLI

```gherkin
@CS-15 @D2 @D10 @D23 @D24 @D27 @D30
Scenario: List all modules in deterministic plain text
  Given the catalog is loaded
  When a CLI user invokes faker with "--list"
  Then standard output contains the deterministic plain-text module listing, standard error is empty, and exit code is 0

@CS-15 @D2 @D10 @D23 @D24 @D27 @D30
Scenario: List callable methods of a module in deterministic plain text
  Given the catalog is loaded
  When a CLI user invokes faker with "--list" "airline"
  Then standard output contains the deterministic plain-text method listing for "airline", standard error is empty, and exit code is 0

@CS-15 @D2 @D10 @D23 @D24 @D27 @D30
Scenario: List supported locales in deterministic plain text
  Given the catalog is loaded
  When a CLI user invokes faker with "--list" "--locales"
  Then standard output contains the deterministic plain-text locale listing, standard error is empty, and exit code is 0

@CS-15 @D2 @D10 @D23 @D24 @D27 @D30
Scenario: Search callable methods by keyword in deterministic plain text
  Given the catalog and metadata catalog are loaded
  When a CLI user invokes faker with "--list" "--search" "EMAIL"
  Then standard output contains the deterministic plain-text search results, standard error is empty, and exit code is 0

@CS-15 @D2 @D10 @D23 @D24 @D27 @D30
Scenario: Emit structured JSON for list catalog when the JSON flag is provided
  Given the catalog and metadata catalog are loaded
  When a CLI user invokes faker with "--list" and "--json"
  Then standard output contains valid structured JSON for the catalog listing, standard error is empty, and exit code is 0

@CS-16 @D2 @D10 @D23 @D25 @D27 @D30
Scenario: Describe the tool overview in deterministic plain text
  Given the catalog and metadata catalog are loaded
  When a CLI user invokes faker with "--describe"
  Then standard output contains the deterministic plain-text tool overview, standard error is empty, and exit code is 0

@CS-16 @D2 @D10 @D23 @D25 @D27 @D30
Scenario: Describe a module in deterministic plain text
  Given the catalog and metadata catalog are loaded
  When a CLI user invokes faker with "--describe" "airline"
  Then standard output contains the deterministic plain-text module description, standard error is empty, and exit code is 0

@CS-16 @D2 @D10 @D23 @D25 @D27 @D30
Scenario: Describe a method in deterministic plain text
  Given the catalog and metadata catalog are loaded
  When a CLI user invokes faker with "--describe" "airline.seat"
  Then standard output contains the deterministic plain-text method description, standard error is empty, and exit code is 0

@CS-16 @D2 @D10 @D23 @D25 @D27 @D30
Scenario: Emit structured JSON for the tool overview when the JSON flag is provided
  Given the catalog and metadata catalog are loaded
  When a CLI user invokes faker with "--describe" "--json"
  Then standard output contains valid structured JSON for the tool overview, standard error is empty, and exit code is 0

@CS-16 @D2 @D10 @D23 @D25 @D27 @D30
Scenario: Emit structured JSON for a method description when the JSON flag is provided
  Given the catalog and metadata catalog are loaded
  When a CLI user invokes faker with "--describe" "number.int" "--json"
  Then standard output contains valid structured JSON for the method description, standard error is empty, and exit code is 0

@CS-17 @D3 @D27 @D30 @I4
Scenario: Refuse standalone locales flag without the list flag
  Given the CLI is ready
  When a CLI user invokes faker with "--locales" without "--list"
  Then the invocation fails with exit code 1, empty standard output, and a single error line stating that "--list" is required

@CS-17 @D3 @D27 @D30 @I4
Scenario: Refuse standalone search flag without the list flag
  Given the CLI is ready
  When a CLI user invokes faker with "--search" "email" without "--list"
  Then the invocation fails with exit code 1, empty standard output, and a single error line stating that "--list" is required

@CS-17 @D3 @D27 @D30 @I4
Scenario: Refuse an unexpected extra positional argument on discovery commands
  Given the catalog is loaded
  When a CLI user invokes faker with "--list" "person" "extra"
  Then the invocation fails with exit code 1, empty standard output, and a single error line naming the unexpected argument

@CS-17 @D3 @D25 @D30 @I4
Scenario: Refuse an unknown target on describe
  Given the catalog is loaded
  When a CLI user invokes faker with "--describe" "fakemod"
  Then the invocation fails with exit code 1, empty standard output, and a single error line naming the unknown module

@CS-17 @D3 @D10 @D25 @D30 @I4
Scenario: Refuse an excluded callback-only helper on describe
  Given the catalog is loaded
  When a CLI user invokes faker with "--describe" "helpers.multiple"
  Then the invocation fails with exit code 1, empty standard output, and a single error line stating that the method is not callable

@CS-17 @D3 @D24 @D30 @I4
Scenario: Refuse an empty keyword search query on list catalog
  Given the catalog is loaded
  When a CLI user invokes faker with "--list" "--search" ""
  Then the invocation fails with exit code 1, empty standard output, and a single error line reporting that the search query must be non-empty

@CS-17 @D3 @D26 @D30 @I4
Scenario: Refuse describe when the metadata catalog source fails
  Given the metadata catalog source fails to load
  When a CLI user invokes faker with "--describe" "number.int"
  Then the invocation fails with exit code 1, empty standard output, and a single error line reporting the metadata failure
```

## 6. Failure handling and stream hygiene

```gherkin
@CS-18 @D3 @D31 @I4
Scenario: Flatten multi-line upstream errors into a single standard error line with empty standard output
  Given an external system returns an error message containing embedded line breaks
  When a CLI user invokes faker and triggers that failure
  Then standard output is empty, standard error contains exactly one line beginning with "Error: ", and exit code is 1
```
