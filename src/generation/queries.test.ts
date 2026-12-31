import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { serializedOutput } from './queries.ts';

const safeDateArb = fc.oneof(
  fc.integer({ min: Date.UTC(1900, 0, 1), max: Date.UTC(2200, 11, 31) }).map((ms) => new Date(ms)),
  fc.constant(new Date(Number.NaN)),
);

const nestedFakerValueArb: fc.Arbitrary<unknown> = fc.letrec((tie) => ({
  leaf: fc.oneof(
    fc.string(),
    fc.integer(),
    fc.double({ noNaN: true, noDefaultInfinity: true }),
    fc.boolean(),
    fc.constant(null),
    fc.constant(undefined),
    fc.bigInt(),
    safeDateArb,
  ),
  value: fc.oneof(
    { depthSize: 'small' },
    tie('leaf'),
    fc.array(tie('value'), { maxLength: 4 }),
    fc.dictionary(fc.string({ maxLength: 10 }), tie('value'), { maxKeys: 4 }),
  ),
})).value;

const normalizeReference = (value: unknown): unknown => {
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (Array.isArray(value)) return value.map((item) => (item === undefined ? null : normalizeReference(item)));
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        Object.defineProperty(out, k, {
          value: normalizeReference(v),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
    }
    return out;
  }
  return Object.is(value, -0) ? 0 : value;
};

const normalizeTopLevelJson = (value: unknown): unknown => (value === undefined ? null : normalizeReference(value));

describe('serializedOutput query (VG-14, I3)', () => {
  it('serializes a single scalar, boolean, null, or object as bare JSON (D13)', () => {
    expect(serializedOutput(['Clinton'], 'json')).toBe('"Clinton"');
    expect(serializedOutput([42], 'json')).toBe('42');
    expect(serializedOutput([false], 'json')).toBe('false');
    expect(serializedOutput([null], 'json')).toBe('null');
    expect(serializedOutput([{ name: 'Vietnam Airlines', iataCode: 'VN' }], 'json')).toBe(
      '{"name":"Vietnam Airlines","iataCode":"VN"}',
    );
  });

  it('serializes Date as ISO 8601 and BigInt as decimal string at any nesting depth (I3)', () => {
    const d = new Date('2024-12-06T07:26:12.174Z');
    expect(serializedOutput([d], 'json')).toBe('"2024-12-06T07:26:12.174Z"');
    expect(serializedOutput([312559676790126n], 'json')).toBe('"312559676790126"');
    expect(
      serializedOutput(
        [
          {
            user: { born: d, id: 999999999999999999n },
            dates: [d],
          },
        ],
        'json',
      ),
    ).toBe(
      '{"user":{"born":"2024-12-06T07:26:12.174Z","id":"999999999999999999"},"dates":["2024-12-06T07:26:12.174Z"]}',
    );
  });

  it('I3 property: arbitrary nested values with Dates, BigInts, and undefined always serialize to valid JSON matching reference normalization', async () => {
    await fc.assert(
      fc.property(nestedFakerValueArb, (value) => {
        const json = serializedOutput([value], 'json');
        const parsed: unknown = JSON.parse(json);
        expect(parsed).toEqual(normalizeTopLevelJson(value));
      }),
      { numRuns: 150 },
    );
  });

  it('serializes multi-item JSON batches as arrays, undefined as null, and NDJSON as one JSON value per line (VG-14, VG-15, D13, I3)', () => {
    expect(serializedOutput(['Colton', 'Liana', 'Odell'], 'json')).toBe('["Colton","Liana","Odell"]');
    expect(serializedOutput([undefined], 'json')).toBe('null');
    expect(serializedOutput([undefined, 1], 'json')).toBe('[null,1]');
    expect(serializedOutput([], 'json')).toBe('[]');
    expect(serializedOutput(['Colton'], 'ndjson')).toBe('"Colton"');
    expect(serializedOutput([undefined], 'ndjson')).toBe('null');
    expect(serializedOutput([undefined, 1], 'ndjson')).toBe('null\n1');
    expect(serializedOutput(['Colton', 'Liana', 'Odell'], 'ndjson')).toBe('"Colton"\n"Liana"\n"Odell"');
    expect(serializedOutput([], 'ndjson')).toBe('');
  });

  it('serializes CSV object and scalar batches with union-of-keys headers, RFC 4180 escaping, and JSON nested cells (VG-16, D14, I3)', () => {
    expect(serializedOutput(['Colton', 'Liana'], 'csv')).toBe('Colton\nLiana');
    expect(serializedOutput(['hello, world', 'say "hi"'], 'csv')).toBe('"hello, world"\n"say ""hi"""');
    expect(serializedOutput([], 'csv')).toBe('');

    const airlines = [
      { name: 'Vietnam Airlines', iataCode: 'VN' },
      { name: 'Delta Air Lines', iataCode: 'DL' },
    ];
    expect(serializedOutput(airlines, 'csv')).toBe('name,iataCode\nVietnam Airlines,VN\nDelta Air Lines,DL');

    const unionRows = [
      { a: 1, b: 'comma, here', extra: null },
      { b: 'quote "x"\r\nline2', c: { nested: true }, d: 42n, e: new Date('2025-01-01T00:00:00.000Z') },
    ];
    const csv = serializedOutput(unionRows, 'csv');
    expect(csv).toBe(
      [
        'a,b,extra,c,d,e',
        '1,"comma, here",,,,',
        ',"quote ""x""\r\nline2",,"{""nested"":true}",42,2025-01-01T00:00:00.000Z',
      ].join('\n'),
    );
    expect(csv).not.toContain('[object Object]');
  });

  it('preserves own __proto__ keys without mutating prototypes across JSON, NDJSON, and CSV (I3, VG-14, VG-16)', () => {
    const obj: unknown = JSON.parse('{"__proto__":{"a":1},"x":2}');
    const onlyProto: unknown = JSON.parse('{"__proto__":{"a":1}}');
    const protoNull: unknown = JSON.parse('{"__proto__":null,"x":2}');

    expect(serializedOutput([obj], 'json')).toBe('{"__proto__":{"a":1},"x":2}');
    expect(serializedOutput([obj], 'ndjson')).toBe('{"__proto__":{"a":1},"x":2}');
    expect(serializedOutput([obj], 'csv')).toBe('__proto__,x\n"{""a"":1}",2');
    expect(serializedOutput([onlyProto], 'csv')).toBe('__proto__\n"{""a"":1}"');
    expect(serializedOutput([protoNull], 'json')).toBe('{"__proto__":null,"x":2}');
  });

  it('serializes invalid Date instances safely as null in JSON/NDJSON and empty cells in CSV (I3, VG-14, VG-15, VG-16)', () => {
    const badDate = new Date(Number.NaN);
    expect(serializedOutput([badDate], 'json')).toBe('null');
    expect(serializedOutput([badDate], 'ndjson')).toBe('null');
    expect(serializedOutput([badDate], 'csv')).toBe('');
    expect(serializedOutput([{ d: badDate, ok: 1 }], 'json')).toBe('{"d":null,"ok":1}');
    expect(serializedOutput([{ d: badDate, ok: 1 }], 'csv')).toBe('d,ok\n,1');
  });

  it('VG-15 & I3 property: NDJSON emits one valid JSON line per item matching normalized values', async () => {
    await fc.assert(
      fc.property(fc.array(nestedFakerValueArb, { minLength: 1, maxLength: 6 }), (values) => {
        const lines = serializedOutput(values, 'ndjson').split('\n');
        expect(lines).toHaveLength(values.length);
        for (let i = 0; i < values.length; i++) {
          const line = lines[i];
          expect(line).toBeDefined();
          if (line !== undefined) {
            expect(JSON.parse(line)).toEqual(normalizeTopLevelJson(values[i]));
          }
        }
      }),
      { numRuns: 150 },
    );
  });

  it('VG-16 & D14 property: CSV round-trips arbitrary object rows through an RFC 4180 parser with union headers', async () => {
    const parseRfc4180 = (text: string): string[][] => {
      const rows: string[][] = [];
      let row: string[] = [];
      let cell = '';
      let inQuotes = false;
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inQuotes) {
          if (ch === '"' && text[i + 1] === '"') {
            cell += '"';
            i++;
          } else if (ch === '"') {
            inQuotes = false;
          } else {
            cell += ch;
          }
        } else if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          row.push(cell);
          cell = '';
        } else if (ch === '\n') {
          row.push(cell);
          rows.push(row);
          row = [];
          cell = '';
        } else {
          cell += ch;
        }
      }
      row.push(cell);
      rows.push(row);
      return rows;
    };

    const keyArb = fc.string({ minLength: 1, maxLength: 8 });
    const cellArb = fc.oneof(
      fc.string({ maxLength: 16 }),
      fc.constantFrom('a,b', 'say "hi"', 'line1\nline2', 'cr\rhere', 'both\r\nhere'),
      fc.integer(),
      fc.boolean(),
      fc.constant(null),
      fc.constant(undefined),
      fc.bigInt(),
      safeDateArb,
      fc.array(fc.integer(), { maxLength: 3 }),
      fc.record({ nested: fc.string({ maxLength: 6 }) }),
    );
    const rowArb = fc.dictionary(keyArb, cellArb, { minKeys: 1, maxKeys: 4 });

    const expectedCell = (value: unknown): string => {
      if (value === null || value === undefined) return '';
      const norm = normalizeReference(value);
      if (norm === null || norm === undefined) return '';
      return typeof norm === 'object' ? JSON.stringify(norm) : String(norm);
    };

    await fc.assert(
      fc.property(fc.array(rowArb, { minLength: 1, maxLength: 5 }), (rows) => {
        const csv = serializedOutput(rows, 'csv');
        expect(csv).not.toContain('[object Object]');

        const expectedHeaders: string[] = [];
        const seen = new Set<string>();
        for (const r of rows) {
          for (const k of Object.keys(r)) {
            if (!seen.has(k)) {
              seen.add(k);
              expectedHeaders.push(k);
            }
          }
        }

        const parsed = parseRfc4180(csv);
        expect(parsed[0]).toEqual(expectedHeaders);
        expect(parsed).toHaveLength(rows.length + 1);
        for (let rIdx = 0; rIdx < rows.length; rIdx++) {
          const row = rows[rIdx];
          if (row === undefined) continue;
          const expectedRow = expectedHeaders.map((key) => (Object.hasOwn(row, key) ? expectedCell(row[key]) : ''));
          expect(parsed[rIdx + 1]).toEqual(expectedRow);
        }
      }),
      { numRuns: 150 },
    );
  });

  it('always returns a JSON string even for non-JSON values like functions or symbols (I3)', () => {
    const fn = () => 'hi';
    const sym = Symbol('s');

    expect(serializedOutput([fn], 'json')).toBe('null');
    expect(serializedOutput([sym], 'json')).toBe('null');
    expect(serializedOutput([fn, sym], 'ndjson')).toBe('null\nnull');
    expect(typeof serializedOutput([fn], 'csv')).toBe('string');
    expect(typeof serializedOutput([sym], 'csv')).toBe('string');
  });
});
