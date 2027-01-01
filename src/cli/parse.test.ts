import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CLI_MAX_COUNT, DEFAULT_CLI_MAX_NODES, DEFAULT_MAX_DEPTH } from '../shared/limits.ts';
import { parseTextArgument } from '../shared/parse.ts';
import { err, ok } from '../shared/types.ts';
import { classifySchemaSource, parseCliInvocation, resolveSchemaInput } from './parse.ts';

describe('parseCliInvocation (CS-1..CS-10, D27, D29, D30, D31)', () => {
  describe('meta commands and bare invocation', () => {
    it('accepts --help and -h and bypasses invalid startup env limits', () => {
      const badEnv = { FAKER_MAX_COUNT: '0', FAKER_MAX_DEPTH: 'nope', FAKER_MAX_NODES: '-1' };

      expect(parseCliInvocation(['--help'], badEnv)).toEqual({ ok: true, value: { kind: 'help' } });
      expect(parseCliInvocation(['-h'], badEnv)).toEqual({ ok: true, value: { kind: 'help' } });
    });

    it('accepts --version, -v, and -V and bypasses invalid startup env limits', () => {
      const badEnv = { FAKER_MAX_COUNT: 'bad' };

      expect(parseCliInvocation(['--version'], badEnv)).toEqual({ ok: true, value: { kind: 'version' } });
      expect(parseCliInvocation(['-v'], badEnv)).toEqual({ ok: true, value: { kind: 'version' } });
      expect(parseCliInvocation(['-V'], badEnv)).toEqual({ ok: true, value: { kind: 'version' } });
    });

    it('refuses extra flags or arguments alongside --help or --version', () => {
      const cases: readonly (readonly [readonly string[], string])[] = [
        [['--help', 'person.firstName'], 'Flag "--help" cannot be combined with other flags or arguments.'],
        [['person.firstName', '-h'], 'Flag "--help" cannot be combined with other flags or arguments.'],
        [['--version', '--json'], 'Flag "--version" cannot be combined with other flags or arguments.'],
        [['-v', '-V'], 'Flag "--version" cannot be combined with other flags or arguments.'],
        [['--help', '--version'], 'Flag "--help" cannot be combined with other flags or arguments.'],
      ];

      for (const [argv, expected] of cases) {
        const res = parseCliInvocation(argv, {});
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.kind).toBe('conflicting_mode');
          expect(res.error.message).toBe(expected);
        }
      }
    });

    it('refuses bare invocation with no arguments', () => {
      const res = parseCliInvocation([], {});
      expect(res).toEqual({
        ok: false,
        error: {
          kind: 'missing_command',
          message: 'No command or method specified. Run "faker --help" for usage.',
        },
      });
    });
  });

  describe('startup environment limits (D29, I7)', () => {
    it('uses CLI defaults when env vars are unset and overrides when valid', () => {
      const defaultRes = parseCliInvocation(['person.firstName'], {});
      expect(defaultRes.ok).toBe(true);
      if (defaultRes.ok && defaultRes.value.kind === 'generate') {
        expect(defaultRes.value.limits).toEqual({
          maxCount: DEFAULT_CLI_MAX_COUNT,
          maxDepth: DEFAULT_MAX_DEPTH,
          maxNodes: DEFAULT_CLI_MAX_NODES,
        });
      }

      const customRes = parseCliInvocation(['person.firstName'], {
        FAKER_MAX_COUNT: '25',
        FAKER_MAX_DEPTH: '8',
        FAKER_MAX_NODES: '500',
      });
      expect(customRes.ok).toBe(true);
      if (customRes.ok && customRes.value.kind === 'generate') {
        expect(customRes.value.limits).toEqual({ maxCount: 25, maxDepth: 8, maxNodes: 500 });
      }
    });

    it('fails fast on invalid FAKER_MAX_COUNT, FAKER_MAX_DEPTH, or FAKER_MAX_NODES', () => {
      const r1 = parseCliInvocation(['person.firstName'], { FAKER_MAX_COUNT: '0' });
      expect(r1).toEqual({
        ok: false,
        error: { kind: 'invalid_env', message: 'Invalid FAKER_MAX_COUNT "0". Must be a positive integer.' },
      });

      const r2 = parseCliInvocation(['person.firstName'], { FAKER_MAX_DEPTH: 'nope' });
      expect(r2).toEqual({
        ok: false,
        error: { kind: 'invalid_env', message: 'Invalid FAKER_MAX_DEPTH "nope". Must be a positive integer.' },
      });

      const r3 = parseCliInvocation(['person.firstName'], { FAKER_MAX_NODES: '-5' });
      expect(r3).toEqual({
        ok: false,
        error: { kind: 'invalid_env', message: 'Invalid FAKER_MAX_NODES "-5". Must be a positive integer.' },
      });
    });

    it('D29 & I7 property: positive safe integers succeed for all three env caps while non-positive or non-base-10 strings fail', async () => {
      await fc.assert(
        fc.property(
          fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
          fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
          fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
          (maxCount, maxDepth, maxNodes) => {
            const res = parseCliInvocation(['person.firstName'], {
              FAKER_MAX_COUNT: String(maxCount),
              FAKER_MAX_DEPTH: String(maxDepth),
              FAKER_MAX_NODES: String(maxNodes),
            });
            expect(res.ok).toBe(true);
            if (res.ok && res.value.kind === 'generate') {
              expect(res.value.limits).toEqual({ maxCount, maxDepth, maxNodes });
            }
          },
        ),
        { numRuns: 100, seed: 20261232 },
      );

      const badValues = fc.oneof(
        fc.integer({ min: -1000, max: 0 }).map(String),
        fc.constantFrom('', ' ', '1.5', '0x10', '1e3', 'Infinity', 'NaN', '9007199254740993', '10\n20'),
      );
      await fc.assert(
        fc.property(fc.constantFrom('FAKER_MAX_COUNT', 'FAKER_MAX_DEPTH', 'FAKER_MAX_NODES'), badValues, (key, val) => {
          const res = parseCliInvocation(['person.firstName'], { [key]: val });
          expect(res.ok).toBe(false);
          if (!res.ok) {
            expect(res.error.kind).toBe('invalid_env');
            expect(res.error.message).toContain(key);
            expect(res.error.message.includes('\n')).toBe(false);
          }
        }),
        { numRuns: 100, seed: 20261233 },
      );
    });
  });

  describe('value generation flags, aliases, and -- separator (CS-8, CS-9, D27)', () => {
    it('parses positional method path, multi-arg JSON/raw fallback, long/equals/short flags, and comma-separated lists', () => {
      const res = parseCliInvocation(
        [
          'helpers.mustache',
          'Hi-{{name}}',
          '{"name":"Ada"}',
          '-n',
          '2',
          '--seed=12,-34,56',
          '-L',
          'de_CH,de',
          '--ref-date=2025-01-01T00:00:00.000Z',
          '-f',
          'ndjson',
        ],
        {},
      );
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual({
          kind: 'generate',
          methodPath: 'helpers.mustache',
          args: ['Hi-{{name}}', { name: 'Ada' }],
          options: {
            count: 2,
            seed: [12, -34, 56],
            localeChain: ['de_CH', 'de'],
            refDate: '2025-01-01T00:00:00.000Z',
            format: 'ndjson',
          },
          limits: {
            maxCount: DEFAULT_CLI_MAX_COUNT,
            maxDepth: DEFAULT_MAX_DEPTH,
            maxNodes: DEFAULT_CLI_MAX_NODES,
          },
        });
      }
    });

    it('accepts negative single seeds and flags placed before the method path', () => {
      const res = parseCliInvocation(['-s', '-42', '--format=csv', 'number.int', '10'], {});
      expect(res.ok).toBe(true);
      if (res.ok && res.value.kind === 'generate') {
        expect(res.value.methodPath).toBe('number.int');
        expect(res.value.args).toEqual([10]);
        expect(res.value.options).toEqual({ seed: -42, format: 'csv' });
      }
    });

    it('passes dash-prefixed tokens after -- as positional arguments without treating them as flags', () => {
      const res = parseCliInvocation(['helpers.fake', '--', '-literal-{{person.firstName}}', '--also-literal'], {});
      expect(res.ok).toBe(true);
      if (res.ok && res.value.kind === 'generate') {
        expect(res.value.methodPath).toBe('helpers.fake');
        expect(res.value.args).toEqual(['-literal-{{person.firstName}}', '--also-literal']);
      }
    });

    it('D27 property: arbitrary dash-prefixed tokens after -- always arrive in args without unknown-flag failure', async () => {
      await fc.assert(
        fc.property(
          fc.array(
            fc.string({ minLength: 1, maxLength: 20 }).map((s) => `-${s}`),
            { minLength: 1, maxLength: 5 },
          ),
          (dashTokens) => {
            const res = parseCliInvocation(['helpers.fake', '--', ...dashTokens], {});
            expect(res.ok).toBe(true);
            if (res.ok && res.value.kind === 'generate') {
              expect(res.value.args).toEqual(dashTokens.map(parseTextArgument));
            }
          },
        ),
        { numRuns: 100, seed: 20261234 },
      );
    });
  });

  describe('schema and discovery command parsing (D27, D28, D30)', () => {
    it('parses --schema with inline JSON, negative JSON root numbers, file path, or stdin dash alongside generation options', () => {
      const res = parseCliInvocation(['--schema=-', '--count=3', '-f', 'ndjson'], {});
      expect(res.ok).toBe(true);
      if (res.ok && res.value.kind === 'generate_schema') {
        expect(res.value.source).toBe('-');
        expect(res.value.options).toEqual({ count: 3, format: 'ndjson' });
      }

      for (const raw of ['-42', '-0', '-1.5']) {
        const negRes = parseCliInvocation(['--schema', raw], {});
        expect(negRes.ok).toBe(true);
        if (negRes.ok && negRes.value.kind === 'generate_schema') {
          expect(negRes.value.source).toBe(raw);
          expect(classifySchemaSource(negRes.value.source)).toEqual({ kind: 'inline', schema: JSON.parse(raw) });
        }
      }
    });

    it('D16, D27 & D28 property: every JSON-serialized value round-trips through --schema (space-separated and =) into inline classification', async () => {
      await fc.assert(
        fc.property(fc.jsonValue(), (value) => {
          const serialized = JSON.stringify(value);
          const expected = JSON.parse(serialized);
          for (const argv of [['--schema', serialized], [`--schema=${serialized}`]]) {
            const parsed = parseCliInvocation(argv, {});
            expect(parsed.ok).toBe(true);
            if (parsed.ok && parsed.value.kind === 'generate_schema') {
              expect(classifySchemaSource(parsed.value.source)).toEqual({ kind: 'inline', schema: expected });
            }
          }
        }),
        { numRuns: 150, seed: 20261242 },
      );
    });

    it('parses --list and --describe forms with optional targets, --locales, --search, and --json', () => {
      expect(parseCliInvocation(['--list'], {})).toMatchObject({
        ok: true,
        value: { kind: 'list_catalog', json: false },
      });
      expect(parseCliInvocation(['-l', 'person', '--search=email', '--json'], {})).toMatchObject({
        ok: true,
        value: { kind: 'list_catalog', module: 'person', search: 'email', json: true },
      });
      expect(parseCliInvocation(['--list', '--locales', '--json'], {})).toMatchObject({
        ok: true,
        value: { kind: 'list_catalog', locales: true, json: true },
      });
      expect(parseCliInvocation(['--describe', '--json'], {})).toMatchObject({
        ok: true,
        value: { kind: 'describe', json: true },
      });
      expect(parseCliInvocation(['--describe=number.int', '--json'], {})).toMatchObject({
        ok: true,
        value: { kind: 'describe', target: 'number.int', json: true },
      });
    });
  });

  describe('strict validation refusals (CS-6, CS-7, D3, D23, D27, D30)', () => {
    it('rejects unknown long, short, bundled, and legacy --info flags', () => {
      for (const flag of ['--bogus', '--bogus=1', '-x', '-lh', '-n=2', '--info']) {
        const res = parseCliInvocation(['person.firstName', flag], {});
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.kind).toBe('unknown_flag');
          expect(res.error.message).toContain('Unknown flag');
        }
      }
    });

    it('rejects missing values for value-taking flags', () => {
      for (const flag of [
        '--count',
        '-n',
        '--seed',
        '-s',
        '--locale',
        '-L',
        '--ref-date',
        '--format',
        '-f',
        '--schema',
        '--search',
      ]) {
        const res = parseCliInvocation(['person.firstName', flag], {});
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.kind).toBe('missing_flag_value');
          expect(res.error.message).toContain('Missing value for');
        }
      }
    });

    it('rejects duplicate flags including mixed short and long aliases', () => {
      const duplicates: readonly (readonly [readonly string[], string])[] = [
        [['person.firstName', '-n', '1', '--count', '2'], 'Duplicate flag "--count".'],
        [['person.firstName', '-s', '1', '--seed=2'], 'Duplicate flag "--seed".'],
        [['person.firstName', '-L', 'en', '--locale', 'de'], 'Duplicate flag "--locale".'],
        [['person.firstName', '-f', 'json', '--format', 'csv'], 'Duplicate flag "--format".'],
        [['person.firstName', '--ref-date', '2025-01-01', '--ref-date=2025-01-02'], 'Duplicate flag "--ref-date".'],
        [['--schema', '{}', '--schema', '[]'], 'Duplicate flag "--schema".'],
        [['-l', '--list'], 'Duplicate flag "--list".'],
        [['--describe', '--describe', 'person'], 'Duplicate flag "--describe".'],
        [['--list', '--json', '--json'], 'Duplicate flag "--json".'],
        [['--list', '--locales', '--locales'], 'Duplicate flag "--locales".'],
        [['--list', '--search', 'a', '--search=b'], 'Duplicate flag "--search".'],
      ];

      for (const [argv, expected] of duplicates) {
        const res = parseCliInvocation(argv, {});
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.kind).toBe('duplicate_flag');
          expect(res.error.message).toBe(expected);
        }
      }
    });

    it('rejects mode conflicts, cross-mode flags, standalone discovery modifiers, and unexpected args', () => {
      const conflicts: readonly (readonly [readonly string[], string])[] = [
        [['person.firstName', '--schema', '{"a":1}'], 'Cannot combine --schema with a positional method path.'],
        [['--list', '--describe'], 'Cannot combine --list with --describe.'],
        [['--list', '--schema', '{}'], 'Cannot combine --list with --schema.'],
        [['--describe', '--schema', '{}'], 'Cannot combine --describe with --schema.'],
        [['--list', '--seed', '42'], 'Flag "--seed" cannot be used with --list.'],
        [['--describe', '--format', 'json'], 'Flag "--format" cannot be used with --describe.'],
        [['person.firstName', '--json'], 'Flag "--json" cannot be used with value generation.'],
        [['--schema', '{}', '--json'], 'Flag "--json" cannot be used with --schema.'],
        [['--locales'], 'Flag "--locales" requires --list.'],
        [['--search', 'email'], 'Flag "--search" requires --list.'],
        [['--describe', '--search', 'email'], 'Flag "--search" requires --list.'],
        [['--list', 'person', 'extra'], 'Unexpected argument "extra".'],
        [['--describe', 'person', 'extra'], 'Unexpected argument "extra".'],
      ];

      for (const [argv, expected] of conflicts) {
        const res = parseCliInvocation(argv, {});
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.message).toBe(expected);
        }
      }
    });

    it('rejects value-taking flags followed by another flag token instead of swallowing the flag (CS-6, D3, D27)', () => {
      const cases: readonly (readonly [readonly string[], string])[] = [
        [['--list', '--search', '--json'], 'Missing value for --search.'],
        [['--list', '--search', '--bogus'], 'Missing value for --search.'],
        [['--schema', '--bogus'], 'Missing value for --schema.'],
        [['--schema', '--count', '2'], 'Missing value for --schema.'],
        [['person.firstName', '--count', '--seed', '42'], 'Missing value for --count.'],
        [['person.firstName', '--seed', '--locale', 'de'], 'Missing value for --seed.'],
        [['person.firstName', '--locale', '--count', '2'], 'Missing value for --locale.'],
        [['person.firstName', '--format', '--seed', '1'], 'Missing value for --format.'],
        [['person.firstName', '--ref-date', '--seed', '1'], 'Missing value for --ref-date.'],
      ];

      for (const [argv, expected] of cases) {
        const res = parseCliInvocation(argv, {});
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.kind).toBe('missing_flag_value');
          expect(res.error.message).toBe(expected);
        }
      }
    });

    it('D27 property: space-separated value-taking flags followed by any non-numeric flag always fail with missing_flag_value', async () => {
      const valueFlags = fc.constantFrom(
        ['--count', '--count'] as const,
        ['-n', '--count'] as const,
        ['--seed', '--seed'] as const,
        ['-s', '--seed'] as const,
        ['--locale', '--locale'] as const,
        ['-L', '--locale'] as const,
        ['--ref-date', '--ref-date'] as const,
        ['--format', '--format'] as const,
        ['-f', '--format'] as const,
        ['--schema', '--schema'] as const,
        ['--search', '--search'] as const,
      );
      const nextFlags = fc.constantFrom('--json', '--bogus', '--seed', '--count', '--locale', '-l', '-x');

      await fc.assert(
        fc.property(valueFlags, nextFlags, ([flag, canonical], nextFlag) => {
          const prefix = canonical === '--search' ? ['--list'] : canonical === '--schema' ? [] : ['person.firstName'];
          const res = parseCliInvocation([...prefix, flag, nextFlag], {});
          expect(res.ok).toBe(false);
          if (!res.ok) {
            expect(res.error.kind).toBe('missing_flag_value');
            expect(res.error.message).toBe(`Missing value for ${canonical}.`);
          }
        }),
        { numRuns: 100, seed: 20261235 },
      );
    });

    it('rejects invalid numeric count and seed values at the CLI edge', () => {
      const badCount = parseCliInvocation(['person.firstName', '--count', '1.5'], {});
      expect(badCount).toEqual({
        ok: false,
        error: { kind: 'invalid_option', message: 'Invalid count "1.5". Count must be a positive integer.' },
      });

      const negCount = parseCliInvocation(['person.firstName', '-n', '-5'], {});
      expect(negCount).toEqual({
        ok: false,
        error: { kind: 'invalid_option', message: 'Invalid count "-5". Count must be a positive integer.' },
      });

      const badSeed = parseCliInvocation(['person.firstName', '--seed', '1,'], {});
      expect(badSeed).toEqual({
        ok: false,
        error: {
          kind: 'invalid_option',
          message: 'Invalid seed "1,". Seed must be a safe integer or a non-empty list of safe integers.',
        },
      });
    });

    it('D13 & D27 property: CLI --count and --seed accept valid safe integers and comma lists and reject invalid tokens', async () => {
      await fc.assert(
        fc.property(fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }), (count) => {
          const res = parseCliInvocation(['person.firstName', '--count', String(count)], {});
          expect(res.ok).toBe(true);
          if (res.ok && res.value.kind === 'generate') {
            expect(res.value.options.count).toBe(count);
          }
        }),
        { numRuns: 100, seed: 20261236 },
      );

      await fc.assert(
        fc.property(
          fc.array(fc.integer({ min: Number.MIN_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER }), {
            minLength: 1,
            maxLength: 5,
          }),
          (seeds) => {
            const raw = seeds.join(',');
            const res = parseCliInvocation(['person.firstName', '--seed', raw], {});
            expect(res.ok).toBe(true);
            if (res.ok && res.value.kind === 'generate') {
              expect(res.value.options.seed).toEqual(seeds.length === 1 ? seeds[0] : seeds);
            }
          },
        ),
        { numRuns: 100, seed: 20261237 },
      );

      const badSeeds = fc.constantFrom('', '1.5', '0x10', '1e3', '9007199254740993', '1,', ',1', '1,,2', '[]', 'abc');
      await fc.assert(
        fc.property(badSeeds, (raw) => {
          const res = parseCliInvocation(['person.firstName', `--seed=${raw}`], {});
          expect(res.ok).toBe(false);
          if (!res.ok) {
            expect(res.error.kind).toBe('invalid_option');
          }
        }),
        { numRuns: 50, seed: 20261238 },
      );
    });
  });
});

describe('resolveSchemaInput (CS-12, CS-13, D3, D6, D28)', () => {
  it('parses valid UTF-8 JSON loaded from stdin or a local file', () => {
    expect(resolveSchemaInput({ kind: 'read_stdin' }, ok('{"a":"person.firstName"}'))).toEqual(
      ok({ a: 'person.firstName' }),
    );
    expect(
      resolveSchemaInput({ kind: 'read_file', path: 'user.json', looksLikeInlineJson: false }, ok('[1,2]')),
    ).toEqual(ok([1, 2]));
  });

  it('refuses empty stdin, invalid stdin JSON, and stdin port failures', () => {
    expect(resolveSchemaInput({ kind: 'read_stdin' }, ok('   \n\t '))).toEqual(
      err({ kind: 'schema_io_error', message: 'Empty schema input from stdin. Expected a valid JSON value.' }),
    );
    expect(resolveSchemaInput({ kind: 'read_stdin' }, ok('{bad'))).toEqual(
      err({ kind: 'schema_io_error', message: 'Invalid schema JSON from stdin. Expected a valid JSON value.' }),
    );
    expect(
      resolveSchemaInput(
        { kind: 'read_stdin' },
        err({
          kind: 'size_exceeded',
          maxBytes: 10_485_760,
          message: 'Schema input from stdin exceeds maximum input size (10 MiB).',
        }),
      ),
    ).toEqual(
      err({ kind: 'schema_io_error', message: 'Schema input from stdin exceeds maximum input size (10 MiB).' }),
    );
  });

  it('reports invalid inline JSON when a malformed { or [ source is not found as a file', () => {
    const res = resolveSchemaInput(
      { kind: 'read_file', path: '{not-json', looksLikeInlineJson: true },
      err({ kind: 'not_found', message: 'Schema file not found: "{not-json".' }),
    );
    expect(res).toEqual(
      err({ kind: 'schema_io_error', message: 'Invalid inline schema JSON. Expected a valid JSON value.' }),
    );
  });

  it('preserves file not-found, read failure, size exceeded, and invalid file JSON errors for regular paths', () => {
    expect(
      resolveSchemaInput(
        { kind: 'read_file', path: 'missing.json', looksLikeInlineJson: false },
        err({ kind: 'not_found', message: 'Schema file not found: "missing.json".' }),
      ),
    ).toEqual(err({ kind: 'schema_io_error', message: 'Schema file not found: "missing.json".' }));

    expect(
      resolveSchemaInput({ kind: 'read_file', path: 'broken.json', looksLikeInlineJson: false }, ok('{not-json}')),
    ).toEqual(
      err({ kind: 'schema_io_error', message: 'Invalid schema JSON in "broken.json". Expected a valid JSON value.' }),
    );

    expect(
      resolveSchemaInput({ kind: 'read_file', path: 'empty.json', looksLikeInlineJson: false }, ok('   ')),
    ).toEqual(
      err({ kind: 'schema_io_error', message: 'Invalid schema JSON in "empty.json". Expected a valid JSON value.' }),
    );

    expect(
      resolveSchemaInput(
        { kind: 'read_file', path: '{weird.json', looksLikeInlineJson: true },
        err({ kind: 'read_failed', message: 'Failed to read schema file "{weird.json": permission denied' }),
      ),
    ).toEqual(err({ kind: 'schema_io_error', message: 'Failed to read schema file "{weird.json": permission denied' }));
  });
});

describe('classifySchemaSource (CS-11, CS-12, CS-13, D6, D16, D28)', () => {
  it('classifies exact "-" as read_stdin', () => {
    expect(classifySchemaSource('-')).toEqual({ kind: 'read_stdin' });
  });

  it('classifies inline JSON objects, arrays, and primitive root values without touching the filesystem', () => {
    expect(classifySchemaSource('{"name":"person.firstName"}')).toEqual({
      kind: 'inline',
      schema: { name: 'person.firstName' },
    });
    expect(classifySchemaSource('[1,2,3]')).toEqual({ kind: 'inline', schema: [1, 2, 3] });
    expect(classifySchemaSource('"person.firstName"')).toEqual({ kind: 'inline', schema: 'person.firstName' });
    expect(classifySchemaSource('42')).toEqual({ kind: 'inline', schema: 42 });
    expect(classifySchemaSource('true')).toEqual({ kind: 'inline', schema: true });
    expect(classifySchemaSource('null')).toEqual({ kind: 'inline', schema: null });
  });

  it('classifies non-JSON strings as read_file and flags malformed { or [ prefixes', () => {
    expect(classifySchemaSource('user.json')).toEqual({
      kind: 'read_file',
      path: 'user.json',
      looksLikeInlineJson: false,
    });
    expect(classifySchemaSource('  {not-json')).toEqual({
      kind: 'read_file',
      path: '  {not-json',
      looksLikeInlineJson: true,
    });
    expect(classifySchemaSource('[1,2')).toEqual({
      kind: 'read_file',
      path: '[1,2',
      looksLikeInlineJson: true,
    });
  });

  it('D16 & D28 property: every JSON-serialized value classifies as inline with the exact parsed value', async () => {
    await fc.assert(
      fc.property(fc.jsonValue(), (value) => {
        const serialized = JSON.stringify(value);
        const plan = classifySchemaSource(serialized);
        expect(plan).toEqual({ kind: 'inline', schema: JSON.parse(serialized) });
      }),
      { numRuns: 150, seed: 20261240 },
    );
  });
});
