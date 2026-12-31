import type { DescribeRequest, ListCatalogRequest } from '../../src/catalog/nouns.ts';
import { serializedOutput } from '../../src/catalog/queries.ts';
import { describe as describeVerb, listCatalog as listCatalogVerb } from '../../src/catalog/verbs.ts';
import { err, ok, type Result } from '../../src/shared/types.ts';
import type { Command } from '../command.ts';

const unquoteToken = (raw: string): string =>
  raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;

const parseListCatalogTokens = (tokens: readonly string[]): Result<ListCatalogRequest, string> => {
  let moduleName: string | undefined;
  let locales = false;
  let search: string | undefined;
  let jsonFlag = false;
  let formatFlag: string | undefined;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === undefined) continue;

    if (token === '--locales') {
      locales = true;
      continue;
    }

    if (token === '--search') {
      const value = tokens[++i];
      if (value === undefined) return err('Missing value for --search.');
      search = unquoteToken(value);
      continue;
    }

    if (token === '--json') {
      jsonFlag = true;
      continue;
    }

    if (token === '--format') {
      const value = tokens[++i];
      if (value === undefined) return err('Missing value for --format.');
      formatFlag = unquoteToken(value);
      continue;
    }

    if (token.startsWith('-')) {
      return err(`Unknown flag "${token}".`);
    }

    if (moduleName !== undefined) {
      return err(`Unexpected argument "${token}".`);
    }
    moduleName = unquoteToken(token);
  }

  if (jsonFlag && formatFlag !== undefined) {
    return err('Cannot combine --json with --format.');
  }

  const format = jsonFlag ? 'json' : formatFlag;

  return ok({
    ...(moduleName !== undefined ? { module: moduleName } : {}),
    ...(locales ? { locales: true } : {}),
    ...(search !== undefined ? { search } : {}),
    ...(format !== undefined ? { format } : {}),
  });
};

export const listCatalog: Command = {
  kind: 'domain',
  usage: 'list-catalog [module] [--locales] [--search <query>] [--json | --format <text|json>]',
  summary: 'list available Faker modules, callable methods, supported locales, or keyword search matches',
  run: async (tokens, world) => {
    const parsed = parseListCatalogTokens(tokens);
    if (!parsed.ok) return parsed;

    const catalog = world.faker.getCatalog();
    let listed = listCatalogVerb(parsed.value, { catalog });
    if (!listed.ok && listed.error.kind === 'metadata_unavailable') {
      const loaded = world.metadata.getMetadataCatalog();
      if (!loaded.ok) return err(loaded.error.message);
      listed = listCatalogVerb(parsed.value, { catalog, metadata: loaded.value });
    }
    if (!listed.ok) return err(listed.error.message);

    const output = serializedOutput(listed.value.listing, listed.value.format);
    return ok(output === '' ? [] : output.split('\n'));
  },
};

const parseDescribeTokens = (tokens: readonly string[]): Result<DescribeRequest, string> => {
  let target: string | undefined;
  let jsonFlag = false;
  let formatFlag: string | undefined;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === undefined) continue;

    if (token === '--json') {
      jsonFlag = true;
      continue;
    }

    if (token === '--format') {
      const value = tokens[++i];
      if (value === undefined) return err('Missing value for --format.');
      formatFlag = unquoteToken(value);
      continue;
    }

    if (token.startsWith('-')) {
      return err(`Unknown flag "${token}".`);
    }

    if (target !== undefined) {
      return err(`Unexpected argument "${token}".`);
    }
    target = unquoteToken(token);
  }

  if (jsonFlag && formatFlag !== undefined) {
    return err('Cannot combine --json with --format.');
  }

  const format = jsonFlag ? 'json' : formatFlag;

  return ok({
    ...(target !== undefined ? { target } : {}),
    ...(format !== undefined ? { format } : {}),
  });
};

export const describe: Command = {
  kind: 'domain',
  usage: 'describe [target] [--json | --format <text|json>]',
  summary: 'inspect tool overview, module summary, or method parameters, return type, and examples',
  run: async (tokens, world) => {
    const parsed = parseDescribeTokens(tokens);
    if (!parsed.ok) return parsed;

    const catalog = world.faker.getCatalog();
    let described = describeVerb(parsed.value, { catalog });
    if (!described.ok && described.error.kind === 'metadata_unavailable') {
      const loaded = world.metadata.getMetadataCatalog();
      if (!loaded.ok) return err(loaded.error.message);
      described = describeVerb(parsed.value, { catalog, metadata: loaded.value });
    }
    if (!described.ok) return err(described.error.message);

    const output = serializedOutput(described.value.description, described.value.format);
    return ok(output === '' ? [] : output.split('\n'));
  },
};
