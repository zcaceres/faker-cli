import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { GenerationPlan, LocaleChain, Seed } from '../../generation/nouns.ts';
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
});
