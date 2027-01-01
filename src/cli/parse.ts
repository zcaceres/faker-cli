import { DEFAULT_CLI_MAX_COUNT, DEFAULT_CLI_MAX_NODES, DEFAULT_MAX_DEPTH } from '../shared/limits.ts';
import {
  parseBase10SafeInt,
  parseMaxCountEnv,
  parseMaxDepthEnv,
  parseMaxNodesEnv,
  parseTextArgument,
} from '../shared/parse.ts';
import { err, ok, type Result } from '../shared/types.ts';
import type {
  CliCommand,
  CliEnv,
  CliError,
  CliLimits,
  CliRawGenerationOptions,
  SchemaIoError,
  SchemaReadPlan,
} from './types.ts';

const sanitizeInline = (raw: string): string => raw.replace(/\r/g, '\\r').replace(/\n/g, '\\n');

const parseStartupLimits = (env: CliEnv): Result<CliLimits, CliError> => {
  const maxCount = parseMaxCountEnv(env.FAKER_MAX_COUNT, DEFAULT_CLI_MAX_COUNT);
  if (!maxCount.ok) {
    return err({ kind: 'invalid_env', message: maxCount.error });
  }
  const maxDepth = parseMaxDepthEnv(env.FAKER_MAX_DEPTH, DEFAULT_MAX_DEPTH);
  if (!maxDepth.ok) {
    return err({ kind: 'invalid_env', message: maxDepth.error });
  }
  const maxNodes = parseMaxNodesEnv(env.FAKER_MAX_NODES, DEFAULT_CLI_MAX_NODES);
  if (!maxNodes.ok) {
    return err({ kind: 'invalid_env', message: maxNodes.error });
  }
  return ok({
    maxCount: maxCount.value,
    maxDepth: maxDepth.value,
    maxNodes: maxNodes.value,
  });
};

const parseCountValue = (raw: string): Result<number, CliError> => {
  const parsed = parseBase10SafeInt(raw);
  if (parsed === undefined || parsed < 1) {
    return err({
      kind: 'invalid_option',
      message: `Invalid count "${sanitizeInline(raw)}". Count must be a positive integer.`,
    });
  }
  return ok(parsed);
};

const parseSeedValue = (raw: string): Result<number | readonly number[], CliError> => {
  if (raw === '') {
    return err({
      kind: 'invalid_option',
      message: 'Invalid seed "". Seed must be a safe integer or a non-empty list of safe integers.',
    });
  }
  if (raw.includes(',')) {
    const parts = raw.split(',');
    const values: number[] = [];
    for (const part of parts) {
      if (part === '') {
        return err({
          kind: 'invalid_option',
          message: `Invalid seed "${sanitizeInline(raw)}". Seed must be a safe integer or a non-empty list of safe integers.`,
        });
      }
      const parsed = parseBase10SafeInt(part);
      if (parsed === undefined) {
        return err({
          kind: 'invalid_option',
          message: `Invalid seed "${sanitizeInline(part)}". Seed must be a safe integer or a non-empty list of safe integers.`,
        });
      }
      values.push(parsed);
    }
    return ok(values);
  }
  const parsed = parseBase10SafeInt(raw);
  if (parsed === undefined) {
    return err({
      kind: 'invalid_option',
      message: `Invalid seed "${sanitizeInline(raw)}". Seed must be a safe integer or a non-empty list of safe integers.`,
    });
  }
  return ok(parsed);
};

const parseLocaleValue = (raw: string): readonly string[] => (raw === '' ? [] : raw.split(','));

type CanonicalFlag =
  | '--count'
  | '--seed'
  | '--locale'
  | '--ref-date'
  | '--format'
  | '--schema'
  | '--list'
  | '--describe'
  | '--locales'
  | '--search'
  | '--json'
  | '--help'
  | '--version';

type ValueFlagKind = '--count' | '--seed' | '--locale' | '--ref-date' | '--format' | '--schema' | '--search';

const SHORT_FLAG_MAP: Readonly<Record<string, CanonicalFlag>> = {
  '-n': '--count',
  '-s': '--seed',
  '-L': '--locale',
  '-f': '--format',
  '-l': '--list',
  '-h': '--help',
  '-v': '--version',
  '-V': '--version',
};

const LONG_FLAGS = new Set<CanonicalFlag>([
  '--count',
  '--seed',
  '--locale',
  '--ref-date',
  '--format',
  '--schema',
  '--list',
  '--describe',
  '--locales',
  '--search',
  '--json',
  '--help',
  '--version',
]);

const VALUE_FLAGS = new Set<ValueFlagKind>([
  '--count',
  '--seed',
  '--locale',
  '--ref-date',
  '--format',
  '--schema',
  '--search',
]);

const isValueFlag = (flag: CanonicalFlag): flag is ValueFlagKind =>
  flag === '--count' ||
  flag === '--seed' ||
  flag === '--locale' ||
  flag === '--ref-date' ||
  flag === '--format' ||
  flag === '--schema' ||
  flag === '--search';

const isMissingSpaceSeparatedValue = (canonical: ValueFlagKind, next: string | undefined): boolean => {
  if (next === undefined) return true;
  if (!next.startsWith('-')) return false;
  if (canonical === '--schema' && next === '-') return false;
  if (
    (canonical === '--count' || canonical === '--seed' || canonical === '--ref-date' || canonical === '--schema') &&
    /^-\d/.test(next)
  ) {
    return false;
  }
  return true;
};

const BOOLEAN_FLAGS = new Set<CanonicalFlag>(['--locales', '--json', '--help', '--version']);

const GENERATION_FLAGS: readonly ValueFlagKind[] = ['--count', '--seed', '--locale', '--ref-date', '--format'];

const splitLongFlag = (token: string): { readonly name: string; readonly inlineValue?: string } => {
  const eqIndex = token.indexOf('=');
  if (eqIndex === -1) return { name: token };
  return { name: token.slice(0, eqIndex), inlineValue: token.slice(eqIndex + 1) };
};

const resolveCanonicalFlag = (
  token: string,
): { readonly canonical: CanonicalFlag; readonly inlineValue?: string } | undefined => {
  if (token.startsWith('--')) {
    const { name, inlineValue } = splitLongFlag(token);
    for (const known of LONG_FLAGS) {
      if (known === name) {
        return inlineValue !== undefined ? { canonical: known, inlineValue } : { canonical: known };
      }
    }
    return undefined;
  }
  if (token.startsWith('-') && token.length === 2) {
    const mapped = Object.hasOwn(SHORT_FLAG_MAP, token) ? SHORT_FLAG_MAP[token] : undefined;
    return mapped !== undefined ? { canonical: mapped } : undefined;
  }
  return undefined;
};

const findStandaloneMetaFlag = (argv: readonly string[]): '--help' | '--version' | undefined => {
  for (const token of argv) {
    if (token === '--') break;
    if (token === '--help' || token === '-h') return '--help';
    if (token === '--version' || token === '-v' || token === '-V') return '--version';
  }
  return undefined;
};

/**
 * Parses CLI arguments and startup environment limits into a validated `CliCommand` or typed `CliError`
 * (D3, D13, D15, D23, D27, D29, D30, D31).
 */
export const parseCliInvocation = (argv: readonly string[], env: CliEnv): Result<CliCommand, CliError> => {
  if (argv.length === 0) {
    return err({
      kind: 'missing_command',
      message: 'No command or method specified. Run "faker --help" for usage.',
    });
  }

  const metaFlag = findStandaloneMetaFlag(argv);
  if (metaFlag !== undefined) {
    if (argv.length === 1) {
      return ok(metaFlag === '--help' ? { kind: 'help' } : { kind: 'version' });
    }
    return err({
      kind: 'conflicting_mode',
      message: `Flag "${metaFlag}" cannot be combined with other flags or arguments.`,
    });
  }

  const limitsResult = parseStartupLimits(env);
  if (!limitsResult.ok) return limitsResult;
  const limits = limitsResult.value;

  const seenFlags = new Set<CanonicalFlag>();
  const positional: string[] = [];

  let count: number | undefined;
  let seed: number | readonly number[] | undefined;
  let localeChain: readonly string[] | undefined;
  let refDate: string | undefined;
  let format: string | undefined;
  let schemaSource: string | undefined;
  let listFlag = false;
  let listTarget: string | undefined;
  let describeFlag = false;
  let describeTarget: string | undefined;
  let localesFlag = false;
  let searchQuery: string | undefined;
  let jsonFlag = false;
  let afterSeparator = false;

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === undefined) continue;

    if (afterSeparator) {
      positional.push(token);
      continue;
    }

    if (token === '--') {
      afterSeparator = true;
      continue;
    }

    if (!token.startsWith('-')) {
      positional.push(token);
      continue;
    }

    const resolved = resolveCanonicalFlag(token);
    if (resolved === undefined) {
      return err({
        kind: 'unknown_flag',
        flag: token,
        message: `Unknown flag "${sanitizeInline(token)}".`,
      });
    }

    const { canonical, inlineValue } = resolved;

    if (BOOLEAN_FLAGS.has(canonical) && inlineValue !== undefined) {
      return err({
        kind: 'invalid_option',
        message: `Flag "${canonical}" does not take a value.`,
      });
    }

    if (seenFlags.has(canonical)) {
      return err({
        kind: 'duplicate_flag',
        flag: canonical,
        message: `Duplicate flag "${canonical}".`,
      });
    }
    seenFlags.add(canonical);

    if (canonical === '--locales') {
      localesFlag = true;
      continue;
    }

    if (canonical === '--json') {
      jsonFlag = true;
      continue;
    }

    if (canonical === '--list') {
      listFlag = true;
      if (inlineValue !== undefined) {
        if (inlineValue === '') {
          return err({ kind: 'missing_flag_value', flag: '--list', message: 'Missing value for --list.' });
        }
        listTarget = inlineValue;
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('-')) {
          listTarget = next;
          i++;
        }
      }
      continue;
    }

    if (canonical === '--describe') {
      describeFlag = true;
      if (inlineValue !== undefined) {
        if (inlineValue === '') {
          return err({ kind: 'missing_flag_value', flag: '--describe', message: 'Missing value for --describe.' });
        }
        describeTarget = inlineValue;
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('-')) {
          describeTarget = next;
          i++;
        }
      }
      continue;
    }

    if (isValueFlag(canonical) && VALUE_FLAGS.has(canonical)) {
      let rawValue: string;
      if (inlineValue !== undefined) {
        rawValue = inlineValue;
      } else {
        const next = argv[i + 1];
        if (isMissingSpaceSeparatedValue(canonical, next) || next === undefined) {
          return err({
            kind: 'missing_flag_value',
            flag: canonical,
            message: `Missing value for ${canonical}.`,
          });
        }
        rawValue = next;
        i++;
      }

      switch (canonical) {
        case '--count': {
          const parsedCount = parseCountValue(rawValue);
          if (!parsedCount.ok) return parsedCount;
          count = parsedCount.value;
          break;
        }
        case '--seed': {
          const parsedSeed = parseSeedValue(rawValue);
          if (!parsedSeed.ok) return parsedSeed;
          seed = parsedSeed.value;
          break;
        }
        case '--locale': {
          localeChain = parseLocaleValue(rawValue);
          break;
        }
        case '--ref-date': {
          refDate = rawValue;
          break;
        }
        case '--format': {
          format = rawValue;
          break;
        }
        case '--schema': {
          if (rawValue === '') {
            return err({ kind: 'missing_flag_value', flag: '--schema', message: 'Missing value for --schema.' });
          }
          schemaSource = rawValue;
          break;
        }
        case '--search': {
          searchQuery = rawValue;
          break;
        }
      }
    }
  }

  const hasSchema = schemaSource !== undefined;
  const hasSearch = searchQuery !== undefined;

  if (listFlag && describeFlag) {
    return err({ kind: 'conflicting_mode', message: 'Cannot combine --list with --describe.' });
  }
  if (listFlag && hasSchema) {
    return err({ kind: 'conflicting_mode', message: 'Cannot combine --list with --schema.' });
  }
  if (describeFlag && hasSchema) {
    return err({ kind: 'conflicting_mode', message: 'Cannot combine --describe with --schema.' });
  }
  if (hasSchema && positional.length > 0) {
    return err({ kind: 'conflicting_mode', message: 'Cannot combine --schema with a positional method path.' });
  }

  if (localesFlag && !listFlag) {
    return err({ kind: 'conflicting_mode', message: 'Flag "--locales" requires --list.' });
  }
  if (hasSearch && !listFlag) {
    return err({ kind: 'conflicting_mode', message: 'Flag "--search" requires --list.' });
  }

  if (listFlag || describeFlag) {
    const modeLabel = listFlag ? '--list' : '--describe';
    for (const genFlag of GENERATION_FLAGS) {
      if (seenFlags.has(genFlag)) {
        return err({ kind: 'conflicting_mode', message: `Flag "${genFlag}" cannot be used with ${modeLabel}.` });
      }
    }
    const extra = positional[0];
    if (extra !== undefined) {
      return err({
        kind: 'unexpected_argument',
        argument: extra,
        message: `Unexpected argument "${sanitizeInline(extra)}".`,
      });
    }
    if (listFlag) {
      return ok({
        kind: 'list_catalog',
        ...(listTarget !== undefined ? { module: listTarget } : {}),
        ...(localesFlag ? { locales: true } : {}),
        ...(searchQuery !== undefined ? { search: searchQuery } : {}),
        json: jsonFlag,
        limits,
      });
    }
    return ok({
      kind: 'describe',
      ...(describeTarget !== undefined ? { target: describeTarget } : {}),
      json: jsonFlag,
      limits,
    });
  }

  const options: CliRawGenerationOptions = {
    ...(count !== undefined ? { count } : {}),
    ...(seed !== undefined ? { seed } : {}),
    ...(localeChain !== undefined ? { localeChain } : {}),
    ...(refDate !== undefined ? { refDate } : {}),
    ...(format !== undefined ? { format } : {}),
  };

  if (schemaSource !== undefined) {
    if (jsonFlag) {
      return err({ kind: 'conflicting_mode', message: 'Flag "--json" cannot be used with --schema.' });
    }
    return ok({
      kind: 'generate_schema',
      source: schemaSource,
      options,
      limits,
    });
  }

  if (jsonFlag) {
    return err({ kind: 'conflicting_mode', message: 'Flag "--json" cannot be used with value generation.' });
  }

  const [methodPath, ...rawArgs] = positional;
  if (methodPath === undefined) {
    return err({
      kind: 'missing_command',
      message: 'No command or method specified. Run "faker --help" for usage.',
    });
  }

  return ok({
    kind: 'generate',
    methodPath,
    args: rawArgs.map(parseTextArgument),
    options,
    limits,
  });
};

/**
 * Classifies a CLI `--schema` source into stdin (`-`), inline JSON (any JSON root value), or a local file path
 * (D6, D16, D28).
 */
export const classifySchemaSource = (rawSource: string): SchemaReadPlan => {
  if (rawSource === '-') {
    return { kind: 'read_stdin' };
  }
  try {
    return { kind: 'inline', schema: JSON.parse(rawSource) };
  } catch {
    const trimmed = rawSource.trim();
    return {
      kind: 'read_file',
      path: rawSource,
      looksLikeInlineJson: trimmed.startsWith('{') || trimmed.startsWith('['),
    };
  }
};

/**
 * Validates and parses UTF-8 schema text loaded from stdin or a local file, applying inline-vs-file error precedence
 * when malformed `{` or `[` input does not exist on disk (D3, D6, D28).
 */
export const resolveSchemaInput = (
  plan: Exclude<SchemaReadPlan, { readonly kind: 'inline' }>,
  loaded: Result<string, SchemaIoError>,
): Result<unknown, CliError> => {
  switch (plan.kind) {
    case 'read_stdin': {
      if (!loaded.ok) {
        return err({ kind: 'schema_io_error', message: loaded.error.message });
      }
      if (loaded.value.trim() === '') {
        return err({
          kind: 'schema_io_error',
          message: 'Empty schema input from stdin. Expected a valid JSON value.',
        });
      }
      try {
        return ok(JSON.parse(loaded.value));
      } catch {
        return err({
          kind: 'schema_io_error',
          message: 'Invalid schema JSON from stdin. Expected a valid JSON value.',
        });
      }
    }
    case 'read_file': {
      if (!loaded.ok) {
        if (loaded.error.kind === 'not_found' && plan.looksLikeInlineJson) {
          return err({
            kind: 'schema_io_error',
            message: 'Invalid inline schema JSON. Expected a valid JSON value.',
          });
        }
        return err({ kind: 'schema_io_error', message: loaded.error.message });
      }
      if (loaded.value.trim() === '') {
        return err({
          kind: 'schema_io_error',
          message: `Invalid schema JSON in "${sanitizeInline(plan.path)}". Expected a valid JSON value.`,
        });
      }
      try {
        return ok(JSON.parse(loaded.value));
      } catch {
        return err({
          kind: 'schema_io_error',
          message: `Invalid schema JSON in "${sanitizeInline(plan.path)}". Expected a valid JSON value.`,
        });
      }
    }
    default: {
      const exhaustive: never = plan;
      return exhaustive;
    }
  }
};
