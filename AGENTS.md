# faker-mcp

An agent-friendly CLI, MCP server (stdio and stateless Streamable HTTP), and TypeScript library for generating realistic
fake data with `@faker-js/faker` v10.

Product behavior and rules belong in `REQUIREMENTS.md` and each journey's acceptance criteria rather than in this file.
Do not change requirements or acceptance criteria on your own; propose changes and wait for the user to approve them.
This file describes the workflow and code conventions for the project.

## How we work

This project uses decision-driven development. We maintain a shared domain vocabulary of actors, nouns, and verbs in
`REQUIREMENTS.md` → Terminology, and we use those same terms across requirements, journeys, specs, scenarios, and code.
Each decision is recorded once in `REQUIREMENTS.md`, referenced by id everywhere else, and propagated to every artifact
and code file it affects.

- `/dd-journey` designs a new journey, revises an existing one, or plans the next slice and its acceptance scenario.
- **Building a slice** follows ordinary test-first development using the conventions below, starting with unit tests and
  the slice's scenario. Passing unit tests and scenarios alone is not verification: **only `/dd-verify` promotes a
  slice to `Done`**. Run `/dd-verify <journey>` (or `/dd-verify <journey> slice <nn>`) by default before calling a
  slice complete or starting the next slice rather than batching multiple slices straight through, and run
  `/dd-review` as the pre-merge gate before opening or merging a PR.
- `/dd-verify` verifies a journey from the outside (checks, scenarios, runbook, live checks, and exploration), completes
  finished slices in the configured work-tracking backend, and reports live vs. mocks-only coverage.
- `/dd-review` runs a fresh-eyes pre-merge code review against decided rules, hexagonal boundaries, and Terminology,
  reproduces bugs, and applies approved fixes.
- `/dd-decide` records a decision, open question, or invariant (or reconciles changed outside context) and propagates
  it across docs, active slices, and code.
- `/dd-compact` cleans up overgrown Terminology definitions, bloated acceptance criteria, accumulated decisions,
  resolved tombstones, completed slice specs, superseded journeys, sources, and notes without changing system behavior
  or losing traceability.
- `/dd-refactor` periodically audits code for concrete inner-quality entropy (cloned sibling logic, overgrown helper or
  shell monoliths, signature accretion or dead/legacy code, scattered duplicate constants, and leaky encapsulation or
  manually synced state), proposes a ranked menu of small behavior-preserving refactors, and applies approved items
  sequentially while proving all checks pass identically.

Always propose decisions for the user to make rather than deciding silently. When implementation turns up a rule that
has not been decided yet, use a named placeholder constant (described below), tell the user, and propose a `U#`.

Write in normal, plain English across both chat and project documents. Use complete, direct sentences rather than
clipped fragments, punchy `X, not Y` contrasts, or long chains of clauses joined by colons, semicolons, or em dashes.
In chat, briefly explain what any referenced `D#`, `U#`, or `I#` means (for example, `D12 (30-day refund window)`)
instead of using bare ids as shorthand.

Keep chat messages easy to scan in a terminal or editor (presentation only—never drop required content or alter
workflow steps, approval gates, or file formats):

- Group multi-part replies under short `###` headings separated by blank lines, and omit empty sections instead of
  printing placeholder `"None"` blocks.
- Keep bullets to roughly 1–2 lines; split dense multi-sentence bullets into separate headings, sub-bullets, or short
  paragraphs rather than packing several clauses or id chains into one line.
- Reserve compact 2–3 column Markdown tables for short structured data (such as counts, key-value pairs, or before/after
  summaries); avoid wide prose tables that wrap awkwardly in narrow terminals.
- When a follow-up report immediately follows a confirmation turn, briefly reference lists just confirmed rather than
  repeating them verbatim, and focus on what is new.

### Ad-hoc work (bugs and chores)

Not every task needs a new journey or slice. When a one-off bug report, polish tweak, or maintenance task comes up,
triage it first:

- **Bug against decided behavior or an obvious defect:** fix it tests-first under this file's conventions without
  creating a new slice or `D#`. Add a regression test (and extend the relevant scenario if it exposed a coverage gap),
  cite any restored criterion, invariant, or `D#` in the commit message, and run `/dd-verify` on the touched journey if
  journey behavior changed.
- **Bug report revealing an undecided edge case or rule change:** run `/dd-decide` first so the user settles the rule
  and `REQUIREMENTS.md`, criteria, and scenarios stay in sync. Small fixes can land directly during `/dd-decide`, while
  larger ones are queued as a `Next` slice in the journey's Slice queue.
- **Technical chores (dependencies, performance, refactoring, CI, tooling):** make the change under this file's
  conventions and verify all tests and scenarios still pass. Do not create a journey, slice, `D#`, or Terminology entry
  unless the change introduces a new non-functional requirement or external system.

## Documents

- `REQUIREMENTS.md`: system-wide truth. Holds Terminology, functional and non-functional requirements (including durable
  technical and data-format standards), invariants (`I#`), atomic 2–4 sentence decisions (`D#`), and open questions
  (`U#`). Numbering is shared across all journeys, so each new id takes the next available number regardless of which
  journey raised it.
- `docs/journeys/<journey>/`: one folder per journey, containing:
  - `acceptance-criteria.md`: Gherkin scenarios grouped in a `gherkin` code block per step of the journey, tagged with
    the criterion id (`@CO-3`) and any `D#`, `U#`, or `I#` ids it references (in `@` tags only, without inline `(D#)`
    suffixes). Keep each scenario to one observable `Given`/`When`/`Then` behavior in plain Terminology; when a
    criterion has multiple cases or refusal reasons, write a separate scenario for each case sharing the same criterion
    id. Leave internal file paths, code identifiers, test-runner checks, volatile tuning tables, and unverifiable
    aesthetic prose out of criteria (aesthetic direction belongs in `REQUIREMENTS.md` and `runbook.md` unless it has a
    rigorous verification check).
  - `plan.md`: the journey's durable Architecture map (Sources, Shape, contexts, verbs, queries, and external systems,
    plus a pointer to the Journey container when an external work-tracking backend is configured).
  - `runbook.md`: manual checks that require human judgment, a browser, or a real sandbox. Anything that can be scripted
    belongs in a scenario instead.
- **Slice queue and active Slice specs (per the Work-tracking backend section below):** each journey's slice queue
  (`Deferred`, `Next`, `In Progress`, `Done`, and `Canceled`) and active slice specs live in the project's configured
  backend. Each slice delivers one
  capability wired through every layer (domain logic, ports, mocks, harness commands) with an executable scenario; the
  first slice is a minimal end-to-end path that a user would recognize, and each subsequent slice adds one capability.
  Completed slices are verified against `REQUIREMENTS.md`, `acceptance-criteria.md`, `scenarios/`, and code rather than
  archived slice specs.
- `scenarios/<journey>/<nn>-<slice>.txt`: executable scripts of harness commands and their expected output.
- `notes/`: dated working notes such as `/dd-review` and `/dd-verify` reports. Delete a note automatically once all of
  its findings have been fixed, applied, or handed off to `/dd-decide` or the journey's Slice queue.

Rules for every document:

- **Cite rules by id rather than restating them:** In criteria, specs, and runbooks, reference `D#`, `U#`, and `I#` ids
  instead of copying rule text. That way, when a decision changes, you update the wording in one place along with only
  the artifacts whose behavior actually changed.
- **Describe current state only:** Documents state what is true right now and do not keep changelogs of prior rules.
  When a decision changes, rewrite it to state the current rule; when an active slice's behavior changes, edit its spec
  in place; when an active slice is dropped, drop or cancel it per the Work-tracking backend section. Git commit
  messages hold the history (see Commits below).
- **Keep ids stable:** Never reuse or renumber a `D#`, `U#`, or `I#`. During active work, keep a resolved question as a
  one-line pointer to its decision and keep a withdrawn decision as a single heading line
  (`### D9. Withdrawn: see D14`). When `/dd-compact` removes tombstones or combines decisions, it adds a `Next ids`
  floor comment so new ids remain monotonic, and the compaction commit lists every folded id for `git log --grep`.
- **Stick to Terminology:** Documents, domain code, and harness commands must use the exact words defined in
  Terminology. Adding or renaming a domain term requires user approval and is recorded directly in Terminology (and
  propagated across docs and code via `/dd-decide`, without creating a vocabulary-only `D#`).
- **Keep slices out of durable artifacts and code:** Slices are temporary delivery order rather than domain concepts.
  Keep slice numbers and labels inside the journey's Slice queue, active Slice specs, scenario filenames (and the
  `runbook.md` table linking to them), and git history. Do not mention slices in `REQUIREMENTS.md`,
  `acceptance-criteria.md`, source filenames, identifiers, docstrings, comments, or test filenames, descriptions, and
  assertions—reference the capability, domain term, criterion id, `D#`, `U#`, or `I#` instead.

## Commits

Because git holds the history of decisions, any commit that records or propagates a decision should start its subject
line with the id and state what now holds. Its body should note what it resolves or replaces and which artifacts
changed:

```text
D12: refunds within 30 days of delivery

Resolves U3. Was: 14 days from purchase. Changes CO-6, CO-7, spec 03-refunds,
scenarios/checkout/03-refunds.txt, orders verbs.
```

Running `git log --grep D12` then shows the complete history of that decision.

## Architecture principles

Use a functional core with an imperative shell: keep domain logic pure and push all I/O to the edges. Bounded contexts
must never import one another; the harness (and later the application entrypoint) wires them together. Model only this
system's own rules, and model external systems only to the degree their mocks need in order to answer calls.

- **Standard roles in each bounded context:**
  - **nouns:** stored nouns from Terminology modeled as types, using closed sum types / discriminated unions for state
    so invalid states cannot be represented;
  - **verbs:** one pure function per domain verb from Terminology, taking fetched state plus a request and returning a
    `Result` describing what to write or why the action was refused;
  - **queries:** one pure function per derived noun, taking fetched state and returning a computed value without writing
    or failing;
  - **ports:** type signatures for external calls the context needs, with no implementations.
  A read-only context can omit the verbs module.
- **Keep verbs and queries separate:** If a caller persists changes after calling a domain operation, that operation is
  a verb; otherwise it is a query. A verb can return a refusal, while a query always returns a value. A verb may call a
  query (for example, `placeOrder` checking `totalOrders` against a limit), but a query must never call a verb. Do not
  add `canX` helper queries to check permissions or preconditions; because verbs are pure and perform no writes on their
  own, callers can invoke the verb directly to see if it would be refused instead of duplicating the rule. Never store a
  derived noun or have a verb write it; always compute it via its query.
- **Uniform caller flow:** Every caller—whether a harness command, webhook handler, or application entrypoint—follows
  the same sequence: read data through ports, call the pure verb or query, write any returned updates through ports, and
  report the outcome. If a query depends on data from an external system, the caller fetches it through a port before
  calling the query so the context itself never performs I/O. Pass ports directly rather than using a DI container.
- **Align code names with Terminology:** Terminology defines the domain's ubiquitous language (what actors and domain
  rules refer to), and harness commands share those same names. Reserve the word "decide" for human decisions (`D#`s)
  rather than code verbs. Keep internal decomposition helpers out of Terminology, and keep infrastructure, scheduling,
  or plain persistence plumbing in the shell or ports rather than modeling it as domain verbs. When code uses a name
  missing from Terminology, either leave it as an internal helper, move plumbing out of the domain, rename a synonym to
  the canonical term, or propose a new Terminology entry for a genuine domain concept.
- **Explicit function signatures:** Every exported verb and query must declare explicit parameter and return types so
  each context's contract is clear from its function headers and contract changes show up clearly in diffs.
- **Parse untrusted input at the boundaries:** Parse external inputs (harness arguments, request bodies, external system
  responses and events) into typed values at the edge, returning a `Result`, rather than casting. Code inside the domain
  can then rely on those types.
- **Precision-sensitive values and time:** Use dedicated value types instead of raw floats for precision-sensitive
  domain values (for example, integer cents for money when a domain has money). Obtain time through a `Now` port instead
  of calling the system clock directly in domain code, so the harness clock controls time deterministically.
- **Error handling:** Verbs and ports should return `Result` (`ok` / `err`) instead of throwing or panicking. Only throw
  or panic on programmer errors such as invalid constant construction.

## The harness

The harness is a CLI that executes the domain's verbs and queries against in-memory mocks of every external system.

- **Domain commands** represent user actions and queries; each invokes one verb or query under its domain name.
- **World commands** drive external mocks to simulate outside events such as time advancing (`clock advance 14d`),
  payments settling, webhooks arriving, or an external service failing on the next call. Add whatever world commands a
  journey needs to test failure cases.
- **Mocks** initialize from fixtures stored alongside them and implement the ports declared by the contexts. When an
  external system has a formal contract (such as an OpenAPI spec or published API), the mock should validate every
  request, response, and event against that contract and fail loudly on mismatches.
- The `reset` command restores every mock to its initial fixtures.

**Scenarios:** Each scenario (`scenarios/<journey>/<nn>-<slice>.txt`) expresses a slice as a sequence of harness
commands and their exact expected output, with `#` comments noting the criterion, `D#`, `U#`, or `I#` each section
exercises. The test suite replays every scenario and fails on any output mismatch. Write the scenario before
implementing the slice so it serves as the acceptance test.

The harness's `--write` flag updates a scenario's expected output to match what the harness currently prints. Only use
`--write` when a decision or spec calls for the new output (and state which one); never use it simply to silence a
failing scenario.

## Tests

Write tests before implementing code: add a failing test, run it to verify it fails for the right reason, and then
implement the change. Domain tests should follow a given / when / then structure on pure functions (passing read state
and inputs, then asserting the returned writes or error) without needing mocks. Name test files, test cases, and
assertions after the capability, context, or criterion rather than a slice number. Each slice also requires a scenario.

**Property tests:** When a slice implements or touches a testable runtime invariant (`I#`) or pure boundary over a wide
input space, pair example tests with property-based tests (using the canonical library listed in this file's stack
section, installed on demand when the first property test is added):

- **Where to use them:** numeric bounds and conservation laws (totals, balances, inventory, caps/floors), date/time
  windows, eligibility or permission boundaries, idempotence (replaying a verb or external event twice), boundary
  parser/formatter round-trips (`parse(format(x)) == Ok(x)`), verb-sequence state invariants (random valid verb
  sequences never produce a state disallowed by an `I#`, and derived queries match recomputed truth), and oracle
  consistency against a simple reference calculation.
- **Where to skip them:** thin CRUD wiring, fixed copy, structural or process invariants, and states already made
  unrepresentable by the type system (closed sum types and nominal ids).
- **Guardrails:** assert algebraic or domain laws rather than mirroring the implementation's formula; pair weak boundary
  properties (such as `total >= 0`) with a positive or consistency property so trivial implementations cannot pass; keep
  generators broad enough to hit empty collections, zero/boundary values, duplicate ids, extreme dates, and malformed
  edge inputs without excessive filtering; keep local runs fast (around 100–200 cases) with reproducible seeds on
  failure; pin any shrunk counterexample that catches a real bug as a permanent example regression test; and name
  property tests after the `I#` or capability rather than a slice number.

**Placeholders:** When code needs a temporary value or rule for an undecided question (such as a return window or fee),
define it as a named constant with a comment referencing its `U#`, record that temporary assumption under **Meanwhile**
in `REQUIREMENTS.md`, and list it in the active slice's spec while building.

**Reusable verification probes:** When exploratory testing or `/dd-verify` produces a reusable verification script or
live check that gives lasting signal beyond one-off debugging, offer to promote it into the repo's toolchain and
reference it from `runbook.md` rather than leaving it in a scratch or temporary folder.

## Work-tracking backend (Local)

This project uses the **Local backend** to manage each journey's **Slice queue** (`Done`, `Next`, `Deferred`) and
active **Slice specs** as markdown files committed in git alongside local Truth artifacts.

### Storage layout

- **Slice queue:** `## Slices` (`### Done`, `### Next`) and `## Deferred` sections inside each journey's
  `docs/journeys/<journey>/plan.md`.
- **Active slice specs:** `docs/journeys/<journey>/specs/<nn>-<slice>/spec.md`, one folder per active slice while it is
  being built.

### Operations

- **Seed a journey's slice queue (`/dd-journey` new journey):** Append `## Slices` (`### Done`, `### Next`) and
  `## Deferred` to `docs/journeys/<journey>/plan.md`:

  ```markdown
  ## Slices

  Each slice delivers one capability wired through every layer (harness commands, verbs, ports, and mocks) with an
  executable scenario. The first slice is a minimal end-to-end path a user would recognize; each subsequent slice adds
  one capability from unmet criteria or findings from running the journey. Each slice has a [spec](specs/) while in
  progress and a scenario in `scenarios/{{journey}}/`.

  ### Done

  1. **{{Slice}}:** {{What it proves.}} Covers {{XX}}-1 to {{XX}}-3.
     ([runbook](runbook.md), `scenarios/{{journey}}/01-{{slice}}.txt`)

  ### Next

  Listed in planned build order (reorder freely). Note where each slice came from (criteria, `/dd-verify`, or a
  decision) and whether it is waiting on an open `U#`. Link the active spec and scenario once planned.

  - **{{Slice}}:** {{What it adds.}} From {{XX-4, XX-5 | /dd-verify | D#}}. {{Waits on U#.}}
    {{([spec](specs/02-{{slice}}/spec.md), `scenarios/{{journey}}/02-{{slice}}.txt`)}}

  ## Deferred

  {{Sub-capabilities or edge cases of this journey intentionally not scheduled in Next yet, and why, citing any
  relevant `U#`s. Do not duplicate other `*(planned)*` journeys listed in `REQUIREMENTS.md` here.}}
  ```

- **Read a journey's slice queue (`/dd-journey`, `/dd-verify`, `/dd-decide`, `/dd-compact`):** Read `## Slices`
  (`### Done`, `### Next`) and `## Deferred` in `docs/journeys/<journey>/plan.md`.
- **Create or update an active slice spec (`/dd-journey`, `/dd-decide`, `/dd-review apply`, `/dd-compact`):** Number the
  slice sequentially after the highest existing scenario in `scenarios/<journey>/` (and `runbook.md`'s scenarios table)
  or numbered slice in `Done` / `Next` (`<nn>-<slice>`, starting at `01` when none exist). If `specs/` was previously
  removed,
  recreate `docs/journeys/<journey>/specs/` and restore the `[spec](specs/)` link in `plan.md`. Write or edit
  `docs/journeys/<journey>/specs/<nn>-<slice>/spec.md` in place and link it alongside
  `scenarios/<journey>/<nn>-<slice>.txt` from the slice's entry under `plan.md` → `### Next`.
- **Read active slice specs (`/dd-verify`, `/dd-review`, `/dd-decide`, `/dd-compact`):** Read all existing
  `docs/journeys/<journey>/specs/<nn>-<slice>/spec.md` files. Absent specs for `Done` slices are expected once verified
  or compacted—never flag them as missing or drift.
- **Search active slices and specs (`/dd-decide`, `/dd-compact`):** Search `docs/journeys/*/plan.md` slice sections
  and any remaining `docs/journeys/*/specs/*/spec.md` files for `D#`, `U#`, `I#`, `@XX-#`, and old-rule terms.
- **Complete a slice (`/dd-verify`):** Move the slice from `### Next` to `### Done` in `docs/journeys/<journey>/plan.md`
  (linking `runbook.md` and `scenarios/<journey>/`). Delete `docs/journeys/<journey>/specs/<nn>-<slice>/` (and `specs/`
  itself if empty) immediately unless verification reported an unrecorded product rule or uncaptured `U#` default in
  that spec (do not keep a Done spec solely because an open `U#` remains undecided). Update `plan.md` → `## Slices` if
  `specs/` was removed. During `/dd-compact`, move any unrecorded rules or open `U#` defaults out of remaining Done
  slice specs first, delete those Done spec folders (and empty `specs/`), and update `plan.md` → `### Done` and
  `## Slices` links.
- **Queue a new slice (`/dd-journey`, `/dd-verify`, `/dd-decide`):** Append a new slice entry under `plan.md` →
  `### Next`, noting its source (criteria, `(from /dd-verify)`, or `D#`) and any blocking `U#`.
- **Drop an unneeded slice (`/dd-decide`):** Delete `docs/journeys/<journey>/specs/<nn>-<slice>/` (and `specs/` if
  empty) and remove the slice's entry from `plan.md` → `### Next` (along with its local scenario file).
- **Retire a superseded journey (`/dd-compact`):** After verifying all surviving rules, scenarios, and citations are
  relocated, delete `docs/journeys/<journey>/` (removing `plan.md` and any remaining `specs/`).

## Commands

```bash
bun install                          # install dependencies
bun run harness                      # the harness, interactive: type help
bun run harness run <file|folder>    # replay scenarios; exits 1 if any prints something else
bun run harness run <…> --write      # accept what they print now (only when a spec/D# says so)
bun run test                         # vitest, including every scenario
bunx vitest run <file> -t '<name>'   # run a single test
bun run typecheck                    # tsc
bun run lint                         # biome ci .  (bun run lint:fix to fix)
```

Run `bun run lint`, `bun run typecheck`, `bun run test`, and `bun run harness run scenarios` before calling a change done.

## Code conventions (TypeScript)

**Layout.**

```text
src/
  shared/                 shared kernel: Result, Nominal and the ids
  <context>/              one folder per bounded context
  integrations/<system>/  one in-memory mock per external system (and later, the real client)
cli/
  world.ts                all the mocks together
  commands/<context>.ts   domain commands
  commands/<system>.ts    world commands
```

**Each bounded context has the same files.**

| File | Contents |
|---|---|
| `src/<context>/nouns.ts` | Stored nouns as types (discriminated unions for states). |
| `src/<context>/verbs.ts` | Pure functions, one per verb, returning `Result`. |
| `src/<context>/queries.ts` | Pure functions, one per derived noun, returning a value. |
| `src/<context>/ports.ts` | External calls as function types only (no classes, no implementations). |
| `src/<context>/*.test.ts` | Example and property tests beside the code. |

**Types.** Model states as discriminated unions. A `switch` over a union ends in `default: return x satisfies never`
(or assigns `x` to `never`), so a new case fails typecheck until it's handled. Ids are nominal types per noun
(`src/shared/types.ts`), made with their constructors only where a string is known to be that id. `tsconfig.json` has
`noUncheckedIndexedAccess` (handle the `undefined`) and `exactOptionalPropertyTypes` (leave an optional field out;
never set it to `undefined`).

**Signatures.** Every exported verb and query declares its parameter and return types explicitly:
`ship(order: Order, at: Date): Result<Shipped, ShipError>`, never an inferred return type.

**Parse at the edges; don't cast.** Parse untrusted input at the edge with Zod or a small parser returning `Result`.
No `as` to tell the compiler what a value is, no `!`, no `any`: narrow, parse or restructure instead. The exceptions
are a nominal type's constructor, `as const`, and tests building deliberately invalid input. A type guard (`x is T`)
is a cast too: write one only over a check that proves it.

**Time.** Time comes from `type Now = () => Date` (never `new Date()` in domain code).

**Errors.** Verbs and ports return `Result` (`ok` / `err` from `src/shared/types.ts`). Throw only for programmer
errors (e.g. an unreachable state or invalid constant construction).

**Property tests.** Use `fast-check` (install on demand with `bun add -d fast-check` when adding the first property
test) inside Vitest (`bun run test`).

**Imports** use explicit `.ts` extensions, so Node runs the harness directly.
