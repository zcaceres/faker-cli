import { err, ok } from '../../src/shared/types.ts';
import type { Command } from '../command.ts';

const unwrapToken = (raw: string): string =>
  raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1).replace(/\\(["\\])/g, '$1') : raw;

export const env: Command = {
  kind: 'world',
  usage: 'env set <KEY> <VALUE> | env unset <KEY>',
  summary: 'control mocked process environment variables in the harness',
  run: async ([sub, key, ...rest], world) => {
    if (sub === 'set' && key !== undefined && rest.length >= 1) {
      const value = unwrapToken(rest.join(' '));
      world.env.set(key, value);
      return ok([`${key}=${value}`]);
    }
    if (sub === 'unset' && key !== undefined && rest.length === 0) {
      world.env.unset(key);
      return ok([`unset ${key}`]);
    }
    return err(`usage: ${env.usage}`);
  },
};
