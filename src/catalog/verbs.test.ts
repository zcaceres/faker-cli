import * as fc from 'fast-check';
import { describe as describeSuite, expect, it } from 'vitest';
import { MethodPath } from '../shared/types.ts';
import { type Catalog, getModuleDescription, type MetadataCatalog } from './nouns.ts';
import { describe as describeCatalog, listCatalog } from './verbs.ts';

const sampleCatalog: Catalog = {
  modules: {
    word: ['noun', 'adjective'],
    airline: ['seat', 'airline'],
    helpers: ['uniqueArray', 'fake'],
  },
  excludedHelpers: ['maybe', 'multiple'],
  locales: ['ja', 'en', 'base', 'de'],
};

describeSuite('listCatalog verb (CD-1, CD-2, CD-4, CD-9, CD-10, CD-11)', () => {
  it('lists all available modules sorted alphabetically with descriptions and method counts, defaulting to text format (CD-9, D23, D24)', () => {
    const result = listCatalog({}, { catalog: sampleCatalog });
    expect(result).toEqual({
      ok: true,
      value: {
        format: 'text',
        listing: {
          kind: 'modules',
          modules: [
            { name: 'airline', description: 'Airlines, airports, and flight data', methodCount: 2 },
            { name: 'helpers', description: 'Utility methods: pick from arrays, templates, regex', methodCount: 2 },
            { name: 'word', description: 'Random words: nouns, verbs, adjectives', methodCount: 2 },
          ],
        },
      },
    });
  });

  it('lists callable methods of a module in sorted order and supports json format (CD-10, CD-16, D23, D24)', () => {
    const result = listCatalog({ module: 'airline', format: 'json' }, { catalog: sampleCatalog });
    expect(result).toEqual({
      ok: true,
      value: {
        format: 'json',
        listing: {
          kind: 'methods',
          module: 'airline',
          description: 'Airlines, airports, and flight data',
          methods: ['airline', 'seat'],
        },
      },
    });
  });

  it('lists all supported locale codes in sorted order (CD-11, D12, D24)', () => {
    const result = listCatalog({ locales: true }, { catalog: sampleCatalog });
    expect(result).toEqual({
      ok: true,
      value: {
        format: 'text',
        listing: {
          kind: 'locales',
          locales: ['base', 'de', 'en', 'ja'],
        },
      },
    });
  });

  it('lists only callable helpers from the catalog and returns empty module descriptions for unknown or prototype keys (CD-10, D10)', () => {
    const helpersResult = listCatalog({ module: 'helpers' }, { catalog: sampleCatalog });
    expect(helpersResult.ok).toBe(true);
    if (helpersResult.ok && helpersResult.value.listing.kind === 'methods') {
      expect(helpersResult.value.listing.methods).toEqual(['fake', 'uniqueArray']);
      expect(helpersResult.value.listing.methods).not.toContain('maybe');
      expect(helpersResult.value.listing.methods).not.toContain('multiple');
    }

    for (const modName of Object.keys(sampleCatalog.modules)) {
      expect(getModuleDescription(modName).length).toBeGreaterThan(0);
    }
    expect(getModuleDescription('unknownModule')).toBe('');
    expect(getModuleDescription('toString')).toBe('');
    expect(getModuleDescription('__proto__')).toBe('');
  });

  it('refuses unknown modules, prototype keys, conflicting options, and unsupported formats with single-line errors (CD-1, CD-2, CD-4, D3, I4)', () => {
    expect(listCatalog({ module: 'fakemod' }, { catalog: sampleCatalog })).toEqual({
      ok: false,
      error: {
        kind: 'unknown_module',
        module: 'fakemod',
        message: 'Unknown module "fakemod".',
      },
    });

    for (const protoKey of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(listCatalog({ module: protoKey }, { catalog: sampleCatalog })).toEqual({
        ok: false,
        error: {
          kind: 'unknown_module',
          module: protoKey,
          message: `Unknown module "${protoKey}".`,
        },
      });
    }

    expect(listCatalog({ module: 'airline', locales: true }, { catalog: sampleCatalog })).toEqual({
      ok: false,
      error: {
        kind: 'conflicting_options',
        message: 'Cannot combine locales listing with a module filter.',
      },
    });

    expect(listCatalog({ format: 'yaml' }, { catalog: sampleCatalog })).toEqual({
      ok: false,
      error: {
        kind: 'invalid_format',
        value: 'yaml',
        message: 'Unknown format "yaml". Available: text, json.',
      },
    });
  });

  it('CD-1 & I4 property: arbitrary module strings succeed iff present as own catalog modules and refusals never contain raw CR or LF', async () => {
    const moduleArb = fc.oneof(
      fc.constantFrom('airline', 'helpers', 'word', 'toString', '__proto__', 'constructor', 'fakemod'),
      fc.string({ maxLength: 16 }),
      fc
        .tuple(fc.string({ maxLength: 6 }), fc.constantFrom('\n', '\r', '\r\n'), fc.string({ maxLength: 6 }))
        .map(([a, nl, b]) => `${a}${nl}${b}`),
    );

    await fc.assert(
      fc.property(moduleArb, (modName) => {
        const result = listCatalog({ module: modName }, { catalog: sampleCatalog });
        const expectedOk = Object.hasOwn(sampleCatalog.modules, modName);
        expect(result.ok).toBe(expectedOk);
        if (!result.ok) {
          expect(result.error.kind).toBe('unknown_module');
          expect(result.error.message).not.toMatch(/[\r\n]/);
        }
      }),
      { numRuns: 150 },
    );
  });

  it('CD-4 & I4 property: arbitrary format strings succeed iff text or json and refusals never contain raw CR or LF', async () => {
    const formatArb = fc.oneof(
      fc.constantFrom('text', 'json', 'yaml', 'csv', 'ndjson', ''),
      fc.string({ maxLength: 12 }),
      fc
        .tuple(fc.string({ maxLength: 4 }), fc.constantFrom('\n', '\r', '\r\n'), fc.string({ maxLength: 4 }))
        .map(([a, nl, b]) => `${a}${nl}${b}`),
    );

    await fc.assert(
      fc.property(formatArb, (fmt) => {
        const result = listCatalog({ format: fmt }, { catalog: sampleCatalog });
        expect(result.ok).toBe(fmt === 'text' || fmt === 'json');
        if (!result.ok) {
          expect(result.error.kind).toBe('invalid_format');
          expect(result.error.message).not.toMatch(/[\r\n]/);
        }
      }),
      { numRuns: 150 },
    );
  });
});

const sampleMetadata: MetadataCatalog = {
  methods: {
    'airline.airline': {
      params: [],
      returnType: 'Airline',
      description: 'Generates a random airline.',
      examples: ["faker airline.airline  # { name: 'American Airlines', iataCode: 'AA' }"],
    },
    'airline.seat': {
      params: [{ name: 'options', type: '{ aircraftType?: AircraftType; }', optional: true }],
      returnType: 'string',
      description: 'Generates a random seat.',
      examples: ["faker airline.seat  # '22C'", 'faker airline.seat \'{"aircraftType":"regional"}\'  # \'7A\''],
    },
    'helpers.fake': {
      params: [{ name: 'pattern', type: 'string | readonly string[]', optional: false }],
      returnType: 'string',
      description: 'Generator for combining faker methods based on a static string input.',
      examples: ['faker helpers.fake "{{person.firstName}}"'],
    },
    'helpers.uniqueArray': {
      params: [
        { name: 'source', type: 'ReadonlyArray<T> | (() => T)', optional: false },
        { name: 'length', type: 'number', optional: false },
      ],
      returnType: 'T[]',
      description: 'Takes an array of strings and outputs a unique array.',
      examples: ['faker helpers.uniqueArray \'["Hello","World","Goodbye"]\' 2'],
    },
    'word.adjective': {
      params: [{ name: 'options', type: 'number | { length?: number; }', optional: true }],
      returnType: 'string',
      description: 'Returns a random adjective.',
      examples: ['faker word.adjective'],
    },
    'word.noun': {
      params: [{ name: 'options', type: 'number | { length?: number; }', optional: true }],
      returnType: 'string',
      description: 'Returns a random noun.',
      examples: ['faker word.noun'],
    },
  },
};

describeSuite('describe verb (CD-4, CD-5, CD-6, CD-13, CD-14, CD-15)', () => {
  it('describes the tool overview when no target is provided (CD-13, D25)', () => {
    const result = describeCatalog({}, { catalog: sampleCatalog, metadata: sampleMetadata });
    expect(result.ok).toBe(true);
    if (!result.ok || result.value.description.kind !== 'tool') return;
    expect(result.value.format).toBe('text');
    expect(result.value.description.name).toBe('faker');
    expect(result.value.description.moduleCount).toBe(3);
    expect(result.value.description.methodCount).toBe(6);
    expect(result.value.description.localeCount).toBe(4);
    expect(result.value.description.capabilities.length).toBeGreaterThan(0);
    expect(result.value.description.discovery.length).toBeGreaterThan(0);
    expect(result.value.description.modules.map((m) => m.name)).toEqual(['airline', 'helpers', 'word']);
  });

  it('describes a module with sorted callable method signatures and excludes callback helpers (CD-14, D10, D25)', () => {
    const result = describeCatalog(
      { target: 'airline', format: 'json' },
      { catalog: sampleCatalog, metadata: sampleMetadata },
    );
    expect(result).toEqual({
      ok: true,
      value: {
        format: 'json',
        description: {
          kind: 'module',
          module: 'airline',
          description: 'Airlines, airports, and flight data',
          methodCount: 2,
          methods: [
            { name: 'airline', signature: 'airline()', description: 'Generates a random airline.' },
            { name: 'seat', signature: 'seat(options?)', description: 'Generates a random seat.' },
          ],
        },
      },
    });

    const helpersResult = describeCatalog({ target: 'helpers' }, { catalog: sampleCatalog, metadata: sampleMetadata });
    expect(helpersResult.ok).toBe(true);
    if (helpersResult.ok && helpersResult.value.description.kind === 'module') {
      const names = helpersResult.value.description.methods.map((m) => m.name);
      expect(names).toEqual(['fake', 'uniqueArray']);
      expect(names).not.toContain('maybe');
      expect(names).not.toContain('multiple');
    }
  });

  it('describes a callable method and includes the array-only note for helpers.uniqueArray (CD-15, D10, D25)', () => {
    const seatResult = describeCatalog(
      { target: 'airline.seat' },
      { catalog: sampleCatalog, metadata: sampleMetadata },
    );
    expect(seatResult).toEqual({
      ok: true,
      value: {
        format: 'text',
        description: {
          kind: 'method',
          methodPath: MethodPath('airline.seat'),
          signature: 'airline.seat(options?)',
          description: 'Generates a random seat.',
          params: [{ name: 'options', type: '{ aircraftType?: AircraftType; }', optional: true }],
          returnType: 'string',
          examples: ["faker airline.seat  # '22C'", 'faker airline.seat \'{"aircraftType":"regional"}\'  # \'7A\''],
        },
      },
    });

    const uniqueResult = describeCatalog(
      { target: 'helpers.uniqueArray' },
      { catalog: sampleCatalog, metadata: sampleMetadata },
    );
    expect(uniqueResult.ok).toBe(true);
    if (uniqueResult.ok && uniqueResult.value.description.kind === 'method') {
      expect(uniqueResult.value.description.note).toBe(
        'First argument must be a JSON array (callback functions are not supported).',
      );
    }
  });

  it('refuses unknown modules, unknown methods, malformed dotted targets, excluded helpers, and invalid formats (CD-4, CD-5, CD-6, D3, D10)', () => {
    expect(describeCatalog({ target: 'fakemod' }, { catalog: sampleCatalog, metadata: sampleMetadata })).toEqual({
      ok: false,
      error: { kind: 'unknown_module', module: 'fakemod', message: 'Unknown module "fakemod".' },
    });

    expect(describeCatalog({ target: 'toString' }, { catalog: sampleCatalog, metadata: sampleMetadata })).toEqual({
      ok: false,
      error: { kind: 'unknown_module', module: 'toString', message: 'Unknown module "toString".' },
    });

    expect(
      describeCatalog({ target: 'fakemod.firstName' }, { catalog: sampleCatalog, metadata: sampleMetadata }),
    ).toEqual({
      ok: false,
      error: { kind: 'unknown_module', module: 'fakemod', message: 'Unknown module "fakemod".' },
    });

    expect(
      describeCatalog({ target: 'airline.notAMethod' }, { catalog: sampleCatalog, metadata: sampleMetadata }),
    ).toEqual({
      ok: false,
      error: {
        kind: 'unknown_method',
        module: 'airline',
        method: 'notAMethod',
        message: 'Unknown method "airline.notAMethod".',
      },
    });

    for (const bad of ['', 'airline.a.b', 'airline.', '.seat', '  ']) {
      expect(describeCatalog({ target: bad }, { catalog: sampleCatalog, metadata: sampleMetadata })).toEqual({
        ok: false,
        error: {
          kind: 'invalid_target',
          target: bad,
          message: `Invalid target "${bad}". Expected <module> or <module.method>.`,
        },
      });
    }

    for (const excluded of ['helpers.multiple', 'helpers.maybe']) {
      expect(describeCatalog({ target: excluded }, { catalog: sampleCatalog, metadata: sampleMetadata })).toEqual({
        ok: false,
        error: {
          kind: 'excluded_helper',
          method: excluded,
          message: `Method "${excluded}" requires a callback function and is not callable.`,
        },
      });
    }

    expect(describeCatalog({ format: 'yaml' }, { catalog: sampleCatalog, metadata: sampleMetadata })).toEqual({
      ok: false,
      error: {
        kind: 'invalid_format',
        value: 'yaml',
        message: 'Unknown format "yaml". Available: text, json.',
      },
    });

    expect(describeCatalog({ target: 'fakemod' }, { catalog: sampleCatalog })).toEqual({
      ok: false,
      error: { kind: 'unknown_module', module: 'fakemod', message: 'Unknown module "fakemod".' },
    });
    expect(describeCatalog({ target: 'helpers.multiple' }, { catalog: sampleCatalog })).toEqual({
      ok: false,
      error: {
        kind: 'excluded_helper',
        method: 'helpers.multiple',
        message: 'Method "helpers.multiple" requires a callback function and is not callable.',
      },
    });
    expect(describeCatalog({ target: 'airline.seat' }, { catalog: sampleCatalog })).toEqual({
      ok: false,
      error: { kind: 'metadata_unavailable', message: 'Metadata catalog is unavailable.' },
    });
  });

  it('CD-5 & I4 property: arbitrary target strings classify cleanly and never emit raw CR or LF in refusal messages', async () => {
    const targetArb = fc.oneof(
      fc.constantFrom(
        'airline',
        'airline.seat',
        'helpers.uniqueArray',
        'helpers.multiple',
        'helpers.maybe',
        'toString',
        '__proto__',
        'airline.toString',
        'airline.a.b',
        'airline.',
        '.seat',
        '',
      ),
      fc.string({ maxLength: 18 }),
      fc
        .tuple(fc.string({ maxLength: 6 }), fc.constantFrom('\n', '\r', '\r\n'), fc.string({ maxLength: 6 }))
        .map(([a, nl, b]) => `${a}${nl}${b}`),
    );

    await fc.assert(
      fc.property(targetArb, (target) => {
        const result = describeCatalog({ target }, { catalog: sampleCatalog, metadata: sampleMetadata });

        if (target.trim() === '') {
          expect(result.ok).toBe(false);
          if (!result.ok) {
            expect(result.error.kind).toBe('invalid_target');
            expect(result.error.message).not.toMatch(/[\r\n]/);
          }
          return;
        }

        if (!target.includes('.')) {
          if (Object.hasOwn(sampleCatalog.modules, target)) {
            expect(result.ok).toBe(true);
            if (result.ok) {
              expect(result.value.description.kind).toBe('module');
            }
          } else {
            expect(result.ok).toBe(false);
            if (!result.ok) {
              expect(result.error.kind).toBe('unknown_module');
              expect(result.error.message).not.toMatch(/[\r\n]/);
            }
          }
          return;
        }

        const parts = target.split('.');
        const modName = parts[0];
        const methodName = parts[1];
        if (
          parts.length !== 2 ||
          modName === undefined ||
          methodName === undefined ||
          modName === '' ||
          methodName === ''
        ) {
          expect(result.ok).toBe(false);
          if (!result.ok) {
            expect(result.error.kind).toBe('invalid_target');
            expect(result.error.message).not.toMatch(/[\r\n]/);
          }
          return;
        }

        if (!Object.hasOwn(sampleCatalog.modules, modName)) {
          expect(result.ok).toBe(false);
          if (!result.ok) {
            expect(result.error.kind).toBe('unknown_module');
            expect(result.error.message).not.toMatch(/[\r\n]/);
          }
          return;
        }

        if (modName === 'helpers' && sampleCatalog.excludedHelpers.includes(methodName)) {
          expect(result.ok).toBe(false);
          if (!result.ok) {
            expect(result.error.kind).toBe('excluded_helper');
            expect(result.error.message).not.toMatch(/[\r\n]/);
          }
          return;
        }

        const callableMethods = sampleCatalog.modules[modName] ?? [];
        if (callableMethods.includes(methodName)) {
          expect(result.ok).toBe(true);
          if (result.ok) {
            expect(result.value.description.kind).toBe('method');
          }
        } else {
          expect(result.ok).toBe(false);
          if (!result.ok) {
            expect(result.error.kind).toBe('unknown_method');
            expect(result.error.message).not.toMatch(/[\r\n]/);
          }
        }
      }),
      { numRuns: 150 },
    );
  });

  it('CD-4 & I4 property: arbitrary format strings on describe succeed iff text or json and refusals never contain raw CR or LF', async () => {
    const formatArb = fc.oneof(
      fc.constantFrom('text', 'json', 'yaml', 'csv', 'ndjson', ''),
      fc.string({ maxLength: 12 }),
      fc
        .tuple(fc.string({ maxLength: 4 }), fc.constantFrom('\n', '\r', '\r\n'), fc.string({ maxLength: 4 }))
        .map(([a, nl, b]) => `${a}${nl}${b}`),
    );

    await fc.assert(
      fc.property(formatArb, (fmt) => {
        const result = describeCatalog(
          { target: 'airline.seat', format: fmt },
          { catalog: sampleCatalog, metadata: sampleMetadata },
        );
        expect(result.ok).toBe(fmt === 'text' || fmt === 'json');
        if (!result.ok) {
          expect(result.error.kind).toBe('invalid_format');
          expect(result.error.message).not.toMatch(/[\r\n]/);
        }
      }),
      { numRuns: 150 },
    );
  });

  it('filters callable methods via case-insensitive global and module-scoped keyword search and returns empty matches cleanly (CD-2, CD-3, CD-7, CD-12, D24)', () => {
    const globalHit = listCatalog({ search: 'SEAT' }, { catalog: sampleCatalog, metadata: sampleMetadata });
    expect(globalHit).toEqual({
      ok: true,
      value: {
        format: 'text',
        listing: {
          kind: 'search',
          query: 'SEAT',
          matches: [{ methodPath: MethodPath('airline.seat'), description: 'Generates a random seat.' }],
        },
      },
    });

    const descHit = listCatalog({ search: 'random' }, { catalog: sampleCatalog, metadata: sampleMetadata });
    expect(descHit.ok).toBe(true);
    if (descHit.ok && descHit.value.listing.kind === 'search') {
      expect(descHit.value.listing.matches.map((m) => m.methodPath)).toEqual([
        MethodPath('airline.airline'),
        MethodPath('airline.seat'),
        MethodPath('word.adjective'),
        MethodPath('word.noun'),
      ]);
    }

    const scopedHit = listCatalog(
      { module: 'word', search: 'random', format: 'json' },
      { catalog: sampleCatalog, metadata: sampleMetadata },
    );
    expect(scopedHit).toEqual({
      ok: true,
      value: {
        format: 'json',
        listing: {
          kind: 'search',
          query: 'random',
          module: 'word',
          matches: [
            { methodPath: MethodPath('word.adjective'), description: 'Returns a random adjective.' },
            { methodPath: MethodPath('word.noun'), description: 'Returns a random noun.' },
          ],
        },
      },
    });

    const zeroHit = listCatalog({ search: 'zzznomatchzzz' }, { catalog: sampleCatalog, metadata: sampleMetadata });
    expect(zeroHit).toEqual({
      ok: true,
      value: {
        format: 'text',
        listing: {
          kind: 'search',
          query: 'zzznomatchzzz',
          matches: [],
        },
      },
    });

    expect(listCatalog({ search: '' }, { catalog: sampleCatalog, metadata: sampleMetadata })).toEqual({
      ok: false,
      error: { kind: 'invalid_search', query: '', message: 'Search query must be non-empty.' },
    });

    expect(listCatalog({ search: '   \t\n ' }, { catalog: sampleCatalog, metadata: sampleMetadata })).toEqual({
      ok: false,
      error: { kind: 'invalid_search', query: '   \t\n ', message: 'Search query must be non-empty.' },
    });

    expect(
      listCatalog({ locales: true, search: 'seat' }, { catalog: sampleCatalog, metadata: sampleMetadata }),
    ).toEqual({
      ok: false,
      error: { kind: 'conflicting_options', message: 'Cannot combine locales listing with a keyword search.' },
    });

    expect(
      listCatalog({ module: 'fakemod', search: 'seat' }, { catalog: sampleCatalog, metadata: sampleMetadata }),
    ).toEqual({
      ok: false,
      error: { kind: 'unknown_module', module: 'fakemod', message: 'Unknown module "fakemod".' },
    });

    expect(listCatalog({ search: 'seat' }, { catalog: sampleCatalog })).toEqual({
      ok: false,
      error: { kind: 'metadata_unavailable', message: 'Metadata catalog is unavailable.' },
    });
  });

  it('falls back gracefully to minimal signature info when a callable method lacks a static metadata entry (CD-15, D26)', () => {
    const emptyMeta: MetadataCatalog = { methods: {} };
    const seatFallback = describeCatalog({ target: 'airline.seat' }, { catalog: sampleCatalog, metadata: emptyMeta });
    expect(seatFallback).toEqual({
      ok: true,
      value: {
        format: 'text',
        description: {
          kind: 'method',
          methodPath: MethodPath('airline.seat'),
          signature: 'airline.seat()',
          description: '',
          params: [],
          returnType: 'unknown',
          examples: [],
        },
      },
    });

    const uniqueFallback = describeCatalog(
      { target: 'helpers.uniqueArray' },
      { catalog: sampleCatalog, metadata: emptyMeta },
    );
    expect(uniqueFallback.ok).toBe(true);
    if (uniqueFallback.ok && uniqueFallback.value.description.kind === 'method') {
      expect(uniqueFallback.value.description.note).toBe(
        'First argument must be a JSON array (callback functions are not supported).',
      );
    }
  });

  it('CD-12 & D24 property: keyword search is case-insensitive, module-scoped results are subsets of global results, and excluded helpers never appear', async () => {
    const queryArb = fc.oneof(
      fc.constantFrom('seat', 'random', 'array', 'airline', 'unique', 'maybe', 'multiple', 'noun', 'zzznope'),
      fc.string({ minLength: 1, maxLength: 8 }).filter((s) => s.trim().length > 0),
    );
    const modArb = fc.constantFrom('airline', 'helpers', 'word');

    await fc.assert(
      fc.property(queryArb, modArb, (q, mod) => {
        const lower = listCatalog({ search: q.toLowerCase() }, { catalog: sampleCatalog, metadata: sampleMetadata });
        const upper = listCatalog({ search: q.toUpperCase() }, { catalog: sampleCatalog, metadata: sampleMetadata });
        const scoped = listCatalog({ module: mod, search: q }, { catalog: sampleCatalog, metadata: sampleMetadata });
        expect(lower.ok).toBe(true);
        expect(upper.ok).toBe(true);
        expect(scoped.ok).toBe(true);
        if (
          !lower.ok ||
          !upper.ok ||
          !scoped.ok ||
          lower.value.listing.kind !== 'search' ||
          upper.value.listing.kind !== 'search' ||
          scoped.value.listing.kind !== 'search'
        ) {
          return;
        }
        const lowerPaths = lower.value.listing.matches.map((m) => m.methodPath);
        const upperPaths = upper.value.listing.matches.map((m) => m.methodPath);
        expect(lowerPaths).toEqual(upperPaths);
        expect(lowerPaths).not.toContain(MethodPath('helpers.maybe'));
        expect(lowerPaths).not.toContain(MethodPath('helpers.multiple'));

        const scopedPaths = scoped.value.listing.matches.map((m) => m.methodPath);
        const expectedScoped = lowerPaths.filter((p) => p.startsWith(`${mod}.`));
        expect(scopedPaths).toEqual(expectedScoped);
      }),
      { numRuns: 150 },
    );
  });

  it('CD-3 & I4 property: whitespace-only search queries always refuse with invalid_search and single-line messages', async () => {
    const wsArb = fc
      .array(fc.constantFrom(' ', '\t', '\n', '\r'), { minLength: 0, maxLength: 8 })
      .map((chars) => chars.join(''));

    await fc.assert(
      fc.property(wsArb, (ws) => {
        const result = listCatalog({ search: ws }, { catalog: sampleCatalog, metadata: sampleMetadata });
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error.kind).toBe('invalid_search');
          expect(result.error.message).not.toMatch(/[\r\n]/);
        }
      }),
      { numRuns: 100 },
    );
  });
});
