# CLI surface: Plan

This document holds the journey's durable Architecture map (sources, shape, bounded contexts, and external systems).
Acceptance criteria live in [acceptance-criteria.md](acceptance-criteria.md), and decisions (`D#`), invariants (`I#`),
and open questions (`U#`) live in [`REQUIREMENTS.md`](../../../REQUIREMENTS.md). The journey's Slice queue and active
Slice specs are managed according to the project's **Work-tracking backend** section in `AGENTS.md`.

## Sources

External designs, flows, tickets, and documents referenced during this journey's design session.

- [legacy/src/cli.ts](../../../legacy/src/cli.ts): archived v0.2.1 CLI flag parser, aliases, help text, and schema loading behavior.
- [README.md](../../../README.md) and [website/usage.md](../../../website/usage.md): documented CLI flags, examples, and output formats.
- [zcaceres/gtasks-mcp](https://github.com/zcaceres/gtasks-mcp): reference multi-surface CLI patterns (`--json`, strict validation, concise `stderr` errors with exit code `1`).
- [zcaceres/markdownify-mcp](https://github.com/zcaceres/markdownify-mcp): reference `dd` CLI stream hygiene and strict flag validation patterns.

## Shape

A **CLI user** invokes the `faker` executable (`src/bin/faker.ts`), which delegates to the shared application entrypoint
(`src/app/faker-cli.ts`) with real system ports (and the harness calls the same entrypoint with mocked ports). The
entrypoint passes raw `argv` and `env` to the pure CLI edge parser (`parseCliInvocation` in `src/cli/parse.ts`), which
validates flags, short aliases, `--`, mode and cross-mode conflicts, duplicates, and startup limit environment variables
(`FAKER_MAX_COUNT`, `FAKER_MAX_DEPTH`, `FAKER_MAX_NODES`, skipped only for `--help` and `--version`). For `help` and
`version`, it formats deterministic output via `src/cli/format.ts`. For `generate`, `generate_schema`, `list_catalog`,
and `describe`, the entrypoint reads any needed external input (local schema file or `stdin` via `src/integrations/io/`,
runtime catalog and Faker execution via `src/integrations/faker/`, time via `src/integrations/clock/`, and static
metadata via `src/integrations/metadata/`), invokes the corresponding pure domain verb and `serializedOutput` query in
`src/generation/` or `src/catalog/`, and returns `{ exitCode, stdout, stderr }` with every failure flattened to a single
`Error: <message>` line on `stderr` and empty `stdout`.

## Contexts, verbs and queries

Where this journey lives in the codebase (following `AGENTS.md`). This journey introduces no new domain contexts, verbs,
or derived nouns—it wires the existing `src/generation/` and `src/catalog/` domain contexts through pure CLI shell
helpers (`src/cli/types.ts`, `src/cli/ports.ts`, `src/cli/parse.ts`, `src/cli/format.ts`) and the application entrypoint
(`src/app/faker-cli.ts`, `src/bin/faker.ts`). Bounded contexts (`src/generation/`, `src/catalog/`) never import one
another or `src/cli/`.

| Context / Shell | Nouns / Types | Verbs / Shell helpers | Queries / Formatters | Harness commands |
|---|---|---|---|---|
| `src/generation/` (reused) | `GenerationRequest`, `SchemaGenerationRequest`, `GenerationOptions` | `generate`, `generateSchema` | `serializedOutput` | `cli <module.method> [args...]`, `cli --schema <json\|file\|->` |
| `src/catalog/` (reused) | `ListCatalogRequest`, `DescribeRequest`, `CatalogListing`, `MethodDescription` | `listCatalog`, `describe` | `catalogListing`, `methodDescription`, `serializedOutput` | `cli --list [module]`, `cli --describe [target]` |
| `src/cli/`, `src/app/faker-cli.ts`, `src/bin/faker.ts` (shell) | `CliCommand`, `CliLimits`, `CliRawGenerationOptions`, `CliEnv`, `CliError`, `CliOutput`, `SchemaReadPlan`, `SchemaIoError` | `parseCliInvocation`, `classifySchemaSource`, `resolveSchemaInput`, `runFakerCli` | `renderHelp`, `renderVersion`, `renderError` | `cli [args...]` |

## External systems

Every external system this journey interacts with is mocked in its integration module (see `AGENTS.md`), with world
commands to drive normal and failure behavior.

| System | What we need from it | World commands |
|---|---|---|
| clock | Current time when no explicit reference date is supplied | `clock`, `clock advance <duration>`, `clock set <ISO time>` |
| faker | Runtime callable catalog and isolated per-request Faker v10 execution | `faker default-seed <int>`, `faker fail-next <message>` |
| metadata | Pre-generated static method metadata for `--describe` and `--list --search` | `metadata fail-next <message>`, `metadata omit <module.method>` |
| env (process environment) | Reading startup limit environment variables (`FAKER_MAX_COUNT`, `FAKER_MAX_DEPTH`, `FAKER_MAX_NODES`) | `env set <KEY> <VALUE>`, `env unset <KEY>` |
| io (local filesystem and standard streams) | Reading local UTF-8 schema files and `stdin` (`-`) with a 10 MiB byte guard | `fs write <path> <content>`, `fs write-bytes <path> <bytes>`, `fs fail-next <message>`, `stdin set <content>`, `stdin set-bytes <bytes>`, `stdin fail-next <message>` |

## Slices

Each slice delivers one capability wired through every layer (harness commands, verbs, ports, and mocks) with an
executable scenario. The first slice is a minimal end-to-end path a user would recognize; each subsequent slice adds
one capability from unmet criteria or findings from running the journey. Active slices have a spec under `specs/` while
in progress and a scenario in `scenarios/cli-surface/`.

### Done

1. **Core CLI parsing, meta commands, and value generation:** Pure CLI parser (`src/cli/`), `--help`/`--version`, bare invocation refusal, startup env limit checks (`FAKER_MAX_COUNT`, `FAKER_MAX_DEPTH`, `FAKER_MAX_NODES`), value generation with all flags/aliases/`--`, `cli` harness command + `env` world controls, single-line `Error:` stream hygiene, and real `faker` executable entrypoint (`src/bin/faker.ts`). Covers CS-1 to CS-10 and CS-18. ([runbook](runbook.md), `scenarios/cli-surface/01-core-cli-and-value-generation.txt`)
2. **Schema generation from inline JSON, files, and stdin:** `--schema <json|file|->` classification and resolution (inline objects/primitives including negative numbers, local UTF-8 files, and `stdin`), 10 MiB pre-parse byte cap, real Node I/O adapter and mock (`src/integrations/io/`), `fs`/`stdin` world commands, `FAKER_MAX_DEPTH`/`FAKER_MAX_NODES` CLI enforcement, and single-line I/O error stream hygiene. Covers CS-11 to CS-14 and CS-18. ([runbook](runbook.md), `scenarios/cli-surface/02-schema-cli-and-io.txt`)
3. **Catalog discovery CLI commands:** `--list [module]` (`-l`, `--locales`, `--search <query>`), `--describe [target]`, deterministic plain text vs `--json`, lazy static metadata loading with non-search listing isolation and missing-entry fallback, strict discovery refusal checks, and single-line error stream hygiene through the CLI shell and real executable. Covers CS-15 to CS-18. ([runbook](runbook.md), `scenarios/cli-surface/03-discovery-cli.txt`)

### Next

*(None — all slices for CLI surface are complete.)*

## Deferred

- **Shell completion scripts (`bash`/`zsh`/`fish`):** Generating shell tab-completion scripts is deferred until the core CLI surface stabilizes.
- **Interactive REPL or watch mode:** `faker` remains a non-interactive one-shot Unix filter for scripts and agents.
