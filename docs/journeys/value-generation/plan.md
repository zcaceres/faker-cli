# Value generation: Plan

This document holds the journey's durable Architecture map (sources, shape, bounded contexts, and external systems).
Acceptance criteria live in [acceptance-criteria.md](acceptance-criteria.md), and decisions (`D#`), invariants (`I#`),
and open questions (`U#`) live in [`REQUIREMENTS.md`](../../../REQUIREMENTS.md). The journey's Slice queue and active
Slice specs are managed according to the project's **Work-tracking backend** section in `AGENTS.md`.

## Sources

External designs, flows, tickets, and documents referenced during this journey's design session.

- [legacy/src/](../../../legacy/src/): archived v0.2.1 `resolver.ts`, `serialize.ts`, and `enumerate.ts` behavior and edge cases.
- [legacy/test/](../../../legacy/test/): archived unit tests (`resolver`, `serialize`, `csv`, `helpers`, `locale`, `ref-date`) and `return-types.json` ground-truth fixtures.
- [@faker-js/faker documentation](https://fakerjs.dev/): v10 module catalog, `allFakers`/`allLocales`, `new Faker({ locale })`, `seed(number | number[])`, and `setDefaultRefDate`.

## Shape

An actor submits a `method path`, optional positional arguments, and `generation options` to `generate`. The caller reads
the `catalog` from the Faker engine port and the current time from the `Clock` port, then passes them
to the pure `generate` verb in `src/generation/verbs.ts`. The verb validates method eligibility, arguments (including
array-only checks for `helpers.uniqueArray`), count cap, seed, `locale chain` (appending `en` and `base`), reference
date, and format, returning either a validated `GenerationPlan` or a typed refusal. The caller then invokes the Faker
engine port to run the plan against an isolated Faker instance and passes the returned values to the pure
`serializedOutput` query in `src/generation/queries.ts` to produce `json`, `ndjson`, or RFC 4180 `csv`.

## Contexts, verbs and queries

Where this journey lives in the codebase (following `AGENTS.md`). Stored nouns map to types in each context's nouns
module, verbs map to functions in its verbs module, derived nouns map to functions in its queries module, and each verb
or query gets a matching harness command.

| Context | Nouns | Verbs | Queries | Harness commands |
|---|---|---|---|---|
| `src/generation/` | `MethodPath`, `LocaleCode`, `LocaleChain`, `Seed`, `OutputFormat`, `GenerationOptions`, `GenerationRequest`, `GenerationPlan`, `Catalog`, `GenerationError` | `generate` | `serializedOutput` | `generate <module.method> [args...] [--count N] [--seed S] [--locale L] [--ref-date ISO] [--format FMT]` |

## External systems

Every external system this journey interacts with is mocked in its integration module (see `AGENTS.md`), with world
commands to drive normal and failure behavior.

| System | What we need from it | World commands |
|---|---|---|
| clock | Current time when no explicit reference date is supplied | `clock`, `clock advance <duration>`, `clock set <ISO time>` |
| faker | Catalog (modules, callable methods, locale codes) and isolated per-request Faker v10 execution | `faker default-seed <int>`, `faker fail-next <message>`, `faker max-count <int>` |

## Slices

Each slice delivers one capability wired through every layer (harness commands, verbs, ports, and mocks) with an
executable scenario. The first slice is a minimal end-to-end path a user would recognize; each subsequent slice adds
one capability from unmet criteria or findings from running the journey. Active slices have a spec under `specs/` while
in progress and a scenario in `scenarios/value-generation/`.

### Done

1. **Basic generation:** Zero-argument `generate` with default options (`en`, `Clock` ref-date, `count=1`, `json`), strict path/module/method/callback-helper validation, and safe JSON serialization for scalars, objects, dates, and arbitrary-precision integers. Covers VG-1, VG-10 (default Clock), VG-11, and VG-14 (`count=1` and special types). ([runbook](runbook.md), `scenarios/value-generation/01-basic-generation.txt`)
2. **Arguments and runtime errors:** Single and multi-argument invocation, JSON-first with raw-string fallback at text boundaries, array-only enforcement on `helpers.uniqueArray`, and concise refusal handling for Faker engine runtime failures. Covers VG-2, VG-12, and VG-13. ([runbook](runbook.md), `scenarios/value-generation/02-arguments-and-runtime-errors.txt`)
3. **Determinism and locales:** Single and multi-integer seeds with strict safe-integer validation, ordered `locale chain` validation with automatic `en` and `base` fallback, explicit ISO 8601 reference dates, and cross-request isolation. Covers VG-4, VG-5, VG-6, VG-8, VG-9, VG-10 (explicit ref-date), and VG-17. ([runbook](runbook.md), `scenarios/value-generation/03-determinism-and-locales.txt`)
4. **Batches and formats:** Batch generation (`count` `1..cap`), configurable `FAKER_MAX_COUNT` cap enforcement, JSON bare-vs-array cardinality, NDJSON, and RFC 4180 CSV serialization (scalar rows, union-of-keys object headers, nested JSON cells, escaping). Covers VG-3, VG-7, VG-14 (`count>1`), VG-15, and VG-16. ([runbook](runbook.md), `scenarios/value-generation/04-batches-and-formats.txt`)

### Next

*(None — all slices for Value generation are complete.)*

## Deferred

- **Streaming batch writer:** Incremental streaming serialization for very large batches is deferred until needed; in-memory serialization up to the configured count cap (`FAKER_MAX_COUNT`) covers current requirements.
