# Catalog discovery: Plan

This document holds the journey's durable Architecture map (sources, shape, bounded contexts, and external systems).
Acceptance criteria live in [acceptance-criteria.md](acceptance-criteria.md), and decisions (`D#`), invariants (`I#`),
and open questions (`U#`) live in [`REQUIREMENTS.md`](../../../REQUIREMENTS.md). The journey's Slice queue and active
Slice specs are managed according to the project's **Work-tracking backend** section in `AGENTS.md`.

## Sources

External designs, flows, tickets, and documents referenced during this journey's design session.

- [legacy/src/describe.ts](../../../legacy/src/describe.ts): archived v0.2.1 module descriptions, CLI example transformation, and tool/module/method text rendering.
- [legacy/src/enumerate.ts](../../../legacy/src/enumerate.ts): archived v0.2.1 runtime module and method enumeration rules.
- [legacy/src/format.ts](../../../legacy/src/format.ts) and [legacy/src/cli.ts](../../../legacy/src/cli.ts): archived v0.2.1 `--list`, `--describe`, and TTY-dependent output behavior replaced by `D23`.
- [legacy/test/fixtures/generate-metadata.ts](../../../legacy/test/fixtures/generate-metadata.ts): archived `.d.ts` TypeScript Compiler API metadata extraction approach (upgraded per `D26` to resolve package exports dynamically).

## Shape

An actor invokes `list catalog` or `describe` with an optional target, search filter, and discovery format (`text` or
`json`). The caller reads the runtime `Catalog` from the Faker engine port—and, for `describe` or keyword search, reads
the pre-generated `MetadataCatalog` from the Metadata catalog port (failing fast if the metadata port returns an
error)—then calls the pure `listCatalog` or `describe` verb in `src/catalog/verbs.ts`. The verb validates the target,
options, and excluded helpers, deriving a structured `CatalogListing` or `MethodDescription` via the pure
`catalogListing` and `methodDescription` queries in `src/catalog/queries.ts` (or returning a typed `CatalogError`
refusal). On success, the caller passes the structured payload and resolved format to the pure `serializedOutput` query
in `src/catalog/queries.ts` to produce deterministic plain text or valid JSON.

## Contexts, verbs and queries

Where this journey lives in the codebase (following `AGENTS.md`). Stored nouns map to types in each context's nouns
module, verbs map to functions in its verbs module, derived nouns map to functions in its queries module, and each verb
or query gets a matching harness command.

| Context | Nouns | Verbs | Queries | Harness commands |
|---|---|---|---|---|
| `src/catalog/` | `Catalog`, `CatalogListing`, `MethodDescription`, `MetadataCatalog`, `MethodMetadata`, `ParamMetadata`, `DiscoveryFormat`, `CatalogError`, `ListCatalogRequest`, `DescribeRequest` | `listCatalog`, `describe` | `catalogListing`, `methodDescription`, `serializedOutput` | `list-catalog [module] [--locales] [--search <query>] [--json\|--format <text\|json>]`, `describe [target] [--json\|--format <text\|json>]` |

## External systems

Every external system this journey interacts with is mocked in its integration module (see `AGENTS.md`), with world
commands to drive normal and failure behavior.

| System | What we need from it | World commands |
|---|---|---|
| faker | Runtime callable `Catalog` (modules, callable methods excluding callback-only helpers, supported locale codes) | `reset` (existing `faker` world commands remain available) |
| metadata | Pre-generated static method metadata (parameters, types, return types, descriptions, examples) extracted dynamically from `@faker-js/faker` `.d.ts` files | `metadata fail-next <message>`, `metadata omit <module.method>` |

## Slices

Each slice delivers one capability wired through every layer (harness commands, verbs, ports, and mocks) with an
executable scenario. The first slice is a minimal end-to-end path a user would recognize; each subsequent slice adds
one capability from unmet criteria or findings from running the journey. Active slices have a spec under `specs/` while
in progress and a scenario in `scenarios/catalog-discovery/`.

### Done

1. **List modules, methods, and locales:** `listCatalog` verb, structured `CatalogListing` (`modules`, `methods`, `locales`), deterministic `text` and `json` formatting via `serializedOutput`, `list-catalog` harness command, and strict unknown-module, single/double-dash unknown-flag, conflict, and format refusals. Covers CD-1, CD-2 (locales + module), CD-4 (`list catalog`), CD-9, CD-10, CD-11, and CD-16 (`list catalog`). ([runbook](runbook.md), `scenarios/catalog-discovery/01-list-modules-methods-and-locales.txt`)
2. **Describe tool, modules, and methods:** Resilient dynamic `.d.ts` metadata extractor, static `metadata.generated.ts` (260/260 parity), `MetadataCatalog` adapter and mock, `describe` verb for tool/module/method targets (with balanced-paren CLI examples and `helpers.uniqueArray` note), `describe` harness command, and strict refusals for unknown targets, malformed paths, excluded helpers, and bad formats. Covers CD-4 (`describe`), CD-5, CD-6, CD-8 (parity), CD-13, CD-14, CD-15 (full description + `uniqueArray`), and CD-16 (`describe`). ([runbook](runbook.md), `scenarios/catalog-discovery/02-describe-tool-modules-and-methods.txt`)
3. **Keyword search and metadata resilience:** Case-insensitive global and module-scoped keyword search (`--search`), empty/whitespace query and option-conflict refusals, zero-match empty listings, CR/LF-sanitized plain-text search headers, validation-before-metadata-load precedence, `metadata fail-next`/`omit` world controls, non-search listing isolation, and graceful minimal fallback for missing individual metadata entries. Covers CD-2 (locales + search), CD-3, CD-7, CD-8 (non-search listing isolation), CD-12, and CD-15 (missing-entry fallback). ([runbook](runbook.md), `scenarios/catalog-discovery/03-keyword-search-and-metadata-resilience.txt`)

### Next

*(None — all slices for Catalog discovery are complete.)*

## Deferred

- **Fuzzy or typo-tolerant ranking:** Substring/case-insensitive matching is deterministic and predictable for agents; fuzzy ranking is deferred unless real usage calls for it.
- **Localized metadata descriptions:** Descriptions remain in English matching `@faker-js/faker`'s upstream JSDoc.
- **Live example execution during `describe`:** Examples come from static `.d.ts` JSDoc transformed to CLI syntax rather than running Faker during discovery.
