import type { GenerationOptions } from '../../src/generation/nouns.ts';
import { serializedOutput } from '../../src/generation/queries.ts';
import { generate as generatePlan, generateSchema as generateSchemaPlan } from '../../src/generation/verbs.ts';
import { parseBase10SafeInt, parseTextArgument } from '../../src/shared/parse.ts';
import { err, ok, type Result } from '../../src/shared/types.ts';
import type { Command } from '../command.ts';

type ParsedGenerateArgs = {
  readonly methodPath: string;
  readonly args: readonly unknown[];
  readonly options: GenerationOptions;
};

const parseSeedFlag = (raw: string): Result<number | readonly number[], string> => {
  if (raw === '' || raw === '""' || raw === '[]') return ok([]);
  if (raw.includes(',')) {
    const parts = raw.split(',');
    const numbers: number[] = [];
    for (const part of parts) {
      if (part === '') {
        return err(`Invalid seed "${raw}". Seed must be a safe integer or a non-empty list of safe integers.`);
      }
      const parsed = parseBase10SafeInt(part);
      if (parsed === undefined) {
        return err(`Invalid seed "${part}". Seed must be a safe integer or a non-empty list of safe integers.`);
      }
      numbers.push(parsed);
    }
    return ok(numbers);
  }
  const parsed = parseBase10SafeInt(raw);
  if (parsed === undefined) {
    return err(`Invalid seed "${raw}". Seed must be a safe integer or a non-empty list of safe integers.`);
  }
  return ok(parsed);
};

const stripEmptyQuotes = (raw: string): string => (raw === '""' ? '' : raw);

const parseCountFlag = (raw: string): Result<number, string> => {
  const normalized = stripEmptyQuotes(raw);
  const parsed = parseBase10SafeInt(normalized);
  if (parsed === undefined) {
    return err(`Invalid count "${normalized}". Count must be a positive integer.`);
  }
  return ok(parsed);
};

const parseLocaleFlag = (raw: string): readonly string[] => {
  if (raw === '' || raw === '""') return [];
  return raw.split(',');
};

type ParsedOptionTokens = {
  readonly positional: readonly string[];
  readonly options: GenerationOptions;
};

const parseOptionTokens = (tokens: readonly string[], allowPositional: boolean): Result<ParsedOptionTokens, string> => {
  const positional: string[] = [];
  let count: number | undefined;
  let seed: number | readonly number[] | undefined;
  let localeChain: readonly string[] | undefined;
  let refDate: string | undefined;
  let format: string | undefined;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === undefined) continue;

    if (token === '--count') {
      const value = tokens[++i];
      if (value === undefined) return err('Missing value for --count.');
      const parsedCount = parseCountFlag(value);
      if (!parsedCount.ok) return parsedCount;
      count = parsedCount.value;
      continue;
    }

    if (token === '--seed') {
      const value = tokens[++i];
      if (value === undefined) return err('Missing value for --seed.');
      const parsedSeed = parseSeedFlag(value);
      if (!parsedSeed.ok) return parsedSeed;
      seed = parsedSeed.value;
      continue;
    }

    if (token === '--locale') {
      const value = tokens[++i];
      if (value === undefined) return err('Missing value for --locale.');
      localeChain = parseLocaleFlag(value);
      continue;
    }

    if (token === '--ref-date') {
      const value = tokens[++i];
      if (value === undefined) return err('Missing value for --ref-date.');
      refDate = stripEmptyQuotes(value);
      continue;
    }

    if (token === '--format') {
      const value = tokens[++i];
      if (value === undefined) return err('Missing value for --format.');
      format = stripEmptyQuotes(value);
      continue;
    }

    if (token.startsWith('--')) {
      return err(`Unknown flag "${token}".`);
    }

    if (!allowPositional) {
      return err('Invalid schema JSON. Expected a valid JSON value.');
    }

    positional.push(token);
  }

  const options: GenerationOptions = {
    ...(count !== undefined ? { count } : {}),
    ...(seed !== undefined ? { seed } : {}),
    ...(localeChain !== undefined ? { localeChain } : {}),
    ...(refDate !== undefined ? { refDate } : {}),
    ...(format !== undefined ? { format } : {}),
  };

  return ok({ positional, options });
};

const parseCommandArgs = (tokens: readonly string[]): Result<ParsedGenerateArgs, string> => {
  const [methodPath, ...rest] = tokens;
  if (methodPath === undefined) {
    return err(`usage: ${generate.usage}`);
  }

  const parsed = parseOptionTokens(rest, true);
  if (!parsed.ok) return parsed;

  return ok({
    methodPath,
    args: parsed.value.positional.map(parseTextArgument),
    options: parsed.value.options,
  });
};

export const generate: Command = {
  kind: 'domain',
  usage:
    'generate <module.method> [args...] [--count <N>] [--seed <int|int,int,...>] [--locale <code,code,...>] [--ref-date <ISO>] [--format <json|ndjson|csv>]',
  summary: 'generate fake values from a callable Faker method path',
  run: async (tokens, world) => {
    const parsed = parseCommandArgs(tokens);
    if (!parsed.ok) return err(parsed.error);

    const catalog = world.faker.getCatalog();
    const planned = generatePlan(
      { methodPath: parsed.value.methodPath, args: parsed.value.args, options: parsed.value.options },
      { catalog, now: world.clock.now, maxCount: world.faker.getMaxCount() },
    );
    if (!planned.ok) return err(planned.error.message);

    const executed = world.faker.execute(planned.value);
    if (!executed.ok) return err(executed.error.message);

    const output = serializedOutput(executed.value, planned.value.format);
    return ok(output === '' ? [] : output.split('\n'));
  },
};

export const generateSchema: Command = {
  kind: 'domain',
  usage:
    'generate-schema <json-template> [--count <N>] [--seed <int|int,int,...>] [--locale <code,code,...>] [--ref-date <ISO>] [--format <json|ndjson|csv>]',
  summary: 'resolve a JSON schema template into structured fake data',
  run: async (tokens, world) => {
    const [rawJson, ...rest] = tokens;
    if (rawJson === undefined) {
      return err(`usage: ${generateSchema.usage}`);
    }

    let schema: unknown;
    try {
      schema = JSON.parse(rawJson);
    } catch {
      return err('Invalid schema JSON. Expected a valid JSON value.');
    }

    const parsed = parseOptionTokens(rest, false);
    if (!parsed.ok) return parsed;

    const catalog = world.faker.getCatalog();
    const planned = generateSchemaPlan(
      { schema, options: parsed.value.options },
      {
        catalog,
        now: world.clock.now,
        maxCount: world.faker.getMaxCount(),
        maxDepth: world.faker.getMaxDepth(),
        maxNodes: world.faker.getMaxNodes(),
      },
    );
    if (!planned.ok) return err(planned.error.message);

    const executed = world.faker.executeSchema(planned.value);
    if (!executed.ok) return err(executed.error.message);

    const output = serializedOutput(executed.value, planned.value.format);
    return ok(output === '' ? [] : output.split('\n'));
  },
};
