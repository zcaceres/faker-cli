import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { LocaleCode, MethodPath } from '../shared/types.ts';
import type { Catalog } from './nouns.ts';
import { generate } from './verbs.ts';

const sampleCatalog: Catalog = {
  modules: {
    airline: ['airline'],
    datatype: ['boolean'],
    date: ['past'],
    helpers: ['arrayElement', 'fake', 'fromRegExp', 'uniqueArray'],
    number: ['bigInt', 'int'],
    person: ['firstName', 'fullName'],
  },
  excludedHelpers: ['maybe', 'multiple'],
  locales: ['base', 'de', 'de_CH', 'en', 'fr', 'ja'],
};

const fixedNow = (): Date => new Date('2025-01-01T00:00:00.000Z');

describe('generate verb (VG-1, VG-10, VG-11)', () => {
  it('plans a zero-argument generation request anchored to Clock with default en/base fallback', () => {
    const result = generate({ methodPath: 'person.firstName' }, { catalog: sampleCatalog, now: fixedNow });

    expect(result).toEqual({
      ok: true,
      value: {
        module: 'person',
        method: 'firstName',
        methodPath: MethodPath('person.firstName'),
        args: [],
        count: 1,
        localeChain: [LocaleCode('en'), LocaleCode('base')],
        refDate: new Date('2025-01-01T00:00:00.000Z'),
        format: 'json',
      },
    });
  });

  it('rejects malformed method paths without two non-empty segments (VG-1)', () => {
    for (const invalid of ['person', 'a.b.c', '.firstName', 'person.', '']) {
      const result = generate({ methodPath: invalid }, { catalog: sampleCatalog, now: fixedNow });
      expect(result).toEqual({
        ok: false,
        error: {
          kind: 'invalid_method_path',
          path: invalid,
          message: `Invalid method path "${invalid}". Expected format: module.method (e.g. person.firstName)`,
        },
      });
    }
  });

  it('rejects unknown modules including Object prototype property names (VG-1)', () => {
    for (const mod of ['unknown', 'toString', 'constructor']) {
      const result = generate({ methodPath: `${mod}.firstName` }, { catalog: sampleCatalog, now: fixedNow });
      expect(result).toEqual({
        ok: false,
        error: {
          kind: 'unknown_module',
          module: mod,
          message: `Unknown module "${mod}".`,
        },
      });
    }
  });

  it('rejects unknown methods on a valid module (VG-1)', () => {
    const result = generate({ methodPath: 'person.notAMethod' }, { catalog: sampleCatalog, now: fixedNow });

    expect(result).toEqual({
      ok: false,
      error: {
        kind: 'unknown_method',
        module: 'person',
        method: 'notAMethod',
        message: 'Unknown method "person.notAMethod".',
      },
    });
  });

  it('rejects excluded callback-only helpers with a dedicated refusal (VG-1, D10)', () => {
    for (const helper of ['multiple', 'maybe']) {
      const result = generate({ methodPath: `helpers.${helper}` }, { catalog: sampleCatalog, now: fixedNow });
      expect(result).toEqual({
        ok: false,
        error: {
          kind: 'excluded_helper',
          method: helper,
          message: `Method "helpers.${helper}" requires a callback function and is not callable.`,
        },
      });
    }
  });

  it('VG-1 property: arbitrary and catalog-derived methodPath strings classify cleanly without throwing', async () => {
    const validModules = Object.keys(sampleCatalog.modules);
    const catalogPairs = validModules.flatMap((mod) =>
      (sampleCatalog.modules[mod] ?? []).map((meth) => `${mod}.${meth}`),
    );
    const excludedPaths = sampleCatalog.excludedHelpers.map((helper) => `helpers.${helper}`);
    const pathArb = fc.oneof(
      fc.constantFrom(...catalogPairs),
      fc.constantFrom(...excludedPaths),
      fc
        .tuple(fc.constantFrom(...validModules), fc.string({ minLength: 1, maxLength: 12 }))
        .map(([m, f]) => `${m}.${f}`),
      fc.string(),
    );

    await fc.assert(
      fc.property(pathArb, (rawPath) => {
        const result = generate({ methodPath: rawPath }, { catalog: sampleCatalog, now: fixedNow });
        const parts = rawPath.split('.');
        const isTwoNonEmpty = parts.length === 2 && Boolean(parts[0]) && Boolean(parts[1]);
        if (!isTwoNonEmpty) {
          expect(result.ok).toBe(false);
          if (!result.ok) expect(result.error.kind).toBe('invalid_method_path');
          return;
        }
        const [mod, meth] = parts;
        if (mod === undefined || meth === undefined) return;
        if (!Object.hasOwn(sampleCatalog.modules, mod)) {
          expect(result.ok).toBe(false);
          if (!result.ok) expect(result.error.kind).toBe('unknown_module');
          return;
        }
        if (mod === 'helpers' && sampleCatalog.excludedHelpers.includes(meth)) {
          expect(result.ok).toBe(false);
          if (!result.ok) expect(result.error.kind).toBe('excluded_helper');
          return;
        }
        const methods = sampleCatalog.modules[mod] ?? [];
        if (!methods.includes(meth)) {
          expect(result.ok).toBe(false);
          if (!result.ok) expect(result.error.kind).toBe('unknown_method');
          return;
        }
        if (mod === 'helpers' && meth === 'uniqueArray') {
          expect(result.ok).toBe(false);
          if (!result.ok) expect(result.error.kind).toBe('invalid_arguments');
          return;
        }
        expect(result.ok).toBe(true);
      }),
      { numRuns: 150 },
    );
  });

  it('preserves single and multiple positional arguments on the returned plan (VG-12, D5)', () => {
    const result = generate(
      { methodPath: 'helpers.arrayElement', args: [['cat', 'dog'], 2] },
      { catalog: sampleCatalog, now: fixedNow },
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.args).toEqual([['cat', 'dog'], 2]);
    }
  });

  it('accepts helpers.uniqueArray when first argument is a JSON array and refuses missing or non-array first argument (VG-2, D10)', () => {
    const valid = generate(
      { methodPath: 'helpers.uniqueArray', args: [['red', 'green', 'blue'], 2] },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.value.args).toEqual([['red', 'green', 'blue'], 2]);
    }

    const invalidCases: readonly (readonly unknown[] | undefined)[] = [
      undefined,
      [],
      ['not-an-array', 2],
      [{ a: 1 }, 2],
      [42],
      [null],
    ];
    for (const args of invalidCases) {
      const request =
        args === undefined ? { methodPath: 'helpers.uniqueArray' } : { methodPath: 'helpers.uniqueArray', args };
      const result = generate(request, { catalog: sampleCatalog, now: fixedNow });
      expect(result).toEqual({
        ok: false,
        error: {
          kind: 'invalid_arguments',
          methodPath: MethodPath('helpers.uniqueArray'),
          message: 'Method "helpers.uniqueArray" requires a JSON array as its first argument.',
        },
      });
    }
  });

  it('VG-2 property: helpers.uniqueArray accepts iff args[0] is an array', async () => {
    await fc.assert(
      fc.property(fc.array(fc.jsonValue(), { maxLength: 4 }), (args) => {
        const result = generate({ methodPath: 'helpers.uniqueArray', args }, { catalog: sampleCatalog, now: fixedNow });
        if (args.length > 0 && Array.isArray(args[0])) {
          expect(result.ok).toBe(true);
          if (result.ok) expect(result.value.args).toEqual(args);
        } else {
          expect(result.ok).toBe(false);
          if (!result.ok) expect(result.error.kind).toBe('invalid_arguments');
        }
      }),
      { numRuns: 150 },
    );
  });

  it('validates single-integer and multi-integer seeds and rejects invalid seeds (VG-4, VG-8, D13)', () => {
    const single = generate(
      { methodPath: 'person.firstName', options: { seed: 42 } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(single.ok).toBe(true);
    if (single.ok) expect(single.value.seed).toBe(42);

    const zero = generate(
      { methodPath: 'person.firstName', options: { seed: 0 } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(zero.ok).toBe(true);
    if (zero.ok) expect(zero.value.seed).toBe(0);

    const negative = generate(
      { methodPath: 'person.firstName', options: { seed: -42 } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(negative.ok).toBe(true);
    if (negative.ok) expect(negative.value.seed).toBe(-42);

    const multi = generate(
      { methodPath: 'person.firstName', options: { seed: [12, 34, 56] } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(multi.ok).toBe(true);
    if (multi.ok) expect(multi.value.seed).toEqual([12, 34, 56]);

    for (const [badSeed, label] of [
      [1.5, '1.5'],
      [Number.NaN, 'NaN'],
      [Number.POSITIVE_INFINITY, 'Infinity'],
      [Number.MAX_SAFE_INTEGER + 1, String(Number.MAX_SAFE_INTEGER + 1)],
      [[], '[]'],
      [[12, 1.5], '1.5'],
      [[12, Number.MAX_SAFE_INTEGER + 1], String(Number.MAX_SAFE_INTEGER + 1)],
    ] as const) {
      const result = generate(
        { methodPath: 'person.firstName', options: { seed: badSeed } },
        { catalog: sampleCatalog, now: fixedNow },
      );
      expect(result).toEqual({
        ok: false,
        error: {
          kind: 'invalid_seed',
          value: badSeed,
          message: `Invalid seed "${label}". Seed must be a safe integer or a non-empty list of safe integers.`,
        },
      });
    }
  });

  it('resolves ordered locale chains with deduplicated en and base fallbacks and rejects invalid chains (VG-5, VG-9, D12)', () => {
    const chain = generate(
      { methodPath: 'person.firstName', options: { localeChain: ['de_CH', 'de'] } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(chain.ok).toBe(true);
    if (chain.ok) {
      expect(chain.value.localeChain).toEqual([
        LocaleCode('de_CH'),
        LocaleCode('de'),
        LocaleCode('en'),
        LocaleCode('base'),
      ]);
    }

    const dedup = generate(
      { methodPath: 'person.firstName', options: { localeChain: ['en', 'de', 'en', 'base'] } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(dedup.ok).toBe(true);
    if (dedup.ok) {
      expect(dedup.value.localeChain).toEqual([LocaleCode('en'), LocaleCode('de'), LocaleCode('base')]);
    }

    const empty = generate(
      { methodPath: 'person.firstName', options: { localeChain: [] } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(empty).toEqual({
      ok: false,
      error: {
        kind: 'invalid_locale_chain',
        locales: [],
        message: 'Invalid locale chain. Locale chain must contain at least one locale code.',
      },
    });

    const unknown = generate(
      { methodPath: 'person.firstName', options: { localeChain: ['de', 'xx_FAKE'] } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(unknown).toEqual({
      ok: false,
      error: {
        kind: 'invalid_locale_chain',
        locales: ['de', 'xx_FAKE'],
        message: 'Unknown locale "xx_FAKE".',
      },
    });
  });

  it('validates explicit ISO 8601 reference dates and rejects malformed or calendar-invalid dates (VG-6, VG-10, D5)', () => {
    const iso = generate(
      { methodPath: 'date.past', options: { refDate: '2024-02-29T12:30:00.000Z' } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(iso.ok).toBe(true);
    if (iso.ok) expect(iso.value.refDate).toEqual(new Date('2024-02-29T12:30:00.000Z'));

    const dateOnly = generate(
      { methodPath: 'date.past', options: { refDate: '2025-06-15' } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(dateOnly.ok).toBe(true);
    if (dateOnly.ok) expect(dateOnly.value.refDate).toEqual(new Date('2025-06-15'));

    const earlyYear = generate(
      { methodPath: 'date.past', options: { refDate: '0050-01-01T00:00:00Z' } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(earlyYear.ok).toBe(true);
    if (earlyYear.ok) expect(earlyYear.value.refDate).toEqual(new Date('0050-01-01T00:00:00Z'));

    const withOffset = generate(
      { methodPath: 'date.past', options: { refDate: '2025-01-01T02:00:00+02:00' } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(withOffset.ok).toBe(true);
    if (withOffset.ok) expect(withOffset.value.refDate).toEqual(new Date('2025-01-01T00:00:00.000Z'));

    const invalidDateObj = generate(
      { methodPath: 'date.past', options: { refDate: new Date('invalid') } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(invalidDateObj.ok).toBe(false);
    if (!invalidDateObj.ok) expect(invalidDateObj.error.kind).toBe('invalid_ref_date');

    const dateObj = new Date('2025-03-10T00:00:00.000Z');
    const fromDate = generate(
      { methodPath: 'date.past', options: { refDate: dateObj } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(fromDate.ok).toBe(true);
    if (fromDate.ok) {
      dateObj.setFullYear(1999);
      expect(fromDate.value.refDate).toEqual(new Date('2025-03-10T00:00:00.000Z'));
    }

    for (const badDate of [
      'not-a-date',
      '2025-02-30',
      '2025-02-29',
      '2025-13-01',
      '01/01/2025',
      '2025-01-01T25:00:00Z',
      '2025-01-01T00:00:00+25:00',
      '2025-01-01T12:00:00',
    ]) {
      const result = generate(
        { methodPath: 'date.past', options: { refDate: badDate } },
        { catalog: sampleCatalog, now: fixedNow },
      );
      expect(result).toEqual({
        ok: false,
        error: {
          kind: 'invalid_ref_date',
          value: badDate,
          message: `Invalid reference date "${badDate}". Expected ISO 8601 format (e.g. 2025-01-01T00:00:00.000Z).`,
        },
      });
    }
  });

  it('D12 property: any non-empty valid locale subset preserves order, deduplicates, and includes en and base', async () => {
    const localeArb = fc.array(fc.constantFrom(...sampleCatalog.locales), { minLength: 1, maxLength: 6 });

    await fc.assert(
      fc.property(localeArb, (locales) => {
        const result = generate(
          { methodPath: 'person.firstName', options: { localeChain: locales } },
          { catalog: sampleCatalog, now: fixedNow },
        );
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const resolved = result.value.localeChain.map((code) => String(code));
        const uniqueInput = [...new Set(locales)];
        expect(resolved.slice(0, uniqueInput.length)).toEqual(uniqueInput);
        expect(new Set(resolved).size).toBe(resolved.length);
        expect(resolved).toContain('en');
        expect(resolved).toContain('base');
      }),
      { numRuns: 150 },
    );
  });

  it('D13 property: safe integers and non-empty safe integer lists succeed while floats, unsafe integers, and empty arrays fail', async () => {
    const validSeedArb = fc.oneof(fc.integer(), fc.array(fc.integer(), { minLength: 1, maxLength: 5 }));
    await fc.assert(
      fc.property(validSeedArb, (seed) => {
        const result = generate(
          { methodPath: 'person.firstName', options: { seed } },
          { catalog: sampleCatalog, now: fixedNow },
        );
        expect(result.ok).toBe(true);
        if (result.ok) expect(result.value.seed).toEqual(seed);
      }),
      { numRuns: 150 },
    );

    const invalidNumberArb = fc.oneof(
      fc.double({ noNaN: true, noDefaultInfinity: true }).filter((n) => !Number.isSafeInteger(n)),
      fc.constantFrom(Number.MAX_SAFE_INTEGER + 1, Number.MIN_SAFE_INTEGER - 1, Number.NaN, Number.POSITIVE_INFINITY),
    );
    await fc.assert(
      fc.property(invalidNumberArb, (badSeed) => {
        const result = generate(
          { methodPath: 'person.firstName', options: { seed: badSeed } },
          { catalog: sampleCatalog, now: fixedNow },
        );
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.kind).toBe('invalid_seed');
      }),
      { numRuns: 100 },
    );
  });

  it('VG-6 & VG-10 property: ISO 8601 calendar dates across years 0000-9999 round-trip cleanly without rollover', async () => {
    const pad = (n: number, len: number): string => String(n).padStart(len, '0');
    const calendarDateArb = fc
      .record({
        year: fc.oneof(fc.integer({ min: 0, max: 99 }), fc.integer({ min: 100, max: 9999 })),
        month: fc.integer({ min: 1, max: 12 }),
        day: fc.integer({ min: 1, max: 28 }),
        hour: fc.integer({ min: 0, max: 23 }),
        minute: fc.integer({ min: 0, max: 59 }),
        second: fc.integer({ min: 0, max: 59 }),
      })
      .map(
        ({ year, month, day, hour, minute, second }) =>
          `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}T${pad(hour, 2)}:${pad(minute, 2)}:${pad(second, 2)}.000Z`,
      );

    await fc.assert(
      fc.property(calendarDateArb, (iso) => {
        const result = generate(
          { methodPath: 'date.past', options: { refDate: iso } },
          { catalog: sampleCatalog, now: fixedNow },
        );
        expect(result.ok).toBe(true);
        if (result.ok) expect(result.value.refDate.toISOString()).toBe(iso);
      }),
      { numRuns: 150 },
    );
  });

  it('validates batch count against active maxCount and rejects invalid or over-cap counts (VG-3, D9, I7)', () => {
    const valid = generate(
      { methodPath: 'person.firstName', options: { count: 10 } },
      { catalog: sampleCatalog, now: fixedNow, maxCount: 10 },
    );
    expect(valid.ok).toBe(true);
    if (valid.ok) expect(valid.value.count).toBe(10);

    const overCap = generate(
      { methodPath: 'person.firstName', options: { count: 11 } },
      { catalog: sampleCatalog, now: fixedNow, maxCount: 10 },
    );
    expect(overCap).toEqual({
      ok: false,
      error: {
        kind: 'invalid_count',
        value: 11,
        maxCount: 10,
        message: 'Count 11 exceeds maximum allowed (10).',
      },
    });

    for (const [badCount, label] of [
      [0, '0'],
      [-3, '-3'],
      [2.5, '2.5'],
      [Number.NaN, 'NaN'],
      [Number.POSITIVE_INFINITY, 'Infinity'],
    ] as const) {
      const result = generate(
        { methodPath: 'person.firstName', options: { count: badCount } },
        { catalog: sampleCatalog, now: fixedNow, maxCount: 10 },
      );
      expect(result).toEqual({
        ok: false,
        error: {
          kind: 'invalid_count',
          value: badCount,
          maxCount: 10,
          message: `Invalid count "${label}". Count must be a positive integer.`,
        },
      });
    }
  });

  it('validates supported output formats and rejects unknown formats (VG-7, D2, D3)', () => {
    for (const fmt of ['json', 'ndjson', 'csv'] as const) {
      const result = generate(
        { methodPath: 'person.firstName', options: { format: fmt } },
        { catalog: sampleCatalog, now: fixedNow },
      );
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value.format).toBe(fmt);
    }

    const bad = generate(
      { methodPath: 'person.firstName', options: { format: 'yaml' } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(bad).toEqual({
      ok: false,
      error: {
        kind: 'invalid_format',
        value: 'yaml',
        message: 'Unknown format "yaml". Available: json, ndjson, csv.',
      },
    });
  });

  it('rejects invalid programmatic context.maxCount even when options.count is omitted (I7, D9)', () => {
    for (const badMax of [0, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      const omitted = generate(
        { methodPath: 'person.firstName' },
        { catalog: sampleCatalog, now: fixedNow, maxCount: badMax },
      );
      expect(omitted.ok).toBe(false);
      if (!omitted.ok) expect(omitted.error.kind).toBe('invalid_count');

      const explicit = generate(
        { methodPath: 'person.firstName', options: { count: 1 } },
        { catalog: sampleCatalog, now: fixedNow, maxCount: badMax },
      );
      expect(explicit.ok).toBe(false);
      if (!explicit.ok) expect(explicit.error.kind).toBe('invalid_count');
    }
  });

  it('I7 property: count succeeds iff maxCount is a positive safe integer and effective count is a safe integer in [1, maxCount]', async () => {
    const capArb = fc.oneof(
      fc.integer({ min: -5, max: 100_000 }),
      fc.constantFrom(0, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY),
    );
    const countArb = fc.oneof(
      fc.constant(undefined),
      fc.integer({ min: -50, max: 150_000 }),
      fc.double({ noNaN: true, noDefaultInfinity: true }),
    );

    await fc.assert(
      fc.property(capArb, countArb, (maxCount, count) => {
        const request =
          count === undefined
            ? { methodPath: 'person.firstName' }
            : { methodPath: 'person.firstName', options: { count } };
        const result = generate(request, { catalog: sampleCatalog, now: fixedNow, maxCount });
        const effectiveCount = count ?? 1;
        const validCap = Number.isSafeInteger(maxCount) && maxCount >= 1;
        const expectedValid =
          validCap && Number.isSafeInteger(effectiveCount) && effectiveCount >= 1 && effectiveCount <= maxCount;
        expect(result.ok).toBe(expectedValid);
        if (result.ok) {
          expect(result.value.count).toBe(effectiveCount);
        } else {
          expect(result.error.kind).toBe('invalid_count');
        }
      }),
      { numRuns: 150 },
    );
  });
});
