import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { renderError, renderHelp, renderVersion } from './format.ts';

describe('CLI presentation helpers (D27, D29, D31, I4)', () => {
  it('renders deterministic help text covering usage, flags, environment limits, and separator', () => {
    const help = renderHelp();

    expect(help).toContain('faker - Agent-friendly CLI for @faker-js/faker');
    expect(help).toContain('faker <module.method> [args...] [options]');
    expect(help).toContain('faker --schema <json|file|-> [options]');
    expect(help).toContain('faker --list [module] [--locales | --search <query>] [--json]');
    expect(help).toContain('faker --describe [target] [--json]');
    expect(help).toContain('-n, --count <N>');
    expect(help).toContain('-s, --seed <N|N,N,...>');
    expect(help).toContain('-L, --locale <L|L,...>');
    expect(help).toContain('--ref-date <ISO>');
    expect(help).toContain('-f, --format <FMT>');
    expect(help).toContain('--json');
    expect(help).toContain('FAKER_MAX_COUNT');
    expect(help).toContain('FAKER_MAX_DEPTH');
    expect(help).toContain('FAKER_MAX_NODES');
    expect(help).toContain('Use -- before positional arguments that start with -.');
  });

  it('renders trimmed package version text', () => {
    expect(renderVersion('0.0.0')).toBe('0.0.0');
    expect(renderVersion(' 1.2.3\n')).toBe('1.2.3');
  });

  it('formats errors with Error: prefix and flattens embedded newlines into single spaces', () => {
    expect(renderError('Unknown flag "--bogus".')).toBe('Error: Unknown flag "--bogus".');
    expect(renderError('line one\nline two\r\nline three')).toBe('Error: line one line two line three');
    expect(renderError('  spaced\r\n  error  ')).toBe('Error: spaced error');
    expect(renderError('   \n\r  ')).toBe('Error: Unknown error.');
  });

  it('I4 property: renderError flattens arbitrary strings with CR, LF, CRLF, tabs, and Unicode line separators into one Error: line', async () => {
    const multilineArb = fc
      .array(
        fc.oneof(fc.string({ maxLength: 20 }), fc.constantFrom('\n', '\r', '\r\n', '\t', '   ', '\u2028', '\u2029')),
        { minLength: 1, maxLength: 20 },
      )
      .map((parts) => parts.join(''));

    await fc.assert(
      fc.property(multilineArb, (raw) => {
        const rendered = renderError(raw);
        expect(rendered.startsWith('Error: ')).toBe(true);
        expect(rendered.length).toBeGreaterThan('Error: '.length);
        expect(rendered.includes('\n')).toBe(false);
        expect(rendered.includes('\r')).toBe(false);
        expect(rendered.includes('\u2028')).toBe(false);
        expect(rendered.includes('\u2029')).toBe(false);

        const tokens = raw.split(/\s+/).filter((token) => token.length > 0);
        if (tokens.length === 0) {
          expect(rendered).toBe('Error: Unknown error.');
        } else {
          expect(rendered).toBe(`Error: ${tokens.join(' ')}`);
        }
      }),
      { numRuns: 150, seed: 20261231 },
    );
  });
});
