import type { Command } from '../command.ts';
import { describe, listCatalog } from './catalog.ts';
import { cli } from './cli.ts';
import { clock } from './clock.ts';
import { env } from './env.ts';
import { faker } from './faker.ts';
import { generate, generateSchema } from './generation.ts';
import { fs, stdin } from './io.ts';
import { metadata } from './metadata.ts';

/**
 * Every harness command, by the name you type. Each context's domain commands live in `./<context>.ts`, and each
 * external system's world commands in `./<system>.ts`. `help` and `reset` belong to the session.
 */
export const commands: Readonly<Record<string, Command>> = {
  cli,
  generate,
  'generate-schema': generateSchema,
  'list-catalog': listCatalog,
  describe,
  clock,
  env,
  faker,
  fs,
  metadata,
  stdin,
};
