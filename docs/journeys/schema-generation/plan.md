# Schema generation: Plan

This document holds the journey's durable Architecture map (sources, shape, bounded contexts, and external systems).
Acceptance criteria live in [acceptance-criteria.md](acceptance-criteria.md), and decisions (`D#`), invariants (`I#`),
and open questions (`U#`) live in [`REQUIREMENTS.md`](../../../REQUIREMENTS.md). The journey's Slice queue and active
Slice specs are managed according to the project's **Work-tracking backend** section in `AGENTS.md`.

## Sources

External designs, flows, tickets, and documents referenced during this journey's design session.

- [legacy/src/schema.ts](../../../legacy/src/schema.ts): archived v0.2.1 recursive schema resolver behavior and baseline examples.
- [legacy/test/schema.test.ts](../../../legacy/test/schema.test.ts): archived unit tests covering objects, arrays, parenthesized arguments, literals, and bare-string schemas.
- [website/usage.md](../../../website/usage.md): user-facing schema examples and CSV/NDJSON/JSON output conventions.

## Shape

An actor submits a JSON-compatible `schema template` and `generation options` to `generate schema`. The caller reads the
`catalog` from the Faker engine port and the current time from the `Clock` port, then passes them to the pure
`generateSchema` verb in `src/generation/verbs.ts`. The verb validates nesting depth, directive shapes (`$call`/`$args`,
`$repeat`/`$item`), method references, literal escapes, cross-field syntax, and generation options against the catalog
and active caps, returning either a validated `SchemaGenerationPlan` AST or a typed refusal. The caller then invokes the
Faker engine port to execute the plan for each record against an isolated Faker instance—resolving method calls, array
repetitions, and lexically scoped dependency-ordered cross-field references within the per-request resolved-node cap—and
passes the generated records to the pure `serializedOutput` query in `src/generation/queries.ts` to produce `json`,
`ndjson`, or RFC 4180 `csv`.

## Contexts, verbs and queries

Where this journey lives in the codebase (following `AGENTS.md`). Stored nouns map to types in each context's nouns
module, verbs map to functions in its verbs module, derived nouns map to functions in its queries module, and each verb
or query gets a matching harness command.

| Context | Nouns | Verbs | Queries | Harness commands |
|---|---|---|---|---|
| `src/generation/` | `SchemaTemplateNode`, `SchemaGenerationRequest`, `SchemaGenerationPlan`, `Catalog`, `GenerationOptions`, `GenerationError` | `generateSchema` | `serializedOutput` | `generate-schema <json-template> [--count N] [--seed S] [--locale L] [--ref-date ISO] [--format FMT]` |

## External systems

Every external system this journey interacts with is mocked in its integration module (see `AGENTS.md`), with world
commands to drive normal and failure behavior.

| System | What we need from it | World commands |
|---|---|---|
| clock | Current time when no explicit reference date is supplied | `clock`, `clock advance <duration>`, `clock set <ISO time>` |
| faker | Catalog (modules, callable methods, locale codes) and isolated per-request Faker v10 schema execution with configurable resource bounds | `faker default-seed <int>`, `faker fail-next <message>`, `faker max-count <int>`, `faker max-depth <int>`, `faker max-nodes <int>` |

## Slices

Each slice delivers one capability wired through every layer (harness commands, verbs, ports, and mocks) with an
executable scenario. The first slice is a minimal end-to-end path a user would recognize; each subsequent slice adds
one capability from unmet criteria or findings from running the journey. Active slices have a spec under `specs/` while
in progress and a scenario in `scenarios/schema-generation/`.

### Done

1. **Basic schema resolution:** Recursive objects, arrays, root values, zero-argument `module.method` calls, literals, strict known-module/excluded-helper/JSON-only validation, backslash escaping, default `Clock` anchoring, and safe JSON serialization. Covers SG-1, SG-10 (default Clock), SG-11, SG-12, and SG-19 (`count = 1` and special types). ([runbook](runbook.md), `scenarios/schema-generation/01-basic-schema-resolution.txt`)
2. **Method calls and directives:** Single and multi-argument string calls (`module.method(arg1, arg2)`), single bare-string fallback, strict unknown-module dotted call refusal and escaping, structured `$call`/`$args` directives with strict reserved-key validation, `helpers.uniqueArray` enforcement, and Faker runtime/simulated failure refusals. Covers SG-2, SG-3, SG-13, and SG-14. ([runbook](runbook.md), `scenarios/schema-generation/02-method-calls-and-directives.txt`)
3. **Array repetition and bounds:** Fixed and range `$repeat`/`$item` directives, `FAKER_MAX_DEPTH` nesting limit (default `32`), `$repeat` count caps, and per-request resolved-node cap (`1,000,000` CLI/library, `50,000` MCP). Covers SG-4, SG-5, SG-15, and SG-16. ([runbook](runbook.md), `scenarios/schema-generation/03-array-repetition-and-bounds.txt`)
4. **Cross-field references:** Bare typed copy, safe string interpolation, method-argument references, lexical scoping (enclosing object / `$repeat` item up to record root), dependency-ordered cross-object evaluation, `\{{...}}` escaping, interpolated subtree and cumulative character bounds, and missing-path, malformed-brace, and cycle refusals. Covers SG-6, SG-17, and SG-18. ([runbook](runbook.md), `scenarios/schema-generation/04-cross-field-references.txt`)
5. **Batches, determinism, and formats:** Batch counts, single/multi-integer seeds, ordered locale chains with `en`/`base` fallback, explicit ISO 8601 reference dates, JSON cardinality, NDJSON, RFC 4180 CSV with JSON-encoded nested cells, batch `maxNodes`, strict option refusals, and cross-request isolation. Covers SG-7, SG-8, SG-9, SG-10 (explicit ref-date), SG-19 (`count > 1`), SG-20, SG-21, and SG-22. ([runbook](runbook.md), `scenarios/schema-generation/05-batches-determinism-and-formats.txt`)

### Next

*(None — all slices for Schema generation are complete.)*

## Deferred

- **Conditional template directives:** Branching directives such as `$if` or `$switch` are deferred to keep the schema grammar compact and predictable.
- **Multi-file schema imports:** External cross-file schema references are deferred so every `schema template` stays self-contained across both CLI and MCP.
