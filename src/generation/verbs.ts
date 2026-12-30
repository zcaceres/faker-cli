import { err, LocaleCode, MethodPath, ok, type Result } from '../shared/types.ts';
import {
  type Catalog,
  DEFAULT_CLI_MAX_COUNT,
  type GenerationError,
  type GenerationPlan,
  type GenerationRequest,
  type LocaleChain,
  type OutputFormat,
  type Seed,
} from './nouns.ts';
import type { Now } from './ports.ts';

export type GenerateContext = {
  readonly catalog: Catalog;
  readonly now: Now;
  readonly maxCount?: number;
};

const defaultLocaleChain: LocaleChain = [LocaleCode('en'), LocaleCode('base')];

const ISO_8601_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|([+-])(\d{2}):(\d{2})))?$/;

const parseMethodPath = (raw: string): { readonly module: string; readonly method: string } | undefined => {
  const parts = raw.split('.');
  if (parts.length !== 2) return undefined;
  const [module, method] = parts;
  if (!module || !method) return undefined;
  return { module, method };
};

const validateCount = (raw: number | undefined, maxCount: number): Result<number, GenerationError> => {
  if (!Number.isSafeInteger(maxCount) || maxCount < 1) {
    return err({
      kind: 'invalid_count',
      value: maxCount,
      maxCount,
      message: `Invalid maxCount "${String(maxCount)}". Maximum count must be a positive integer.`,
    });
  }
  const count = raw ?? 1;
  if (!Number.isSafeInteger(count) || count < 1) {
    return err({
      kind: 'invalid_count',
      value: count,
      maxCount,
      message: `Invalid count "${String(count)}". Count must be a positive integer.`,
    });
  }
  if (count > maxCount) {
    return err({
      kind: 'invalid_count',
      value: count,
      maxCount,
      message: `Count ${count} exceeds maximum allowed (${maxCount}).`,
    });
  }
  return ok(count);
};

const validateFormat = (raw: string | undefined): Result<OutputFormat, GenerationError> => {
  if (raw === undefined) return ok('json');
  switch (raw) {
    case 'json':
    case 'ndjson':
    case 'csv':
      return ok(raw);
    default:
      return err({
        kind: 'invalid_format',
        value: raw,
        message: `Unknown format "${raw}". Available: json, ndjson, csv.`,
      });
  }
};

const validateSeed = (raw: number | readonly number[]): Result<Seed, GenerationError> => {
  if (typeof raw === 'number') {
    if (!Number.isSafeInteger(raw)) {
      return err({
        kind: 'invalid_seed',
        value: raw,
        message: `Invalid seed "${String(raw)}". Seed must be a safe integer or a non-empty list of safe integers.`,
      });
    }
    return ok(raw);
  }

  const [first, ...rest] = raw;
  if (first === undefined) {
    return err({
      kind: 'invalid_seed',
      value: raw,
      message: 'Invalid seed "[]". Seed must be a safe integer or a non-empty list of safe integers.',
    });
  }

  for (const item of raw) {
    if (!Number.isSafeInteger(item)) {
      return err({
        kind: 'invalid_seed',
        value: raw,
        message: `Invalid seed "${String(item)}". Seed must be a safe integer or a non-empty list of safe integers.`,
      });
    }
  }

  return ok([first, ...rest]);
};

const resolveLocaleChain = (
  locales: readonly string[] | undefined,
  catalogLocales: readonly string[],
): Result<LocaleChain, GenerationError> => {
  if (locales === undefined) return ok(defaultLocaleChain);
  if (locales.length === 0) {
    return err({
      kind: 'invalid_locale_chain',
      locales,
      message: 'Invalid locale chain. Locale chain must contain at least one locale code.',
    });
  }

  const allowed = new Set(catalogLocales);
  for (const code of locales) {
    if (!code || !allowed.has(code)) {
      return err({
        kind: 'invalid_locale_chain',
        locales,
        message: `Unknown locale "${code}".`,
      });
    }
  }

  const unique: LocaleCode[] = [];
  const seen = new Set<string>();
  for (const code of [...locales, 'en', 'base']) {
    if (seen.has(code)) continue;
    seen.add(code);
    unique.push(LocaleCode(code));
  }

  const [first, ...rest] = unique;
  if (first === undefined) return ok(defaultLocaleChain);
  return ok([first, ...rest]);
};

const parseIsoDateString = (raw: string): Date | undefined => {
  const match = ISO_8601_RE.exec(raw);
  if (match === null) return undefined;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;

  const checkDate = new Date(0);
  checkDate.setUTCFullYear(year, month - 1, day);
  if (checkDate.getUTCFullYear() !== year || checkDate.getUTCMonth() !== month - 1 || checkDate.getUTCDate() !== day) {
    return undefined;
  }

  if (match[4] !== undefined && match[5] !== undefined) {
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = match[6] !== undefined ? Number(match[6]) : 0;
    if (hour > 23 || minute > 59 || second > 59) return undefined;
    if (match[10] !== undefined && match[11] !== undefined) {
      const tzHour = Number(match[10]);
      const tzMin = Number(match[11]);
      if (tzHour > 23 || tzMin > 59) return undefined;
    }
  }

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return undefined;
  return parsed;
};

const resolveRefDate = (raw: string | Date | undefined, now: Now): Result<Date, GenerationError> => {
  if (raw === undefined) return ok(now());
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) {
      return err({
        kind: 'invalid_ref_date',
        value: String(raw),
        message: `Invalid reference date "${String(raw)}". Expected ISO 8601 format (e.g. 2025-01-01T00:00:00.000Z).`,
      });
    }
    return ok(new Date(raw.getTime()));
  }

  const parsed = parseIsoDateString(raw);
  if (parsed === undefined) {
    return err({
      kind: 'invalid_ref_date',
      value: raw,
      message: `Invalid reference date "${raw}". Expected ISO 8601 format (e.g. 2025-01-01T00:00:00.000Z).`,
    });
  }
  return ok(parsed);
};

export const generate = (
  request: GenerationRequest,
  context: GenerateContext,
): Result<GenerationPlan, GenerationError> => {
  const parsed = parseMethodPath(request.methodPath);
  if (parsed === undefined) {
    return err({
      kind: 'invalid_method_path',
      path: request.methodPath,
      message: `Invalid method path "${request.methodPath}". Expected format: module.method (e.g. person.firstName)`,
    });
  }

  const { module, method } = parsed;
  if (!Object.hasOwn(context.catalog.modules, module)) {
    return err({
      kind: 'unknown_module',
      module,
      message: `Unknown module "${module}".`,
    });
  }

  if (module === 'helpers' && context.catalog.excludedHelpers.includes(method)) {
    return err({
      kind: 'excluded_helper',
      method,
      message: `Method "helpers.${method}" requires a callback function and is not callable.`,
    });
  }

  const methods = context.catalog.modules[module];
  if (methods === undefined || !methods.includes(method)) {
    return err({
      kind: 'unknown_method',
      module,
      method,
      message: `Unknown method "${module}.${method}".`,
    });
  }

  const methodPath = MethodPath(`${module}.${method}`);
  const args = request.args ?? [];

  if (module === 'helpers' && method === 'uniqueArray' && !Array.isArray(args[0])) {
    return err({
      kind: 'invalid_arguments',
      methodPath,
      message: 'Method "helpers.uniqueArray" requires a JSON array as its first argument.',
    });
  }

  const activeMaxCount = context.maxCount ?? DEFAULT_CLI_MAX_COUNT;
  const count = validateCount(request.options?.count, activeMaxCount);
  if (!count.ok) return count;

  const format = validateFormat(request.options?.format);
  if (!format.ok) return format;

  let seed: Seed | undefined;
  if (request.options?.seed !== undefined) {
    const validatedSeed = validateSeed(request.options.seed);
    if (!validatedSeed.ok) return validatedSeed;
    seed = validatedSeed.value;
  }

  const localeChain = resolveLocaleChain(request.options?.localeChain, context.catalog.locales);
  if (!localeChain.ok) return localeChain;

  const refDate = resolveRefDate(request.options?.refDate, context.now);
  if (!refDate.ok) return refDate;

  return ok({
    module,
    method,
    methodPath,
    args,
    count: count.value,
    ...(seed !== undefined ? { seed } : {}),
    localeChain: localeChain.value,
    refDate: refDate.value,
    format: format.value,
  });
};
