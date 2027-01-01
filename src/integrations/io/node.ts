import { open } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import type { ReadSchemaFile, ReadStdin } from '../../cli/ports.ts';
import type { SchemaIoError } from '../../cli/types.ts';
import { err, ok, type Result } from '../../shared/types.ts';

const sanitizeInline = (raw: string): string => raw.replace(/\r/g, '\\r').replace(/\n/g, '\\n');

const formatMaxBytes = (maxBytes: number): string => {
  const mib = 1024 * 1024;
  if (maxBytes >= mib && maxBytes % mib === 0) {
    return `${maxBytes / mib} MiB`;
  }
  return `${maxBytes} bytes`;
};

const readErrorCode = (caught: unknown): string | undefined => {
  if (typeof caught === 'object' && caught !== null && 'code' in caught && typeof caught.code === 'string') {
    return caught.code;
  }
  return undefined;
};

const readErrorMessage = (caught: unknown): string => (caught instanceof Error ? caught.message : String(caught));

const decodeUtf8Strict = (buffer: Buffer): Result<string, void> => {
  try {
    return ok(new TextDecoder('utf-8', { fatal: true }).decode(buffer));
  } catch {
    return err(undefined);
  }
};

/**
 * Reads a Node readable stream as strict UTF-8 up to `maxBytes`, failing immediately once the cap is exceeded (D28).
 */
export const readReadableStream = async (stream: Readable, maxBytes: number): Promise<Result<string, SchemaIoError>> =>
  new Promise((resolve) => {
    if (stream.errored !== null) {
      resolve(
        err({
          kind: 'read_failed',
          message: `Failed to read schema input from stdin: ${readErrorMessage(stream.errored)}`,
        }),
      );
      return;
    }
    if (stream.destroyed || (stream.closed && !stream.readableEnded)) {
      resolve(
        err({
          kind: 'read_failed',
          message: 'Failed to read schema input from stdin: stream closed prematurely.',
        }),
      );
      return;
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const cleanup = (): void => {
      stream.off('data', onData);
      stream.off('end', onEnd);
      stream.off('close', onClose);
    };

    const finish = (result: Result<string, SchemaIoError>): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const onData = (chunk: Buffer | string): void => {
      if (settled) return;
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      totalBytes += buf.byteLength;
      if (totalBytes > maxBytes) {
        finish(
          err({
            kind: 'size_exceeded',
            maxBytes,
            message: `Schema input from stdin exceeds maximum input size (${formatMaxBytes(maxBytes)}).`,
          }),
        );
        stream.destroy();
        return;
      }
      chunks.push(buf);
    };

    const onError = (caught: unknown): void => {
      finish(
        err({
          kind: 'read_failed',
          message: `Failed to read schema input from stdin: ${readErrorMessage(caught)}`,
        }),
      );
    };

    const onEnd = (): void => {
      if (settled) return;
      const decoded = decodeUtf8Strict(Buffer.concat(chunks, totalBytes));
      if (!decoded.ok) {
        finish(
          err({
            kind: 'read_failed',
            message: 'Failed to read schema input from stdin: input is not valid UTF-8.',
          }),
        );
        return;
      }
      finish(ok(decoded.value));
    };

    const onClose = (): void => {
      if (settled) return;
      finish(
        err({
          kind: 'read_failed',
          message: 'Failed to read schema input from stdin: stream closed prematurely.',
        }),
      );
    };

    stream.on('data', onData);
    stream.on('error', onError);
    stream.on('end', onEnd);
    stream.on('close', onClose);
  });

const readSchemaFileNode: ReadSchemaFile = async (path, maxBytes) => {
  const safePath = sanitizeInline(path);
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(path, 'r');
    const stats = await handle.stat();
    if (stats.isDirectory()) {
      return err({
        kind: 'read_failed',
        message: `Failed to read schema file "${safePath}": path is a directory.`,
      });
    }
    if (stats.isFile() && stats.size > maxBytes) {
      return err({
        kind: 'size_exceeded',
        maxBytes,
        message: `Schema file "${safePath}" exceeds maximum input size (${formatMaxBytes(maxBytes)}).`,
      });
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const chunkSize = Math.min(64 * 1024, maxBytes + 1);
    while (true) {
      const remaining = maxBytes - totalBytes + 1;
      const toRead = Math.min(chunkSize, remaining);
      const buf = Buffer.allocUnsafe(toRead);
      const { bytesRead } = await handle.read(buf, 0, toRead, null);
      if (bytesRead === 0) break;
      totalBytes += bytesRead;
      if (totalBytes > maxBytes) {
        return err({
          kind: 'size_exceeded',
          maxBytes,
          message: `Schema file "${safePath}" exceeds maximum input size (${formatMaxBytes(maxBytes)}).`,
        });
      }
      chunks.push(buf.subarray(0, bytesRead));
    }

    const decoded = decodeUtf8Strict(Buffer.concat(chunks, totalBytes));
    if (!decoded.ok) {
      return err({
        kind: 'read_failed',
        message: `Failed to read schema file "${safePath}": file is not valid UTF-8.`,
      });
    }
    return ok(decoded.value);
  } catch (caught: unknown) {
    const code = readErrorCode(caught);
    if (code === 'ENOENT' || code === 'ENAMETOOLONG' || code === 'ENOTDIR' || code === 'EINVAL') {
      return err({
        kind: 'not_found',
        message: `Schema file not found: "${safePath}".`,
      });
    }
    if (code === 'EISDIR') {
      return err({
        kind: 'read_failed',
        message: `Failed to read schema file "${safePath}": path is a directory.`,
      });
    }
    return err({
      kind: 'read_failed',
      message: `Failed to read schema file "${safePath}": ${readErrorMessage(caught)}`,
    });
  } finally {
    if (handle !== undefined) {
      await handle.close().catch(() => {});
    }
  }
};

export type NodeIo = {
  readonly readSchemaFile: ReadSchemaFile;
  readonly readStdin: ReadStdin;
};

/**
 * Real Node.js filesystem and standard input adapter for the CLI executable (D6, D28).
 */
export const createNodeIo = (): NodeIo => ({
  readSchemaFile: readSchemaFileNode,
  readStdin: (maxBytes) => readReadableStream(process.stdin, maxBytes),
});
