# Runbook: Schema generation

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
| `scenarios/schema-generation/01-basic-schema-resolution.txt` | Recursive objects, arrays, root values, zero-argument method calls, literals, backslash escaping, Clock-anchored dates, safe JSON serialization, and strict known-module/excluded-helper refusals [SG-1, SG-10, SG-11, SG-12, SG-19] |
| `scenarios/schema-generation/02-method-calls-and-directives.txt` | Single and multi-argument string calls, bare-string fallback, structured `$call`/`$args` directives, strict malformed-call/unknown-module/directive refusals, `helpers.uniqueArray` enforcement, and Faker runtime/simulated failure refusals [SG-2, SG-3, SG-13, SG-14] |
| `scenarios/schema-generation/03-array-repetition-and-bounds.txt` | Fixed, zero, range, nested, and root `$repeat`/`$item` directives, `maxDepth` nesting bounds, `$repeat` count caps, and per-request resolved-node cap enforcement [SG-4, SG-5, SG-15, SG-16] |
| `scenarios/schema-generation/04-cross-field-references.txt` | Forward dependency-ordered `{{path}}` references, bare typed copy, safe `I3` string interpolation, method-argument substitution, lexical scoping inside `$repeat`, `\{{...}}` escaping, and malformed/missing/circular refusals [SG-6, SG-17, SG-18] |
| `scenarios/schema-generation/05-batches-determinism-and-formats.txt` | Single/multi-integer seeds, locale fallback chains, explicit ISO 8601 ref-dates, JSON array cardinality, NDJSON, RFC 4180 CSV with nested JSON cells, batch `maxNodes`, strict option refusals, and cross-request isolation [SG-7, SG-8, SG-9, SG-10, SG-19, SG-20, SG-21, SG-22] |

```bash
bun run harness run scenarios/schema-generation
```

## By hand

All behaviors of this journey are deterministic and automated through unit tests, property tests, and harness scenarios;
no manual checks are needed yet.
