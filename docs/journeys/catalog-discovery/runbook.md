# Runbook: Catalog discovery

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
| `scenarios/catalog-discovery/01-list-modules-methods-and-locales.txt` | Listing sorted modules with descriptions, module methods (excluding callback helpers), supported locales, deterministic text vs JSON output, and strict unknown-module/conflict/format refusals [CD-1, CD-2, CD-4, CD-9, CD-10, CD-11, CD-16] |
| `scenarios/catalog-discovery/02-describe-tool-modules-and-methods.txt` | Describing tool overview, module summaries, callable methods with CLI examples and `helpers.uniqueArray` note in text and JSON, plus strict target/helper/format refusals [CD-4, CD-5, CD-6, CD-13, CD-14, CD-15, CD-16] |
| `scenarios/catalog-discovery/03-keyword-search-and-metadata-resilience.txt` | Case-insensitive global and module-scoped keyword search, zero-match empty listings, empty-query/conflict refusals, fail-fast metadata errors with non-search listing isolation, and graceful missing-entry fallback [CD-2, CD-3, CD-7, CD-8, CD-12, CD-15, CD-16] |

```bash
bun run harness run scenarios/catalog-discovery
```

## By hand

All behaviors of this journey are deterministic and automated through unit tests, property tests, and harness scenarios;
no manual checks are needed yet.
