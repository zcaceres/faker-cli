import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { GenerationPlan, LocaleChain, SchemaGenerationPlan, Seed } from '../../generation/nouns.ts';
import { serializedOutput } from '../../generation/queries.ts';
import { generateSchema } from '../../generation/verbs.ts';
import { LocaleCode, MethodPath } from '../../shared/types.ts';
import { createFakerEngine } from './engine.ts';
import { createFakerMock } from './mock.ts';

const makePlan = (
  module: string,
  method: string,
  refDate = new Date('2025-01-01T00:00:00.000Z'),
  args: readonly unknown[] = [],
  options?: { readonly seed?: Seed; readonly localeChain?: LocaleChain; readonly count?: number },
): GenerationPlan => ({
  module,
  method,
  methodPath: MethodPath(`${module}.${method}`),
  args,
  count: options?.count ?? 1,
  ...(options?.seed !== undefined ? { seed: options.seed } : {}),
  localeChain: options?.localeChain ?? [LocaleCode('en'), LocaleCode('base')],
  refDate,
  format: 'json',
});

describe('faker integration mock (VG-10, VG-11, D8, D10)', () => {
  it('enumerates callable Faker v10 modules and excludes callback-only helpers', () => {
    const mock = createFakerMock();
    const catalog = mock.getCatalog();

    expect(catalog.modules.person).toContain('firstName');
    expect(catalog.modules.airline).toContain('airline');
    expect(catalog.modules.date).toContain('past');
    expect(catalog.modules.number).toContain('bigInt');
    expect(catalog.modules.helpers).toContain('arrayElement');
    expect(catalog.modules.helpers).toContain('uniqueArray');
    expect(catalog.modules.helpers).not.toContain('multiple');
    expect(catalog.modules.helpers).not.toContain('maybe');
    expect(catalog.excludedHelpers).toContain('multiple');
    expect(catalog.excludedHelpers).toContain('maybe');
    expect(catalog.locales).toContain('en');
    expect(catalog.locales).toContain('de');
    expect(catalog.locales).toContain('base');
  });

  it('produces deterministic ground-truth values at the default harness seed and anchors dates to refDate', () => {
    const mock = createFakerMock();

    expect(mock.execute(makePlan('person', 'firstName'))).toEqual({ ok: true, value: ['Colton'] });
    expect(mock.execute(makePlan('datatype', 'boolean'))).toEqual({ ok: true, value: [false] });
    expect(mock.execute(makePlan('airline', 'airline'))).toEqual({
      ok: true,
      value: [{ name: 'Vietnam Airlines', iataCode: 'VN' }],
    });
    expect(mock.execute(makePlan('number', 'bigInt'))).toEqual({ ok: true, value: [312559676790126n] });

    const pastDay1 = mock.execute(makePlan('date', 'past', new Date('2025-01-01T00:00:00.000Z')));
    expect(pastDay1).toEqual({ ok: true, value: [new Date('2024-12-06T05:44:51.004Z')] });

    const pastDay2 = mock.execute(makePlan('date', 'past', new Date('2025-01-02T00:00:00.000Z')));
    expect(pastDay2).toEqual({ ok: true, value: [new Date('2024-12-07T05:44:51.004Z')] });
  });

  it('isolates each execution so sequential calls do not leak PRNG state (I2)', () => {
    const mock = createFakerMock();

    const first = mock.execute(makePlan('person', 'firstName'));
    mock.execute(makePlan('airline', 'airline'));
    const second = mock.execute(makePlan('person', 'firstName'));

    expect(first).toEqual(second);
  });

  it('allows changing the default harness seed via setDefaultSeed', () => {
    const mock = createFakerMock();
    mock.setDefaultSeed(42);
    const a = mock.execute(makePlan('person', 'firstName'));
    const b = mock.execute(makePlan('person', 'firstName'));
    expect(a.ok).toBe(true);
    expect(a).toEqual(b);
  });

  it('exposes an unseeded live engine adapter returning valid catalog and generated values', () => {
    const engine = createFakerEngine();
    expect(engine.getCatalog().modules.person).toContain('firstName');

    const nameResult = engine.execute(makePlan('person', 'firstName'));
    expect(nameResult.ok).toBe(true);
    if (nameResult.ok) {
      const first = nameResult.value[0];
      expect(typeof first).toBe('string');
      if (typeof first === 'string') expect(first.length).toBeGreaterThan(0);
    }

    const refDate = new Date('2025-01-01T00:00:00.000Z');
    const dateResult = engine.execute(makePlan('date', 'past', refDate));
    expect(dateResult.ok).toBe(true);
    if (dateResult.ok) {
      const first = dateResult.value[0];
      expect(first).toBeInstanceOf(Date);
      if (first instanceof Date) expect(first.getTime()).toBeLessThanOrEqual(refDate.getTime());
    }
  });

  it('executes single and multi-argument methods deterministically (VG-12, D5)', () => {
    const mock = createFakerMock();

    expect(mock.execute(makePlan('number', 'int', undefined, [{ min: 1, max: 10 }]))).toEqual({
      ok: true,
      value: [10],
    });
    expect(mock.execute(makePlan('person', 'firstName', undefined, ['female']))).toEqual({
      ok: true,
      value: ['Floy'],
    });
    expect(mock.execute(makePlan('helpers', 'fromRegExp', undefined, ['[A-Z]{5}']))).toEqual({
      ok: true,
      value: ['YIEFO'],
    });
    expect(mock.execute(makePlan('helpers', 'arrayElements', undefined, [['cat', 'dog', 'mouse'], 2]))).toEqual({
      ok: true,
      value: [['cat', 'mouse']],
    });
    expect(mock.execute(makePlan('helpers', 'uniqueArray', undefined, [['red', 'green', 'blue'], 2]))).toEqual({
      ok: true,
      value: [['green', 'red']],
    });
    expect(mock.execute(makePlan('helpers', 'mustache', undefined, ['Hi-{{name}}', { name: 'Ada' }]))).toEqual({
      ok: true,
      value: ['Hi-Ada'],
    });
  });

  it('returns concise single-line engine errors when Faker throws and honors one-shot failNext (VG-13, D3)', () => {
    const mock = createFakerMock();

    const badBounds = mock.execute(makePlan('number', 'int', undefined, [{ min: 100, max: 1 }]));
    expect(badBounds).toEqual({
      ok: false,
      error: {
        kind: 'engine_error',
        methodPath: MethodPath('number.int'),
        message: 'number.int failed: Max 1 should be greater than min 100.',
      },
    });

    const missingArgs = mock.execute(makePlan('date', 'between'));
    expect(missingArgs.ok).toBe(false);
    if (!missingArgs.ok) {
      expect(missingArgs.error.kind).toBe('engine_error');
      expect(missingArgs.error.message).toContain('date.between failed:');
      expect(missingArgs.error.message).not.toContain('\n');
    }

    mock.failNext('simulated engine failure');
    expect(mock.execute(makePlan('person', 'firstName'))).toEqual({
      ok: false,
      error: {
        kind: 'engine_error',
        methodPath: MethodPath('person.firstName'),
        message: 'person.firstName failed: simulated engine failure',
      },
    });
    expect(mock.execute(makePlan('person', 'firstName'))).toEqual({ ok: true, value: ['Colton'] });

    mock.failNext('line 1\n  line 2\tline 3  ');
    expect(mock.execute(makePlan('person', 'firstName'))).toEqual({
      ok: false,
      error: {
        kind: 'engine_error',
        methodPath: MethodPath('person.firstName'),
        message: 'person.firstName failed: line 1 line 2 line 3',
      },
    });
  });

  it('honors explicit single/multi-int seeds, locale fallback chains, and refDates with full isolation (VG-8, VG-9, VG-10, VG-17)', () => {
    const mock = createFakerMock();
    const engine = createFakerEngine();

    const seed42 = makePlan('person', 'firstName', undefined, [], { seed: 42 });
    expect(mock.execute(seed42)).toEqual({ ok: true, value: ['Nikita'] });
    expect(engine.execute(seed42)).toEqual({ ok: true, value: ['Nikita'] });

    const multiSeed = makePlan('person', 'firstName', undefined, [], { seed: [12, 34, 56] });
    expect(mock.execute(multiSeed)).toEqual({ ok: true, value: ['Charlie'] });
    expect(engine.execute(multiSeed)).toEqual({ ok: true, value: ['Charlie'] });

    const jaPlan = makePlan('person', 'firstName', undefined, [], {
      seed: 12345,
      localeChain: [LocaleCode('ja'), LocaleCode('en'), LocaleCode('base')],
    });
    expect(mock.execute(jaPlan)).toEqual({ ok: true, value: ['和也'] });

    const deChFallback = makePlan('airline', 'airline', undefined, [], {
      seed: 12345,
      localeChain: [LocaleCode('de_CH'), LocaleCode('de'), LocaleCode('en'), LocaleCode('base')],
    });
    expect(mock.execute(deChFallback)).toEqual({
      ok: true,
      value: [{ name: 'Vietnam Airlines', iataCode: 'VN' }],
    });

    const first = engine.execute(makePlan('person', 'firstName', undefined, [], { seed: 12345 }));
    engine.execute(
      makePlan('person', 'firstName', new Date('2020-01-01T00:00:00.000Z'), [], {
        seed: 99999,
        localeChain: [LocaleCode('de'), LocaleCode('en'), LocaleCode('base')],
      }),
    );
    const repeat = engine.execute(makePlan('person', 'firstName', undefined, [], { seed: 12345 }));
    expect(first).toEqual({ ok: true, value: ['Colton'] });
    expect(repeat).toEqual(first);
  });

  it('I1 & I2 property: interleaved executions with different seeds, locales, and refDates never perturb a seeded plan', async () => {
    const engine = createFakerEngine();
    const seedArb: fc.Arbitrary<Seed> = fc.oneof(
      fc.integer({ min: -100_000, max: 100_000 }),
      fc
        .tuple(
          fc.integer({ min: -100_000, max: 100_000 }),
          fc.array(fc.integer({ min: -100_000, max: 100_000 }), { maxLength: 2 }),
        )
        .map(([head, tail]): Seed => [head, ...tail]),
    );
    const localeArb = fc.constantFrom<LocaleChain>(
      [LocaleCode('en'), LocaleCode('base')],
      [LocaleCode('de'), LocaleCode('en'), LocaleCode('base')],
      [LocaleCode('ja'), LocaleCode('en'), LocaleCode('base')],
    );

    await fc.assert(
      fc.property(seedArb, seedArb, localeArb, localeArb, (seedA, seedB, locA, locB) => {
        const planA = makePlan('person', 'firstName', new Date('2025-01-01T00:00:00.000Z'), [], {
          seed: seedA,
          localeChain: locA,
        });
        const planB = makePlan('date', 'past', new Date('2024-06-15T00:00:00.000Z'), [], {
          seed: seedB,
          localeChain: locB,
        });
        const firstA = engine.execute(planA);
        engine.execute(planB);
        const secondA = engine.execute(planA);
        expect(firstA.ok).toBe(true);
        expect(secondA).toEqual(firstA);
      }),
      { numRuns: 100 },
    );
  });

  it('executes multi-item batches deterministically and tracks configurable maxCount (VG-3, VG-14, I1)', () => {
    const mock = createFakerMock();
    expect(mock.getMaxCount()).toBe(100_000);
    expect(mock.setMaxCount(10)).toBe(10);
    expect(mock.getMaxCount()).toBe(10);

    const batch = mock.execute(makePlan('person', 'firstName', undefined, [], { seed: 12345, count: 3 }));
    expect(batch).toEqual({ ok: true, value: ['Colton', 'Liana', 'Odell'] });

    const airlines = mock.execute(makePlan('airline', 'airline', undefined, [], { seed: 12345, count: 2 }));
    expect(airlines).toEqual({
      ok: true,
      value: [
        { name: 'Vietnam Airlines', iataCode: 'VN' },
        { name: 'Delta Air Lines', iataCode: 'DL' },
      ],
    });
  });

  it('deep-clones plan.args per iteration so mutating helpers never alias batch items or mutate caller inputs (I1, I2, VG-12, VG-17)', () => {
    const engine = createFakerEngine();
    const input = [1, 2, 3, 4, 5];
    const plan = makePlan('helpers', 'shuffle', undefined, [input, { inplace: true }], { seed: 42, count: 3 });

    const first = engine.execute(plan);
    const second = engine.execute(plan);

    expect(input).toEqual([1, 2, 3, 4, 5]);
    expect(first).toEqual({
      ok: true,
      value: [
        [1, 5, 3, 4, 2],
        [3, 2, 4, 5, 1],
        [5, 2, 1, 3, 4],
      ],
    });
    expect(second).toEqual(first);
  });

  it('returns Result err instead of throwing or silently dropping unknown locale codes during setup (D3, D12, VG-13)', () => {
    const engine = createFakerEngine();

    const allUnknown = engine.execute(
      makePlan('person', 'firstName', undefined, [], { localeChain: [LocaleCode('nonexistent')] }),
    );
    expect(allUnknown).toEqual({
      ok: false,
      error: {
        kind: 'invalid_locale_chain',
        locales: [LocaleCode('nonexistent')],
        message: 'Unknown locale "nonexistent".',
      },
    });

    const partialUnknown = engine.execute(
      makePlan('person', 'firstName', undefined, [], {
        localeChain: [LocaleCode('en'), LocaleCode('nonexistent')],
      }),
    );
    expect(partialUnknown).toEqual({
      ok: false,
      error: {
        kind: 'invalid_locale_chain',
        locales: [LocaleCode('en'), LocaleCode('nonexistent')],
        message: 'Unknown locale "nonexistent".',
      },
    });
  });

  it('executes basic schema plans deterministically with Clock-anchored dates and safe JSON serialization (SG-10, SG-11, SG-12, SG-19)', () => {
    const mock = createFakerMock();
    const catalog = mock.getCatalog();
    const planned = generateSchema(
      {
        schema: {
          name: 'person.firstName',
          createdAt: 'date.past',
          id: 'number.bigInt',
          escaped: '\\person.firstName',
          nested: { city: 'location.city', tags: ['word.noun', 'static'] },
        },
      },
      { catalog, now: () => new Date('2026-01-05T09:00:00.000Z') },
    );
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;

    const executed = mock.executeSchema(planned.value);
    expect(executed.ok).toBe(true);
    if (!executed.ok) return;

    const json = serializedOutput(executed.value, planned.value.format);
    expect(JSON.parse(json)).toEqual({
      name: 'Colton',
      createdAt: '2025-03-21T00:56:52.740Z',
      id: '596767901268897',
      escaped: 'person.firstName',
      nested: { city: 'Hansenport', tags: ['rationale', 'static'] },
    });
  });

  it('preserves own __proto__ keys safely when executing object schemas (SG-11, I3)', () => {
    const mock = createFakerMock();
    const plan: SchemaGenerationPlan = {
      root: {
        kind: 'object',
        entries: [
          ['__proto__', { kind: 'literal', value: { safe: true } }],
          [
            'name',
            {
              kind: 'method_call',
              module: 'person',
              method: 'firstName',
              methodPath: MethodPath('person.firstName'),
              args: [],
            },
          ],
        ],
      },
      count: 1,
      localeChain: [LocaleCode('en'), LocaleCode('base')],
      refDate: new Date('2026-01-05T09:00:00.000Z'),
      format: 'json',
      maxNodes: 1_000_000,
    };

    const executed = mock.executeSchema(plan);
    expect(executed.ok).toBe(true);
    if (!executed.ok) return;
    const record = executed.value[0];
    if (typeof record !== 'object' || record === null) {
      throw new Error('Expected resolved schema record to be an object');
    }
    expect(Object.hasOwn(record, '__proto__')).toBe(true);
    expect(serializedOutput(executed.value, 'json')).toBe('{"__proto__":{"safe":true},"name":"Colton"}');
  });

  it('executes schema plans against the live unseeded and seeded Faker engine matching mock parity (SG-10, SG-11, SG-19, I1)', () => {
    const engine = createFakerEngine();
    const mock = createFakerMock();
    const catalog = engine.getCatalog();
    const fixedRef = (): Date => new Date('2025-01-01T00:00:00.000Z');

    const seededPlan = generateSchema(
      {
        schema: { name: 'person.firstName', createdAt: 'date.past', big: 'number.bigInt' },
        options: { seed: 12345 },
      },
      { catalog, now: fixedRef },
    );
    expect(seededPlan.ok).toBe(true);
    if (!seededPlan.ok) return;

    const liveSeeded = engine.executeSchema(seededPlan.value);
    const mockSeeded = mock.executeSchema(seededPlan.value);
    expect(liveSeeded.ok).toBe(true);
    expect(liveSeeded).toEqual(mockSeeded);

    const unseededPlan = generateSchema(
      { schema: { name: 'person.firstName', id: 'number.bigInt' } },
      { catalog, now: fixedRef },
    );
    expect(unseededPlan.ok).toBe(true);
    if (!unseededPlan.ok) return;

    const liveUnseeded = engine.executeSchema(unseededPlan.value);
    expect(liveUnseeded.ok).toBe(true);
    if (!liveUnseeded.ok) return;
    const parsed: unknown = JSON.parse(serializedOutput(liveUnseeded.value, 'json'));
    expect(typeof parsed).toBe('object');
    expect(parsed).not.toBeNull();
  });

  it('executes parameterized string calls and $call directives deterministically and refuses runtime/simulated failures cleanly (SG-13, SG-14, D3)', () => {
    const mock = createFakerMock();
    const engine = createFakerEngine();
    const catalog = mock.getCatalog();
    const fixedRef = (): Date => new Date('2026-01-05T09:00:00.000Z');

    const planned = generateSchema(
      {
        schema: {
          age: 'number.int({"min":18,"max":65})',
          picks: 'helpers.arrayElements(["cat","dog","mouse"], 2)',
          unique: { $call: 'helpers.uniqueArray', $args: [['red', 'green', 'blue'], 2] },
          code: 'helpers.fromRegExp([A-Z]{5})',
        },
        options: { seed: 12345 },
      },
      { catalog, now: fixedRef },
    );
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;

    const mockResult = mock.executeSchema(planned.value);
    const liveResult = engine.executeSchema(planned.value);
    expect(mockResult.ok).toBe(true);
    expect(liveResult).toEqual(mockResult);

    const failingPlan = generateSchema({ schema: { when: 'date.between' } }, { catalog, now: fixedRef });
    expect(failingPlan.ok).toBe(true);
    if (!failingPlan.ok) return;

    const runtimeErr = engine.executeSchema(failingPlan.value);
    expect(runtimeErr.ok).toBe(false);
    if (!runtimeErr.ok) {
      expect(runtimeErr.error.kind).toBe('engine_error');
      expect(runtimeErr.error.message).toContain('date.between failed:');
      expect(runtimeErr.error.message).not.toMatch(/[\r\n]/);
    }

    mock.failNext('engine unavailable');
    const simulatedErr = mock.executeSchema(planned.value);
    expect(simulatedErr).toEqual({
      ok: false,
      error: {
        kind: 'engine_error',
        message: 'generate schema failed: engine unavailable',
      },
    });
    expect(mock.executeSchema(planned.value).ok).toBe(true);
  });

  it('executes fixed, zero, range, and nested $repeat directives freshly and enforces per-request maxNodes cap (SG-15, SG-16, D21, I7)', () => {
    const mock = createFakerMock();
    const engine = createFakerEngine();
    const catalog = mock.getCatalog();
    const fixedRef = (): Date => new Date('2026-01-05T09:00:00.000Z');

    expect(mock.getMaxDepth()).toBe(32);
    expect(mock.setMaxDepth(4)).toBe(4);
    expect(mock.getMaxDepth()).toBe(4);
    expect(mock.getMaxNodes()).toBe(1_000_000);
    expect(mock.setMaxNodes(20)).toBe(20);
    expect(mock.getMaxNodes()).toBe(20);

    const fixedPlan = generateSchema(
      {
        schema: {
          tags: { $repeat: 3, $item: 'word.noun' },
          users: { $repeat: 2, $item: { name: 'person.firstName', role: 'member' } },
          empty: { $repeat: 0, $item: 'word.noun' },
        },
        options: { seed: 12345 },
      },
      { catalog, now: fixedRef },
    );
    expect(fixedPlan.ok).toBe(true);
    if (!fixedPlan.ok) return;

    const liveFixed = engine.executeSchema(fixedPlan.value);
    const mockFixed = mock.executeSchema(fixedPlan.value);
    expect(liveFixed).toEqual(mockFixed);
    expect(liveFixed).toEqual({
      ok: true,
      value: [
        {
          tags: ['travel', 'eyeliner', 'contractor'],
          users: [
            { name: 'Liana', role: 'member' },
            { name: 'Odell', role: 'member' },
          ],
          empty: [],
        },
      ],
    });

    const boundedPlan = generateSchema(
      { schema: { $repeat: 5, $item: { $repeat: 5, $item: 'word.noun' } }, options: { seed: 12345 } },
      { catalog, now: fixedRef, maxNodes: 20 },
    );
    expect(boundedPlan.ok).toBe(true);
    if (!boundedPlan.ok) return;

    const liveOverflow = engine.executeSchema(boundedPlan.value);
    expect(liveOverflow).toEqual({
      ok: false,
      error: {
        kind: 'max_nodes_exceeded',
        maxNodes: 20,
        message: 'Schema expansion exceeds maximum resolved nodes (20).',
      },
    });

    const multiRecordOk = generateSchema(
      { schema: { $repeat: 2, $item: 'word.noun' }, options: { count: 5, seed: 12345 } },
      { catalog, now: fixedRef, maxNodes: 15 },
    );
    expect(multiRecordOk.ok).toBe(true);
    if (multiRecordOk.ok) {
      expect(engine.executeSchema(multiRecordOk.value).ok).toBe(true);
    }

    const multiRecordExceeds = generateSchema(
      { schema: { $repeat: 2, $item: 'word.noun' }, options: { count: 5, seed: 12345 } },
      { catalog, now: fixedRef, maxNodes: 14 },
    );
    expect(multiRecordExceeds.ok).toBe(true);
    if (multiRecordExceeds.ok) {
      expect(engine.executeSchema(multiRecordExceeds.value)).toEqual({
        ok: false,
        error: {
          kind: 'max_nodes_exceeded',
          maxNodes: 14,
          message: 'Schema expansion exceeds maximum resolved nodes (14).',
        },
      });
    }

    for (const badMaxNodes of [0, -1, Number.NaN, 1.5, Number.POSITIVE_INFINITY]) {
      const invalidDirect = engine.executeSchema({ ...fixedPlan.value, maxNodes: badMaxNodes });
      expect(invalidDirect).toEqual({
        ok: false,
        error: {
          kind: 'invalid_schema',
          message: `Invalid maxNodes "${String(badMaxNodes)}". Maximum nodes must be a positive integer.`,
        },
      });
    }
  });

  it('I7 property: range $repeat lengths always lie in [min, max] and execution never exceeds maxNodes', async () => {
    const engine = createFakerEngine();
    const catalog = engine.getCatalog();
    const fixedRef = (): Date => new Date('2026-01-05T09:00:00.000Z');

    const countResolvedNodes = (val: unknown): number => {
      if (Array.isArray(val)) return 1 + val.reduce((acc, item) => acc + countResolvedNodes(item), 0);
      if (typeof val === 'object' && val !== null) {
        return 1 + Object.values(val).reduce((acc, item) => acc + countResolvedNodes(item), 0);
      }
      return 1;
    };

    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 6 }),
        fc.integer({ min: 0, max: 6 }),
        fc.integer({ min: 1, max: 20 }),
        fc.integer({ min: 1, max: 10_000 }),
        (a, b, maxNodes, seed) => {
          const min = Math.min(a, b);
          const max = Math.max(a, b);
          const planned = generateSchema(
            { schema: { $repeat: { min, max }, $item: 'person.firstName' }, options: { seed } },
            { catalog, now: fixedRef, maxNodes },
          );
          expect(planned.ok).toBe(true);
          if (!planned.ok) return;

          const executed = engine.executeSchema(planned.value);
          if (executed.ok) {
            const arr = executed.value[0];
            expect(Array.isArray(arr)).toBe(true);
            if (Array.isArray(arr)) {
              expect(arr.length).toBeGreaterThanOrEqual(min);
              expect(arr.length).toBeLessThanOrEqual(max);
              expect(countResolvedNodes(arr)).toBeLessThanOrEqual(maxNodes);
            }
          } else {
            expect(executed.error.kind).toBe('max_nodes_exceeded');
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it('resolves forward references, bare typed copies, safe interpolation, method args, lexical $repeat scopes, and deep paths (SG-17, D18, D19, I3)', () => {
    const engine = createFakerEngine();
    const mock = createFakerMock();
    const catalog = engine.getCatalog();
    const fixedRef = (): Date => new Date('2026-01-05T09:00:00.000Z');

    const forwardPlan = generateSchema(
      {
        schema: {
          email: 'internet.email({"firstName":"{{first}}","lastName":"{{last}}"})',
          copyAge: '{{age}}',
          first: 'person.firstName',
          last: 'person.lastName',
          age: 'number.int({"min":20,"max":40})',
        },
        options: { seed: 12345 },
      },
      { catalog, now: fixedRef },
    );
    expect(forwardPlan.ok).toBe(true);
    if (!forwardPlan.ok) return;

    const liveForward = engine.executeSchema(forwardPlan.value);
    expect(liveForward).toEqual(mock.executeSchema(forwardPlan.value));
    expect(liveForward).toEqual({
      ok: true,
      value: [
        {
          email: 'Colton_Mertz@yahoo.com',
          copyAge: 35,
          first: 'Colton',
          last: 'Mertz',
          age: 35,
        },
      ],
    });

    const lexicalPlan = generateSchema(
      {
        schema: {
          domain: 'acme.io',
          users: {
            $repeat: 2,
            $item: {
              first: 'person.firstName',
              email: '{{first}}@{{domain}}',
            },
          },
        },
        options: { seed: 12345 },
      },
      { catalog, now: fixedRef },
    );
    expect(lexicalPlan.ok).toBe(true);
    if (!lexicalPlan.ok) return;
    expect(engine.executeSchema(lexicalPlan.value)).toEqual({
      ok: true,
      value: [
        {
          domain: 'acme.io',
          users: [
            { first: 'Colton', email: 'Colton@acme.io' },
            { first: 'Liana', email: 'Liana@acme.io' },
          ],
        },
      ],
    });

    const crossObjectNonCycle = generateSchema(
      {
        schema: {
          user: {
            email: '{{other.prefix}}-{{name}}@example.com',
            name: 'person.firstName',
          },
          other: {
            prefix: '{{user.name}}',
          },
        },
        options: { seed: 12345 },
      },
      { catalog, now: fixedRef },
    );
    expect(crossObjectNonCycle.ok).toBe(true);
    if (!crossObjectNonCycle.ok) return;
    expect(engine.executeSchema(crossObjectNonCycle.value)).toEqual({
      ok: true,
      value: [
        {
          user: { email: 'Colton-Colton@example.com', name: 'Colton' },
          other: { prefix: 'Colton' },
        },
      ],
    });

    const crossObjectReversed = generateSchema(
      {
        schema: {
          other: { prefix: '{{user.name}}' },
          user: {
            email: '{{other.prefix}}-{{name}}@example.com',
            name: 'person.firstName',
          },
        },
        options: { seed: 12345 },
      },
      { catalog, now: fixedRef },
    );
    expect(crossObjectReversed.ok).toBe(true);
    if (crossObjectReversed.ok) {
      expect(engine.executeSchema(crossObjectReversed.value)).toEqual({
        ok: true,
        value: [
          {
            other: { prefix: 'Colton' },
            user: { email: 'Colton-Colton@example.com', name: 'Colton' },
          },
        ],
      });
    }

    const deepCrossObject = generateSchema(
      {
        schema: {
          x: '{{a.b.c}}',
          a: { b: { c: 1, d: '{{x}}' } },
        },
        options: { seed: 12345 },
      },
      { catalog, now: fixedRef },
    );
    expect(deepCrossObject.ok).toBe(true);
    if (deepCrossObject.ok) {
      expect(engine.executeSchema(deepCrossObject.value)).toEqual({
        ok: true,
        value: [{ x: 1, a: { b: { c: 1, d: 1 } } }],
      });
    }

    const uniqueRefOk = generateSchema(
      {
        schema: {
          pool: ['red', 'green', 'blue'],
          picked: { $call: 'helpers.uniqueArray', $args: ['{{pool}}', 2] },
        },
        options: { seed: 12345 },
      },
      { catalog, now: fixedRef },
    );
    expect(uniqueRefOk.ok).toBe(true);
    if (uniqueRefOk.ok) {
      const res = engine.executeSchema(uniqueRefOk.value);
      expect(res.ok).toBe(true);
    }

    const uniqueRefBad = generateSchema(
      {
        schema: {
          notArr: 'plain',
          picked: { $call: 'helpers.uniqueArray', $args: ['{{notArr}}', 2] },
        },
        options: { seed: 12345 },
      },
      { catalog, now: fixedRef },
    );
    expect(uniqueRefBad.ok).toBe(true);
    if (uniqueRefBad.ok) {
      expect(engine.executeSchema(uniqueRefBad.value)).toEqual({
        ok: false,
        error: {
          kind: 'invalid_arguments',
          methodPath: MethodPath('helpers.uniqueArray'),
          message: 'Method "helpers.uniqueArray" requires a JSON array as its first argument.',
        },
      });
    }

    const typedCopiesPlan = generateSchema(
      {
        schema: {
          flag: true,
          empty: null,
          created: 'date.past',
          big: 'number.bigInt',
          copyBool: '{{flag}}',
          copyNull: '{{empty}}',
          copyDate: '{{created}}',
          copyBig: '{{big}}',
        },
        options: { seed: 12345 },
      },
      { catalog, now: fixedRef },
    );
    expect(typedCopiesPlan.ok).toBe(true);
    if (typedCopiesPlan.ok) {
      const executed = engine.executeSchema(typedCopiesPlan.value);
      expect(executed.ok).toBe(true);
      if (executed.ok) {
        const record = executed.value[0];
        if (typeof record !== 'object' || record === null) throw new Error('expected object');
        expect(Reflect.get(record, 'copyBool')).toBe(true);
        expect(Reflect.get(record, 'copyNull')).toBeNull();
        const created: unknown = Reflect.get(record, 'created');
        const copyDate: unknown = Reflect.get(record, 'copyDate');
        expect(created).toBeInstanceOf(Date);
        expect(copyDate).toBeInstanceOf(Date);
        expect(copyDate).not.toBe(created);
        if (created instanceof Date && copyDate instanceof Date) {
          expect(copyDate.getTime()).toBe(created.getTime());
        }
        const big: unknown = Reflect.get(record, 'big');
        const copyBig: unknown = Reflect.get(record, 'copyBig');
        expect(typeof copyBig).toBe('bigint');
        expect(copyBig).toBe(big);
      }
    }

    const protoCopySchema: unknown = JSON.parse(
      '{"protoObj":{"__proto__":{"safe":1},"a":2},"copyObj":"{{protoObj}}","sub":"{{protoObj.__proto__.safe}}"}',
    );
    const protoCopyPlan = generateSchema(
      { schema: protoCopySchema, options: { seed: 12345 } },
      { catalog, now: fixedRef },
    );
    expect(protoCopyPlan.ok).toBe(true);
    if (protoCopyPlan.ok) {
      const executed = engine.executeSchema(protoCopyPlan.value);
      expect(executed.ok).toBe(true);
      if (executed.ok) {
        const record = executed.value[0];
        if (typeof record !== 'object' || record === null) throw new Error('expected object');
        const protoObj: unknown = Reflect.get(record, 'protoObj');
        const copyObj: unknown = Reflect.get(record, 'copyObj');
        expect(typeof copyObj).toBe('object');
        expect(copyObj).not.toBeNull();
        expect(copyObj).not.toBe(protoObj);
        if (typeof copyObj === 'object' && copyObj !== null) {
          expect(Object.hasOwn(copyObj, '__proto__')).toBe(true);
          expect(Object.getPrototypeOf(copyObj)).toBe(Object.prototype);
        }
        expect(Reflect.get(record, 'sub')).toBe(1);
      }
    }

    const shadowingPlan = generateSchema(
      {
        schema: {
          val: 'root',
          rootRef: '{{val}}',
          first: '{{box.inner.ref}}',
          box: {
            val: 'box-val',
            inner: {
              ref: '{{val}}',
            },
          },
        },
        options: { seed: 12345 },
      },
      { catalog, now: fixedRef },
    );
    expect(shadowingPlan.ok).toBe(true);
    if (shadowingPlan.ok) {
      expect(engine.executeSchema(shadowingPlan.value)).toEqual({
        ok: true,
        value: [
          {
            val: 'root',
            rootRef: 'root',
            first: 'box-val',
            box: { val: 'box-val', inner: { ref: 'box-val' } },
          },
        ],
      });
    }
  });

  it('refuses missing targets, prototype keys, out-of-bounds indices, cycles, and DAG maxNodes amplification (SG-18, D19, I7)', () => {
    const engine = createFakerEngine();
    const catalog = engine.getCatalog();
    const fixedRef = (): Date => new Date('2026-01-05T09:00:00.000Z');

    for (const [schema, expectedRef] of [
      [{ x: '{{missing}}' }, 'missing'],
      [{ x: '{{toString}}' }, 'toString'],
      [{ a: { b: 1 }, x: '{{a.toString}}' }, 'a.toString'],
      [{ tags: ['a'], x: '{{tags.5}}' }, 'tags.5'],
      [{ tags: ['a'], x: '{{tags.-1}}' }, 'tags.-1'],
      [{ n: 42, x: '{{n.prop}}' }, 'n.prop'],
    ] as const) {
      const planned = generateSchema({ schema, options: { seed: 12345 } }, { catalog, now: fixedRef });
      expect(planned.ok).toBe(true);
      if (!planned.ok) continue;
      expect(engine.executeSchema(planned.value)).toEqual({
        ok: false,
        error: {
          kind: 'unresolved_reference',
          reference: expectedRef,
          message: `Unresolved cross-field reference "{{${expectedRef}}}".`,
        },
      });
    }

    const cycle2 = generateSchema(
      { schema: { a: '{{b}}', b: '{{a}}' }, options: { seed: 12345 } },
      { catalog, now: fixedRef },
    );
    expect(cycle2.ok).toBe(true);
    if (cycle2.ok) {
      expect(engine.executeSchema(cycle2.value)).toEqual({
        ok: false,
        error: {
          kind: 'circular_reference',
          cycle: ['a', 'b', 'a'],
          message: 'Circular cross-field reference detected: a -> b -> a.',
        },
      });
    }

    const selfCycle = generateSchema(
      { schema: { self: '{{self}}' }, options: { seed: 12345 } },
      { catalog, now: fixedRef },
    );
    expect(selfCycle.ok).toBe(true);
    if (selfCycle.ok) {
      expect(engine.executeSchema(selfCycle.value)).toEqual({
        ok: false,
        error: {
          kind: 'circular_reference',
          cycle: ['self', 'self'],
          message: 'Circular cross-field reference detected: self -> self.',
        },
      });
    }

    const multilineCycle = generateSchema(
      { schema: { 'a\nb': '{{a\nb}}' }, options: { seed: 12345 } },
      { catalog, now: fixedRef },
    );
    expect(multilineCycle.ok).toBe(true);
    if (multilineCycle.ok) {
      const res = engine.executeSchema(multilineCycle.value);
      expect(res).toEqual({
        ok: false,
        error: {
          kind: 'circular_reference',
          cycle: ['a\nb', 'a\nb'],
          message: 'Circular cross-field reference detected: a\\nb -> a\\nb.',
        },
      });
      if (!res.ok) expect(res.error.message).not.toMatch(/[\r\n]/);
    }

    const nestedCycle = generateSchema(
      { schema: { user: { a: '{{other.b}}' }, other: { b: '{{user.a}}' } }, options: { seed: 12345 } },
      { catalog, now: fixedRef },
    );
    expect(nestedCycle.ok).toBe(true);
    if (nestedCycle.ok) {
      const res = engine.executeSchema(nestedCycle.value);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.kind).toBe('circular_reference');
    }

    const dagBlowup = generateSchema(
      {
        schema: {
          a: [1, 2, 3, 4],
          b: ['{{a}}', '{{a}}', '{{a}}'],
          c: ['{{b}}', '{{b}}', '{{b}}'],
        },
        options: { seed: 12345 },
      },
      { catalog, now: fixedRef, maxNodes: 25 },
    );
    expect(dagBlowup.ok).toBe(true);
    if (dagBlowup.ok) {
      expect(engine.executeSchema(dagBlowup.value)).toEqual({
        ok: false,
        error: {
          kind: 'max_nodes_exceeded',
          maxNodes: 25,
          message: 'Schema expansion exceeds maximum resolved nodes (25).',
        },
      });
    }

    const stringDoublingSchema: Record<string, string> = { s0: '0123456789' };
    for (let i = 1; i <= 15; i++) {
      stringDoublingSchema[`s${i}`] = `{{s${i - 1}}}{{s${i - 1}}}`;
    }
    const stringBlowup = generateSchema(
      { schema: stringDoublingSchema, options: { seed: 12345 } },
      { catalog, now: fixedRef, maxNodes: 25 },
    );
    expect(stringBlowup.ok).toBe(true);
    if (stringBlowup.ok) {
      expect(engine.executeSchema(stringBlowup.value)).toEqual({
        ok: false,
        error: {
          kind: 'max_nodes_exceeded',
          maxNodes: 25,
          message: 'Schema expansion exceeds maximum resolved nodes (25).',
        },
      });
    }

    const interpolatedObjBlowup = generateSchema(
      {
        schema: {
          big: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
          s: '{{big}}|{{big}}|{{big}}',
        },
        options: { seed: 12345 },
      },
      { catalog, now: fixedRef, maxNodes: 20 },
    );
    expect(interpolatedObjBlowup.ok).toBe(true);
    if (interpolatedObjBlowup.ok) {
      expect(engine.executeSchema(interpolatedObjBlowup.value)).toEqual({
        ok: false,
        error: {
          kind: 'max_nodes_exceeded',
          maxNodes: 20,
          message: 'Schema expansion exceeds maximum resolved nodes (20).',
        },
      });
    }
  });

  it('D19 property: permuting outer and nested key declaration order of an acyclic cross-object graph produces identical field values', async () => {
    const engine = createFakerEngine();
    const catalog = engine.getCatalog();
    const fixedRef = (): Date => new Date('2026-01-05T09:00:00.000Z');

    const userEntries: readonly (readonly [string, unknown])[] = [
      ['first', 'Ada'],
      ['last', 'Lovelace'],
      ['email', '{{other.prefix}}.{{last}}@example.com'],
    ];
    const otherEntries: readonly (readonly [string, unknown])[] = [
      ['prefix', '{{user.first}}'],
      ['summary', '{{user.first}} <{{user.email}}>'],
    ];

    const userPermArb = fc.shuffledSubarray([...userEntries], {
      minLength: userEntries.length,
      maxLength: userEntries.length,
    });
    const otherPermArb = fc.shuffledSubarray([...otherEntries], {
      minLength: otherEntries.length,
      maxLength: otherEntries.length,
    });
    const outerOrderArb = fc.shuffledSubarray(['user', 'other', 'tag'] as const, { minLength: 3, maxLength: 3 });

    await fc.assert(
      fc.property(outerOrderArb, userPermArb, otherPermArb, (outerOrder, uEntries, oEntries) => {
        const userObj: Record<string, unknown> = {};
        for (const [k, v] of uEntries) userObj[k] = v;
        const otherObj: Record<string, unknown> = {};
        for (const [k, v] of oEntries) otherObj[k] = v;

        const schema: Record<string, unknown> = {};
        for (const topKey of outerOrder) {
          if (topKey === 'user') schema[topKey] = userObj;
          else if (topKey === 'other') schema[topKey] = otherObj;
          else schema[topKey] = '{{other.summary}}';
        }

        const planned = generateSchema({ schema, options: { seed: 12345 } }, { catalog, now: fixedRef });
        expect(planned.ok).toBe(true);
        if (!planned.ok) return;
        const executed = engine.executeSchema(planned.value);
        expect(executed).toEqual({
          ok: true,
          value: [
            {
              user: {
                first: 'Ada',
                last: 'Lovelace',
                email: 'Ada.Lovelace@example.com',
              },
              other: {
                prefix: 'Ada',
                summary: 'Ada <Ada.Lovelace@example.com>',
              },
              tag: 'Ada <Ada.Lovelace@example.com>',
            },
          ],
        });
      }),
      { numRuns: 100 },
    );
  });

  it('I3 property: interpolating arbitrary normalized schema values (including nested Date and BigInt objects) never throws or produces [object Object]', async () => {
    const engine = createFakerEngine();
    const catalog = engine.getCatalog();
    const fixedRef = (): Date => new Date('2026-01-05T09:00:00.000Z');

    const valueArb: fc.Arbitrary<unknown> = fc.oneof(
      fc.string({ maxLength: 10 }).filter((s) => !s.includes('{{') && !s.includes('.')),
      fc.integer({ min: -1000, max: 1000 }),
      fc.boolean(),
      fc.constant(null),
      fc.constant('date.past'),
      fc.constant('number.bigInt'),
      fc.constant('airline.airline'),
      fc.constant({ created: 'date.past', big: 'number.bigInt', nested: ['airline.airline'] }),
      fc.array(fc.integer({ min: 0, max: 10 }), { maxLength: 3 }),
    );

    await fc.assert(
      fc.property(valueArb, (fieldSchema) => {
        const planned = generateSchema(
          { schema: { target: fieldSchema, text: 'val={{target}}' }, options: { seed: 12345 } },
          { catalog, now: fixedRef },
        );
        expect(planned.ok).toBe(true);
        if (!planned.ok) return;
        const executed = engine.executeSchema(planned.value);
        expect(executed.ok).toBe(true);
        if (!executed.ok) return;
        const record = executed.value[0];
        if (typeof record !== 'object' || record === null) throw new Error('expected object');
        const text: unknown = Reflect.get(record, 'text');
        expect(typeof text).toBe('string');
        expect(text).not.toContain('[object Object]');
      }),
      { numRuns: 100 },
    );
  });

  it('D21 & I7 property: interpolated strings and subtrees never exceed 64*maxNodes chars or maxNodes across templates, $call args, and $repeat', async () => {
    const engine = createFakerEngine();
    const catalog = engine.getCatalog();
    const fixedRef = (): Date => new Date('2026-01-05T09:00:00.000Z');

    await fc.assert(
      fc.property(fc.integer({ min: 8, max: 25 }), fc.integer({ min: 4, max: 12 }), (maxNodes, itemCount) => {
        const halfBudget = 'a'.repeat(maxNodes * 32);

        const atLimit = generateSchema(
          { schema: { s: halfBudget, out: '{{s}}{{s}}' }, options: { seed: 12345 } },
          { catalog, now: fixedRef, maxNodes },
        );
        expect(atLimit.ok).toBe(true);
        if (atLimit.ok) {
          expect(engine.executeSchema(atLimit.value).ok).toBe(true);
        }

        const overByOne = generateSchema(
          { schema: { s: halfBudget, out: '{{s}}{{s}}!' }, options: { seed: 12345 } },
          { catalog, now: fixedRef, maxNodes },
        );
        expect(overByOne.ok).toBe(true);
        if (overByOne.ok) {
          const res = engine.executeSchema(overByOne.value);
          expect(res.ok).toBe(false);
          if (!res.ok) expect(res.error.kind).toBe('max_nodes_exceeded');
        }

        const overInCallArgs = generateSchema(
          {
            schema: { s: halfBudget, out: { $call: 'helpers.mustache', $args: ['{{s}}{{s}}!', {}] } },
            options: { seed: 12345 },
          },
          { catalog, now: fixedRef, maxNodes },
        );
        expect(overInCallArgs.ok).toBe(true);
        if (overInCallArgs.ok) {
          const res = engine.executeSchema(overInCallArgs.value);
          expect(res.ok).toBe(false);
          if (!res.ok) expect(res.error.kind).toBe('max_nodes_exceeded');
        }

        const overInRepeat = generateSchema(
          {
            schema: { s: halfBudget, list: { $repeat: 3, $item: 'x={{s}}' } },
            options: { seed: 12345 },
          },
          { catalog, now: fixedRef, maxNodes },
        );
        expect(overInRepeat.ok).toBe(true);
        if (overInRepeat.ok) {
          const res = engine.executeSchema(overInRepeat.value);
          expect(res.ok).toBe(false);
          if (!res.ok) expect(res.error.kind).toBe('max_nodes_exceeded');
        }

        const arr = Array.from({ length: itemCount }, (_, i) => i);
        const repsNeededToExceed = Math.floor(maxNodes / itemCount) + 2;
        const subtreeTemplate = Array.from({ length: repsNeededToExceed }, () => '{{arr}}').join('|');
        const overSubtree = generateSchema(
          { schema: { arr, out: subtreeTemplate }, options: { seed: 12345 } },
          { catalog, now: fixedRef, maxNodes },
        );
        expect(overSubtree.ok).toBe(true);
        if (overSubtree.ok) {
          const res = engine.executeSchema(overSubtree.value);
          expect(res.ok).toBe(false);
          if (!res.ok) expect(res.error.kind).toBe('max_nodes_exceeded');
        }
      }),
      { numRuns: 100 },
    );
  });

  it('D3 & I4 runtime property: unresolved_reference and circular_reference errors never contain raw CR or LF', async () => {
    const engine = createFakerEngine();
    const catalog = engine.getCatalog();
    const fixedRef = (): Date => new Date('2026-01-05T09:00:00.000Z');

    const safeSegmentPartArb = fc
      .string({ minLength: 1, maxLength: 6 })
      .map((s) => s.replace(/[{}.\r\n]/g, 'x').trim())
      .filter((s) => s.length > 0);
    const multilineKeyArb = fc
      .tuple(safeSegmentPartArb, fc.constantFrom('\n', '\r', '\r\n'), safeSegmentPartArb)
      .map(([a, nl, b]) => `${a}${nl}${b}`);

    await fc.assert(
      fc.property(multilineKeyArb, (rawKey) => {
        const missingPlan = generateSchema(
          { schema: { x: `{{${rawKey}}}` }, options: { seed: 12345 } },
          { catalog, now: fixedRef },
        );
        expect(missingPlan.ok).toBe(true);
        if (missingPlan.ok) {
          const res = engine.executeSchema(missingPlan.value);
          expect(res.ok).toBe(false);
          if (!res.ok) {
            expect(res.error.kind).toBe('unresolved_reference');
            expect(res.error.message).not.toMatch(/[\r\n]/);
          }
        }

        const cyclePlan = generateSchema(
          { schema: { [rawKey]: `{{${rawKey}}}` }, options: { seed: 12345 } },
          { catalog, now: fixedRef },
        );
        expect(cyclePlan.ok).toBe(true);
        if (cyclePlan.ok) {
          const res = engine.executeSchema(cyclePlan.value);
          expect(res.ok).toBe(false);
          if (!res.ok) {
            expect(res.error.kind).toBe('circular_reference');
            expect(res.error.message).not.toMatch(/[\r\n]/);
          }
        }
      }),
      { numRuns: 100 },
    );
  });

  it('executes deterministic schema batches with single/multi-int seeds, locales, explicit refDate, JSON/NDJSON/CSV formats, and per-request batch maxNodes (SG-8, SG-9, SG-10, SG-19, SG-20, SG-21, SG-22, D21, I7)', () => {
    const engine = createFakerEngine();
    const mock = createFakerMock();
    const catalog = engine.getCatalog();
    const fixedRef = (): Date => new Date('2026-01-05T09:00:00.000Z');

    const batchSchema = {
      name: 'person.firstName',
      tags: { $repeat: 2, $item: 'word.noun' },
      meta: { role: 'admin', createdAt: 'date.past' },
    };

    const singleSeedPlan = generateSchema(
      { schema: batchSchema, options: { count: 2, seed: 12345, refDate: '2025-01-01T00:00:00.000Z', format: 'csv' } },
      { catalog, now: fixedRef },
    );
    expect(singleSeedPlan.ok).toBe(true);
    if (!singleSeedPlan.ok) return;

    const firstRun = engine.executeSchema(singleSeedPlan.value);
    const mockRun = mock.executeSchema(singleSeedPlan.value);
    expect(firstRun).toEqual(mockRun);
    expect(firstRun.ok).toBe(true);
    if (firstRun.ok) {
      expect(firstRun.value).toHaveLength(2);
      const jsonOut = serializedOutput(firstRun.value, 'json');
      const ndjsonOut = serializedOutput(firstRun.value, 'ndjson');
      const csvOut = serializedOutput(firstRun.value, 'csv');
      expect(Array.isArray(JSON.parse(jsonOut))).toBe(true);
      expect(ndjsonOut.split('\n')).toHaveLength(2);
      expect(csvOut.split('\n')[0]).toBe('name,tags,meta');
      expect(csvOut).not.toContain('[object Object]');
      expect(csvOut).toContain('2024-');
    }

    const multiSeedPlan = generateSchema(
      { schema: { name: 'person.firstName' }, options: { seed: [12, 34, 56] } },
      { catalog, now: fixedRef },
    );
    expect(multiSeedPlan.ok).toBe(true);
    if (multiSeedPlan.ok) {
      const a = engine.executeSchema(multiSeedPlan.value);
      const b = engine.executeSchema(multiSeedPlan.value);
      expect(a).toEqual(b);
      expect(a).toEqual({ ok: true, value: [{ name: 'Charlie' }] });
    }

    const localePlan = generateSchema(
      {
        schema: { name: 'person.firstName', airline: 'airline.airline' },
        options: { localeChain: ['ja'], seed: 12345 },
      },
      { catalog, now: fixedRef },
    );
    expect(localePlan.ok).toBe(true);
    if (localePlan.ok) {
      expect(engine.executeSchema(localePlan.value)).toEqual({
        ok: true,
        value: [{ name: '和也', airline: { name: 'Asiana Airlines', iataCode: 'OZ' } }],
      });
    }

    const batchCapPlan = generateSchema(
      { schema: { a: 'person.firstName', b: 'word.noun' }, options: { count: 2, seed: 12345 } },
      { catalog, now: fixedRef, maxNodes: 5 },
    );
    expect(batchCapPlan.ok).toBe(true);
    if (batchCapPlan.ok) {
      expect(engine.executeSchema(batchCapPlan.value)).toEqual({
        ok: false,
        error: {
          kind: 'max_nodes_exceeded',
          maxNodes: 5,
          message: 'Schema expansion exceeds maximum resolved nodes (5).',
        },
      });
    }
  });

  it('I1 & I2 schema isolation property: interleaved schema executions with varied seeds, locales, refDates, and counts never perturb a seeded schema plan', async () => {
    const engine = createFakerEngine();
    const catalog = engine.getCatalog();
    const fixedRef = (): Date => new Date('2026-01-05T09:00:00.000Z');

    const targetSchema = {
      first: 'person.firstName',
      email: '{{first}}@acme.io',
      tags: { $repeat: { min: 1, max: 3 }, $item: 'word.noun' },
      createdAt: 'date.past',
    };

    const seedArb = fc.oneof(
      fc.integer({ min: 1, max: 100_000 }),
      fc.array(fc.integer({ min: 1, max: 100_000 }), { minLength: 1, maxLength: 3 }),
    );
    const localeArb = fc.constantFrom<readonly string[]>(['en'], ['de'], ['ja'], ['de_CH', 'de']);
    const refDateArb = fc.constantFrom(
      '2024-06-01T00:00:00.000Z',
      '2025-01-01T00:00:00.000Z',
      '2026-01-05T09:00:00.000Z',
    );

    await fc.assert(
      fc.property(
        seedArb,
        seedArb,
        localeArb,
        localeArb,
        refDateArb,
        refDateArb,
        fc.integer({ min: 1, max: 3 }),
        (seedA, seedB, localeA, localeB, refA, refB, countA) => {
          const planA = generateSchema(
            { schema: targetSchema, options: { seed: seedA, localeChain: localeA, refDate: refA, count: countA } },
            { catalog, now: fixedRef },
          );
          const planB = generateSchema(
            { schema: targetSchema, options: { seed: seedB, localeChain: localeB, refDate: refB, count: 2 } },
            { catalog, now: fixedRef },
          );
          expect(planA.ok).toBe(true);
          expect(planB.ok).toBe(true);
          if (!planA.ok || !planB.ok) return;

          const firstA = engine.executeSchema(planA.value);
          engine.executeSchema(planB.value);
          const secondA = engine.executeSchema(planA.value);
          expect(secondA).toEqual(firstA);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('SG-20, SG-21 & I3 schema batch serialization property: multi-record schema batches with nested objects, arrays, Dates, and BigInts serialize cleanly across JSON, NDJSON, and CSV', async () => {
    const engine = createFakerEngine();
    const catalog = engine.getCatalog();
    const fixedRef = (): Date => new Date('2026-01-05T09:00:00.000Z');

    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 5 }),
        fc.integer({ min: 1, max: 100_000 }),
        fc.integer({ min: 0, max: 3 }),
        (count, seed, tagCount) => {
          const planned = generateSchema(
            {
              schema: {
                name: 'person.firstName',
                createdAt: 'date.past',
                bigId: 'number.bigInt',
                tags: { $repeat: tagCount, $item: 'word.noun' },
                meta: { airline: 'airline.airline', refName: '{{name}}' },
              },
              options: { count, seed },
            },
            { catalog, now: fixedRef },
          );
          expect(planned.ok).toBe(true);
          if (!planned.ok) return;

          const executed = engine.executeSchema(planned.value);
          expect(executed.ok).toBe(true);
          if (!executed.ok) return;

          const jsonStr = serializedOutput(executed.value, 'json');
          const parsedJson: unknown = JSON.parse(jsonStr);
          if (count === 1) {
            expect(Array.isArray(parsedJson)).toBe(false);
          } else {
            expect(Array.isArray(parsedJson)).toBe(true);
            if (Array.isArray(parsedJson)) expect(parsedJson).toHaveLength(count);
          }

          const ndjsonLines = serializedOutput(executed.value, 'ndjson').split('\n');
          expect(ndjsonLines).toHaveLength(count);
          for (const line of ndjsonLines) {
            expect(() => JSON.parse(line)).not.toThrow();
          }

          const csvStr = serializedOutput(executed.value, 'csv');
          expect(csvStr).not.toContain('[object Object]');
          expect(csvStr.split('\n')[0]).toBe('name,createdAt,bigId,tags,meta');
        },
      ),
      { numRuns: 100 },
    );
  });
});
