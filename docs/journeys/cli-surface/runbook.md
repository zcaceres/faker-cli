# Runbook: CLI surface

This runbook covers manual checks that require a person (visual inspection, a browser, a real sandbox, or a judgment
call). Everything that can be automated belongs in the scenarios listed below. Write each check as a short, natural
sentence stating what to do and what to observe (`action → expected result`), citing the
[acceptance criteria](acceptance-criteria.md) and any `D#`, `U#`, or `I#` ids in brackets. Leave out background
rationale and avoid cramming multiple clauses, actions, or checks into a single line.

## Before you start

```bash
bun install
bun run harness                      # interactive; type help
```

All external systems are mocked in memory starting from their fixtures; run `reset` to restore them.

## Scenarios

| Scenario | Shows |
|---|---|
| `scenarios/cli-surface/01-core-cli-and-value-generation.txt` | Help, version, bare invocation refusal, startup limit env overrides and validation, strict flag/alias/mode/duplicate validation, value generation with positional args/`--`/formats, and single-line stderr stream hygiene [CS-1, CS-2, CS-3, CS-4, CS-5, CS-6, CS-7, CS-8, CS-9, CS-10, CS-18] |
| `scenarios/cli-surface/02-schema-cli-and-io.txt` | Inline JSON (object and primitive), local UTF-8 file, and `stdin` (`-`) schema resolution, 10 MiB byte guard, I/O and JSON failure refusals, and startup `FAKER_MAX_DEPTH`/`FAKER_MAX_NODES` enforcement [CS-11, CS-12, CS-13, CS-14, CS-18] |
| `scenarios/cli-surface/03-discovery-cli.txt` | `--list [module]` (`--locales`, `--search`), `--describe [target]`, deterministic plain text vs `--json`, strict discovery refusals, metadata failure isolation, and missing-entry fallback [CS-15, CS-16, CS-17, CS-18] |

```bash
bun run harness run scenarios/cli-surface
```

## By hand

### 1. Live `faker` executable smoke checks

- [ ] Run `bun run --silent cli -- --help` → usage, options, and environment reference print cleanly to `stdout` with exit code `0` and empty `stderr`. [CS-1, D27, D31]
- [ ] Run `bun run --silent cli -- --version` → the version string from `package.json` prints to `stdout` with exit code `0` and empty `stderr`. [CS-2, D27, D31]
- [ ] Run `bun run --silent cli -- person.firstName --seed 42` → `"Nikita"` prints to `stdout` with exit code `0` and empty `stderr`. [CS-8, CS-9, I1]
- [ ] Run `bun run --silent cli -- --bogus 2>err.txt 1>out.txt` → `out.txt` is empty, `err.txt` contains a single `Error: ` line, and exit code is `1`. [CS-6, CS-18, I4]
- [ ] Pipe `printf '{"name":"person.firstName"}' | bun run --silent cli -- --schema - --seed 42` → `{"name":"Nikita"}` prints to `stdout` with exit code `0` and empty `stderr`. [CS-12, D6, D28]
- [ ] Run `bun run --silent cli -- --list airline --json` → valid structured JSON for `airline` methods prints to `stdout` with exit code `0` and empty `stderr`. [CS-15, D2, D23, D24]
- [ ] Run `bun run --silent cli -- --describe airline.seat` → deterministic plain-text signature, parameters, return type, and CLI examples print to `stdout` with exit code `0` and empty `stderr`. [CS-16, D23, D25]
