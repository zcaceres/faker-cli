import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { LocaleCode, MethodPath } from '../shared/types.ts';
import type { Catalog } from './nouns.ts';
import { generate, generateSchema } from './verbs.ts';

const sampleCatalog: Catalog = {
  modules: {
    airline: ['airline'],
    datatype: ['boolean'],
    date: ['between', 'past'],
    helpers: ['arrayElement', 'arrayElements', 'fake', 'fromRegExp', 'uniqueArray'],
    internet: ['email'],
    number: ['bigInt', 'int'],
    person: ['firstName', 'fullName', 'lastName'],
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

describe('generateSchema verb (SG-1, SG-10, SG-11, SG-12, D4, D10, D16)', () => {
  it('plans recursive objects, arrays, root method strings, and pass-through literals with Clock default (SG-10, SG-11)', () => {
    const result = generateSchema(
      {
        schema: {
          name: 'person.firstName',
          nested: { createdAt: 'date.past', label: 'hello.world', org: 'Acme (US)', $id: 'https://example.com' },
          tags: ['person.fullName', 42, true, null],
        },
      },
      { catalog: sampleCatalog, now: fixedNow },
    );

    expect(result).toEqual({
      ok: true,
      value: {
        root: {
          kind: 'object',
          entries: [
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
            [
              'nested',
              {
                kind: 'object',
                entries: [
                  [
                    'createdAt',
                    {
                      kind: 'method_call',
                      module: 'date',
                      method: 'past',
                      methodPath: MethodPath('date.past'),
                      args: [],
                    },
                  ],
                  ['label', { kind: 'literal', value: 'hello.world' }],
                  ['org', { kind: 'literal', value: 'Acme (US)' }],
                  ['$id', { kind: 'literal', value: 'https://example.com' }],
                ],
              },
            ],
            [
              'tags',
              {
                kind: 'array',
                items: [
                  {
                    kind: 'method_call',
                    module: 'person',
                    method: 'fullName',
                    methodPath: MethodPath('person.fullName'),
                    args: [],
                  },
                  { kind: 'literal', value: 42 },
                  { kind: 'literal', value: true },
                  { kind: 'literal', value: null },
                ],
              },
            ],
          ],
        },
        count: 1,
        localeChain: [LocaleCode('en'), LocaleCode('base')],
        refDate: new Date('2025-01-01T00:00:00.000Z'),
        format: 'json',
        maxNodes: 1_000_000,
      },
    });
  });

  it('accepts bare root method strings, arrays, and primitive literals (SG-11, D16)', () => {
    const bareMethod = generateSchema({ schema: 'person.firstName' }, { catalog: sampleCatalog, now: fixedNow });
    expect(bareMethod.ok).toBe(true);
    if (bareMethod.ok) {
      expect(bareMethod.value.root).toEqual({
        kind: 'method_call',
        module: 'person',
        method: 'firstName',
        methodPath: MethodPath('person.firstName'),
        args: [],
      });
    }

    for (const primitive of [42, true, false, null, 'plain text']) {
      const planned = generateSchema({ schema: primitive }, { catalog: sampleCatalog, now: fixedNow });
      expect(planned.ok).toBe(true);
      if (planned.ok) expect(planned.value.root).toEqual({ kind: 'literal', value: primitive });
    }
  });

  it('unescapes backslash-escaped known-module literals including multiline strings while leaving non-matching backslashes untouched (SG-12, D16)', () => {
    const result = generateSchema(
      {
        schema: {
          single: '\\person.firstName',
          double: '\\\\person.firstName',
          triple: '\\\\\\date.past',
          multilineLf: '\\person.firstName\nsecondLine',
          multilineCr: '\\person.firstName\rbar',
          windowsPath: 'C:\\Users\\alice',
          unknownDotted: '\\hello.world',
        },
      },
      { catalog: sampleCatalog, now: fixedNow },
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.root).toEqual({
        kind: 'object',
        entries: [
          ['single', { kind: 'literal', value: 'person.firstName' }],
          ['double', { kind: 'literal', value: '\\person.firstName' }],
          ['triple', { kind: 'literal', value: '\\\\date.past' }],
          ['multilineLf', { kind: 'literal', value: 'person.firstName\nsecondLine' }],
          ['multilineCr', { kind: 'literal', value: 'person.firstName\rbar' }],
          ['windowsPath', { kind: 'literal', value: 'C:\\Users\\alice' }],
          ['unknownDotted', { kind: 'literal', value: '\\hello.world' }],
        ],
      });
    }
  });

  it('rejects unknown methods, malformed known-module paths, and excluded helpers at root and nested paths (SG-1, D3, D4, D10)', () => {
    expect(generateSchema({ schema: 'person.notAMethod' }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
      ok: false,
      error: {
        kind: 'unknown_method',
        module: 'person',
        method: 'notAMethod',
        message: 'Unknown method "person.notAMethod".',
      },
    });

    expect(
      generateSchema({ schema: { user: { name: 'person.notAMethod' } } }, { catalog: sampleCatalog, now: fixedNow }),
    ).toEqual({
      ok: false,
      error: {
        kind: 'unknown_method',
        module: 'person',
        method: 'notAMethod',
        message: 'Unknown method "person.notAMethod" at "user.name".',
      },
    });

    expect(
      generateSchema(
        { schema: { tags: ['person.firstName', 'person.first.name'] } },
        { catalog: sampleCatalog, now: fixedNow },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_method_path',
        path: 'person.first.name',
        message:
          'Invalid method path "person.first.name" at "tags[1]". Expected format: module.method (e.g. person.firstName)',
      },
    });

    expect(generateSchema({ schema: { name: 'person.' } }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
      ok: false,
      error: {
        kind: 'invalid_method_path',
        path: 'person.',
        message: 'Invalid method path "person." at "name". Expected format: module.method (e.g. person.firstName)',
      },
    });

    expect(
      generateSchema({ schema: { items: 'helpers.multiple' } }, { catalog: sampleCatalog, now: fixedNow }),
    ).toEqual({
      ok: false,
      error: {
        kind: 'excluded_helper',
        method: 'multiple',
        message: 'Method "helpers.multiple" at "items" requires a callback function and is not callable.',
      },
    });

    expect(generateSchema({ schema: 'helpers.maybe' }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
      ok: false,
      error: {
        kind: 'excluded_helper',
        method: 'maybe',
        message: 'Method "helpers.maybe" requires a callback function and is not callable.',
      },
    });

    expect(generateSchema({ schema: 'helpers.uniqueArray' }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
      ok: false,
      error: {
        kind: 'invalid_arguments',
        methodPath: MethodPath('helpers.uniqueArray'),
        message: 'Method "helpers.uniqueArray" requires a JSON array as its first argument.',
      },
    });

    expect(
      generateSchema({ schema: { items: 'helpers.uniqueArray' } }, { catalog: sampleCatalog, now: fixedNow }),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_arguments',
        methodPath: MethodPath('helpers.uniqueArray'),
        message: 'Method "helpers.uniqueArray" at "items" requires a JSON array as its first argument.',
      },
    });
  });

  it('sanitizes CR and LF characters in schema refusal messages so errors remain single-line (SG-1, D3, I4)', () => {
    const multilineValue = generateSchema(
      { schema: { bad: 'person.firstName\nsecondLine' } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(multilineValue).toEqual({
      ok: false,
      error: {
        kind: 'unknown_method',
        module: 'person',
        method: 'firstName\nsecondLine',
        message: 'Unknown method "person.firstName\\nsecondLine" at "bad".',
      },
    });

    const multilineKey = generateSchema(
      { schema: { 'k1\r\nk2': 'person.notAMethod' } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(multilineKey).toEqual({
      ok: false,
      error: {
        kind: 'unknown_method',
        module: 'person',
        method: 'notAMethod',
        message: 'Unknown method "person.notAMethod" at "k1\\r\\nk2".',
      },
    });
  });

  it('rejects non-JSON-compatible programmatic values anywhere in a schema template (SG-1, D3, D16, D22, I1)', () => {
    class CustomBox {
      readonly value = 1;
    }
    const nonJsonValues: readonly unknown[] = [
      undefined,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      123n,
      () => 'hi',
      Symbol('s'),
      new Date('2025-01-01T00:00:00.000Z'),
      new Map(),
      new Set(),
      /abc/,
      new CustomBox(),
    ];

    for (const bad of nonJsonValues) {
      const atRoot = generateSchema({ schema: bad }, { catalog: sampleCatalog, now: fixedNow });
      expect(atRoot).toEqual({
        ok: false,
        error: {
          kind: 'invalid_schema',
          message: 'Invalid schema value. Schema templates must contain only JSON-compatible values.',
        },
      });

      const nested = generateSchema({ schema: { nested: [bad] } }, { catalog: sampleCatalog, now: fixedNow });
      expect(nested).toEqual({
        ok: false,
        error: {
          kind: 'invalid_schema',
          message: 'Invalid schema value at "nested[0]". Schema templates must contain only JSON-compatible values.',
        },
      });

      const nullProto: Record<string, unknown> = Object.create(null);
      nullProto.field = bad;
      const inNullProto = generateSchema({ schema: nullProto }, { catalog: sampleCatalog, now: fixedNow });
      expect(inNullProto).toEqual({
        ok: false,
        error: {
          kind: 'invalid_schema',
          message: 'Invalid schema value at "field". Schema templates must contain only JSON-compatible values.',
        },
      });
    }

    const withSymbolKey = { [Symbol('k')]: 'person.firstName', a: 1 };
    expect(generateSchema({ schema: withSymbolKey }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Invalid schema value. Schema templates must contain only JSON-compatible values.',
      },
    });

    expect(generateSchema({ schema: { nested: withSymbolKey } }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Invalid schema value at "nested". Schema templates must contain only JSON-compatible values.',
      },
    });

    class SubArray extends Array<unknown> {}
    const subArray = new SubArray();
    subArray.push(1, 2);
    const symbolArray = Object.assign([1, 2], { [Symbol('k')]: 'bad' });
    const expandoArray = Object.assign([1, 2], { extra: () => 'fn' });

    for (const badArr of [subArray, symbolArray, expandoArray]) {
      expect(generateSchema({ schema: badArr }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
        ok: false,
        error: {
          kind: 'invalid_schema',
          message: 'Invalid schema value. Schema templates must contain only JSON-compatible values.',
        },
      });
      expect(generateSchema({ schema: { items: badArr } }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
        ok: false,
        error: {
          kind: 'invalid_schema',
          message: 'Invalid schema value at "items". Schema templates must contain only JSON-compatible values.',
        },
      });
    }
  });

  it('D22 property: non-JSON values injected at arbitrary object or array nesting depths always fail fast with invalid_schema', async () => {
    class SubArray extends Array<unknown> {}
    const propSubArray = new SubArray();
    propSubArray.push(1);
    const nonJsonLeafArb = fc.constantFrom<unknown>(
      undefined,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      123n,
      () => 'fn',
      Symbol('s'),
      new Date('2025-01-01T00:00:00.000Z'),
      new Map(),
      new Set(),
      /re/,
      propSubArray,
      Object.assign([1], { extra: 1 }),
      { [Symbol('k')]: 1 },
    );

    const stepArb = fc.oneof(
      fc.constant({ kind: 'array' as const }),
      fc
        .string({ minLength: 1, maxLength: 6 })
        .filter((k) => k !== '__proto__')
        .map((key) => ({ kind: 'object' as const, key })),
    );

    await fc.assert(
      fc.property(nonJsonLeafArb, fc.array(stepArb, { minLength: 0, maxLength: 5 }), (leaf, steps) => {
        let wrapped: unknown = leaf;
        for (let i = steps.length - 1; i >= 0; i--) {
          const step = steps[i];
          if (step === undefined) continue;
          wrapped = step.kind === 'array' ? ['ok', wrapped] : { safe: 1, [step.key]: wrapped };
        }
        const result = generateSchema({ schema: wrapped }, { catalog: sampleCatalog, now: fixedNow });
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error.kind).toBe('invalid_schema');
          expect(result.error.message).not.toMatch(/[\r\n]/);
        }

        const inCallArgs = generateSchema(
          { schema: { $call: 'number.int', $args: [wrapped] } },
          { catalog: sampleCatalog, now: fixedNow },
        );
        expect(inCallArgs.ok).toBe(false);
        if (!inCallArgs.ok) {
          expect(inCallArgs.error.kind).toBe('invalid_schema');
          expect(inCallArgs.error.message).not.toMatch(/[\r\n]/);
        }
      }),
      { numRuns: 150 },
    );
  });

  it('D3 & I4 property: refusal messages across generate and generateSchema never contain raw CR or LF characters', async () => {
    const multilineArb = fc
      .tuple(
        fc.string({ minLength: 1, maxLength: 6 }),
        fc.constantFrom('\n', '\r', '\r\n'),
        fc.string({ minLength: 1, maxLength: 6 }),
      )
      .map(([a, nl, b]) => `${a}${nl}${b}`);

    await fc.assert(
      fc.property(multilineArb, (raw) => {
        const braceSafe = raw.replace(/[{}]/g, 'x');
        const cases = [
          generate({ methodPath: raw }, { catalog: sampleCatalog, now: fixedNow }),
          generate({ methodPath: `${raw}.firstName` }, { catalog: sampleCatalog, now: fixedNow }),
          generate({ methodPath: `person.${raw}` }, { catalog: sampleCatalog, now: fixedNow }),
          generate(
            { methodPath: 'person.firstName', options: { format: raw } },
            { catalog: sampleCatalog, now: fixedNow },
          ),
          generate(
            { methodPath: 'person.firstName', options: { localeChain: [raw] } },
            { catalog: sampleCatalog, now: fixedNow },
          ),
          generate({ methodPath: 'date.past', options: { refDate: raw } }, { catalog: sampleCatalog, now: fixedNow }),
          generateSchema({ schema: { [raw]: `person.${raw}` } }, { catalog: sampleCatalog, now: fixedNow }),
          generateSchema({ schema: { [raw]: `number.int(${raw}x` } }, { catalog: sampleCatalog, now: fixedNow }),
          generateSchema({ schema: { [raw]: `number.int({bad ${raw}})` } }, { catalog: sampleCatalog, now: fixedNow }),
          generateSchema({ schema: { [raw]: { $call: 123 } } }, { catalog: sampleCatalog, now: fixedNow }),
          generateSchema({ schema: { [raw]: { $args: [1] } } }, { catalog: sampleCatalog, now: fixedNow }),
          generateSchema({ schema: { [raw]: { $call: `person.${raw}` } } }, { catalog: sampleCatalog, now: fixedNow }),
          generateSchema({ schema: { [raw]: `unknownMod.fn(${raw})` } }, { catalog: sampleCatalog, now: fixedNow }),
          generateSchema({ schema: { [raw]: { $repeat: 2 } } }, { catalog: sampleCatalog, now: fixedNow }),
          generateSchema(
            { schema: { [raw]: { $item: 'person.firstName' } } },
            { catalog: sampleCatalog, now: fixedNow },
          ),
          generateSchema(
            { schema: { [raw]: { $repeat: -1, $item: 'person.firstName' } } },
            { catalog: sampleCatalog, now: fixedNow },
          ),
          generateSchema(
            { schema: { [raw]: { a: { b: 1 } } } },
            { catalog: sampleCatalog, now: fixedNow, maxDepth: 2 },
          ),
          generateSchema({ schema: { [raw]: '{{}}' } }, { catalog: sampleCatalog, now: fixedNow }),
          generateSchema({ schema: { [raw]: `{{${braceSafe}` } }, { catalog: sampleCatalog, now: fixedNow }),
          generateSchema({ schema: { [raw]: `{{a${braceSafe}..b}}` } }, { catalog: sampleCatalog, now: fixedNow }),
          generateSchema({ schema: 'ok', options: { format: raw } }, { catalog: sampleCatalog, now: fixedNow }),
          generateSchema({ schema: 'ok', options: { localeChain: [raw] } }, { catalog: sampleCatalog, now: fixedNow }),
          generateSchema({ schema: 'ok', options: { refDate: raw } }, { catalog: sampleCatalog, now: fixedNow }),
        ];

        for (const res of cases) {
          expect(res.ok).toBe(false);
          if (!res.ok) {
            expect(res.error.message).not.toMatch(/[\r\n]/);
          }
        }
      }),
      { numRuns: 100 },
    );
  });

  it('does not treat Object prototype property prefixes like toString.foo as known modules (SG-11, D16)', () => {
    const result = generateSchema(
      { schema: { a: 'toString.foo', b: 'constructor.bar' } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.root).toEqual({
        kind: 'object',
        entries: [
          ['a', { kind: 'literal', value: 'toString.foo' }],
          ['b', { kind: 'literal', value: 'constructor.bar' }],
        ],
      });
    }
  });

  it('SG-12 property: prepending a backslash to any known-module string (including multiline and Unicode) always round-trips to a literal', async () => {
    const moduleArb = fc.constantFrom(...Object.keys(sampleCatalog.modules));
    const slashPrefixArb = fc.integer({ min: 0, max: 4 }).map((n) => '\\'.repeat(n));
    const restArb = fc
      .array(
        fc.oneof(fc.string({ minLength: 1, maxLength: 6 }), fc.constantFrom('\n', '\r', '\r\n', '\t', '日本語', '🚀')),
        { minLength: 0, maxLength: 5 },
      )
      .map((parts) => parts.join(''));

    await fc.assert(
      fc.property(slashPrefixArb, moduleArb, restArb, (slashes, mod, rest) => {
        const original = `${slashes}${mod}.${rest}`;
        const escaped = `\\${original}`;
        const result = generateSchema({ schema: escaped }, { catalog: sampleCatalog, now: fixedNow });
        expect(result.ok).toBe(true);
        if (result.ok) {
          expect(result.value.root).toEqual({ kind: 'literal', value: original });
        }
      }),
      { numRuns: 150 },
    );
  });

  it('SG-11 property: arbitrary literal-only JSON trees compile strictly to literal/container ASTs without failing', async () => {
    const knownModules = new Set(Object.keys(sampleCatalog.modules));
    const unknownCallRe = /^[A-Za-z_][A-Za-z0-9_]*\.[A-Za-z_][A-Za-z0-9_]*\(/;
    const safeLiteralStringArb = fc.string({ maxLength: 16 }).filter((s) => {
      if (s.includes('{{')) return false;
      const trimmed = s.replace(/^\\+/, '');
      if (unknownCallRe.test(trimmed)) return false;
      const dotIdx = trimmed.indexOf('.');
      if (dotIdx === -1) return true;
      return !knownModules.has(trimmed.slice(0, dotIdx));
    });

    const safeKeyArb = fc
      .string({ maxLength: 8 })
      .filter((k) => k !== '$call' && k !== '$args' && k !== '$repeat' && k !== '$item');

    const literalJsonArb: fc.Arbitrary<unknown> = fc.letrec((tie) => ({
      node: fc.oneof(
        { depthSize: 'small' },
        safeLiteralStringArb,
        fc.integer(),
        fc.boolean(),
        fc.constant(null),
        fc.array(tie('node'), { maxLength: 3 }),
        fc.dictionary(safeKeyArb, tie('node'), { maxKeys: 3 }),
      ),
    })).node;

    const reconstruct = (node: import('./nouns.ts').SchemaTemplateNode): unknown => {
      switch (node.kind) {
        case 'literal':
          return node.value;
        case 'method_call':
          throw new Error('Unexpected method_call in literal-only schema');
        case 'repeat':
          throw new Error('Unexpected repeat in literal-only schema');
        case 'reference':
        case 'template_string':
          throw new Error('Unexpected reference in literal-only schema');
        case 'array':
          return node.items.map(reconstruct);
        case 'object': {
          const out: Record<string, unknown> = {};
          for (const [key, child] of node.entries) {
            Object.defineProperty(out, key, {
              value: reconstruct(child),
              enumerable: true,
              writable: true,
              configurable: true,
            });
          }
          return out;
        }
      }
    };

    await fc.assert(
      fc.property(literalJsonArb, (input) => {
        const result = generateSchema({ schema: input }, { catalog: sampleCatalog, now: fixedNow });
        expect(result.ok).toBe(true);
        if (result.ok) {
          expect(reconstruct(result.value.root)).toEqual(input);
        }
      }),
      { numRuns: 150 },
    );
  });

  it('parses parenthesized single, multi-argument, empty-paren, and bare-string schema calls (SG-13, D5, D16)', () => {
    const result = generateSchema(
      {
        schema: {
          age: 'number.int({"min":18,"max":65})',
          picks: 'helpers.arrayElements(["cat","dog","mouse"], 2)',
          unique: 'helpers.uniqueArray(["a","b","c"], 2)',
          code: 'helpers.fromRegExp([A-Z]{5})',
          hyphenPattern: 'helpers.fromRegExp([A-Z]{2}-[0-9]{3})',
          rangePattern: 'helpers.fromRegExp([A-Z]{2,4})',
          first: 'person.firstName(female)',
          zeroArg: 'person.lastName()',
        },
      },
      { catalog: sampleCatalog, now: fixedNow },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.root).toEqual({
      kind: 'object',
      entries: [
        [
          'age',
          {
            kind: 'method_call',
            module: 'number',
            method: 'int',
            methodPath: MethodPath('number.int'),
            args: [{ kind: 'literal', value: { min: 18, max: 65 } }],
          },
        ],
        [
          'picks',
          {
            kind: 'method_call',
            module: 'helpers',
            method: 'arrayElements',
            methodPath: MethodPath('helpers.arrayElements'),
            args: [
              { kind: 'literal', value: ['cat', 'dog', 'mouse'] },
              { kind: 'literal', value: 2 },
            ],
          },
        ],
        [
          'unique',
          {
            kind: 'method_call',
            module: 'helpers',
            method: 'uniqueArray',
            methodPath: MethodPath('helpers.uniqueArray'),
            args: [
              { kind: 'literal', value: ['a', 'b', 'c'] },
              { kind: 'literal', value: 2 },
            ],
          },
        ],
        [
          'code',
          {
            kind: 'method_call',
            module: 'helpers',
            method: 'fromRegExp',
            methodPath: MethodPath('helpers.fromRegExp'),
            args: [{ kind: 'literal', value: '[A-Z]{5}' }],
          },
        ],
        [
          'hyphenPattern',
          {
            kind: 'method_call',
            module: 'helpers',
            method: 'fromRegExp',
            methodPath: MethodPath('helpers.fromRegExp'),
            args: [{ kind: 'literal', value: '[A-Z]{2}-[0-9]{3}' }],
          },
        ],
        [
          'rangePattern',
          {
            kind: 'method_call',
            module: 'helpers',
            method: 'fromRegExp',
            methodPath: MethodPath('helpers.fromRegExp'),
            args: [{ kind: 'literal', value: '[A-Z]{2,4}' }],
          },
        ],
        [
          'first',
          {
            kind: 'method_call',
            module: 'person',
            method: 'firstName',
            methodPath: MethodPath('person.firstName'),
            args: [{ kind: 'literal', value: 'female' }],
          },
        ],
        [
          'zeroArg',
          {
            kind: 'method_call',
            module: 'person',
            method: 'lastName',
            methodPath: MethodPath('person.lastName'),
            args: [],
          },
        ],
      ],
    });
  });

  it('rejects malformed call syntax, invalid call arguments, and unknown-module dotted calls while allowing escapes (SG-2, D3, D4, D16)', () => {
    expect(generateSchema({ schema: { x: 'number.int(5' } }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
      ok: false,
      error: {
        kind: 'invalid_arguments',
        methodPath: MethodPath('number.int'),
        message: 'Malformed call syntax "number.int(5" at "x". Expected closing ")".',
      },
    });

    expect(generateSchema({ schema: { x: 'number.int(5) extra' } }, { catalog: sampleCatalog, now: fixedNow })).toEqual(
      {
        ok: false,
        error: {
          kind: 'invalid_arguments',
          methodPath: MethodPath('number.int'),
          message: 'Malformed call syntax "number.int(5) extra" at "x". Expected closing ")".',
        },
      },
    );

    for (const bad of [
      'number.int({bad json})',
      'helpers.arrayElements([bad json])',
      'helpers.fromRegExp([A-Z])',
      'person.firstName("unterminated)',
      'helpers.arrayElements(["a"], {bad})',
      'helpers.arrayElements(["a", "b"] 2)',
      'helpers.arrayElements(["a"] ["b"])',
      'number.int(1, )',
      'number.int(, 1)',
      'helpers.fromRegExp([A-Z)',
    ]) {
      const res = generateSchema({ schema: { x: bad } }, { catalog: sampleCatalog, now: fixedNow });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.kind).toBe('invalid_arguments');
        expect(res.error.message).toBe(
          `Invalid arguments in "${bad}" at "x". Expected valid JSON arguments or a single bare string.`,
        );
      }
    }

    const quotedSingleClass = generateSchema(
      { schema: { a: 'helpers.fromRegExp("[A-Z]")', b: 'helpers.fromRegExp([A-Z]{2} [0-9]{2})' } },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(quotedSingleClass.ok).toBe(true);

    expect(generateSchema({ schema: 'number.int(1e400)' }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Invalid schema value at "$args[0]". Schema templates must contain only JSON-compatible values.',
      },
    });

    expect(
      generateSchema({ schema: { x: 'helpers.arrayElement([1e400])' } }, { catalog: sampleCatalog, now: fixedNow }),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Invalid schema value at "x.$args[0][0]". Schema templates must contain only JSON-compatible values.',
      },
    });

    expect(
      generateSchema(
        { schema: { x: 'number.int({"min":1,"max":-1e400})' } },
        { catalog: sampleCatalog, now: fixedNow },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Invalid schema value at "x.$args[0].max". Schema templates must contain only JSON-compatible values.',
      },
    });

    expect(generateSchema({ schema: { x: 'persn.firstName()' } }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
      ok: false,
      error: {
        kind: 'unknown_module',
        module: 'persn',
        message: 'Unknown module "persn" at "x".',
      },
    });

    expect(generateSchema({ schema: { x: 'persn.firstName(1' } }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
      ok: false,
      error: {
        kind: 'unknown_module',
        module: 'persn',
        message: 'Unknown module "persn" at "x".',
      },
    });

    const escaped = generateSchema(
      {
        schema: {
          single: '\\persn.firstName()',
          double: '\\\\persn.firstName()',
          prose: 'Acme (US)',
          version: 'v1.2 (beta)',
        },
      },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(escaped.ok).toBe(true);
    if (escaped.ok) {
      expect(escaped.value.root).toEqual({
        kind: 'object',
        entries: [
          ['single', { kind: 'literal', value: 'persn.firstName()' }],
          ['double', { kind: 'literal', value: '\\persn.firstName()' }],
          ['prose', { kind: 'literal', value: 'Acme (US)' }],
          ['version', { kind: 'literal', value: 'v1.2 (beta)' }],
        ],
      });
    }
  });

  it('parses structured $call / $args directives and rejects malformed directives, orphan $args, and extra keys (SG-3, SG-13, D16, D20, D22)', () => {
    const valid = generateSchema(
      {
        schema: {
          age: { $call: 'number.int', $args: [{ min: 18, max: 65 }] },
          unique: { $call: 'helpers.uniqueArray', $args: [['red', 'green', 'blue'], 2] },
          literalArg: { $call: 'helpers.arrayElement', $args: [['person.firstName', 'plain']] },
          empty: { $call: 'person.firstName' },
        },
      },
      { catalog: sampleCatalog, now: fixedNow },
    );
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.value.root).toEqual({
        kind: 'object',
        entries: [
          [
            'age',
            {
              kind: 'method_call',
              module: 'number',
              method: 'int',
              methodPath: MethodPath('number.int'),
              args: [{ kind: 'literal', value: { min: 18, max: 65 } }],
            },
          ],
          [
            'unique',
            {
              kind: 'method_call',
              module: 'helpers',
              method: 'uniqueArray',
              methodPath: MethodPath('helpers.uniqueArray'),
              args: [
                { kind: 'literal', value: ['red', 'green', 'blue'] },
                { kind: 'literal', value: 2 },
              ],
            },
          ],
          [
            'literalArg',
            {
              kind: 'method_call',
              module: 'helpers',
              method: 'arrayElement',
              methodPath: MethodPath('helpers.arrayElement'),
              args: [{ kind: 'literal', value: ['person.firstName', 'plain'] }],
            },
          ],
          [
            'empty',
            {
              kind: 'method_call',
              module: 'person',
              method: 'firstName',
              methodPath: MethodPath('person.firstName'),
              args: [],
            },
          ],
        ],
      });
    }

    expect(generateSchema({ schema: { x: { $call: 123 } } }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Invalid $call directive at "x". "$call" must be a method path string.',
      },
    });

    expect(
      generateSchema({ schema: { x: { $call: 'person.notAMethod' } } }, { catalog: sampleCatalog, now: fixedNow }),
    ).toEqual({
      ok: false,
      error: {
        kind: 'unknown_method',
        module: 'person',
        method: 'notAMethod',
        message: 'Unknown method "person.notAMethod" at "x".',
      },
    });

    expect(
      generateSchema({ schema: { x: { $call: 'helpers.multiple' } } }, { catalog: sampleCatalog, now: fixedNow }),
    ).toEqual({
      ok: false,
      error: {
        kind: 'excluded_helper',
        method: 'multiple',
        message: 'Method "helpers.multiple" at "x" requires a callback function and is not callable.',
      },
    });

    expect(
      generateSchema(
        { schema: { x: { $call: 'number.int', $args: { min: 1 } } } },
        { catalog: sampleCatalog, now: fixedNow },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Invalid $call directive at "x". "$args" must be an array.',
      },
    });

    expect(
      generateSchema(
        { schema: { x: { $call: 'person.firstName', extra: true } } },
        { catalog: sampleCatalog, now: fixedNow },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Invalid $call directive at "x". Allowed keys: $call, $args.',
      },
    });

    expect(generateSchema({ schema: { x: { $args: [1, 2] } } }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Invalid directive at "x". "$args" cannot be used without "$call".',
      },
    });

    expect(
      generateSchema(
        { schema: { items: 'helpers.uniqueArray(not-an-array)' } },
        { catalog: sampleCatalog, now: fixedNow },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_arguments',
        methodPath: MethodPath('helpers.uniqueArray'),
        message: 'Method "helpers.uniqueArray" at "items" requires a JSON array as its first argument.',
      },
    });

    expect(
      generateSchema(
        { schema: { items: { $call: 'helpers.uniqueArray', $args: ['not-an-array', 2] } } },
        { catalog: sampleCatalog, now: fixedNow },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_arguments',
        methodPath: MethodPath('helpers.uniqueArray'),
        message: 'Method "helpers.uniqueArray" at "items" requires a JSON array as its first argument.',
      },
    });

    expect(
      generateSchema(
        { schema: { x: { $call: 'number.int', $args: [Number.NaN] } } },
        { catalog: sampleCatalog, now: fixedNow },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Invalid schema value at "x.$args[0]". Schema templates must contain only JSON-compatible values.',
      },
    });
  });

  it('D16 property: parenthesized JSON string calls and structured $call directives compile to identical AST nodes', async () => {
    const callablePairs: (readonly [string, string])[] = [];
    for (const [mod, methods] of Object.entries(sampleCatalog.modules)) {
      for (const method of methods) {
        if (mod === 'helpers' && method === 'uniqueArray') continue;
        callablePairs.push([mod, method]);
      }
    }
    const methodArb = fc.constantFrom(...callablePairs);
    const jsonValArb: fc.Arbitrary<unknown> = fc.letrec((tie) => ({
      val: fc.oneof(
        { depthSize: 'small' },
        fc.integer({ min: -1000, max: 1000 }),
        fc.boolean(),
        fc.constant(null),
        fc.string({ maxLength: 10 }).filter((s) => !s.includes('{{')),
        fc.array(tie('val'), { maxLength: 2 }),
        fc.dictionary(
          fc.string({ minLength: 1, maxLength: 6 }).filter((k) => k !== '__proto__'),
          tie('val'),
          { maxKeys: 2 },
        ),
      ),
    })).val;
    const argsArb = fc.array(jsonValArb, { minLength: 0, maxLength: 3 });

    await fc.assert(
      fc.property(methodArb, argsArb, ([mod, method], args) => {
        const path = `${mod}.${method}`;
        const stringCall = `${path}(${args.map((a) => JSON.stringify(a)).join(', ')})`;
        const directiveCall = { $call: path, $args: args };

        const fromString = generateSchema({ schema: stringCall }, { catalog: sampleCatalog, now: fixedNow });
        const fromDirective = generateSchema({ schema: directiveCall }, { catalog: sampleCatalog, now: fixedNow });

        expect(fromString.ok).toBe(true);
        expect(fromDirective.ok).toBe(true);
        if (fromString.ok && fromDirective.ok) {
          expect(fromString.value.root).toEqual(fromDirective.value.root);
        }
      }),
      { numRuns: 150 },
    );
  });

  it('SG-12 & D16 property: unknown-module dotted calls fail fast unescaped and round-trip to literals when backslash-escaped', async () => {
    const knownModules = new Set(Object.keys(sampleCatalog.modules));
    const identArb = fc.stringMatching(/^[A-Za-z_][A-Za-z0-9_]{0,8}$/).filter((s) => !knownModules.has(s));
    const methodIdentArb = fc.stringMatching(/^[A-Za-z_][A-Za-z0-9_]{0,8}$/);
    const restArb = fc
      .array(fc.oneof(fc.string({ minLength: 1, maxLength: 5 }), fc.constantFrom('\n', '\r', ')', '(')), {
        minLength: 0,
        maxLength: 3,
      })
      .map((parts) => parts.join(''));
    const slashesArb = fc.integer({ min: 0, max: 3 }).map((n) => '\\'.repeat(n));

    await fc.assert(
      fc.property(identArb, methodIdentArb, restArb, slashesArb, (mod, fn, rest, slashes) => {
        const rawCall = `${mod}.${fn}(${rest}`;
        const unescaped = generateSchema({ schema: rawCall }, { catalog: sampleCatalog, now: fixedNow });
        expect(unescaped.ok).toBe(false);
        if (!unescaped.ok) {
          expect(unescaped.error.kind).toBe('unknown_module');
          expect(unescaped.error.message).not.toMatch(/[\r\n]/);
        }

        const original = `${slashes}${rawCall}`;
        const escaped = generateSchema({ schema: `\\${original}` }, { catalog: sampleCatalog, now: fixedNow });
        expect(escaped.ok).toBe(true);
        if (escaped.ok) {
          expect(escaped.value.root).toEqual({ kind: 'literal', value: original });
        }
      }),
      { numRuns: 150 },
    );
  });

  it('D16 property: non-JSON call args with quotes, leading {, top-level commas, single [...] wrappers, or unbalanced delimiters always fail fast', async () => {
    const tokenArb = fc
      .stringMatching(/^[A-Za-z][A-Za-z0-9_-]{0,5}$/)
      .filter((t) => t !== 'true' && t !== 'false' && t !== 'null');
    const invalidRawArgsArb = fc.oneof(
      tokenArb.map((t) => `{${t}}`),
      tokenArb.map((t) => `[${t}]`),
      fc.tuple(tokenArb, tokenArb).map(([a, b]) => `["${a}", "${b}"] 2`),
      fc.tuple(tokenArb, tokenArb).map(([a, b]) => `${a}, ${b}`),
      tokenArb.map((t) => `"${t}`),
      tokenArb.map((t) => `[${t}`),
      tokenArb.map((t) => `${t}}`),
      fc.tuple(tokenArb, tokenArb).map(([a, b]) => `${a}"${b}`),
    );

    await fc.assert(
      fc.property(invalidRawArgsArb, (badArgs) => {
        const result = generateSchema(
          { schema: `person.firstName(${badArgs})` },
          { catalog: sampleCatalog, now: fixedNow },
        );
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error.kind).toBe('invalid_arguments');
          expect(result.error.message).not.toMatch(/[\r\n]/);
        }
      }),
      { numRuns: 150 },
    );
  });

  it('parses fixed, zero, nested, range, and root-level $repeat / $item directives (SG-15, D17)', () => {
    const result = generateSchema(
      {
        schema: {
          tags: { $repeat: 3, $item: 'person.firstName' },
          empty: { $repeat: 0, $item: 'person.firstName' },
          ranged: { $repeat: { min: 1, max: 4 }, $item: { name: 'person.firstName', ok: true } },
        },
      },
      { catalog: sampleCatalog, now: fixedNow },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.root).toEqual({
      kind: 'object',
      entries: [
        [
          'tags',
          {
            kind: 'repeat',
            min: 3,
            max: 3,
            item: {
              kind: 'method_call',
              module: 'person',
              method: 'firstName',
              methodPath: MethodPath('person.firstName'),
              args: [],
            },
          },
        ],
        [
          'empty',
          {
            kind: 'repeat',
            min: 0,
            max: 0,
            item: {
              kind: 'method_call',
              module: 'person',
              method: 'firstName',
              methodPath: MethodPath('person.firstName'),
              args: [],
            },
          },
        ],
        [
          'ranged',
          {
            kind: 'repeat',
            min: 1,
            max: 4,
            item: {
              kind: 'object',
              entries: [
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
                ['ok', { kind: 'literal', value: true }],
              ],
            },
          },
        ],
      ],
    });
  });

  it('rejects malformed $repeat directives, missing or orphan $item, extra keys, bad counts, inverted ranges, and over-cap repeats (SG-4, D3, D17, D20, D21, I7)', () => {
    expect(generateSchema({ schema: { x: { $repeat: 2 } } }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Invalid $repeat directive at "x". Missing required "$item" template.',
      },
    });

    expect(
      generateSchema({ schema: { x: { $item: 'person.firstName' } } }, { catalog: sampleCatalog, now: fixedNow }),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Invalid directive at "x". "$item" cannot be used without "$repeat".',
      },
    });

    expect(
      generateSchema(
        { schema: { x: { $repeat: 2, $item: 'person.firstName', extra: true } } },
        { catalog: sampleCatalog, now: fixedNow },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Invalid $repeat directive at "x". Allowed keys: $repeat, $item.',
      },
    });

    for (const [bad, label] of [
      [-1, '-1'],
      [1.5, '1.5'],
      [Number.NaN, 'NaN'],
      [Number.POSITIVE_INFINITY, 'Infinity'],
      [Number.MAX_SAFE_INTEGER + 1, String(Number.MAX_SAFE_INTEGER + 1)],
    ] as const) {
      expect(
        generateSchema(
          { schema: { x: { $repeat: bad, $item: 'person.firstName' } } },
          { catalog: sampleCatalog, now: fixedNow },
        ),
      ).toEqual({
        ok: false,
        error: {
          kind: 'invalid_schema',
          message: `Invalid $repeat count "${label}" at "x". Repeat count must be a non-negative integer.`,
        },
      });
    }

    expect(
      generateSchema(
        { schema: { x: { $repeat: 11, $item: 'person.firstName' } } },
        { catalog: sampleCatalog, now: fixedNow, maxCount: 10 },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_count',
        value: 11,
        maxCount: 10,
        message: 'Repeat count 11 at "x" exceeds maximum allowed (10).',
      },
    });

    expect(
      generateSchema(
        { schema: { x: { $repeat: { min: 5, max: 2 }, $item: 'person.firstName' } } },
        { catalog: sampleCatalog, now: fixedNow },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Invalid $repeat range at "x". "min" (5) must not exceed "max" (2).',
      },
    });

    expect(
      generateSchema(
        { schema: { x: { $repeat: { min: 1, max: 11 }, $item: 'person.firstName' } } },
        { catalog: sampleCatalog, now: fixedNow, maxCount: 10 },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_count',
        value: 11,
        maxCount: 10,
        message: 'Repeat maximum 11 at "x" exceeds maximum allowed (10).',
      },
    });

    for (const badRange of [
      { min: 1 },
      { max: 2 },
      { min: 1, max: 2, step: 1 },
      { min: 1, max: 2, [Symbol('k')]: 1 },
    ]) {
      expect(
        generateSchema(
          { schema: { x: { $repeat: badRange, $item: 'person.firstName' } } },
          { catalog: sampleCatalog, now: fixedNow },
        ),
      ).toEqual({
        ok: false,
        error: {
          kind: 'invalid_schema',
          message: 'Invalid $repeat range at "x". Expected {"min": <int>, "max": <int>}.',
        },
      });
    }

    for (const badRangeValues of [
      { min: -1, max: 2 },
      { min: 1.5, max: 2 },
      { min: '1', max: 2 },
      { min: 1, max: Number.POSITIVE_INFINITY },
    ]) {
      expect(
        generateSchema(
          { schema: { x: { $repeat: badRangeValues, $item: 'person.firstName' } } },
          { catalog: sampleCatalog, now: fixedNow },
        ),
      ).toEqual({
        ok: false,
        error: {
          kind: 'invalid_schema',
          message: 'Invalid $repeat range at "x". Both "min" and "max" must be non-negative integers.',
        },
      });
    }

    for (const badType of ['3', null, true, [1, 2], new Date('2025-01-01T00:00:00.000Z')]) {
      expect(
        generateSchema(
          { schema: { x: { $repeat: badType, $item: 'person.firstName' } } },
          { catalog: sampleCatalog, now: fixedNow },
        ),
      ).toEqual({
        ok: false,
        error: {
          kind: 'invalid_schema',
          message:
            'Invalid $repeat directive at "x". "$repeat" must be a non-negative integer or {"min": <int>, "max": <int>}.',
        },
      });
    }
  });

  it('enforces maxDepth across objects, arrays, empty containers, $repeat, and $call args and rejects invalid bounds (SG-5, D9, D21, I7)', () => {
    expect(
      generateSchema({ schema: { a: { b: { c: { d: 1 } } } } }, { catalog: sampleCatalog, now: fixedNow, maxDepth: 4 })
        .ok,
    ).toBe(true);

    expect(
      generateSchema({ schema: { n: 'number.int(5)' } }, { catalog: sampleCatalog, now: fixedNow, maxDepth: 1 }).ok,
    ).toBe(true);

    expect(
      generateSchema(
        { schema: { a: { b: { c: { d: 'person.firstName("female")' } } } } },
        { catalog: sampleCatalog, now: fixedNow, maxDepth: 4 },
      ).ok,
    ).toBe(true);

    expect(
      generateSchema(
        { schema: 'helpers.arrayElement([[[[1]]]])' },
        { catalog: sampleCatalog, now: fixedNow, maxDepth: 4 },
      ).ok,
    ).toBe(true);

    expect(
      generateSchema(
        { schema: 'helpers.arrayElement([[[[[1]]]]])' },
        { catalog: sampleCatalog, now: fixedNow, maxDepth: 4 },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'max_depth_exceeded',
        maxDepth: 4,
        message: 'Schema exceeds maximum nesting depth (4) at "$args[0][0][0][0][0]".',
      },
    });

    expect(
      generateSchema(
        { schema: { a: { b: { c: { d: { e: 1 } } } } } },
        { catalog: sampleCatalog, now: fixedNow, maxDepth: 4 },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'max_depth_exceeded',
        maxDepth: 4,
        message: 'Schema exceeds maximum nesting depth (4) at "a.b.c.d".',
      },
    });

    expect(
      generateSchema(
        { schema: { a: { b: { c: { d: {} } } } } },
        { catalog: sampleCatalog, now: fixedNow, maxDepth: 4 },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'max_depth_exceeded',
        maxDepth: 4,
        message: 'Schema exceeds maximum nesting depth (4) at "a.b.c.d".',
      },
    });

    expect(generateSchema({ schema: [[[[[1]]]]] }, { catalog: sampleCatalog, now: fixedNow, maxDepth: 4 })).toEqual({
      ok: false,
      error: {
        kind: 'max_depth_exceeded',
        maxDepth: 4,
        message: 'Schema exceeds maximum nesting depth (4) at "[0][0][0][0]".',
      },
    });

    expect(
      generateSchema(
        { schema: { $call: 'helpers.arrayElement', $args: [[[[1]]]] } },
        { catalog: sampleCatalog, now: fixedNow, maxDepth: 3 },
      ).ok,
    ).toBe(false);

    for (const badCap of [0, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(generateSchema({ schema: 'ok' }, { catalog: sampleCatalog, now: fixedNow, maxDepth: badCap })).toEqual({
        ok: false,
        error: {
          kind: 'invalid_schema',
          message: `Invalid maxDepth "${String(badCap)}". Maximum depth must be a positive integer.`,
        },
      });
      expect(generateSchema({ schema: 'ok' }, { catalog: sampleCatalog, now: fixedNow, maxNodes: badCap })).toEqual({
        ok: false,
        error: {
          kind: 'invalid_schema',
          message: `Invalid maxNodes "${String(badCap)}". Maximum nodes must be a positive integer.`,
        },
      });
    }
  });

  it('I7 property: nested object, array, and $repeat chains succeed iff depth <= maxDepth across zero-arg and JSON-arg string leaves', async () => {
    const kindArb = fc.constantFrom('object' as const, 'array' as const, 'repeat' as const);
    const leafArb = fc.constantFrom('person.firstName', 'number.int(5)', 'person.firstName("female")');
    await fc.assert(
      fc.property(
        fc.array(kindArb, { minLength: 0, maxLength: 10 }),
        leafArb,
        fc.integer({ min: 1, max: 10 }),
        (layers, leaf, maxDepth) => {
          let schema: unknown = leaf;
          for (let i = layers.length - 1; i >= 0; i--) {
            const layer = layers[i];
            if (layer === 'object') schema = { k: schema };
            else if (layer === 'array') schema = [schema];
            else schema = { $repeat: 1, $item: schema };
          }
          const result = generateSchema({ schema }, { catalog: sampleCatalog, now: fixedNow, maxDepth });
          const expectedOk = layers.length <= maxDepth;
          expect(result.ok).toBe(expectedOk);
          if (!result.ok) {
            expect(result.error.kind).toBe('max_depth_exceeded');
          }
        },
      ),
      { numRuns: 150 },
    );
  });

  it('I7 property: $repeat fixed counts and ranges succeed iff within [0, maxCount] with min <= max', async () => {
    const capArb = fc.integer({ min: 1, max: 50 });
    const numArb = fc.oneof(
      fc.integer({ min: -5, max: 60 }),
      fc.constantFrom(1.5, Number.NaN, Number.POSITIVE_INFINITY),
    );

    await fc.assert(
      fc.property(capArb, numArb, numArb, (maxCount, a, b) => {
        const fixedRes = generateSchema(
          { schema: { $repeat: a, $item: 'person.firstName' } },
          { catalog: sampleCatalog, now: fixedNow, maxCount },
        );
        const fixedExpected = Number.isSafeInteger(a) && a >= 0 && a <= maxCount;
        expect(fixedRes.ok).toBe(fixedExpected);

        const rangeRes = generateSchema(
          { schema: { $repeat: { min: a, max: b }, $item: 'person.firstName' } },
          { catalog: sampleCatalog, now: fixedNow, maxCount },
        );
        const rangeExpected =
          Number.isSafeInteger(a) && Number.isSafeInteger(b) && a >= 0 && b >= 0 && a <= b && b <= maxCount;
        expect(rangeRes.ok).toBe(rangeExpected);
      }),
      { numRuns: 150 },
    );
  });

  it('parses bare references, interpolated template strings, method-argument references, and brace escapes (SG-17, D18)', () => {
    const result = generateSchema(
      {
        schema: {
          copy: '{{user.age}}',
          greeting: 'Hi {{first}} {{last}}!',
          escaped: 'Hello \\{{name}} and \\\\{{other}}',
          email: 'internet.email({"firstName":"{{first}}","lastName":"{{last}}"})',
          fakeEscaped: { $call: 'helpers.fake', $args: ['\\{{person.firstName}}'] },
          uniqueFromRef: { $call: 'helpers.uniqueArray', $args: ['{{tags}}', 2] },
        },
      },
      { catalog: sampleCatalog, now: fixedNow },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.root).toEqual({
      kind: 'object',
      entries: [
        ['copy', { kind: 'reference', path: ['user', 'age'], rawPath: 'user.age' }],
        [
          'greeting',
          {
            kind: 'template_string',
            parts: [
              { kind: 'text', value: 'Hi ' },
              { kind: 'ref', path: ['first'], rawPath: 'first' },
              { kind: 'text', value: ' ' },
              { kind: 'ref', path: ['last'], rawPath: 'last' },
              { kind: 'text', value: '!' },
            ],
          },
        ],
        ['escaped', { kind: 'literal', value: 'Hello {{name}} and \\{{other}}' }],
        [
          'email',
          {
            kind: 'method_call',
            module: 'internet',
            method: 'email',
            methodPath: MethodPath('internet.email'),
            args: [
              {
                kind: 'object',
                entries: [
                  ['firstName', { kind: 'reference', path: ['first'], rawPath: 'first' }],
                  ['lastName', { kind: 'reference', path: ['last'], rawPath: 'last' }],
                ],
              },
            ],
          },
        ],
        [
          'fakeEscaped',
          {
            kind: 'method_call',
            module: 'helpers',
            method: 'fake',
            methodPath: MethodPath('helpers.fake'),
            args: [{ kind: 'literal', value: '{{person.firstName}}' }],
          },
        ],
        [
          'uniqueFromRef',
          {
            kind: 'method_call',
            module: 'helpers',
            method: 'uniqueArray',
            methodPath: MethodPath('helpers.uniqueArray'),
            args: [
              { kind: 'reference', path: ['tags'], rawPath: 'tags' },
              { kind: 'literal', value: 2 },
            ],
          },
        ],
      ],
    });
  });

  it('rejects empty, unclosed, nested-brace, and empty-segment cross-field references in strings and call args (SG-6, D3, D18)', () => {
    expect(generateSchema({ schema: { x: '{{}}' } }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Malformed cross-field reference in "{{}}" at "x". Empty reference "{{}}".',
      },
    });

    expect(generateSchema({ schema: { x: '{{   }}' } }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Malformed cross-field reference in "{{   }}" at "x". Empty reference "{{}}".',
      },
    });

    expect(generateSchema({ schema: { x: 'hello {{firstName' } }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Malformed cross-field reference in "hello {{firstName" at "x". Unclosed "{{".',
      },
    });

    expect(generateSchema({ schema: { x: '{{a{{b}}' } }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Malformed cross-field reference in "{{a{{b}}" at "x". Unclosed "{{".',
      },
    });

    for (const badPath of ['{{.a}}', '{{a.}}', '{{user..name}}']) {
      const inner = badPath.slice(2, -2);
      expect(generateSchema({ schema: { x: badPath } }, { catalog: sampleCatalog, now: fixedNow })).toEqual({
        ok: false,
        error: {
          kind: 'invalid_schema',
          message: `Malformed cross-field reference "{{${inner}}}" at "x". Reference path segments must be non-empty.`,
        },
      });
    }

    expect(
      generateSchema(
        { schema: { x: { $call: 'internet.email', $args: [{ firstName: '{{}}' }] } } },
        { catalog: sampleCatalog, now: fixedNow },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_schema',
        message: 'Malformed cross-field reference in "{{}}" at "x.$args[0].firstName". Empty reference "{{}}".',
      },
    });

    expect(
      generateSchema(
        { schema: { items: { $call: 'helpers.uniqueArray', $args: ['prefix-{{tags}}', 2] } } },
        { catalog: sampleCatalog, now: fixedNow },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_arguments',
        methodPath: MethodPath('helpers.uniqueArray'),
        message: 'Method "helpers.uniqueArray" at "items" requires a JSON array as its first argument.',
      },
    });
  });

  it('D18 property: backslash-escaping {{ in arbitrary strings round-trips to a literal without triggering references', async () => {
    const chunkArb = fc.string({ maxLength: 6 }).filter((s) => !s.includes('{{') && !s.endsWith('\\'));
    const slashArb = fc.integer({ min: 0, max: 3 }).map((n) => '\\'.repeat(n));
    const innerArb = fc.string({ maxLength: 8 }).filter((s) => !s.includes('{{'));

    await fc.assert(
      fc.property(chunkArb, slashArb, innerArb, chunkArb, (prefix, slashes, inner, suffix) => {
        const knownModules = new Set(Object.keys(sampleCatalog.modules));
        const original = `${prefix}${slashes}{{${inner}}}${suffix}`;
        const trimmed = original.replace(/^\\+/, '');
        const dotIdx = trimmed.indexOf('.');
        if (dotIdx > 0 && knownModules.has(trimmed.slice(0, dotIdx))) return;
        if (/^[A-Za-z_][A-Za-z0-9_]*\.[A-Za-z_][A-Za-z0-9_]*\(/.test(trimmed)) return;

        const escaped = `${prefix}\\${slashes}{{${inner}}}${suffix}`;
        const result = generateSchema({ schema: escaped }, { catalog: sampleCatalog, now: fixedNow });
        expect(result.ok).toBe(true);
        if (result.ok) {
          expect(result.value.root).toEqual({ kind: 'literal', value: original });
        }
      }),
      { numRuns: 150 },
    );
  });

  it('validates generation options (count, seed, localeChain, refDate, format) strictly on generateSchema (SG-7, D2, D3, D9, D12, D13, I7)', () => {
    const valid = generateSchema(
      {
        schema: { name: 'person.firstName', createdAt: 'date.past' },
        options: {
          count: 3,
          seed: [12, 34, 56],
          localeChain: ['de_CH', 'de'],
          refDate: '2025-01-01T00:00:00.000Z',
          format: 'csv',
        },
      },
      { catalog: sampleCatalog, now: fixedNow, maxCount: 10 },
    );
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.value.count).toBe(3);
      expect(valid.value.seed).toEqual([12, 34, 56]);
      expect(valid.value.localeChain).toEqual(['de_CH', 'de', 'en', 'base']);
      expect(valid.value.refDate.toISOString()).toBe('2025-01-01T00:00:00.000Z');
      expect(valid.value.format).toBe('csv');
    }

    expect(
      generateSchema(
        { schema: { a: 'person.firstName' }, options: { count: 0 } },
        { catalog: sampleCatalog, now: fixedNow },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_count',
        value: 0,
        maxCount: 100_000,
        message: 'Invalid count "0". Count must be a positive integer.',
      },
    });

    expect(
      generateSchema(
        { schema: { a: 'person.firstName' }, options: { count: 11 } },
        { catalog: sampleCatalog, now: fixedNow, maxCount: 10 },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_count',
        value: 11,
        maxCount: 10,
        message: 'Count 11 exceeds maximum allowed (10).',
      },
    });

    expect(
      generateSchema(
        { schema: { a: 'person.firstName' }, options: { seed: 1.5 } },
        { catalog: sampleCatalog, now: fixedNow },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_seed',
        value: 1.5,
        message: 'Invalid seed "1.5". Seed must be a safe integer or a non-empty list of safe integers.',
      },
    });

    expect(
      generateSchema(
        { schema: { a: 'person.firstName' }, options: { localeChain: ['de', 'xx_FAKE'] } },
        { catalog: sampleCatalog, now: fixedNow },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_locale_chain',
        locales: ['de', 'xx_FAKE'],
        message: 'Unknown locale "xx_FAKE".',
      },
    });

    expect(
      generateSchema(
        { schema: { a: 'person.firstName' }, options: { localeChain: [] } },
        { catalog: sampleCatalog, now: fixedNow },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_locale_chain',
        locales: [],
        message: 'Invalid locale chain. Locale chain must contain at least one locale code.',
      },
    });

    expect(
      generateSchema(
        { schema: { a: 'date.past' }, options: { refDate: 'not-a-date' } },
        { catalog: sampleCatalog, now: fixedNow },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_ref_date',
        value: 'not-a-date',
        message: 'Invalid reference date "not-a-date". Expected ISO 8601 format (e.g. 2025-01-01T00:00:00.000Z).',
      },
    });

    expect(
      generateSchema(
        { schema: { a: 'person.firstName' }, options: { format: 'yaml' } },
        { catalog: sampleCatalog, now: fixedNow },
      ),
    ).toEqual({
      ok: false,
      error: {
        kind: 'invalid_format',
        value: 'yaml',
        message: 'Unknown format "yaml". Available: json, ndjson, csv.',
      },
    });
  });
});
