import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MethodPath } from '../shared/types.ts';
import type { Catalog, CatalogListing, MetadataCatalog, MethodDescription } from './nouns.ts';
import { catalogListing, methodDescription, serializedOutput } from './queries.ts';

describe('catalog serializedOutput query (CD-16, D23, I3)', () => {
  it('formats modules listing as deterministic aligned plain text and structured JSON', () => {
    const listing: CatalogListing = {
      kind: 'modules',
      modules: [
        { name: 'airline', description: 'Airlines, airports, and flight data', methodCount: 7 },
        { name: 'commerce', description: 'Products, prices, departments', methodCount: 9 },
        { name: 'git', description: 'Git commits, branches, messages', methodCount: 5 },
      ],
    };

    expect(serializedOutput(listing, 'text')).toBe(
      [
        'Modules (3):',
        '  airline   Airlines, airports, and flight data',
        '  commerce  Products, prices, departments',
        '  git       Git commits, branches, messages',
      ].join('\n'),
    );
    expect(JSON.parse(serializedOutput(listing, 'json'))).toEqual(listing);
  });

  it('formats methods and locales listings as deterministic plain text and structured JSON', () => {
    const methodsListing: CatalogListing = {
      kind: 'methods',
      module: 'airline',
      description: 'Airlines, airports, and flight data',
      methods: ['aircraftType', 'airline'],
    };
    expect(serializedOutput(methodsListing, 'text')).toBe(
      ['airline (2 methods):', '  aircraftType', '  airline'].join('\n'),
    );
    expect(JSON.parse(serializedOutput(methodsListing, 'json'))).toEqual(methodsListing);

    const singleMethodListing: CatalogListing = {
      kind: 'methods',
      module: 'datatype',
      description: 'Basic data types (boolean)',
      methods: ['boolean'],
    };
    expect(serializedOutput(singleMethodListing, 'text')).toBe(['datatype (1 method):', '  boolean'].join('\n'));

    const localesListing: CatalogListing = {
      kind: 'locales',
      locales: ['base', 'de', 'en'],
    };
    expect(serializedOutput(localesListing, 'text')).toBe(['Locales (3):', '  base', '  de', '  en'].join('\n'));
    expect(JSON.parse(serializedOutput(localesListing, 'json'))).toEqual(localesListing);

    const searchListing: CatalogListing = {
      kind: 'search',
      query: 'credit',
      module: 'finance',
      matches: [
        { methodPath: MethodPath('finance.creditCardCVV'), description: 'Generates a random credit card CVV.' },
        { methodPath: MethodPath('finance.creditCardNumber'), description: 'Generates a random credit card number.' },
      ],
    };
    expect(serializedOutput(searchListing, 'text')).toBe(
      [
        'Matches for "credit" in finance (2):',
        '  finance.creditCardCVV     Generates a random credit card CVV.',
        '  finance.creditCardNumber  Generates a random credit card number.',
      ].join('\n'),
    );
    expect(JSON.parse(serializedOutput(searchListing, 'json'))).toEqual(searchListing);

    const emptySearchListing: CatalogListing = {
      kind: 'search',
      query: 'nope',
      matches: [],
    };
    expect(serializedOutput(emptySearchListing, 'text')).toBe('Matches for "nope" (0):');
    expect(JSON.parse(serializedOutput(emptySearchListing, 'json'))).toEqual(emptySearchListing);

    const multilineSearchListing: CatalogListing = {
      kind: 'search',
      query: 'a\n\nb\rc',
      matches: [],
    };
    expect(serializedOutput(multilineSearchListing, 'text')).toBe('Matches for "a\\n\\nb\\rc" (0):');
    expect(JSON.parse(serializedOutput(multilineSearchListing, 'json'))).toEqual(multilineSearchListing);
  });

  it('CD-16 & I3 property: arbitrary CatalogListing values round-trip cleanly in JSON and produce deterministic text without [object Object]', async () => {
    const identArb = fc
      .string({ minLength: 1, maxLength: 12 })
      .filter((s) => !s.includes('\n') && !s.includes('\r') && s.trim().length > 0);
    const listingArb: fc.Arbitrary<CatalogListing> = fc.oneof(
      fc
        .array(
          fc.record({
            name: identArb,
            description: fc.string({ maxLength: 30 }).filter((s) => !s.includes('\n') && !s.includes('\r')),
            methodCount: fc.integer({ min: 0, max: 50 }),
          }),
          { maxLength: 8 },
        )
        .map((modules) => ({ kind: 'modules' as const, modules })),
      fc.record({
        kind: fc.constant('methods' as const),
        module: identArb,
        description: fc.string({ maxLength: 30 }).filter((s) => !s.includes('\n') && !s.includes('\r')),
        methods: fc.array(identArb, { maxLength: 8 }),
      }),
      fc.record({
        kind: fc.constant('locales' as const),
        locales: fc.array(identArb, { maxLength: 8 }),
      }),
      fc
        .record({
          kind: fc.constant('search' as const),
          query: fc.oneof(
            identArb,
            fc
              .tuple(identArb, fc.constantFrom('\n', '\r', '\r\n', '\n\n'), identArb)
              .map(([a, nl, b]) => `${a}${nl}${b}`),
          ),
          module: fc.option(identArb, { nil: undefined }),
          matches: fc.array(
            fc.record({
              methodPath: identArb.map((s) => MethodPath(`${s}.${s}`)),
              description: fc.string({ maxLength: 30 }).filter((s) => !s.includes('\n') && !s.includes('\r')),
            }),
            { maxLength: 6 },
          ),
        })
        .map(({ module: mod, ...rest }) => (mod !== undefined ? { ...rest, module: mod } : rest)),
    );

    await fc.assert(
      fc.property(listingArb, (listing) => {
        const jsonOut = serializedOutput(listing, 'json');
        expect(JSON.parse(jsonOut)).toEqual(listing);

        const textOut = serializedOutput(listing, 'text');
        expect(typeof textOut).toBe('string');
        expect(textOut.length).toBeGreaterThan(0);
        expect(textOut).not.toContain('[object Object]');
        expect(textOut.split('\n').every((line) => line.trim().length > 0)).toBe(true);
        expect(serializedOutput(listing, 'text')).toBe(textOut);
      }),
      { numRuns: 150 },
    );
  });

  it('formats tool, module, and method descriptions as deterministic plain text without blank lines and as structured JSON (CD-13, CD-14, CD-15, CD-16)', () => {
    const methodDesc: MethodDescription = {
      kind: 'method',
      methodPath: MethodPath('helpers.uniqueArray'),
      signature: 'helpers.uniqueArray(source, length)',
      description: 'Takes an array and outputs a unique array.',
      params: [
        { name: 'source', type: 'ReadonlyArray<T> | (() => T)', optional: false },
        { name: 'length', type: 'number', optional: false },
      ],
      returnType: 'T[]',
      note: 'First argument must be a JSON array (callback functions are not supported).',
      examples: ['faker helpers.uniqueArray \'["Hello","World"]\' 2'],
    };

    const methodText = serializedOutput(methodDesc, 'text');
    expect(methodText).toBe(
      [
        'helpers.uniqueArray(source, length)',
        '  Takes an array and outputs a unique array.',
        'Parameters:',
        '  source: ReadonlyArray<T> | (() => T)',
        '  length: number',
        'Returns: T[]',
        'Note:',
        '  First argument must be a JSON array (callback functions are not supported).',
        'Examples:',
        '  faker helpers.uniqueArray \'["Hello","World"]\' 2',
      ].join('\n'),
    );
    expect(JSON.parse(serializedOutput(methodDesc, 'json'))).toEqual(methodDesc);

    const moduleDesc: MethodDescription = {
      kind: 'module',
      module: 'datatype',
      description: 'Basic data types (boolean)',
      methodCount: 1,
      methods: [{ name: 'boolean', signature: 'boolean(options?)', description: 'Returns true or false.' }],
    };
    expect(serializedOutput(moduleDesc, 'text')).toBe(
      ['datatype — Basic data types (boolean)', '1 method:', '  boolean(options?)  Returns true or false.'].join('\n'),
    );
    expect(JSON.parse(serializedOutput(moduleDesc, 'json'))).toEqual(moduleDesc);
  });

  it('CD-16 & I3 property: arbitrary MethodDescription values round-trip cleanly in JSON and produce deterministic text without blank lines or [object Object]', async () => {
    const cleanStrArb = fc
      .string({ minLength: 1, maxLength: 20 })
      .filter((s) => !s.includes('\n') && !s.includes('\r') && s.trim().length > 0);
    const paramArb = fc.record({
      name: cleanStrArb,
      type: cleanStrArb,
      optional: fc.boolean(),
    });
    const descArb: fc.Arbitrary<MethodDescription> = fc.oneof(
      fc.record({
        kind: fc.constant('tool' as const),
        name: cleanStrArb,
        summary: cleanStrArb,
        moduleCount: fc.integer({ min: 0, max: 50 }),
        methodCount: fc.integer({ min: 0, max: 500 }),
        localeCount: fc.integer({ min: 0, max: 100 }),
        capabilities: fc.array(fc.record({ label: cleanStrArb, example: cleanStrArb }), { minLength: 1, maxLength: 4 }),
        discovery: fc.array(fc.record({ command: cleanStrArb, description: cleanStrArb }), {
          minLength: 1,
          maxLength: 4,
        }),
        modules: fc.array(
          fc.record({ name: cleanStrArb, description: cleanStrArb, methodCount: fc.integer({ min: 0, max: 50 }) }),
          { maxLength: 4 },
        ),
      }),
      fc.record({
        kind: fc.constant('module' as const),
        module: cleanStrArb,
        description: cleanStrArb,
        methodCount: fc.integer({ min: 0, max: 50 }),
        methods: fc.array(fc.record({ name: cleanStrArb, signature: cleanStrArb, description: cleanStrArb }), {
          maxLength: 5,
        }),
      }),
      fc
        .record({
          kind: fc.constant('method' as const),
          methodPath: cleanStrArb.map((s) => MethodPath(`${s}.${s}`)),
          signature: cleanStrArb,
          description: cleanStrArb,
          params: fc.array(paramArb, { maxLength: 4 }),
          returnType: cleanStrArb,
          examples: fc.array(cleanStrArb, { maxLength: 3 }),
          note: fc.option(cleanStrArb, { nil: undefined }),
        })
        .map(({ note, ...rest }) => (note !== undefined ? { ...rest, note } : rest)),
    );

    await fc.assert(
      fc.property(descArb, (desc) => {
        const jsonOut = serializedOutput(desc, 'json');
        expect(JSON.parse(jsonOut)).toEqual(desc);

        const textOut = serializedOutput(desc, 'text');
        expect(textOut.length).toBeGreaterThan(0);
        expect(textOut).not.toContain('[object Object]');
        expect(textOut.split('\n').every((line) => line.trim().length > 0)).toBe(true);
        expect(serializedOutput(desc, 'text')).toBe(textOut);
      }),
      { numRuns: 150 },
    );
  });
});

describe('catalogListing and methodDescription derived queries (CD-9..CD-15, D24, D25)', () => {
  const sampleCatalog: Catalog = {
    modules: {
      word: ['noun', 'adjective'],
      airline: ['seat', 'airline'],
      helpers: ['uniqueArray'],
    },
    excludedHelpers: ['maybe', 'multiple'],
    locales: ['ja', 'en', 'base'],
  };

  const sampleMetadata: MetadataCatalog = {
    methods: {
      'airline.seat': {
        params: [{ name: 'options', type: '{ aircraft?: AircraftType }', optional: true }],
        returnType: 'string',
        description: 'Generates a random seat.',
        examples: ["faker airline.seat  # '12A'"],
      },
      'helpers.uniqueArray': {
        params: [
          { name: 'source', type: 'ReadonlyArray<T>', optional: false },
          { name: 'length', type: 'number', optional: false },
        ],
        returnType: 'T[]',
        description: 'Returns unique items.',
        examples: [],
      },
      'word.noun': {
        params: [],
        returnType: 'string',
        description: 'Returns a random noun.',
        examples: [],
      },
    },
  };

  it('derives modules, methods, locales, and search CatalogListing payloads directly without failing', () => {
    expect(catalogListing({ kind: 'modules', catalog: sampleCatalog })).toEqual({
      kind: 'modules',
      modules: [
        { name: 'airline', description: 'Airlines, airports, and flight data', methodCount: 2 },
        { name: 'helpers', description: 'Utility methods: pick from arrays, templates, regex', methodCount: 1 },
        { name: 'word', description: 'Random words: nouns, verbs, adjectives', methodCount: 2 },
      ],
    });

    expect(catalogListing({ kind: 'methods', catalog: sampleCatalog, module: 'airline' })).toEqual({
      kind: 'methods',
      module: 'airline',
      description: 'Airlines, airports, and flight data',
      methods: ['airline', 'seat'],
    });

    expect(catalogListing({ kind: 'locales', catalog: sampleCatalog })).toEqual({
      kind: 'locales',
      locales: ['base', 'en', 'ja'],
    });

    expect(
      catalogListing({
        kind: 'search',
        catalog: sampleCatalog,
        metadata: sampleMetadata,
        query: ' random ',
        module: 'word',
      }),
    ).toEqual({
      kind: 'search',
      query: 'random',
      module: 'word',
      matches: [{ methodPath: MethodPath('word.noun'), description: 'Returns a random noun.' }],
    });
  });

  it('derives tool, module, and method MethodDescription payloads including uniqueArray note and missing-entry fallback', () => {
    const tool = methodDescription({ kind: 'tool', catalog: sampleCatalog });
    expect(tool.kind).toBe('tool');
    if (tool.kind === 'tool') {
      expect(tool.moduleCount).toBe(3);
      expect(tool.methodCount).toBe(5);
      expect(tool.localeCount).toBe(3);
    }

    expect(
      methodDescription({ kind: 'module', catalog: sampleCatalog, metadata: sampleMetadata, module: 'airline' }),
    ).toEqual({
      kind: 'module',
      module: 'airline',
      description: 'Airlines, airports, and flight data',
      methodCount: 2,
      methods: [
        { name: 'airline', signature: 'airline()', description: '' },
        { name: 'seat', signature: 'seat(options?)', description: 'Generates a random seat.' },
      ],
    });

    const uniqueArray = methodDescription({
      kind: 'method',
      catalog: sampleCatalog,
      metadata: sampleMetadata,
      module: 'helpers',
      method: 'uniqueArray',
    });
    expect(uniqueArray).toMatchObject({
      kind: 'method',
      methodPath: MethodPath('helpers.uniqueArray'),
      signature: 'helpers.uniqueArray(source, length)',
      note: 'First argument must be a JSON array (callback functions are not supported).',
    });

    expect(
      methodDescription({
        kind: 'method',
        catalog: sampleCatalog,
        metadata: sampleMetadata,
        module: 'airline',
        method: 'airline',
      }),
    ).toEqual({
      kind: 'method',
      methodPath: MethodPath('airline.airline'),
      signature: 'airline.airline()',
      description: '',
      params: [],
      returnType: 'unknown',
      examples: [],
    });
  });
});
