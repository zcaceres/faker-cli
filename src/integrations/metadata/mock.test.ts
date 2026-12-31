import { describe, expect, it } from 'vitest';
import { getModuleDescription } from '../../catalog/nouns.ts';
import { getFakerCatalog } from '../faker/engine.ts';
import { extractFakerMetadata } from './extract.ts';
import { createMetadataMock } from './mock.ts';
import { getStaticMetadataCatalog } from './static.ts';

describe('metadata catalog integration (CD-8, D10, D26)', () => {
  it('maintains 100% parity between static metadata and every callable runtime catalog method while excluding callback helpers', () => {
    const runtimeCatalog = getFakerCatalog();
    const staticResult = getStaticMetadataCatalog();
    expect(staticResult.ok).toBe(true);
    if (!staticResult.ok) return;

    const { methods } = staticResult.value;
    const expectedPaths = new Set<string>();
    for (const [mod, modMethods] of Object.entries(runtimeCatalog.modules)) {
      expect(getModuleDescription(mod).length, `${mod} module description non-empty`).toBeGreaterThan(0);
      for (const method of modMethods) {
        const fullPath = `${mod}.${method}`;
        expectedPaths.add(fullPath);
        expect(Object.hasOwn(methods, fullPath)).toBe(true);
      }
    }

    const helperMethods = runtimeCatalog.modules.helpers ?? [];
    expect(helperMethods).toContain('uniqueArray');
    expect(helperMethods).not.toContain('maybe');
    expect(helperMethods).not.toContain('multiple');

    for (const excluded of runtimeCatalog.excludedHelpers) {
      expect(Object.hasOwn(methods, `helpers.${excluded}`)).toBe(false);
    }

    expect(Object.keys(methods).length).toBe(expectedPaths.size);
  });

  it('extracts metadata dynamically from installed @faker-js/faker exports matching committed static metadata', () => {
    const extracted = extractFakerMetadata();
    const staticResult = getStaticMetadataCatalog();
    expect(staticResult.ok).toBe(true);
    if (!staticResult.ok) return;
    expect(extracted).toEqual(staticResult.value);
  });

  it('exposes a mock wrapping static metadata with one-shot failNext and omit controls (CD-7, CD-15, D26)', () => {
    const mock = createMetadataMock();
    const result = mock.getMetadataCatalog();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.hasOwn(result.value.methods, 'airline.seat')).toBe(true);
      expect(Object.hasOwn(result.value.methods, 'helpers.uniqueArray')).toBe(true);
    }

    expect(mock.failNext('disk   corrupt\nline')).toBe('disk corrupt line');
    expect(mock.getMetadataCatalog()).toEqual({
      ok: false,
      error: {
        kind: 'metadata_unavailable',
        message: 'Metadata catalog failed: disk corrupt line',
      },
    });
    expect(mock.getMetadataCatalog().ok).toBe(true);

    expect(mock.omit('airline.seat')).toBe('airline.seat');
    const afterOmit = mock.getMetadataCatalog();
    expect(afterOmit.ok).toBe(true);
    if (afterOmit.ok) {
      expect(Object.hasOwn(afterOmit.value.methods, 'airline.seat')).toBe(false);
      expect(Object.hasOwn(afterOmit.value.methods, 'airline.airline')).toBe(true);
    }
  });

  it('enforces clean single-line descriptions and well-formed CLI examples across all 260 static metadata entries (CD-15, D25, D26)', () => {
    const staticResult = getStaticMetadataCatalog();
    expect(staticResult.ok).toBe(true);
    if (!staticResult.ok) return;

    const { methods } = staticResult.value;
    for (const [fullPath, entry] of Object.entries(methods)) {
      expect(entry.description.length, `${fullPath} description non-empty`).toBeGreaterThan(0);
      expect(entry.description, `${fullPath} description single-line`).not.toMatch(/[\r\n]/);
      expect(entry.description, `${fullPath} description has no code fence`).not.toContain('```');
      expect(entry.description, `${fullPath} description has no [object Object]`).not.toContain('[object Object]');

      let parenBalance = 0;
      for (const ch of entry.description) {
        if (ch === '(') parenBalance++;
        else if (ch === ')') parenBalance--;
      }
      expect(parenBalance, `${fullPath} description balanced parens`).toBe(0);

      for (const example of entry.examples) {
        expect(example, `${fullPath} example single-line`).not.toMatch(/[\r\n]/);
        expect(example, `${fullPath} example starts with faker <path>`).toMatch(
          new RegExp(`^faker ${fullPath.replace('.', '\\.')}(?:$|\\s)`),
        );
        const beforeComment = example.split('  # ')[0] ?? example;
        expect(beforeComment, `${fullPath} example has no leaked JS // comment`).not.toContain('//');
        expect(beforeComment, `${fullPath} example has no JS BigInt suffix`).not.toMatch(/\b\d+n\b/);
        expect(beforeComment, `${fullPath} example has no JS faker.<mod>.<meth>( call`).not.toMatch(
          /faker\.[A-Za-z_]+\.[A-Za-z_]+\(/,
        );
      }
    }

    expect(methods['hacker.ingverb']?.description).toMatch(/\)\.?$/);
    expect(methods['string.symbol']?.description).not.toContain('```');
    expect(methods['number.bigInt']?.examples).toContain('faker number.bigInt 100  # 52n');
    expect(methods['number.bigInt']?.examples).toContain('faker number.bigInt \'{"min":1000000}\'  # 431433n');
    expect(methods['helpers.enumValue']?.examples.every((e) => !e.includes(') //'))).toBe(true);
  });

  it('captures the general catch-all overload for overloaded Faker methods (CD-14, CD-15, D25, D26)', () => {
    const staticResult = getStaticMetadataCatalog();
    expect(staticResult.ok).toBe(true);
    if (!staticResult.ok) return;

    const { methods } = staticResult.value;

    expect(methods['color.rgb']).toMatchObject({
      returnType: 'string | number[]',
      params: [{ name: 'options', optional: true }],
    });
    expect(methods['color.rgb']?.params[0]?.type).toContain('format');
    expect(methods['color.rgb']?.examples.length).toBeGreaterThan(1);

    expect(methods['string.uuid']?.params).toEqual([
      {
        name: 'options',
        type: '{ version?: 4 | 7; refDate?: string | Date | number; }',
        optional: true,
      },
    ]);
    expect(methods['string.uuid']?.examples.length).toBeGreaterThan(1);

    expect(methods['date.birthdate']?.params[0]?.type).toContain("mode: 'age' | 'year'");
    expect(methods['date.birthdate']?.examples.length).toBeGreaterThan(1);

    expect(methods['finance.accountNumber']?.params[0]).toEqual({
      name: 'optionsOrLength',
      type: 'number | { length?: number; }',
      optional: true,
    });

    expect(methods['helpers.fake']?.params[0]).toEqual({
      name: 'pattern',
      type: 'string | ReadonlyArray<string>',
      optional: false,
    });

    expect(methods['helpers.shuffle']).toMatchObject({
      description: 'Returns a randomized version of the array.',
      params: [
        { name: 'list', type: 'T[]', optional: false },
        { name: 'options', type: '{ inplace?: boolean; }', optional: true },
      ],
    });
    expect(methods['helpers.shuffle']?.examples.length).toBeGreaterThan(1);
  });
});
