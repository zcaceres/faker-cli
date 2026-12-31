import { err, ok } from '../../src/shared/types.ts';
import type { Command } from '../command.ts';

export const metadata: Command = {
  kind: 'world',
  usage: 'metadata fail-next <message> | metadata omit <module.method>',
  summary: 'control the metadata catalog mock (simulate failures or omit entries)',
  run: async ([sub, ...rest], world) => {
    if (sub === 'fail-next' && rest.length > 0) {
      const message = world.metadata.failNext(rest.join(' '));
      return ok([`next metadata read will fail: ${message}`]);
    }
    if (sub === 'omit' && rest.length === 1 && rest[0] !== undefined) {
      const omitted = world.metadata.omit(rest[0]);
      return ok([`omitted metadata for ${omitted}`]);
    }
    return err(`usage: ${metadata.usage}`);
  },
};
