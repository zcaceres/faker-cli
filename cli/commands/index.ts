import type { Command } from '../command.ts';
import { describe, listCatalog } from './catalog.ts';
import { clock } from './clock.ts';
import { faker } from './faker.ts';
import { generate, generateSchema } from './generation.ts';
import { metadata } from './metadata.ts';

/**
 * Every harness command, by the name you type. Each context's domain commands live in `./<context>.ts`, and each
 * external system's world commands in `./<system>.ts`. `help` and `reset` belong to the session.
 */
export const commands: Readonly<Record<string, Command>> = {
  generate,
  'generate-schema': generateSchema,
  'list-catalog': listCatalog,
  describe,
  clock,
  faker,
  metadata,
};
