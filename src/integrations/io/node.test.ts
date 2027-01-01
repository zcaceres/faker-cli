import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import * as fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { MAX_SCHEMA_INPUT_BYTES } from '../../shared/limits.ts';
import { createIoMock } from './mock.ts';
import { createNodeIo, readReadableStream } from './node.ts';

describe('Node schema I/O adapter (CS-12, CS-13, D6, D28)', () => {
  const tempDirs: string[] = [];

  const makeTempDir = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'faker-cli-io-'));
    tempDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads valid UTF-8 schema files and enforces missing-file, directory, invalid UTF-8, and byte-limit refusals', async () => {
    const dir = makeTempDir();
    const io = createNodeIo();

    const validPath = join(dir, 'schema.json');
    writeFileSync(validPath, '{"name":"person.firstName"}', 'utf8');
    expect(await io.readSchemaFile(validPath, MAX_SCHEMA_INPUT_BYTES)).toEqual({
      ok: true,
      value: '{"name":"person.firstName"}',
    });

    const missingPath = join(dir, 'missing.json');
    expect(await io.readSchemaFile(missingPath, MAX_SCHEMA_INPUT_BYTES)).toEqual({
      ok: false,
      error: { kind: 'not_found', message: `Schema file not found: "${missingPath}".` },
    });

    const dirRes = await io.readSchemaFile(dir, MAX_SCHEMA_INPUT_BYTES);
    expect(dirRes).toEqual({
      ok: false,
      error: { kind: 'read_failed', message: `Failed to read schema file "${dir}": path is a directory.` },
    });

    const badUtf8Path = join(dir, 'bad.bin');
    writeFileSync(badUtf8Path, Buffer.from([0xff, 0xfe, 0x00]));
    expect(await io.readSchemaFile(badUtf8Path, MAX_SCHEMA_INPUT_BYTES)).toEqual({
      ok: false,
      error: { kind: 'read_failed', message: `Failed to read schema file "${badUtf8Path}": file is not valid UTF-8.` },
    });

    const bigPath = join(dir, 'big.json');
    writeFileSync(bigPath, Buffer.alloc(1025, 0x61));
    expect(await io.readSchemaFile(bigPath, 1024)).toEqual({
      ok: false,
      error: {
        kind: 'size_exceeded',
        maxBytes: 1024,
        message: `Schema file "${bigPath}" exceeds maximum input size (1024 bytes).`,
      },
    });
  });

  it('maps ENAMETOOLONG and ENOTDIR open errors to not_found so long or slashed inline JSON falls back cleanly (CS-13, D28)', async () => {
    const dir = makeTempDir();
    const io = createNodeIo();

    const longInlineObj = `{"a":"${'x'.repeat(260)}`;
    expect(await io.readSchemaFile(longInlineObj, MAX_SCHEMA_INPUT_BYTES)).toEqual({
      ok: false,
      error: { kind: 'not_found', message: `Schema file not found: "${longInlineObj}".` },
    });

    const longInlineArr = `["${'x'.repeat(260)}`;
    expect(await io.readSchemaFile(longInlineArr, MAX_SCHEMA_INPUT_BYTES)).toEqual({
      ok: false,
      error: { kind: 'not_found', message: `Schema file not found: "${longInlineArr}".` },
    });

    const regularFile = join(dir, '{a');
    writeFileSync(regularFile, 'plain text', 'utf8');
    const throughFilePath = join(regularFile, 'b');
    expect(await io.readSchemaFile(throughFilePath, MAX_SCHEMA_INPUT_BYTES)).toEqual({
      ok: false,
      error: { kind: 'not_found', message: `Schema file not found: "${throughFilePath}".` },
    });
  });

  it('reads UTF-8 streams, detects oversized payloads before decoding, and rejects invalid UTF-8 or stream errors', async () => {
    const okStream = Readable.from([Buffer.from('{"a":'), Buffer.from('1}')]);
    expect(await readReadableStream(okStream, 1024)).toEqual({ ok: true, value: '{"a":1}' });

    const exactLimit = Readable.from([Buffer.alloc(16, 0x61)]);
    expect(await readReadableStream(exactLimit, 16)).toEqual({ ok: true, value: 'a'.repeat(16) });

    const overLimit = Readable.from([Buffer.alloc(10, 0x61), Buffer.alloc(10, 0x61)]);
    expect(await readReadableStream(overLimit, 16)).toEqual({
      ok: false,
      error: {
        kind: 'size_exceeded',
        maxBytes: 16,
        message: 'Schema input from stdin exceeds maximum input size (16 bytes).',
      },
    });

    const badUtf8 = Readable.from([Buffer.from([0xff, 0xfe])]);
    expect(await readReadableStream(badUtf8, 1024)).toEqual({
      ok: false,
      error: {
        kind: 'read_failed',
        message: 'Failed to read schema input from stdin: input is not valid UTF-8.',
      },
    });

    const failing = new Readable({
      read() {
        this.destroy(new Error('broken pipe'));
      },
    });
    expect(await readReadableStream(failing, 1024)).toEqual({
      ok: false,
      error: {
        kind: 'read_failed',
        message: 'Failed to read schema input from stdin: broken pipe',
      },
    });
  });

  it(
    'fails with read_failed when a stream closes prematurely without end or error or is already destroyed (CS-13, D28)',
    { timeout: 1000 },
    async () => {
      const asyncDestroyed = new PassThrough();
      setTimeout(() => asyncDestroyed.destroy(), 10);
      const asyncRes = await readReadableStream(asyncDestroyed, 1024);
      expect(asyncRes.ok).toBe(false);
      if (!asyncRes.ok) {
        expect(asyncRes.error.kind).toBe('read_failed');
        expect(asyncRes.error.message).toContain('Failed to read schema input from stdin');
      }

      const preDestroyed = new PassThrough();
      preDestroyed.destroy();
      const preDestroyedRes = await readReadableStream(preDestroyed, 1024);
      expect(preDestroyedRes.ok).toBe(false);
      if (!preDestroyedRes.ok) {
        expect(preDestroyedRes.error.kind).toBe('read_failed');
        expect(preDestroyedRes.error.message).toContain('Failed to read schema input from stdin');
      }
    },
  );
});

describe('IoMock byte-cap property (D28)', () => {
  it('succeeds when byteLength <= maxBytes and fails with size_exceeded when byteLength > maxBytes', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 2048 }),
        fc.integer({ min: 0, max: 4096 }),
        async (maxBytes, byteLength) => {
          const mock = createIoMock();
          mock.writeFileBytes('f.json', byteLength);
          mock.setStdinBytes(byteLength);

          const fileRes = await mock.readSchemaFile('f.json', maxBytes);
          const stdinRes = await mock.readStdin(maxBytes);

          if (byteLength <= maxBytes) {
            expect(fileRes.ok).toBe(true);
            expect(stdinRes.ok).toBe(true);
          } else {
            expect(fileRes.ok).toBe(false);
            if (!fileRes.ok) expect(fileRes.error.kind).toBe('size_exceeded');
            expect(stdinRes.ok).toBe(false);
            if (!stdinRes.ok) expect(stdinRes.error.kind).toBe('size_exceeded');
          }
        },
      ),
      { numRuns: 100, seed: 20261241 },
    );
  });
});
