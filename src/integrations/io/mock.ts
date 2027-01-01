import type { ReadSchemaFile, ReadStdin } from '../../cli/ports.ts';
import { err, ok } from '../../shared/types.ts';

type StoredEntry =
  | { readonly kind: 'text'; readonly content: string; readonly byteLength: number }
  | { readonly kind: 'bytes'; readonly byteLength: number };

const sanitizeInline = (raw: string): string => raw.replace(/\r/g, '\\r').replace(/\n/g, '\\n');

const formatMaxBytes = (maxBytes: number): string => {
  const mib = 1024 * 1024;
  if (maxBytes >= mib && maxBytes % mib === 0) {
    return `${maxBytes / mib} MiB`;
  }
  return `${maxBytes} bytes`;
};

export type IoMock = {
  readonly readSchemaFile: ReadSchemaFile;
  readonly readStdin: ReadStdin;
  readonly writeFile: (path: string, content: string) => void;
  readonly writeFileBytes: (path: string, byteLength: number) => void;
  readonly failNextFile: (message: string) => string;
  readonly setStdin: (content: string) => number;
  readonly setStdinBytes: (byteLength: number) => number;
  readonly failNextStdin: (message: string) => string;
};

/**
 * In-memory filesystem and stdin mock for deterministic CLI schema tests and scenarios (D6, D28).
 */
export const createIoMock = (): IoMock => {
  const files = new Map<string, StoredEntry>();
  let stdinEntry: StoredEntry = { kind: 'text', content: '', byteLength: 0 };
  let nextFileFailure: string | undefined;
  let nextStdinFailure: string | undefined;

  return {
    writeFile: (path, content) => {
      files.set(path, { kind: 'text', content, byteLength: Buffer.byteLength(content, 'utf8') });
    },
    writeFileBytes: (path, byteLength) => {
      files.set(path, { kind: 'bytes', byteLength });
    },
    failNextFile: (message) => {
      nextFileFailure = message;
      return message;
    },
    setStdin: (content) => {
      const byteLength = Buffer.byteLength(content, 'utf8');
      stdinEntry = { kind: 'text', content, byteLength };
      return byteLength;
    },
    setStdinBytes: (byteLength) => {
      stdinEntry = { kind: 'bytes', byteLength };
      return byteLength;
    },
    failNextStdin: (message) => {
      nextStdinFailure = message;
      return message;
    },
    readSchemaFile: async (path, maxBytes) => {
      const safePath = sanitizeInline(path);
      if (nextFileFailure !== undefined) {
        const failure = nextFileFailure;
        nextFileFailure = undefined;
        return err({
          kind: 'read_failed',
          message: `Failed to read schema file "${safePath}": ${failure}`,
        });
      }
      const entry = files.get(path);
      if (entry === undefined) {
        return err({
          kind: 'not_found',
          message: `Schema file not found: "${safePath}".`,
        });
      }
      if (entry.byteLength > maxBytes) {
        return err({
          kind: 'size_exceeded',
          maxBytes,
          message: `Schema file "${safePath}" exceeds maximum input size (${formatMaxBytes(maxBytes)}).`,
        });
      }
      return ok(entry.kind === 'text' ? entry.content : 'null');
    },
    readStdin: async (maxBytes) => {
      if (nextStdinFailure !== undefined) {
        const failure = nextStdinFailure;
        nextStdinFailure = undefined;
        return err({
          kind: 'read_failed',
          message: `Failed to read schema input from stdin: ${failure}`,
        });
      }
      if (stdinEntry.byteLength > maxBytes) {
        return err({
          kind: 'size_exceeded',
          maxBytes,
          message: `Schema input from stdin exceeds maximum input size (${formatMaxBytes(maxBytes)}).`,
        });
      }
      return ok(stdinEntry.kind === 'text' ? stdinEntry.content : 'null');
    },
  };
};
