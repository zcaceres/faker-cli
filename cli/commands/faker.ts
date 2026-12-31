import { parseBase10SafeInt } from '../../src/shared/parse.ts';
import { err, ok } from '../../src/shared/types.ts';
import type { Command } from '../command.ts';

export const faker: Command = {
  kind: 'world',
  usage:
    'faker default-seed <int> | faker fail-next <message> | faker max-count <int> | faker max-depth <int> | faker max-nodes <int>',
  summary: 'control the Faker engine mock in the harness',
  run: async ([sub, ...rest], world) => {
    if (sub === 'default-seed' && rest.length === 1 && rest[0] !== undefined) {
      const parsed = parseBase10SafeInt(rest[0]);
      if (parsed === undefined) {
        return err(`not an integer seed: "${rest[0]}"`);
      }
      return ok([String(world.faker.setDefaultSeed(parsed))]);
    }
    if (sub === 'fail-next' && rest.length > 0) {
      const armed = world.faker.failNext(rest.join(' '));
      return ok([`next faker execution will fail: ${armed}`]);
    }
    if (sub === 'max-count' && rest.length === 1 && rest[0] !== undefined) {
      const parsed = parseBase10SafeInt(rest[0]);
      if (parsed === undefined || parsed < 1) {
        return err(`not a positive integer max-count: "${rest[0]}"`);
      }
      return ok([String(world.faker.setMaxCount(parsed))]);
    }
    if (sub === 'max-depth' && rest.length === 1 && rest[0] !== undefined) {
      const parsed = parseBase10SafeInt(rest[0]);
      if (parsed === undefined || parsed < 1) {
        return err(`not a positive integer max-depth: "${rest[0]}"`);
      }
      return ok([String(world.faker.setMaxDepth(parsed))]);
    }
    if (sub === 'max-nodes' && rest.length === 1 && rest[0] !== undefined) {
      const parsed = parseBase10SafeInt(rest[0]);
      if (parsed === undefined || parsed < 1) {
        return err(`not a positive integer max-nodes: "${rest[0]}"`);
      }
      return ok([String(world.faker.setMaxNodes(parsed))]);
    }
    return err(`usage: ${faker.usage}`);
  },
};
