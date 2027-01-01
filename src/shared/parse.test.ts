import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseMaxCountEnv, parseMaxDepthEnv, parseMaxNodesEnv, parseTextArgument } from './parse.ts';

describe('parseTextArgument (D15)', () => {
  it('parses valid JSON objects, arrays, numbers, booleans, null, and quoted strings', () => {
    expect(parseTextArgument('{"min":1,"max":10}')).toEqual({ min: 1, max: 10 });
    expect(parseTextArgument('["cat","dog","mouse"]')).toEqual(['cat', 'dog', 'mouse']);
    expect(parseTextArgument('42')).toBe(42);
    expect(parseTextArgument('true')).toBe(true);
    expect(parseTextArgument('false')).toBe(false);
    expect(parseTextArgument('null')).toBeNull();
    expect(parseTextArgument('"quoted"')).toBe('quoted');
  });

  it('falls back to raw string for bare words and regex patterns', () => {
    expect(parseTextArgument('female')).toBe('female');
    expect(parseTextArgument('[A-Z]{5}')).toBe('[A-Z]{5}');
    expect(parseTextArgument('Hi-{{name}}')).toBe('Hi-{{name}}');
    expect(parseTextArgument('')).toBe('');
  });

  it('D15 property: valid JSON round-trips and non-JSON strings return unchanged', async () => {
    await fc.assert(
      fc.property(fc.jsonValue(), (value) => {
        const serialized = JSON.stringify(value);
        expect(parseTextArgument(serialized)).toEqual(JSON.parse(serialized));
      }),
      { numRuns: 150 },
    );

    await fc.assert(
      fc.property(fc.string(), (raw) => {
        let parsedJson: { readonly ok: true; readonly value: unknown } | { readonly ok: false };
        try {
          parsedJson = { ok: true, value: JSON.parse(raw) };
        } catch {
          parsedJson = { ok: false };
        }
        expect(parseTextArgument(raw)).toEqual(parsedJson.ok ? parsedJson.value : raw);
      }),
      { numRuns: 150 },
    );
  });
});

describe('parseMaxCountEnv (D9)', () => {
  it('parses FAKER_MAX_COUNT strictly with fallback when unset', () => {
    expect(parseMaxCountEnv(undefined, 1_000)).toEqual({ ok: true, value: 1_000 });
    expect(parseMaxCountEnv('500', 1_000)).toEqual({ ok: true, value: 500 });
    for (const bad of ['', '0', '-5', '2.5', 'abc', '0x10', '9007199254740993']) {
      expect(parseMaxCountEnv(bad, 1_000)).toEqual({
        ok: false,
        error: `Invalid FAKER_MAX_COUNT "${bad}". Must be a positive integer.`,
      });
    }
    expect(parseMaxCountEnv('10\r\n20', 1_000)).toEqual({
      ok: false,
      error: 'Invalid FAKER_MAX_COUNT "10\\r\\n20". Must be a positive integer.',
    });
  });

  it('D9 property: positive base-10 safe integers succeed while non-positive, non-base-10, padded, float, and unsafe strings fail', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }), (n) => {
        expect(parseMaxCountEnv(String(n), 1_000)).toEqual({ ok: true, value: n });
      }),
      { numRuns: 150 },
    );

    const invalidEnvArb = fc.oneof(
      fc.integer({ min: -100_000, max: 0 }).map(String),
      fc
        .double({ noNaN: true, noDefaultInfinity: true })
        .filter((n) => !Number.isInteger(n))
        .map(String),
      fc.integer({ min: 1, max: 100_000 }).map((n) => `0x${n.toString(16)}`),
      fc.integer({ min: 1, max: 100 }).map((n) => `${n}e2`),
      fc.integer({ min: 1, max: 100_000 }).map((n) => `+${n}`),
      fc.integer({ min: 1, max: 100_000 }).map((n) => ` ${n}`),
      fc.integer({ min: 1, max: 100_000 }).map((n) => `${n} `),
      fc
        .bigInt({ min: BigInt(Number.MAX_SAFE_INTEGER) + 1n, max: BigInt(Number.MAX_SAFE_INTEGER) + 10_000n })
        .map(String),
      fc.constantFrom('', ' ', 'NaN', 'Infinity', 'abc', '10_000', '1,000'),
    );

    await fc.assert(
      fc.property(invalidEnvArb, (bad) => {
        const res = parseMaxCountEnv(bad, 1_000);
        expect(res.ok).toBe(false);
      }),
      { numRuns: 150 },
    );
  });
});

describe('parseMaxDepthEnv (D21)', () => {
  it('parses FAKER_MAX_DEPTH strictly with fallback when unset', () => {
    expect(parseMaxDepthEnv(undefined, 32)).toEqual({ ok: true, value: 32 });
    expect(parseMaxDepthEnv('64', 32)).toEqual({ ok: true, value: 64 });
    for (const bad of ['', '0', '-1', '2.5', 'abc', '0x10', '9007199254740993']) {
      expect(parseMaxDepthEnv(bad, 32)).toEqual({
        ok: false,
        error: `Invalid FAKER_MAX_DEPTH "${bad}". Must be a positive integer.`,
      });
    }
    expect(parseMaxDepthEnv('10\n20', 32)).toEqual({
      ok: false,
      error: 'Invalid FAKER_MAX_DEPTH "10\\n20". Must be a positive integer.',
    });
  });

  it('D21 property: positive base-10 safe integers succeed while invalid strings fail', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }), (n) => {
        expect(parseMaxDepthEnv(String(n), 32)).toEqual({ ok: true, value: n });
      }),
      { numRuns: 150 },
    );

    const invalidEnvArb = fc.oneof(
      fc.integer({ min: -100_000, max: 0 }).map(String),
      fc
        .double({ noNaN: true, noDefaultInfinity: true })
        .filter((n) => !Number.isInteger(n))
        .map(String),
      fc.integer({ min: 1, max: 100_000 }).map((n) => `0x${n.toString(16)}`),
      fc.constantFrom('', ' ', 'NaN', 'Infinity', 'abc', '1e2', '+32', ' 32', '32 '),
    );

    await fc.assert(
      fc.property(invalidEnvArb, (bad) => {
        expect(parseMaxDepthEnv(bad, 32).ok).toBe(false);
      }),
      { numRuns: 150 },
    );
  });
});

describe('parseMaxNodesEnv (D21, D29)', () => {
  it('parses FAKER_MAX_NODES strictly with fallback when unset', () => {
    expect(parseMaxNodesEnv(undefined, 1_000_000)).toEqual({ ok: true, value: 1_000_000 });
    expect(parseMaxNodesEnv('50000', 1_000_000)).toEqual({ ok: true, value: 50_000 });
    for (const bad of ['', '0', '-5', '2.5', 'abc', '0x10', '9007199254740993']) {
      expect(parseMaxNodesEnv(bad, 1_000_000)).toEqual({
        ok: false,
        error: `Invalid FAKER_MAX_NODES "${bad}". Must be a positive integer.`,
      });
    }
    expect(parseMaxNodesEnv('10\r\n20', 1_000_000)).toEqual({
      ok: false,
      error: 'Invalid FAKER_MAX_NODES "10\\r\\n20". Must be a positive integer.',
    });
  });

  it('D29 property: positive base-10 safe integers succeed while invalid strings fail', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }), (n) => {
        expect(parseMaxNodesEnv(String(n), 1_000_000)).toEqual({ ok: true, value: n });
      }),
      { numRuns: 150 },
    );

    const invalidEnvArb = fc.oneof(
      fc.integer({ min: -100_000, max: 0 }).map(String),
      fc
        .double({ noNaN: true, noDefaultInfinity: true })
        .filter((n) => !Number.isInteger(n))
        .map(String),
      fc.integer({ min: 1, max: 100_000 }).map((n) => `0x${n.toString(16)}`),
      fc.constantFrom('', ' ', 'NaN', 'Infinity', 'abc', '1e3', '+100', ' 100', '100 '),
    );

    await fc.assert(
      fc.property(invalidEnvArb, (bad) => {
        expect(parseMaxNodesEnv(bad, 1_000_000).ok).toBe(false);
      }),
      { numRuns: 150 },
    );
  });
});
