# Catalog discovery: Acceptance Criteria

Serves a CLI user, MCP client, or library caller discovering callable Faker modules, methods, supported locales, and
documentation. The journey starts when an actor runs `list catalog` or `describe` and ends when the system returns
deterministic plain text or structured JSON output (or a concise single-line refusal). Currently implemented as the
harness ([plan](plan.md)).

System-wide rules and all referenced decisions (`D#`), open questions (`U#`), and invariants (`I#`) live in
[`REQUIREMENTS.md`](../../../REQUIREMENTS.md). These criteria describe observable behavior for CLI users, MCP clients,
and library callers in Terminology, citing rules in `@` tags rather than restating them or repeating inline `(D#)`
suffixes. Keep internal file paths, code identifiers, test-runner commands, and unverifiable aesthetic prose out of
scenarios.

Each criterion consists of one or more Gherkin scenarios tagged with its id (`@CD-1`) and the decisions, questions, and
invariants it references. Keep each scenario to one `Given`/`When`/`Then` behavior, writing separate scenarios sharing
the same id for distinct cases or refusal reasons.

## Steps

1. **Validate discovery request:** Check module names, dotted method paths, excluded callback-only helpers, search queries, and discovery output format against the catalog and strict refusal rules.
2. **Load catalog and metadata:** Read the runtime callable catalog and static method metadata, failing fast when the metadata catalog source is unavailable.
3. **Build catalog listing:** Compute sorted modules, callable module methods, supported locales, or case-insensitive keyword search matches as a structured catalog listing.
4. **Build method description:** Compute a structured tool overview, module overview, or detailed method description, falling back to minimal signature details when an individual static entry is absent.
5. **Serialize discovery output:** Render a catalog listing or method description into deterministic plain text by default or structured JSON when requested.

## 1. Validate discovery request

```gherkin
@CD-1 @D3 @D10 @D24
Scenario: Reject an unknown module name on list catalog
  Given the catalog is loaded
  When an actor runs list catalog for module "fakemod"
  Then the request is refused with a concise single-line message naming the unknown module

@CD-1 @D3 @D10 @D24
Scenario: Reject a prototype property name as a module on list catalog
  Given the catalog is loaded
  When an actor runs list catalog for module "toString"
  Then the request is refused with a concise single-line message naming the unknown module

@CD-2 @D3 @D24
Scenario: Reject listing locales combined with a module filter
  Given the catalog is loaded
  When an actor runs list catalog requesting locales together with module "person"
  Then the request is refused because locales listing cannot be combined with a module filter

@CD-2 @D3 @D24
Scenario: Reject listing locales combined with a keyword search query
  Given the catalog is loaded
  When an actor runs list catalog requesting locales together with search query "email"
  Then the request is refused because locales listing cannot be combined with a keyword search

@CD-3 @D3 @D24
Scenario: Reject an empty keyword search query on list catalog
  Given the catalog is loaded
  When an actor runs list catalog with an empty search query
  Then the request is refused because search queries must be non-empty

@CD-3 @D3 @D24
Scenario: Reject a whitespace-only keyword search query on list catalog
  Given the catalog is loaded
  When an actor runs list catalog with a whitespace-only search query
  Then the request is refused because search queries must be non-empty

@CD-4 @D2 @D3 @D23
Scenario: Reject an unsupported discovery output format on list catalog
  Given the catalog is loaded
  When an actor runs list catalog with output format "yaml"
  Then the request is refused with a concise message listing the supported discovery formats

@CD-4 @D2 @D3 @D23
Scenario: Reject an unsupported discovery output format on describe
  Given the catalog is loaded
  When an actor runs describe with output format "yaml"
  Then the request is refused with a concise message listing the supported discovery formats

@CD-5 @D3 @D10 @D25
Scenario: Reject an unknown module name on describe
  Given the catalog is loaded
  When an actor runs describe for target "fakemod"
  Then the request is refused with a concise single-line message naming the unknown module

@CD-5 @D3 @D10 @D25
Scenario: Reject an unknown method on a known module in describe
  Given the catalog is loaded
  When an actor runs describe for target "person.notAMethod"
  Then the request is refused with a concise single-line message naming the unknown method

@CD-5 @D3 @D10 @D25
Scenario: Reject a malformed dotted target on describe
  Given the catalog is loaded
  When an actor runs describe for target "person.first.name"
  Then the request is refused with an actionable message explaining the expected target format

@CD-6 @D3 @D10 @D25
Scenario: Reject describing the excluded helpers.multiple method
  Given the catalog is loaded
  When an actor runs describe for target "helpers.multiple"
  Then the request is refused because callback-only helper methods are not callable

@CD-6 @D3 @D10 @D25
Scenario: Reject describing the excluded helpers.maybe method
  Given the catalog is loaded
  When an actor runs describe for target "helpers.maybe"
  Then the request is refused because callback-only helper methods are not callable
```

## 2. Load catalog and metadata

```gherkin
@CD-7 @D3 @D26
Scenario: Refuse describe when the metadata catalog source fails to load
  Given the metadata catalog source is configured to fail on the next read
  When an actor runs describe for target "number.int"
  Then the request is refused with a concise single-line error message

@CD-7 @D3 @D26
Scenario: Refuse keyword search when the metadata catalog source fails to load
  Given the metadata catalog source is configured to fail on the next read
  When an actor runs list catalog with search query "email"
  Then the request is refused with a concise single-line error message

@CD-8 @D10 @D24 @D26
Scenario: Keep non-search catalog listing available even if the metadata catalog fails
  Given the metadata catalog source is configured to fail on the next read
  When an actor runs list catalog for module "airline"
  Then the request succeeds and returns the callable methods of "airline"

@CD-8 @D10 @D26
Scenario: Maintain static metadata parity across every callable runtime catalog method
  Given the runtime catalog and static metadata catalog are loaded
  When every callable method path in the runtime catalog is inspected
  Then each callable method has a matching static metadata entry and excluded callback-only helpers are absent
```

## 3. Build catalog listing

```gherkin
@CD-9 @D10 @D24
Scenario: List all available Faker modules in sorted order
  Given the catalog is loaded
  When an actor runs list catalog with no filter
  Then the catalog listing contains all callable modules sorted alphabetically with one-line descriptions and method counts

@CD-10 @D10 @D24
Scenario: List callable methods of a specified module in sorted order
  Given the catalog is loaded
  When an actor runs list catalog for module "airline"
  Then the catalog listing contains all callable methods of "airline" in sorted order

@CD-10 @D10 @D24
Scenario: Exclude callback-only helpers and retain helpers.uniqueArray when listing helpers
  Given the catalog is loaded
  When an actor runs list catalog for module "helpers"
  Then the catalog listing excludes "maybe" and "multiple" and includes "uniqueArray"

@CD-11 @D12 @D24
Scenario: List all supported locale codes in sorted order
  Given the catalog is loaded
  When an actor runs list catalog requesting locales
  Then the catalog listing contains all supported locale codes sorted alphabetically

@CD-12 @D10 @D24
Scenario: Search callable methods globally with a case-insensitive keyword query
  Given the catalog and metadata catalog are loaded
  When an actor runs list catalog with search query "EMAIL"
  Then the catalog listing returns matching callable method paths and summaries sorted alphabetically

@CD-12 @D10 @D24
Scenario: Scope a keyword search query to a single module
  Given the catalog and metadata catalog are loaded
  When an actor runs list catalog for module "internet" with search query "email"
  Then the catalog listing returns only matching callable methods belonging to "internet"

@CD-12 @D10 @D24
Scenario: Return an empty catalog listing when a keyword search matches no methods
  Given the catalog and metadata catalog are loaded
  When an actor runs list catalog with search query "zzznomatchzzz"
  Then the request succeeds with an empty match list rather than an error
```

## 4. Build method description

```gherkin
@CD-13 @D2 @D25
Scenario: Describe the tool overview when no target is provided
  Given the catalog and metadata catalog are loaded
  When an actor runs describe with no target
  Then the method description contains the tool overview, total module and method counts, capabilities, discovery commands, and module summaries

@CD-14 @D10 @D25
Scenario: Describe a module with its summary and callable method signatures
  Given the catalog and metadata catalog are loaded
  When an actor runs describe for target "airline"
  Then the method description contains the module summary and every callable method signature in "airline"

@CD-14 @D10 @D25
Scenario: Exclude callback-only helpers when describing the helpers module
  Given the catalog and metadata catalog are loaded
  When an actor runs describe for target "helpers"
  Then the method description excludes "maybe" and "multiple" and includes "uniqueArray"

@CD-15 @D10 @D25
Scenario: Describe a callable method with parameters, return type, summary, and CLI examples
  Given the catalog and metadata catalog are loaded
  When an actor runs describe for target "number.int"
  Then the method description includes its signature, parameter types, return type, summary, and CLI-formatted examples

@CD-15 @D10 @D25
Scenario: Note the array-only first-argument rule when describing helpers.uniqueArray
  Given the catalog and metadata catalog are loaded
  When an actor runs describe for target "helpers.uniqueArray"
  Then the method description notes that the first argument must be a JSON array rather than a callback function

@CD-15 @D10 @D25 @D26
Scenario: Fall back to minimal signature info when a callable method lacks a static metadata entry
  Given the metadata catalog omits the entry for "airline.seat"
  When an actor runs describe for target "airline.seat"
  Then the request succeeds and returns a minimal method description for "airline.seat" without throwing
```

## 5. Serialize discovery output

```gherkin
@CD-16 @D2 @D23 @I3
Scenario: Render list catalog as deterministic plain text by default
  Given the catalog is loaded
  When an actor runs list catalog for module "airline" without specifying JSON format
  Then serialized output is deterministic plain text independent of terminal width

@CD-16 @D2 @D23 @I3
Scenario: Render list catalog as structured JSON when JSON format is requested
  Given the catalog is loaded
  When an actor runs list catalog for module "airline" with JSON format
  Then serialized output is valid structured JSON containing the module name and sorted method list

@CD-16 @D2 @D23 @I3
Scenario: Render describe as deterministic plain text by default
  Given the catalog and metadata catalog are loaded
  When an actor runs describe for target "number.int" without specifying JSON format
  Then serialized output is deterministic plain text displaying the signature, parameters, return type, and CLI examples

@CD-16 @D2 @D23 @I3
Scenario: Render describe as structured JSON when JSON format is requested
  Given the catalog and metadata catalog are loaded
  When an actor runs describe for target "number.int" with JSON format
  Then serialized output is valid structured JSON containing the method path, parameters, return type, summary, and examples
```
