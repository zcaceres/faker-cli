# Runbook: Value generation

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
| `scenarios/value-generation/01-basic-generation.txt` | Zero-arg generation across scalar, object, date, and arbitrary-precision integer types, Clock-anchored dates, and strict path/module/method/callback-helper refusals [VG-1, VG-10, VG-11, VG-14] |
| `scenarios/value-generation/02-arguments-and-runtime-errors.txt` | Single and multi-argument invocation, text-boundary parsing, `helpers.uniqueArray` array enforcement, and Faker runtime/simulated failure refusals [VG-2, VG-12, VG-13] |
| `scenarios/value-generation/03-determinism-and-locales.txt` | Single and multi-integer seeds, ordered locale fallback chains, explicit ISO 8601 reference dates, strict option refusals, and cross-request isolation [VG-4, VG-5, VG-6, VG-8, VG-9, VG-10, VG-17] |
| `scenarios/value-generation/04-batches-and-formats.txt` | Batch counts, configurable cap enforcement, JSON array cardinality, NDJSON, RFC 4180 CSV, and invalid count/format refusals [VG-3, VG-7, VG-14, VG-15, VG-16] |

```bash
bun run harness run scenarios/value-generation
```

## By hand

All behaviors of this journey are deterministic and automated through unit tests, property tests, and harness scenarios;
no manual checks are needed yet.
