import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createClockMock } from '../integrations/clock/mock.ts';
import { createFakerMock } from '../integrations/faker/mock.ts';
import { createIoMock } from '../integrations/io/mock.ts';
import { createMetadataMock } from '../integrations/metadata/mock.ts';
import { err } from '../shared/types.ts';
import { runFakerCli } from './faker-cli.ts';

const fakerBinPath = fileURLToPath(new URL('../bin/faker.ts', import.meta.url));

const createDeps = (env: Readonly<Record<string, string | undefined>> = {}) => {
  const clock = createClockMock();
  const faker = createFakerMock();
  const io = createIoMock();
  const metadata = createMetadataMock();
  return {
    io,
    metadata,
    deps: {
      env,
      version: '0.0.0',
      now: clock.now,
      getCatalog: faker.getCatalog,
      execute: faker.execute,
      executeSchema: faker.executeSchema,
      readSchemaFile: io.readSchemaFile,
      readStdin: io.readStdin,
      getMetadataCatalog: metadata.getMetadataCatalog,
    },
  };
};

describe('runFakerCli application shell (CS-1..CS-18)', () => {
  it('prints deterministic help and version on stdout with exit 0 and empty stderr', async () => {
    const help = await runFakerCli(['--help'], createDeps({ FAKER_MAX_COUNT: 'invalid' }).deps);
    expect(help.exitCode).toBe(0);
    expect(help.stderr).toBe('');
    expect(help.stdout).toContain('faker - Agent-friendly CLI for @faker-js/faker');

    const version = await runFakerCli(['-V'], createDeps({ FAKER_MAX_NODES: '0' }).deps);
    expect(version).toEqual({ exitCode: 0, stdout: '0.0.0', stderr: '' });
  });

  it('executes value generation with positional args, aliases, -- separator, and formats', async () => {
    const res = await runFakerCli(
      ['person.firstName', '-n', '2', '--seed=12,34,56', '-L', 'de_CH,de', '-f', 'ndjson'],
      createDeps().deps,
    );
    expect(res).toEqual({ exitCode: 0, stdout: '"Didier"\n"Werner"', stderr: '' });

    const dashArg = await runFakerCli(['helpers.fake', '--', '-literal-{{person.firstName}}'], createDeps().deps);
    expect(dashArg).toEqual({ exitCode: 0, stdout: '"-literal-Colton"', stderr: '' });

    const csv = await runFakerCli(['airline.airline', '--count=2', '--seed=12345', '--format=csv'], createDeps().deps);
    expect(csv).toEqual({
      exitCode: 0,
      stdout: 'name,iataCode\nVietnam Airlines,VN\nDelta Air Lines,DL',
      stderr: '',
    });
  });

  it('enforces FAKER_MAX_COUNT override and keeps stdout empty on every error', async () => {
    const allowed = await runFakerCli(
      ['person.firstName', '--count', '2', '--seed', '12345'],
      createDeps({ FAKER_MAX_COUNT: '2' }).deps,
    );
    expect(allowed).toEqual({ exitCode: 0, stdout: '["Colton","Liana"]', stderr: '' });

    const refused = await runFakerCli(['person.firstName', '--count', '3'], createDeps({ FAKER_MAX_COUNT: '2' }).deps);
    expect(refused).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: 'Error: Count 3 exceeds maximum allowed (2).',
    });
  });

  it('resolves inline, file, and stdin schemas and enforces FAKER_MAX_DEPTH and FAKER_MAX_NODES (CS-11..CS-14)', async () => {
    const ctx = createDeps({ FAKER_MAX_DEPTH: '2', FAKER_MAX_NODES: '10' });
    ctx.io.writeFile('user.json', '{"name":"person.firstName","role":"admin"}');
    ctx.io.setStdin('{"city":"location.city"}');

    expect(await runFakerCli(['--schema', 'user.json', '--seed', '12345'], ctx.deps)).toEqual({
      exitCode: 0,
      stdout: '{"name":"Colton","role":"admin"}',
      stderr: '',
    });
    expect(await runFakerCli(['--schema', '-', '--seed', '12345'], ctx.deps)).toEqual({
      exitCode: 0,
      stdout: '{"city":"Fond du Lac"}',
      stderr: '',
    });
    expect(await runFakerCli(['--schema', '"person.firstName"', '--seed', '12345'], ctx.deps)).toEqual({
      exitCode: 0,
      stdout: '"Colton"',
      stderr: '',
    });
    expect(await runFakerCli(['--schema', '{"a":{"b":{"c":1}}}'], ctx.deps)).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: 'Error: Schema exceeds maximum nesting depth (2) at "a.b".',
    });
    expect(
      await runFakerCli(['--schema', '{"$repeat":5,"$item":{"$repeat":3,"$item":"word.noun"}}'], ctx.deps),
    ).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: 'Error: Schema expansion exceeds maximum resolved nodes (10).',
    });
  });

  it('flattens multi-line upstream engine and schema I/O failures into a single stderr line (CS-18, I4)', async () => {
    const base = createDeps().deps;
    const engineErr = await runFakerCli(['person.firstName'], {
      ...base,
      execute: () => err({ kind: 'engine_error', message: 'person.firstName failed:\nline one\r\nline two' }),
    });
    expect(engineErr).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: 'Error: person.firstName failed: line one line two',
    });

    const ioErr = await runFakerCli(['--schema', '-'], {
      ...base,
      readStdin: async () => err({ kind: 'read_failed', message: 'Failed to read stdin:\nfirst\r\nsecond' }),
    });
    expect(ioErr).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: 'Error: Failed to read stdin: first second',
    });

    const metaErr = await runFakerCli(['--describe', 'number.int'], {
      ...base,
      getMetadataCatalog: () => err({ kind: 'metadata_unavailable', message: 'Metadata failed:\nline 1\r\nline 2' }),
    });
    expect(metaErr).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: 'Error: Metadata failed: line 1 line 2',
    });
  });

  it('executes --list and --describe in plain text and --json with metadata isolation and fallback (CS-15..CS-17)', async () => {
    const ctx = createDeps();

    const listModules = await runFakerCli(['--list'], ctx.deps);
    expect(listModules.exitCode).toBe(0);
    expect(listModules.stderr).toBe('');
    expect(listModules.stdout).toContain('Modules (27):');

    const listAirlineJson = await runFakerCli(['--list', 'airline', '--json'], ctx.deps);
    expect(listAirlineJson.exitCode).toBe(0);
    expect(listAirlineJson.stderr).toBe('');
    expect(JSON.parse(listAirlineJson.stdout)).toMatchObject({ kind: 'methods', module: 'airline' });

    const listLocalesJson = await runFakerCli(['--list', '--locales', '--json'], ctx.deps);
    expect(listLocalesJson.exitCode).toBe(0);
    expect(JSON.parse(listLocalesJson.stdout)).toMatchObject({ kind: 'locales' });

    const searchScoped = await runFakerCli(['--list=finance', '--search=credit', '--json'], ctx.deps);
    expect(searchScoped.exitCode).toBe(0);
    expect(JSON.parse(searchScoped.stdout)).toMatchObject({ kind: 'search', query: 'credit', module: 'finance' });

    const describeToolJson = await runFakerCli(['--describe', '--json'], ctx.deps);
    expect(describeToolJson.exitCode).toBe(0);
    expect(JSON.parse(describeToolJson.stdout)).toMatchObject({ kind: 'tool', moduleCount: 27 });

    const describeSeat = await runFakerCli(['--describe', 'airline.seat'], ctx.deps);
    expect(describeSeat.exitCode).toBe(0);
    expect(describeSeat.stdout).toContain('airline.seat(options?)');

    ctx.metadata.failNext('corrupt metadata');
    const nonSearchOk = await runFakerCli(['--list', 'airline'], ctx.deps);
    expect(nonSearchOk.exitCode).toBe(0);
    expect(nonSearchOk.stdout).toContain('airline (7 methods):');

    const describeFail = await runFakerCli(['--describe', 'number.int'], ctx.deps);
    expect(describeFail).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: 'Error: Metadata catalog failed: corrupt metadata',
    });

    ctx.metadata.omit('airline.seat');
    const fallback = await runFakerCli(['--describe', 'airline.seat', '--json'], ctx.deps);
    expect(fallback.exitCode).toBe(0);
    expect(JSON.parse(fallback.stdout)).toMatchObject({
      kind: 'method',
      methodPath: 'airline.seat',
      returnType: 'unknown',
    });
  });
});

describe('faker binary subprocess execution (CS-1..CS-18, I4)', () => {
  const tempDirs: string[] = [];

  const makeTempDir = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'faker-bin-'));
    tempDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
    }
  });

  const runBin = (args: readonly string[], options?: { env?: Readonly<Record<string, string>>; input?: string }) =>
    spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', fakerBinPath, ...args], {
      encoding: 'utf8',
      env: { ...process.env, ...(options?.env ?? {}) },
      ...(options?.input !== undefined ? { input: options.input } : {}),
    });

  it('runs --help, --version, and deterministic value generation via Node with exit 0 and empty stderr', () => {
    const help = runBin(['--help']);
    expect(help.status).toBe(0);
    expect(help.stderr).toBe('');
    expect(help.stdout).toContain('Usage:');

    const version = runBin(['--version']);
    expect(version.status).toBe(0);
    expect(version.stderr).toBe('');
    expect(version.stdout).toBe('0.0.0\n');

    const gen = runBin(['person.firstName', '--seed', '42']);
    expect(gen.status).toBe(0);
    expect(gen.stderr).toBe('');
    expect(gen.stdout).toBe('"Nikita"\n');
  });

  it('writes single-line stderr, empty stdout, and exit 1 on unknown flags and invalid env limits', () => {
    const unknown = runBin(['--bogus']);
    expect(unknown.status).toBe(1);
    expect(unknown.stdout).toBe('');
    expect(unknown.stderr).toBe('Error: Unknown flag "--bogus".\n');

    const badEnv = runBin(['person.firstName'], { env: { FAKER_MAX_COUNT: '0' } });
    expect(badEnv.status).toBe(1);
    expect(badEnv.stdout).toBe('');
    expect(badEnv.stderr).toBe('Error: Invalid FAKER_MAX_COUNT "0". Must be a positive integer.\n');
  });

  it('preserves empty scalar CSV row line count for count=1 and count=2 (CS-9, D14)', () => {
    const single = runBin(['helpers.fake', '', '--format', 'csv']);
    expect(single.status).toBe(0);
    expect(single.stderr).toBe('');
    expect(single.stdout).toBe('\n');

    const double = runBin(['helpers.fake', '', '--count', '2', '--format', 'csv']);
    expect(double.status).toBe(0);
    expect(double.stderr).toBe('');
    expect(double.stdout).toBe('\n\n');
  });

  it('resolves inline JSON, local schema files, and piped stdin via Node with depth/node limits (CS-11..CS-14)', () => {
    const dir = makeTempDir();
    const schemaPath = join(dir, 'user.json');
    writeFileSync(schemaPath, '{"name":"person.firstName","role":"admin"}', 'utf8');

    const fromFile = runBin(['--schema', schemaPath, '--seed', '42']);
    expect(fromFile.status).toBe(0);
    expect(fromFile.stderr).toBe('');
    expect(fromFile.stdout).toBe('{"name":"Nikita","role":"admin"}\n');

    const fromStdin = runBin(['--schema', '-', '--seed', '42'], { input: '{"name":"person.firstName"}' });
    expect(fromStdin.status).toBe(0);
    expect(fromStdin.stderr).toBe('');
    expect(fromStdin.stdout).toBe('{"name":"Nikita"}\n');

    const emptyStdin = runBin(['--schema', '-'], { input: '' });
    expect(emptyStdin.status).toBe(1);
    expect(emptyStdin.stdout).toBe('');
    expect(emptyStdin.stderr).toBe('Error: Empty schema input from stdin. Expected a valid JSON value.\n');

    const depthFail = runBin(['--schema', '{"a":{"b":{"c":1}}}'], { env: { FAKER_MAX_DEPTH: '2' } });
    expect(depthFail.status).toBe(1);
    expect(depthFail.stdout).toBe('');
    expect(depthFail.stderr).toBe('Error: Schema exceeds maximum nesting depth (2) at "a.b".\n');
  });

  it('reports inline JSON error for >255-byte malformed object and array schemas instead of ENAMETOOLONG (CS-13, D28)', () => {
    const longObj = runBin(['--schema', `{"a":"${'x'.repeat(260)}`]);
    expect(longObj.status).toBe(1);
    expect(longObj.stdout).toBe('');
    expect(longObj.stderr).toBe('Error: Invalid inline schema JSON. Expected a valid JSON value.\n');

    const longArr = runBin(['--schema', `["${'x'.repeat(260)}`]);
    expect(longArr.status).toBe(1);
    expect(longArr.stdout).toBe('');
    expect(longArr.stderr).toBe('Error: Invalid inline schema JSON. Expected a valid JSON value.\n');
  });

  it('executes --list and --describe in text and --json via Node with strict error hygiene (CS-15..CS-18)', () => {
    const listText = runBin(['--list', 'airline']);
    expect(listText.status).toBe(0);
    expect(listText.stderr).toBe('');
    expect(listText.stdout).toContain('airline (7 methods):');

    const listJson = runBin(['--list', 'airline', '--json']);
    expect(listJson.status).toBe(0);
    expect(listJson.stderr).toBe('');
    expect(JSON.parse(listJson.stdout)).toMatchObject({ kind: 'methods', module: 'airline' });

    const searchJson = runBin(['--list', '--search', 'email', '--json']);
    expect(searchJson.status).toBe(0);
    expect(searchJson.stderr).toBe('');
    expect(JSON.parse(searchJson.stdout)).toMatchObject({ kind: 'search', query: 'email' });

    const describeJson = runBin(['--describe', 'airline.seat', '--json']);
    expect(describeJson.status).toBe(0);
    expect(describeJson.stderr).toBe('');
    expect(JSON.parse(describeJson.stdout)).toMatchObject({ kind: 'method', methodPath: 'airline.seat' });

    const badLocales = runBin(['--locales']);
    expect(badLocales.status).toBe(1);
    expect(badLocales.stdout).toBe('');
    expect(badLocales.stderr).toBe('Error: Flag "--locales" requires --list.\n');

    const excluded = runBin(['--describe', 'helpers.multiple']);
    expect(excluded.status).toBe(1);
    expect(excluded.stdout).toBe('');
    expect(excluded.stderr).toBe(
      'Error: Method "helpers.multiple" requires a callback function and is not callable.\n',
    );
  });
});
