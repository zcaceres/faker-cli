import { parseBase10SafeInt } from '../../src/shared/parse.ts';
import { err, ok } from '../../src/shared/types.ts';
import type { Command } from '../command.ts';

const unwrapToken = (raw: string): string =>
  raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1).replace(/\\(["\\])/g, '$1') : raw;

export const fs: Command = {
  kind: 'world',
  usage: 'fs write <path> <content> | fs write-bytes <path> <bytes> | fs fail-next <message>',
  summary: 'control mocked local schema files in the harness',
  run: async ([sub, ...rest], world) => {
    if (sub === 'write' && rest.length >= 2) {
      const [rawPath, ...contentParts] = rest;
      if (rawPath === undefined) return err(`usage: ${fs.usage}`);
      const path = unwrapToken(rawPath);
      const content =
        contentParts.length === 1 && contentParts[0] !== undefined
          ? unwrapToken(contentParts[0])
          : contentParts.join(' ');
      world.io.writeFile(path, content);
      return ok([`wrote ${path}`]);
    }
    if (sub === 'write-bytes' && rest.length === 2 && rest[0] !== undefined && rest[1] !== undefined) {
      const path = unwrapToken(rest[0]);
      const bytes = parseBase10SafeInt(rest[1]);
      if (bytes === undefined || bytes < 0) {
        return err(`not a non-negative integer byte count: "${rest[1]}"`);
      }
      world.io.writeFileBytes(path, bytes);
      return ok([`wrote ${path} (${bytes} bytes)`]);
    }
    if (sub === 'fail-next' && rest.length >= 1) {
      const armed = world.io.failNextFile(rest.join(' '));
      return ok([`next file read will fail: ${armed}`]);
    }
    return err(`usage: ${fs.usage}`);
  },
};

export const stdin: Command = {
  kind: 'world',
  usage: 'stdin set <content> | stdin set-bytes <bytes> | stdin fail-next <message>',
  summary: 'control mocked standard input in the harness',
  run: async ([sub, ...rest], world) => {
    if (sub === 'set' && rest.length >= 1) {
      const content = rest.length === 1 && rest[0] !== undefined ? unwrapToken(rest[0]) : rest.join(' ');
      const bytes = world.io.setStdin(content);
      return ok([`stdin set (${bytes} bytes)`]);
    }
    if (sub === 'set-bytes' && rest.length === 1 && rest[0] !== undefined) {
      const bytes = parseBase10SafeInt(rest[0]);
      if (bytes === undefined || bytes < 0) {
        return err(`not a non-negative integer byte count: "${rest[0]}"`);
      }
      world.io.setStdinBytes(bytes);
      return ok([`stdin set (${bytes} bytes)`]);
    }
    if (sub === 'fail-next' && rest.length >= 1) {
      const armed = world.io.failNextStdin(rest.join(' '));
      return ok([`next stdin read will fail: ${armed}`]);
    }
    return err(`usage: ${stdin.usage}`);
  },
};
