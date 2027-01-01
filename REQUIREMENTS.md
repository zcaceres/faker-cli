# faker-mcp Requirements

This document captures what is true across all of faker-mcp: terminology, requirements, invariants (`I#`), decisions
(`D#`), and open questions (`U#`). Numbering is shared across all journeys, so each new decision, question, or invariant
takes the next available number regardless of which journey raised it. Everything here describes the current state of
the system; git commit history tracks how rules changed (`git log --grep D7`). Never reuse or renumber an id (when
`/dd-compact` removes resolved tombstones, a `Next ids` floor comment preserves monotonic numbering).

Each journey's user-visible behavior lives in its acceptance criteria, which reference the rules below:

- **Value generation:** CLI users, MCP clients, and library callers invoke any callable Faker method path with arguments, determinism controls, locale chains, count caps, and safe serialization ([acceptance criteria](docs/journeys/value-generation/acceptance-criteria.md)).
- **Schema generation:** CLI users, MCP clients, and library callers resolve recursive schema templates with strict reference validation, literal handling, array repetition, cross-field references, and nesting-depth bounds ([acceptance criteria](docs/journeys/schema-generation/acceptance-criteria.md)).
- **Catalog discovery:** CLI users, MCP clients, and library callers list available modules, methods, and locales, run keyword searches, and inspect tool, module, and method descriptions from resilient static metadata in deterministic plain text or structured JSON ([acceptance criteria](docs/journeys/catalog-discovery/acceptance-criteria.md)).
- **CLI surface:** CLI users run the `faker` executable with strict fail-fast flag and argument parsing, file or stdin schema loading, configurable count/depth/node caps, dual text/JSON output, and clean stdout/stderr exit behavior ([acceptance criteria](docs/journeys/cli-surface/acceptance-criteria.md)).
- **MCP server:** MCP clients invoke the compact four-tool `faker-mcp` server over stdio or stateless Streamable HTTP with `outputSchema`, `structuredContent`, text blocks, and strict `isError: true` separation *(planned)*.
- **Library and distribution:** Library callers import typed TypeScript APIs under Node.js 22 LTS and Bun, packaged for npm with `faker` and `faker-mcp` binaries plus optional standalone compiled binaries and Homebrew distribution *(planned)*.

## Sources

Links and pointers to the briefs, documents, designs, tickets, code, and people behind these requirements. Re-read any
relevant source before making decisions on a topic it covers.

- [README.md](README.md): existing `faker-cli` v0.2.1 overview, flags, examples, and installation.
- [CHANGELOG.md](CHANGELOG.md): history of v0.1.0 through v0.2.1 capabilities and fixes.
- [legacy/](legacy/): archived v0.2.1 Bun/TypeScript implementation (`legacy/src/`, `legacy/test/`, `legacy/CLAUDE.md`, `legacy/package.json`).
- [website/](website/): VitePress documentation site (`website/usage.md`, `website/modules.md`, `website/guide/getting-started.md`).
- [@faker-js/faker documentation](https://fakerjs.dev/): official Faker v10 API modules, localization (`allFakers`, `allLocales`, custom fallback chains), seeding (`number | number[]`), reference dates (`setDefaultRefDate`), and `helpers` module.
- [zcaceres/gtasks-mcp](https://github.com/zcaceres/gtasks-mcp): reference multi-surface architecture (CLI + stdio/HTTP MCP server + shared core, text vs `--json` CLI output, `structuredContent` + text MCP responses, `isError: true` typed errors).
- [zcaceres/markdownify-mcp](https://github.com/zcaceres/markdownify-mcp): reference `dd` multi-surface architecture (CLI + MCP server, concise single-line stderr errors with exit code 1, `isError: true` omitting `structuredContent`, strict fail-fast flag validation, compact tool surface).

## Terminology

This section defines the domain's ubiquitous language—the concepts that actors and domain rules refer to. Leave out
internal helper names, infrastructure, scheduling, and plain persistence plumbing. Keep each entry to 1–2 plain-English
sentences defining the concept without code identifiers, file paths, or copied refusal checklists (put durable rules in
Requirements or Invariants and leaf details in code and tests). Documents, domain code, and harness commands must use
these exact words; adding or changing a domain term requires user approval and is recorded directly here (no
vocabulary-only `D#` needed). Cite relevant behavioral decisions or invariants when helpful (any legacy vocabulary-only
`D#`s are folded into Terminology during `/dd-compact`). Mark inferred, unconfirmed terms as *(proposed)*. Mark computed
nouns as *(derived)* and explain how they are calculated; derived nouns are never stored.

### Actors

- **CLI user:** a developer, script, or agent invoking the `faker` command-line tool in a terminal or shell pipeline (D1).
- **MCP client:** an AI agent or host application invoking `faker-mcp` tools over stdio or stateless Streamable HTTP (D1, D11).
- **Library caller:** TypeScript or JavaScript code importing and calling `faker-mcp` programmatically (D1, D7).

### Nouns

- **Catalog:** the set of `@faker-js/faker` v10 modules, callable methods (excluding callback-only helpers), parameter metadata, and supported locales (D10).
- **Method path:** a canonical `<module>.<method>` identifier naming one callable method in the catalog, such as `person.firstName` (D10).
- **Locale chain:** an ordered non-empty list of Faker locale codes used to resolve localized data with fallback, defaulting to `en` (D5).
- **Generation options:** the per-request controls governing a generation run: batch count, optional single- or multi-integer seed, locale chain, reference date, and output format (D5, D8, D9).
- **Schema template:** a JSON-compatible value whose method references, array-repetition rules, and cross-field references resolve into structured fake data while plain values pass through as literals (D4).
- **Serialized output** *(derived)*: the final wire representation of generated values (`json`, `ndjson`, or RFC 4180 `csv`) or discovery results (deterministic plain text or structured JSON), computed from raw results with nested `BigInt` values stringified and `Date` values formatted as ISO 8601 (D2, D23, I3).
- **Catalog listing** *(derived)*: the structured result of `list catalog`—available modules with one-line descriptions, callable methods within a module, supported locales, or sorted keyword-search matches—computed from the catalog and metadata (D2, D24).
- **Method description** *(derived)*: the documented signature, parameter types, return type, summary, and CLI examples for the tool, a module, or a method, derived from the static catalog metadata (D2, D25).

### Verbs

- **generate:** invoke a method path with optional positional arguments and generation options to produce one or more values (D5, D8, D9, D10).
- **generate schema:** resolve a schema template with generation options into one or more structured values (D4, D6, D8, D9).
- **list catalog:** enumerate available modules, callable methods within a specified module, or supported locales, and optionally filter callable methods by case-insensitive keyword search (D2, D10, D24).
- **describe:** inspect the tool overview, a module summary, or a method's detailed signature, parameters, return type, and examples (D2, D10, D25).

## External Systems

Every external system this project interacts with, including time. Each system gets an in-memory mock in its integration
module (see `AGENTS.md`). When an external system owns a calculation or rule, document it here as that system's
behavior rather than as a `D#`.

| System | What we need from it | Source |
|---|---|---|
| Clock | Current time when no explicit reference date is provided, so date methods remain deterministic in tests and scenarios | D5, D8 |
| Faker engine (`@faker-js/faker` v10) | Built-in modules, locale dictionaries (`allFakers`, `allLocales`), PRNG seeding (`number \| number[]`), reference-date anchoring, and method execution | D5, D8, D10 |
| Metadata catalog | Pre-generated static method metadata (parameters, types, return types, descriptions, examples) extracted from `@faker-js/faker` TypeScript definitions | D2, D10 |
| Local filesystem and standard streams | Reading CLI schema files and `stdin` (`-`) when invoked from the CLI; never used by MCP | D6, I6 |
| Process environment | Reading startup limit environment variables (`FAKER_MAX_COUNT`, `FAKER_MAX_DEPTH`, `FAKER_MAX_NODES`) | D9, D21, D29 |
| MCP transport | JSON-RPC message transport over stdio and stateless Streamable HTTP for MCP tool registration, invocation, and structured responses | D1, D2, D3, D11 |

## Functional Requirements

### Value generation

- Invoke any callable `@faker-js/faker` v10 method path with zero, one, or multiple JSON-serializable positional arguments, using JSON-first parsing with raw-string fallback at text boundaries (D5, D10, D15).
- Exclude callback-only helpers (such as `helpers.multiple` and `helpers.maybe`) from the catalog and allow `helpers.uniqueArray` only with a JSON array source rather than a callback function (D10).
- Support per-request generation options: batch count (`1` up to the active cap), optional safe single-integer or non-empty multi-integer seed (base-10 integer literals at text boundaries), ordered locale fallback chain (validating supplied codes and automatically appending `en` and `base`), optional ISO 8601 reference date (defaulting to `Clock`), and output format (`json`, `ndjson`, or RFC 4180 `csv`) (D2, D5, D8, D9, D12, D13).
- Serialize all Faker return values safely at any nesting depth, converting `Date` values to ISO 8601 strings and `BigInt` values to decimal strings, returning bare JSON when count is 1 and a JSON array when count is greater than 1, and formatting CSV with LF row separators, RFC 4180 escaping, union-of-keys headers for object batches, and JSON-encoded nested cells rather than `[object Object]` (D2, D13, D14, I3).

### Schema generation

- Resolve recursive schema templates containing Faker method references (including multi-argument string calls and structured call objects), backslash-escaped literals, nested objects and arrays, per-field array repetition, and cross-field references while passing ordinary JSON-compatible values through as literals and rejecting non-JSON programmatic values strictly (D4, D5, D16, D17, D18, D22).
- Validate any string matching a known module prefix (`<module>.<rest>`) or malformed call syntax strictly and fail fast on unknown methods or invalid arguments instead of silently returning a literal (D3, D4).
- Enforce a maximum schema nesting depth bound (default `32`, overridable via `FAKER_MAX_DEPTH`) and per-request repetition and resolved-node caps (overridable via `FAKER_MAX_NODES`) to prevent runaway recursion or combinatorial expansion (D9, D21, D29, I7).
- Accept schema templates from inline JSON, local file paths, or `stdin` (`-`) on the CLI, and accept inline structured schema data only on MCP with zero filesystem reads (D6, I6).

### Catalog discovery

- Enumerate all available Faker modules, the callable methods within any module, and all supported locales, plus filter methods via case-insensitive keyword search through `list catalog` (D10, D24).
- Provide structured tool-level, module-level, and method-level descriptions (signature, parameter names and types, return type, summary, and CLI examples) derived from resilient static catalog metadata extracted dynamically from `@faker-js/faker` TypeScript definitions (D2, D10, D25, D26).
- Present discovery output as deterministic plain text by default (independent of TTY) and structured JSON when requested, dropping the legacy hidden `--info` alias (D2, D23).

### Multi-surface delivery (CLI, MCP, library)

- Expose one shared functional core across the `faker` CLI binary, the `faker-mcp` stdio MCP server, the `faker-mcp --http` stateless Streamable HTTP MCP server, and programmatic TypeScript library exports (D1, D7, U3).
- Expose a compact four-tool MCP surface (`generate`, `generate_schema`, `list_catalog`, `describe` or equivalent canonical names finalized in the MCP journey) where every tool declares an `outputSchema` and returns both `structuredContent` and backward-compatible text content blocks on success (D2, D11).
- Reject unknown flags, extra positional arguments, invalid option values, conflicting CLI modes or duplicate flags, invalid startup limit environment variables (`FAKER_MAX_COUNT`, `FAKER_MAX_DEPTH`, `FAKER_MAX_NODES`), and unknown modules or methods immediately across all surfaces (D3, D9, D27, D29).

## Non-Functional Requirements

- **Runtime and packaging:** Support Node.js 22 LTS and Bun, published to npm with `faker` and `faker-mcp` binaries and TypeScript library exports, while preserving optional standalone compiled binaries via `bun build --compile` and Homebrew distribution (D7).
- **Determinism and isolation:** Construct an isolated Faker instance per request from that request's options so concurrent and sequential calls never share or leak mutable PRNG, locale, or reference-date state (D8, I1, I2).
- **Resource bounds:** Cap batch counts via `FAKER_MAX_COUNT` with safe defaults of `100,000` for CLI and library and `1,000` for MCP, cap schema nesting depth via `FAKER_MAX_DEPTH` (default `32`), and bound per-request total resolved schema nodes via `FAKER_MAX_NODES` (defaults `1,000,000` CLI/library, `50,000` MCP) (D9, D21, D29, I7).
- **Stream and protocol hygiene:** Keep CLI `stdout` strictly free of error output (single concise error line to `stderr` with exit code `1`), keep MCP stdio `stdout` strictly free of non-JSON-RPC output, and omit `structuredContent` on every MCP `isError: true` response (D2, D3, I4, I5).
- **MCP filesystem security:** Prohibit all local filesystem reads from MCP tool handlers across both stdio and stateless Streamable HTTP transports (D6, I6).

## Invariants

Conditions that must always hold regardless of how the system is used, the order of events, or what external systems
send.

**Status:** *Decided* invariants follow from a decision or requirement (listed in the Source column) or were confirmed
directly by the user. *Proposed* invariants were inferred during implementation and still need confirmation.
*Placeholder* invariants describe a temporary rule standing in for an undecided question and will change once that
question is resolved.

| # | Invariant | Source | Status |
|---|---|---|---|
| I1 | Given the same method path or schema template, arguments, locale chain, seed, reference date, and count, generation produces identical output across all surfaces (CLI, MCP, library) and independent of prior calls. | D1, D5, D8 | Decided |
| I2 | No generation request mutates shared PRNG, locale, or reference-date state observable by any other request. | D8 | Decided |
| I3 | Every generated value, including nested `Date` values (ISO 8601) and `BigInt` values (decimal strings), serializes cleanly without throwing or emitting `[object Object]`. | D2 | Decided |
| I4 | In CLI mode, errors never appear on `stdout` and failures exit with code `1` after printing a single concise line to `stderr`; in MCP stdio mode, non-JSON-RPC text never appears on `stdout`. | D3 | Decided |
| I5 | Every MCP error response sets `isError: true`, includes concise error text, and omits `structuredContent`. | D2, D3 | Decided |
| I6 | The MCP server never reads files from the local filesystem when handling tool calls. | D6 | Decided |
| I7 | Batch generation count never exceeds the active cap (`FAKER_MAX_COUNT` or surface default), and schema resolution never exceeds the active nesting depth limit or per-request resolved-node cap. | D9, D21 | Decided |

## Not Yet in Scope

- Custom user-defined Faker modules, custom locale files, or runtime plugin loading (kept out of scope to preserve a predictable, self-contained catalog).
- Direct output to files (such as `--output`) or database and SQL seeding adapters (users pipe CLI stdout to files or downstream tools instead).
- Stateful MCP sessions that persist seed or locale across separate calls, or server-side stored/named schemas (conflicts with stateless per-request execution in D8).
- Streaming chunked MCP tool responses beyond standard JSON-RPC responses.
- Callback-requiring JavaScript Faker helpers (`helpers.multiple`, `helpers.maybe`, and the callback form of `helpers.uniqueArray`), which cannot be represented safely as JSON arguments (D10).

## Decision Log

### D1. Multi-surface architecture over a shared core

- **Decided (2026-12-30):** One shared pure domain core is exposed through four surfaces: a local CLI (`faker`), a stdio MCP server (`faker-mcp`), a stateless Streamable HTTP MCP server (`faker-mcp --http`), and programmatic TypeScript library exports. Every surface shares the same generation, schema resolution, discovery, validation, and serialization rules rather than duplicating behavior per transport.

### D2. Dual text and structured output contract

- **Decided (2026-12-30):** CLI generation commands default to JSON output and support `--format json|ndjson|csv`, while CLI discovery commands (`--list`, `--describe`) default to human-readable text and accept `--json` for structured output. MCP tools always declare an `outputSchema` and return both `structuredContent` and backward-compatible text content blocks on success. This resolves the legacy contradiction where docs claimed JSON-only stdout while discovery and CSV commands printed non-JSON text.

### D3. Strict fail-fast error handling

- **Decided (2026-12-30):** Unknown flags, extra positional arguments, invalid option values, and unknown modules or methods fail fast rather than emitting warnings or falling back silently. CLI failures write a concise single-line actionable message to `stderr` and exit with code `1` without writing to `stdout`. MCP operational and validation failures return `isError: true` with concise text and omit `structuredContent`, and stdio mode never writes stray non-protocol text to `stdout`.

### D4. Strict schema reference validation and rich templates

- **Decided (2026-12-30):** Schema templates validate any string matching a known module prefix (`<module>.<rest>`) or malformed call syntax strictly and fail fast on unknown methods or invalid arguments, while ordinary strings pass through as literals. Schema templates also support nested structures, per-field array repetition, and cross-field references (see D16, D17, and D18 for template syntax).

### D5. Full Faker v10 invocation and determinism controls

- **Decided (2026-12-30):** Generation supports multi-argument method invocations across CLI, MCP, and schema calls, ordered locale fallback chains (using Faker's native locale fallback array), single-integer or multi-integer seeds, and ISO 8601 reference dates.

### D6. Schema input boundaries across surfaces

- **Decided (2026-12-30):** The CLI accepts schema templates from inline JSON, local file paths, or stdin (`-`). The MCP server (both stdio and Streamable HTTP) accepts schema templates strictly as inline structured input and never reads arbitrary files from the server filesystem.

### D7. Runtime and distribution targets

- **Decided (2026-12-30):** The project targets Node.js 22 LTS and Bun, publishing to npm with the `faker` CLI binary, the `faker-mcp` MCP server binary, and programmatic TypeScript library exports. Optional standalone compiled binaries via `bun build --compile` and Homebrew distribution remain supported alongside the npm package.

### D8. Stateless per-request execution

- **Decided (2026-12-30):** Every generation request across the CLI, MCP server, and TypeScript library runs against an isolated Faker instance constructed from that request's locale chain, seed, and reference date. No mutable PRNG, locale, or reference-date state is shared across sequential or concurrent requests.

### D9. Configurable resource bounds

- **Decided (2026-12-30):** Batch generation count is capped via `FAKER_MAX_COUNT`, defaulting to 100,000 on the CLI and library and 1,000 on the MCP server to protect agent context windows and server memory. Schema nesting depth is also bounded to prevent runaway recursion, and invalid limit environment values fail fast at startup.

### D10. Callable Faker catalog eligibility

- **Decided (2026-12-30):** All callable `@faker-js/faker` v10 module methods accepting JSON-serializable arguments are exposed in the catalog and invocable across all surfaces. Callback-only helpers (such as `helpers.multiple` and `helpers.maybe`) are excluded, and `helpers.uniqueArray` is permitted only with a JSON array source rather than a callback function.

### D11. Compact MCP tool surface

- **Decided (2026-12-30):** The MCP server exposes a compact four-tool surface covering single and batch value generation, schema template generation, module and method listing, and module or method description. Avoiding per-module or per-method tool registration keeps agent token overhead minimal.

### D12. Locale chain fallback resolution

- **Decided (2026-12-30):** Every custom `locale chain` validates all caller-supplied locale codes against the catalog (failing fast on unknown codes) and automatically appends `en` and `base` as deduplicated last-resort fallbacks, matching `@faker-js/faker`'s built-in `allFakers` behavior so methods without translations in the chosen locale still resolve cleanly.

### D13. JSON batch cardinality and strict seed validation

- **Decided (2026-12-30):** In `json` output format, `count = 1` serializes as the bare generated value and `count > 1` serializes as a JSON array. Seeds must be a safe integer (`-9007199254740991` to `9007199254740991`) or a non-empty array of safe integers, and text boundaries accept only base-10 integer literals—rejecting floats, `NaN`, `Infinity`, empty arrays, hex (`0x10`), scientific notation (`1e3`), and out-of-range integers that silently lose precision.

### D14. CSV serialization format

- **Decided (2026-12-30):** `csv` output uses LF (`\n`) row separators and RFC 4180 escaping for commas, double quotes, CR, and LF. Object batches emit a header row built from the union of keys across all rows in first-seen order, render `null` and `undefined` as empty cells, and serialize nested objects or arrays as JSON strings; scalar batches emit one value per line without a header row.

### D15. Text-boundary argument parsing

- **Decided (2026-12-30):** At text boundaries (CLI and harness), each raw argument string is parsed as JSON first so objects, arrays, numbers, booleans, null, and quoted strings become typed values, falling back to the raw string when JSON parsing fails so bare strings and regex patterns (such as `[A-Z]{5}`) work naturally. Programmatic surfaces (MCP and library) pass typed JSON values directly, and invalid arguments for the target method are rejected on invocation.

### D16. Schema method calls and literal escaping

- **Decided (2026-12-30):** A schema template accepts any valid JSON value at the root and invokes Faker methods via `module.method`, `module.method(arg1, arg2, ...)` (parsing comma-separated arguments as JSON with single bare-string fallback), or `{"$call": "module.method", "$args": [...]}`. When JSON argument parsing fails in a string call, bare-string fallback applies only when the text contains no double quotes, top-level commas, unbalanced delimiters, leading `{`, or single wrapping `[...]` array (so malformed JSON objects/arrays and missing-comma calls fail fast, while unquoted words and patterns like `female` or `[A-Z]{5}` pass through and single-class regexes use JSON quotes like `"[A-Z]"`). Any string starting with a known `<module>.` prefix or an unknown-module dotted call (`<ident>.<ident>(...)`) fails fast unless escaped with a leading backslash (`\person.fullName` yields `"person.fullName"` and `\\person.fullName` yields `"\person.fullName"`). Plain non-call dotted strings (such as `"hello.world"` or `"example.com"`) and ordinary prose containing parentheses pass through as literals.

### D17. Schema array repetition directive

- **Decided (2026-12-30):** Per-field array repetition inside a schema template uses a structured directive object `{"$repeat": N, "$item": <template>}` for fixed counts or `{"$repeat": {"min": M, "max": N}, "$item": <template>}` for random lengths at any nesting level. Each element resolves `$item` freshly against the request's isolated Faker instance.

### D18. Schema cross-field references

- **Decided (2026-12-30):** Cross-field references inside a schema template use double-brace `{{path}}` syntax within a generated record, while `\{{...}}` escapes literal double braces and empty (`{{}}`) or unclosed (`{{`) references fail fast. A bare `"{{path}}"` string preserves the referenced value's exact type, and `{{path}}` also resolves inside method call arguments. When embedded in a larger string, scalars interpolate naturally (`Date` as ISO 8601, `BigInt`/numbers/booleans as strings, `null` as `"null"`) and objects or arrays serialize as JSON strings (I3).

### D19. Cross-field reference scoping and resolution order

- **Decided (2026-12-30):** Cross-field `{{path}}` references resolve lexically from the nearest enclosing object (or `$repeat` item) outward to the record root, using dependency-ordered evaluation so forward references work regardless of key order. Missing target paths, invalid segments, and circular dependencies fail fast.

### D20. Schema directive object strictness

- **Decided (2026-12-30):** Only `$call`, `$args`, `$repeat`, and `$item` are reserved schema directive keys. Malformed directive objects, orphan `$args` or `$item` keys, or extra properties mixed into a directive object fail fast, while ordinary objects containing unrelated `$`-prefixed keys (such as `"$id"` or `"$schema"`) pass through as literal fields.

### D21. Schema nesting depth and expansion bounds

- **Decided (2026-12-30):** Schema templates enforce a maximum nesting depth defaulting to `32`, configurable via `FAKER_MAX_DEPTH` (failing fast on invalid startup values like `FAKER_MAX_COUNT`). Each `$repeat` count must be a non-negative safe integer up to the active `maxCount` (with `0 <= min <= max` for ranges), and schema resolution enforces a per-request total resolved-node cap defaulting to `1,000,000` on CLI/library and `50,000` on MCP, configurable via `FAKER_MAX_NODES` (see D29). To prevent DAG or string-doubling amplification, copied or interpolated object/array subtrees count against the resolved-node cap and cumulative interpolated string output is bounded proportionally to `maxNodes` (`64` characters per node, `I7`).

### D22. Strict JSON-only schema templates

- **Decided (2026-12-30):** Programmatic callers must supply only JSON-compatible values (`null`, booleans, finite numbers, strings, arrays, and plain objects) anywhere in a `schema template`. Non-JSON values such as `undefined`, `NaN`, `Infinity`, `BigInt`, functions, symbols, or non-plain objects (`Date`, `Map`, `Set`, `RegExp`, or class instances) fail fast with a typed error rather than passing through or coercing silently, preserving identical behavior across CLI, MCP, and library (D3, D16, I1).

### D23. Deterministic discovery output format

- **Decided (2026-12-31):** `list catalog` and `describe` always emit deterministic plain text by default regardless of TTY or terminal width, and emit structured JSON only when JSON output is explicitly requested (`--json` on CLI or JSON format programmatically). The legacy hidden `--info` alias is dropped in favor of `--describe`.

### D24. Catalog listing and keyword search

- **Decided (2026-12-31):** `list catalog` supports enumerating all available modules (with one-line descriptions), all callable methods within a specified module, all supported locale codes, and optional case-insensitive keyword search across module names, method names, and method descriptions. Keyword search may optionally be scoped to one module, empty or whitespace-only search queries fail fast (D3), and zero matches return an empty listing rather than an error.

### D25. Structured description payloads and strict target refusals

- **Decided (2026-12-31):** `describe` produces a structured description payload for three target levels—tool overview (omitted target), module overview (`<module>`), and method details (`<module>.<method>` including parameters, types, return type, summary, and CLI-formatted examples)—rendered consistently into deterministic plain text or JSON. Unknown modules, unknown methods, malformed dotted targets, and excluded callback-only helpers (`helpers.maybe`, `helpers.multiple`, per D10) fail fast with concise single-line guided errors, and `helpers.uniqueArray` notes its array-only first-argument requirement.

### D26. Resilient static metadata extraction and parity

- **Decided (2026-12-31):** Static method metadata is extracted from `@faker-js/faker` TypeScript definitions resolved dynamically from package exports rather than hardcoded chunk hashes, and verified for parity against all callable runtime catalog methods in automated tests. If a callable runtime method ever lacks a static entry in a loaded metadata catalog, discovery falls back gracefully to minimal signature info; if the metadata catalog source itself is unavailable or corrupt, `describe` and keyword search fail fast with a concise single-line error (D3).

### D27. CLI flag syntax, short aliases, and strict mode validation

- **Decided (2026-12-31):** The `faker` CLI supports long flags (`--flag value` and `--flag=value`), legacy short aliases (`-n` for `--count`, `-s` for `--seed`, `-L` for `--locale`, `-f` for `--format`, `-l` for `--list`, `-h` for `--help`, and `-v`/`-V` for `--version`, taking space-separated values rather than bundled short flags), discovery flags (`--locales`, `--search`, `--json`), and the `--` end-of-options separator so negative numbers or dash-prefixed method arguments pass through positionally. Multi-locale chains and multi-integer seeds are passed as comma-separated single values (`--locale de,fr`, `--seed 1,2,3`), `--format` (`-f`) is restricted to generation (`json|ndjson|csv`), and `--json` is restricted to discovery (`--list`, `--describe`). Mode conflicts (such as `--schema` with a positional method path or `--list` with `--describe`), cross-mode flags, duplicate flags, unknown flags, and any extra flags or arguments alongside `--help` or `--version` fail fast (D3).

### D28. CLI schema source resolution and input bounds

- **Decided (2026-12-31):** On the CLI, `--schema <source>` reads UTF-8 JSON from `stdin` when `<source>` is exact `-`. Otherwise it parses `<source>` as inline JSON first (supporting any valid JSON root value per D16), falling back to reading `<source>` as a local file path and parsing its UTF-8 contents as JSON when inline parsing fails—while reporting a concise inline JSON error when malformed text starts with `{` or `[` and no file exists at that path. File and `stdin` schema reads enforce a 10 MiB byte-size limit before JSON parsing, and oversized inputs, empty `stdin`, missing or unreadable files, directories, stream read errors, and invalid JSON all fail fast (D3, D6).

### D29. CLI startup environment limit configuration

- **Decided (2026-12-31):** The CLI validates `FAKER_MAX_COUNT` (default `100,000`), `FAKER_MAX_DEPTH` (default `32`), and `FAKER_MAX_NODES` (default `1,000,000`) strictly as positive base-10 safe integers at startup for every command except `--help` and `--version`, failing fast on invalid values before executing generation or discovery (D3, D9, D21, I7).

### D30. CLI discovery flags and optional target parsing

- **Decided (2026-12-31):** On the CLI, `--list` (`-l`) accepts an optional module target and optional `--locales` or `--search <query>` modifiers (including module-scoped `--list <module> --search <query>`), while `--describe` accepts an optional `<module>` or `<module.method>` target. Both `--locales` and `--search` require `--list` (failing fast if used standalone), and when the token immediately following `--list` or `--describe` starts with `-` it is parsed as the next flag rather than a target so combinations like `--list --json` and `--describe --json` work naturally (D2, D3, D23, D24, D25).

### D31. CLI bare invocation, help/version, and stderr error format

- **Decided (2026-12-31):** Running bare `faker` with no arguments fails fast with exit code `1`, empty `stdout`, and a concise single-line `Error:` message on `stderr` directing the user to `--help`. Every CLI failure writes `Error: <single-line message>` (with any embedded line breaks flattened) to `stderr`, leaves `stdout` empty, and exits with code `1`, while `--help` and `--version` write deterministic text to `stdout` and exit with code `0` (D3, I4).

## Undecided Questions

| # | Question | Meanwhile |
|---|---|---|
| U3 | What default bind host, port, and CORS/security settings should stateless Streamable HTTP MCP mode use? (Settle in the MCP server journey.) | Bind to `127.0.0.1` on port `3000` with no remote exposure by default. |

### Resolved questions

One-line pointers so older references to a `U#` still resolve to the decision that answered it.

| # | Resolved by |
|---|---|
| U1 | D16, D17, D18 |
| U2 | D21 |
| U4 | D23 |
