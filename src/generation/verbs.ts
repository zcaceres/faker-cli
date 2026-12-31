import { err, LocaleCode, MethodPath, ok, type Result } from '../shared/types.ts';
import {
  type Catalog,
  DEFAULT_CLI_MAX_COUNT,
  DEFAULT_CLI_MAX_NODES,
  DEFAULT_MAX_DEPTH,
  type GenerationError,
  type GenerationOptions,
  type GenerationPlan,
  type GenerationRequest,
  type LocaleChain,
  type OutputFormat,
  type SchemaArgNode,
  type SchemaGenerationPlan,
  type SchemaGenerationRequest,
  type SchemaTemplateNode,
  type Seed,
  type TemplateStringPart,
} from './nouns.ts';
import type { Now } from './ports.ts';

export type GenerateContext = {
  readonly catalog: Catalog;
  readonly now: Now;
  readonly maxCount?: number;
  readonly maxDepth?: number;
  readonly maxNodes?: number;
};

const defaultLocaleChain: LocaleChain = [LocaleCode('en'), LocaleCode('base')];

const ISO_8601_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|([+-])(\d{2}):(\d{2})))?$/;

const sanitizeInline = (raw: string): string => raw.replace(/\r/g, '\\r').replace(/\n/g, '\\n');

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
        message: `Unknown format "${sanitizeInline(raw)}". Available: json, ndjson, csv.`,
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
        message: `Unknown locale "${sanitizeInline(code)}".`,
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
      message: `Invalid reference date "${sanitizeInline(raw)}". Expected ISO 8601 format (e.g. 2025-01-01T00:00:00.000Z).`,
    });
  }
  return ok(parsed);
};

type ResolvedGenerationOptions = {
  readonly count: number;
  readonly seed?: Seed;
  readonly localeChain: LocaleChain;
  readonly refDate: Date;
  readonly format: OutputFormat;
};

const resolveGenerationOptions = (
  options: GenerationOptions | undefined,
  context: GenerateContext,
): Result<ResolvedGenerationOptions, GenerationError> => {
  const activeMaxCount = context.maxCount ?? DEFAULT_CLI_MAX_COUNT;
  const count = validateCount(options?.count, activeMaxCount);
  if (!count.ok) return count;

  const format = validateFormat(options?.format);
  if (!format.ok) return format;

  let seed: Seed | undefined;
  if (options?.seed !== undefined) {
    const validatedSeed = validateSeed(options.seed);
    if (!validatedSeed.ok) return validatedSeed;
    seed = validatedSeed.value;
  }

  const localeChain = resolveLocaleChain(options?.localeChain, context.catalog.locales);
  if (!localeChain.ok) return localeChain;

  const refDate = resolveRefDate(options?.refDate, context.now);
  if (!refDate.ok) return refDate;

  return ok({
    count: count.value,
    ...(seed !== undefined ? { seed } : {}),
    localeChain: localeChain.value,
    refDate: refDate.value,
    format: format.value,
  });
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
      message: `Invalid method path "${sanitizeInline(request.methodPath)}". Expected format: module.method (e.g. person.firstName)`,
    });
  }

  const { module, method } = parsed;
  if (!Object.hasOwn(context.catalog.modules, module)) {
    return err({
      kind: 'unknown_module',
      module,
      message: `Unknown module "${sanitizeInline(module)}".`,
    });
  }

  if (module === 'helpers' && context.catalog.excludedHelpers.includes(method)) {
    return err({
      kind: 'excluded_helper',
      method,
      message: `Method "helpers.${sanitizeInline(method)}" requires a callback function and is not callable.`,
    });
  }

  const methods = context.catalog.modules[module];
  if (methods === undefined || !methods.includes(method)) {
    return err({
      kind: 'unknown_method',
      module,
      method,
      message: `Unknown method "${sanitizeInline(module)}.${sanitizeInline(method)}".`,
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

  const resolvedOptions = resolveGenerationOptions(request.options, context);
  if (!resolvedOptions.ok) return resolvedOptions;

  return ok({
    module,
    method,
    methodPath,
    args,
    ...resolvedOptions.value,
  });
};

const UNKNOWN_MODULE_CALL_RE = /^[A-Za-z_][A-Za-z0-9_]*\.[A-Za-z_][A-Za-z0-9_]*\(/;

const startsWithKnownModulePrefix = (raw: string, catalog: Catalog): boolean => {
  const dotIdx = raw.indexOf('.');
  if (dotIdx <= 0) return false;
  return Object.hasOwn(catalog.modules, raw.slice(0, dotIdx));
};

const isSchemaCallCandidate = (raw: string, catalog: Catalog): boolean =>
  startsWithKnownModulePrefix(raw, catalog) || UNKNOWN_MODULE_CALL_RE.test(raw);

const atLocation = (path: string): string => (path === '' ? '' : ` at "${sanitizeInline(path)}"`);

const resolveCallableMethod = (
  rawPath: string,
  catalog: Catalog,
  path: string,
): Result<{ readonly module: string; readonly method: string; readonly methodPath: MethodPath }, GenerationError> => {
  const parsed = parseMethodPath(rawPath);
  if (parsed === undefined) {
    return err({
      kind: 'invalid_method_path',
      path: rawPath,
      message: `Invalid method path "${sanitizeInline(rawPath)}"${atLocation(path)}. Expected format: module.method (e.g. person.firstName)`,
    });
  }

  const { module, method } = parsed;
  if (!Object.hasOwn(catalog.modules, module)) {
    return err({
      kind: 'unknown_module',
      module,
      message: `Unknown module "${sanitizeInline(module)}"${atLocation(path)}.`,
    });
  }

  if (module === 'helpers' && catalog.excludedHelpers.includes(method)) {
    return err({
      kind: 'excluded_helper',
      method,
      message: `Method "helpers.${sanitizeInline(method)}"${atLocation(path)} requires a callback function and is not callable.`,
    });
  }

  const methods = catalog.modules[module];
  if (methods === undefined || !methods.includes(method)) {
    return err({
      kind: 'unknown_method',
      module,
      method,
      message: `Unknown method "${sanitizeInline(module)}.${sanitizeInline(method)}"${atLocation(path)}.`,
    });
  }

  return ok({ module, method, methodPath: MethodPath(`${module}.${method}`) });
};

const validateCallArgs = (
  module: string,
  method: string,
  methodPath: MethodPath,
  args: readonly SchemaArgNode[],
  path: string,
): Result<readonly SchemaArgNode[], GenerationError> => {
  if (module === 'helpers' && method === 'uniqueArray') {
    const first = args[0];
    const validFirst =
      first !== undefined &&
      (first.kind === 'array' ||
        first.kind === 'reference' ||
        (first.kind === 'literal' && Array.isArray(first.value)));
    if (!validFirst) {
      return err({
        kind: 'invalid_arguments',
        methodPath,
        message: `Method "helpers.uniqueArray"${atLocation(path)} requires a JSON array as its first argument.`,
      });
    }
  }
  return ok(args);
};

const isValidBareStringFallback = (rawArgs: string): boolean => {
  if (rawArgs.startsWith('{') || rawArgs.includes('"')) return false;

  let braceDepth = 0;
  let bracketDepth = 0;
  let parenDepth = 0;
  let firstBracketClosedBeforeEnd = false;

  for (let i = 0; i < rawArgs.length; i++) {
    const ch = rawArgs[i];
    if (ch === undefined) continue;

    if (ch === '{') {
      braceDepth++;
      continue;
    }
    if (ch === '}') {
      if (braceDepth === 0) return false;
      braceDepth--;
      continue;
    }
    if (ch === '[') {
      bracketDepth++;
      continue;
    }
    if (ch === ']') {
      if (bracketDepth === 0) return false;
      bracketDepth--;
      if (rawArgs.startsWith('[') && bracketDepth === 0 && i < rawArgs.length - 1) {
        firstBracketClosedBeforeEnd = true;
      }
      continue;
    }
    if (ch === '(') {
      parenDepth++;
      continue;
    }
    if (ch === ')') {
      if (parenDepth === 0) return false;
      parenDepth--;
      continue;
    }
    if (ch === ',' && braceDepth === 0 && bracketDepth === 0 && parenDepth === 0) {
      return false;
    }
  }

  if (braceDepth !== 0 || bracketDepth !== 0 || parenDepth !== 0) return false;
  if (rawArgs.startsWith('[') && rawArgs.endsWith(']') && !firstBracketClosedBeforeEnd) return false;
  return true;
};

const isPlainArray = (value: readonly unknown[]): boolean => {
  if (Object.getPrototypeOf(value) !== Array.prototype) return false;
  if (Object.getOwnPropertySymbols(value).length > 0) return false;
  for (const key of Object.getOwnPropertyNames(value)) {
    if (key === 'length') continue;
    const idx = Number(key);
    if (!Number.isInteger(idx) || idx < 0 || idx >= value.length || String(idx) !== key) {
      return false;
    }
  }
  return true;
};

const parseTemplateString = (value: string, path: string): Result<SchemaArgNode, GenerationError> => {
  if (!value.includes('{{')) {
    return ok({ kind: 'literal', value });
  }

  const parts: TemplateStringPart[] = [];
  let textBuf = '';
  let hasRef = false;
  let i = 0;

  while (i < value.length) {
    const openIdx = value.indexOf('{{', i);
    if (openIdx === -1) {
      textBuf += value.slice(i);
      break;
    }

    let slashStart = openIdx;
    while (slashStart > i && value[slashStart - 1] === '\\') {
      slashStart--;
    }
    const slashCount = openIdx - slashStart;

    if (slashCount > 0) {
      textBuf += `${value.slice(i, slashStart)}${'\\'.repeat(slashCount - 1)}{{`;
      i = openIdx + 2;
      continue;
    }

    textBuf += value.slice(i, openIdx);
    const closeIdx = value.indexOf('}}', openIdx + 2);
    if (closeIdx === -1) {
      return err({
        kind: 'invalid_schema',
        message: `Malformed cross-field reference in "${sanitizeInline(value)}"${atLocation(path)}. Unclosed "{{".`,
      });
    }

    const rawInner = value.slice(openIdx + 2, closeIdx);
    if (rawInner.includes('{{')) {
      return err({
        kind: 'invalid_schema',
        message: `Malformed cross-field reference in "${sanitizeInline(value)}"${atLocation(path)}. Unclosed "{{".`,
      });
    }

    const rawPath = rawInner.trim();
    if (rawPath === '') {
      return err({
        kind: 'invalid_schema',
        message: `Malformed cross-field reference in "${sanitizeInline(value)}"${atLocation(path)}. Empty reference "{{}}".`,
      });
    }

    const segments = rawPath.split('.');
    if (segments.some((seg) => seg === '')) {
      return err({
        kind: 'invalid_schema',
        message: `Malformed cross-field reference "{{${sanitizeInline(rawPath)}}}"${atLocation(path)}. Reference path segments must be non-empty.`,
      });
    }

    if (textBuf.length > 0) {
      parts.push({ kind: 'text', value: textBuf });
      textBuf = '';
    }
    parts.push({ kind: 'ref', path: segments, rawPath });
    hasRef = true;
    i = closeIdx + 2;
  }

  if (!hasRef) {
    return ok({ kind: 'literal', value: textBuf });
  }

  if (textBuf.length > 0) {
    parts.push({ kind: 'text', value: textBuf });
  }

  const solePart = parts.length === 1 ? parts[0] : undefined;
  if (solePart !== undefined && solePart.kind === 'ref') {
    return ok({ kind: 'reference', path: solePart.path, rawPath: solePart.rawPath });
  }

  return ok({ kind: 'template_string', parts });
};

const parseArgNode = (
  value: unknown,
  path: string,
  depth: number,
  maxDepth: number,
): Result<SchemaArgNode, GenerationError> => {
  if (value === null || typeof value === 'boolean') {
    return ok({ kind: 'literal', value });
  }
  if (typeof value === 'string') {
    return parseTemplateString(value, path);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return err({
        kind: 'invalid_schema',
        message: `Invalid schema value${atLocation(path)}. Schema templates must contain only JSON-compatible values.`,
      });
    }
    return ok({ kind: 'literal', value });
  }
  if (Array.isArray(value)) {
    if (!isPlainArray(value)) {
      return err({
        kind: 'invalid_schema',
        message: `Invalid schema value${atLocation(path)}. Schema templates must contain only JSON-compatible values.`,
      });
    }
    const nextDepth = depth + 1;
    if (nextDepth > maxDepth) {
      return err({
        kind: 'max_depth_exceeded',
        maxDepth,
        message: `Schema exceeds maximum nesting depth (${maxDepth})${atLocation(path)}.`,
      });
    }
    const items: SchemaArgNode[] = [];
    let allLiterals = true;
    for (let i = 0; i < value.length; i++) {
      const checked = parseArgNode(value[i], `${path}[${i}]`, nextDepth, maxDepth);
      if (!checked.ok) return checked;
      if (checked.value.kind !== 'literal') allLiterals = false;
      items.push(checked.value);
    }
    if (allLiterals) {
      return ok({
        kind: 'literal',
        value: items.map((item) => (item.kind === 'literal' ? item.value : undefined)),
      });
    }
    return ok({ kind: 'array', items });
  }
  if (typeof value === 'object') {
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      if (Object.getOwnPropertySymbols(value).length > 0) {
        return err({
          kind: 'invalid_schema',
          message: `Invalid schema value${atLocation(path)}. Schema templates must contain only JSON-compatible values.`,
        });
      }
      const nextDepth = depth + 1;
      if (nextDepth > maxDepth) {
        return err({
          kind: 'max_depth_exceeded',
          maxDepth,
          message: `Schema exceeds maximum nesting depth (${maxDepth})${atLocation(path)}.`,
        });
      }
      const entries: (readonly [string, SchemaArgNode])[] = [];
      let allLiterals = true;
      for (const [key, entry] of Object.entries(value)) {
        const childPath = path === '' ? key : `${path}.${key}`;
        const checked = parseArgNode(entry, childPath, nextDepth, maxDepth);
        if (!checked.ok) return checked;
        if (checked.value.kind !== 'literal') allLiterals = false;
        entries.push([key, checked.value]);
      }
      if (allLiterals) {
        const out: Record<string, unknown> = {};
        for (const [key, node] of entries) {
          Object.defineProperty(out, key, {
            value: node.kind === 'literal' ? node.value : undefined,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        }
        return ok({ kind: 'literal', value: out });
      }
      return ok({ kind: 'object', entries });
    }
  }
  return err({
    kind: 'invalid_schema',
    message: `Invalid schema value${atLocation(path)}. Schema templates must contain only JSON-compatible values.`,
  });
};

const parseSchemaCallArgs = (
  fullValue: string,
  rawArgs: string,
  methodPath: MethodPath,
  path: string,
  depth: number,
  maxDepth: number,
): Result<readonly SchemaArgNode[], GenerationError> => {
  const trimmed = rawArgs.trim();
  if (trimmed === '') return ok([]);

  let parsed: unknown;
  let jsonOk = false;
  try {
    parsed = JSON.parse(`[${trimmed}]`);
    jsonOk = true;
  } catch {
    jsonOk = false;
  }

  if (jsonOk && Array.isArray(parsed)) {
    const argsPath = path === '' ? '$args' : `${path}.$args`;
    const argNodes: SchemaArgNode[] = [];
    for (let i = 0; i < parsed.length; i++) {
      const checked = parseArgNode(parsed[i], `${argsPath}[${i}]`, depth, maxDepth);
      if (!checked.ok) return checked;
      argNodes.push(checked.value);
    }
    return ok(argNodes);
  }

  if (isValidBareStringFallback(trimmed)) {
    const argsPath = path === '' ? '$args[0]' : `${path}.$args[0]`;
    const argNode = parseTemplateString(trimmed, argsPath);
    if (!argNode.ok) return argNode;
    return ok([argNode.value]);
  }

  return err({
    kind: 'invalid_arguments',
    methodPath,
    message: `Invalid arguments in "${sanitizeInline(fullValue)}"${atLocation(path)}. Expected valid JSON arguments or a single bare string.`,
  });
};

const parseSchemaString = (
  value: string,
  catalog: Catalog,
  path: string,
  depth: number,
  maxDepth: number,
): Result<SchemaTemplateNode, GenerationError> => {
  const escapedMatch = /^(\\+)([\s\S]+)$/.exec(value);
  if (escapedMatch !== null) {
    const afterSlashes = escapedMatch[2];
    if (afterSlashes !== undefined && isSchemaCallCandidate(afterSlashes, catalog)) {
      return ok({ kind: 'literal', value: value.slice(1) });
    }
  }

  if (!isSchemaCallCandidate(value, catalog)) {
    const templated = parseTemplateString(value, path);
    if (!templated.ok) return templated;
    switch (templated.value.kind) {
      case 'literal':
      case 'reference':
      case 'template_string':
        return ok(templated.value);
      case 'array':
      case 'object':
        return ok({ kind: 'literal', value });
    }
  }

  const parenIdx = value.indexOf('(');
  if (parenIdx === -1) {
    const resolved = resolveCallableMethod(value, catalog, path);
    if (!resolved.ok) return resolved;
    const { module, method, methodPath } = resolved.value;
    const checkedArgs = validateCallArgs(module, method, methodPath, [], path);
    if (!checkedArgs.ok) return checkedArgs;
    return ok({ kind: 'method_call', module, method, methodPath, args: checkedArgs.value });
  }

  const callee = value.slice(0, parenIdx);
  const resolved = resolveCallableMethod(callee, catalog, path);
  if (!resolved.ok) return resolved;

  const { module, method, methodPath } = resolved.value;
  if (!value.endsWith(')')) {
    return err({
      kind: 'invalid_arguments',
      methodPath,
      message: `Malformed call syntax "${sanitizeInline(value)}"${atLocation(path)}. Expected closing ")".`,
    });
  }

  const parsedArgs = parseSchemaCallArgs(value, value.slice(parenIdx + 1, -1), methodPath, path, depth, maxDepth);
  if (!parsedArgs.ok) return parsedArgs;

  const checkedArgs = validateCallArgs(module, method, methodPath, parsedArgs.value, path);
  if (!checkedArgs.ok) return checkedArgs;

  return ok({ kind: 'method_call', module, method, methodPath, args: checkedArgs.value });
};

const parseCallDirective = (
  value: object,
  catalog: Catalog,
  path: string,
  containerDepth: number,
  maxDepth: number,
): Result<SchemaTemplateNode, GenerationError> => {
  for (const key of Object.keys(value)) {
    if (key !== '$call' && key !== '$args') {
      return err({
        kind: 'invalid_schema',
        message: `Invalid $call directive${atLocation(path)}. Allowed keys: $call, $args.`,
      });
    }
  }

  const rawCall: unknown = Reflect.get(value, '$call');
  if (typeof rawCall !== 'string') {
    return err({
      kind: 'invalid_schema',
      message: `Invalid $call directive${atLocation(path)}. "$call" must be a method path string.`,
    });
  }

  const resolved = resolveCallableMethod(rawCall, catalog, path);
  if (!resolved.ok) return resolved;
  const { module, method, methodPath } = resolved.value;

  const args: SchemaArgNode[] = [];
  if (Object.hasOwn(value, '$args')) {
    const rawArgs: unknown = Reflect.get(value, '$args');
    if (!Array.isArray(rawArgs)) {
      return err({
        kind: 'invalid_schema',
        message: `Invalid $call directive${atLocation(path)}. "$args" must be an array.`,
      });
    }
    const argsPath = path === '' ? '$args' : `${path}.$args`;
    if (!isPlainArray(rawArgs)) {
      return err({
        kind: 'invalid_schema',
        message: `Invalid schema value${atLocation(argsPath)}. Schema templates must contain only JSON-compatible values.`,
      });
    }
    const argsDepth = containerDepth + 1;
    if (argsDepth > maxDepth) {
      return err({
        kind: 'max_depth_exceeded',
        maxDepth,
        message: `Schema exceeds maximum nesting depth (${maxDepth})${atLocation(argsPath)}.`,
      });
    }
    for (let i = 0; i < rawArgs.length; i++) {
      const checked = parseArgNode(rawArgs[i], `${argsPath}[${i}]`, argsDepth, maxDepth);
      if (!checked.ok) return checked;
      args.push(checked.value);
    }
  }

  const checkedArgs = validateCallArgs(module, method, methodPath, args, path);
  if (!checkedArgs.ok) return checkedArgs;

  return ok({ kind: 'method_call', module, method, methodPath, args: checkedArgs.value });
};

type SchemaParseBounds = {
  readonly maxDepth: number;
  readonly maxCount: number;
};

const parseRepeatDirective = (
  value: object,
  catalog: Catalog,
  path: string,
  containerDepth: number,
  bounds: SchemaParseBounds,
): Result<SchemaTemplateNode, GenerationError> => {
  for (const key of Object.keys(value)) {
    if (key !== '$repeat' && key !== '$item') {
      return err({
        kind: 'invalid_schema',
        message: `Invalid $repeat directive${atLocation(path)}. Allowed keys: $repeat, $item.`,
      });
    }
  }

  if (!Object.hasOwn(value, '$item')) {
    return err({
      kind: 'invalid_schema',
      message: `Invalid $repeat directive${atLocation(path)}. Missing required "$item" template.`,
    });
  }

  const rawRepeat: unknown = Reflect.get(value, '$repeat');
  let min: number;
  let max: number;

  if (typeof rawRepeat === 'number') {
    if (!Number.isSafeInteger(rawRepeat) || rawRepeat < 0) {
      return err({
        kind: 'invalid_schema',
        message: `Invalid $repeat count "${sanitizeInline(String(rawRepeat))}"${atLocation(path)}. Repeat count must be a non-negative integer.`,
      });
    }
    if (rawRepeat > bounds.maxCount) {
      return err({
        kind: 'invalid_count',
        value: rawRepeat,
        maxCount: bounds.maxCount,
        message: `Repeat count ${rawRepeat}${atLocation(path)} exceeds maximum allowed (${bounds.maxCount}).`,
      });
    }
    min = rawRepeat;
    max = rawRepeat;
  } else if (typeof rawRepeat === 'object' && rawRepeat !== null && !Array.isArray(rawRepeat)) {
    const proto: unknown = Object.getPrototypeOf(rawRepeat);
    if (proto !== Object.prototype && proto !== null) {
      return err({
        kind: 'invalid_schema',
        message: `Invalid $repeat directive${atLocation(path)}. "$repeat" must be a non-negative integer or {"min": <int>, "max": <int>}.`,
      });
    }
    const keys = Object.keys(rawRepeat);
    if (
      Object.getOwnPropertySymbols(rawRepeat).length > 0 ||
      keys.length !== 2 ||
      !Object.hasOwn(rawRepeat, 'min') ||
      !Object.hasOwn(rawRepeat, 'max')
    ) {
      return err({
        kind: 'invalid_schema',
        message: `Invalid $repeat range${atLocation(path)}. Expected {"min": <int>, "max": <int>}.`,
      });
    }
    const rawMin: unknown = Reflect.get(rawRepeat, 'min');
    const rawMax: unknown = Reflect.get(rawRepeat, 'max');
    if (
      typeof rawMin !== 'number' ||
      typeof rawMax !== 'number' ||
      !Number.isSafeInteger(rawMin) ||
      !Number.isSafeInteger(rawMax) ||
      rawMin < 0 ||
      rawMax < 0
    ) {
      return err({
        kind: 'invalid_schema',
        message: `Invalid $repeat range${atLocation(path)}. Both "min" and "max" must be non-negative integers.`,
      });
    }
    if (rawMin > rawMax) {
      return err({
        kind: 'invalid_schema',
        message: `Invalid $repeat range${atLocation(path)}. "min" (${rawMin}) must not exceed "max" (${rawMax}).`,
      });
    }
    if (rawMax > bounds.maxCount) {
      return err({
        kind: 'invalid_count',
        value: rawMax,
        maxCount: bounds.maxCount,
        message: `Repeat maximum ${rawMax}${atLocation(path)} exceeds maximum allowed (${bounds.maxCount}).`,
      });
    }
    min = rawMin;
    max = rawMax;
  } else {
    return err({
      kind: 'invalid_schema',
      message: `Invalid $repeat directive${atLocation(path)}. "$repeat" must be a non-negative integer or {"min": <int>, "max": <int>}.`,
    });
  }

  const itemPath = path === '' ? '$item' : `${path}.$item`;
  const item = parseSchemaNode(Reflect.get(value, '$item'), catalog, itemPath, containerDepth, bounds);
  if (!item.ok) return item;

  return ok({ kind: 'repeat', min, max, item: item.value });
};

const parseSchemaNode = (
  value: unknown,
  catalog: Catalog,
  path: string,
  depth: number,
  bounds: SchemaParseBounds,
): Result<SchemaTemplateNode, GenerationError> => {
  if (value === null || typeof value === 'boolean') {
    return ok({ kind: 'literal', value });
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return err({
        kind: 'invalid_schema',
        message: `Invalid schema value${atLocation(path)}. Schema templates must contain only JSON-compatible values.`,
      });
    }
    return ok({ kind: 'literal', value });
  }

  if (typeof value === 'string') {
    return parseSchemaString(value, catalog, path, depth, bounds.maxDepth);
  }

  if (Array.isArray(value)) {
    if (!isPlainArray(value)) {
      return err({
        kind: 'invalid_schema',
        message: `Invalid schema value${atLocation(path)}. Schema templates must contain only JSON-compatible values.`,
      });
    }
    const containerDepth = depth + 1;
    if (containerDepth > bounds.maxDepth) {
      return err({
        kind: 'max_depth_exceeded',
        maxDepth: bounds.maxDepth,
        message: `Schema exceeds maximum nesting depth (${bounds.maxDepth})${atLocation(path)}.`,
      });
    }
    const items: SchemaTemplateNode[] = [];
    for (let i = 0; i < value.length; i++) {
      const child = parseSchemaNode(value[i], catalog, `${path}[${i}]`, containerDepth, bounds);
      if (!child.ok) return child;
      items.push(child.value);
    }
    return ok({ kind: 'array', items });
  }

  if (typeof value === 'object') {
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      if (Object.getOwnPropertySymbols(value).length > 0) {
        return err({
          kind: 'invalid_schema',
          message: `Invalid schema value${atLocation(path)}. Schema templates must contain only JSON-compatible values.`,
        });
      }
      const containerDepth = depth + 1;
      if (containerDepth > bounds.maxDepth) {
        return err({
          kind: 'max_depth_exceeded',
          maxDepth: bounds.maxDepth,
          message: `Schema exceeds maximum nesting depth (${bounds.maxDepth})${atLocation(path)}.`,
        });
      }
      if (Object.hasOwn(value, '$call')) {
        return parseCallDirective(value, catalog, path, containerDepth, bounds.maxDepth);
      }
      if (Object.hasOwn(value, '$args')) {
        return err({
          kind: 'invalid_schema',
          message: `Invalid directive${atLocation(path)}. "$args" cannot be used without "$call".`,
        });
      }
      if (Object.hasOwn(value, '$repeat')) {
        return parseRepeatDirective(value, catalog, path, containerDepth, bounds);
      }
      if (Object.hasOwn(value, '$item')) {
        return err({
          kind: 'invalid_schema',
          message: `Invalid directive${atLocation(path)}. "$item" cannot be used without "$repeat".`,
        });
      }
      const entries: (readonly [string, SchemaTemplateNode])[] = [];
      for (const [key, childValue] of Object.entries(value)) {
        const childPath = path === '' ? key : `${path}.${key}`;
        const child = parseSchemaNode(childValue, catalog, childPath, containerDepth, bounds);
        if (!child.ok) return child;
        entries.push([key, child.value]);
      }
      return ok({ kind: 'object', entries });
    }
  }

  return err({
    kind: 'invalid_schema',
    message: `Invalid schema value${atLocation(path)}. Schema templates must contain only JSON-compatible values.`,
  });
};

export const generateSchema = (
  request: SchemaGenerationRequest,
  context: GenerateContext,
): Result<SchemaGenerationPlan, GenerationError> => {
  const activeMaxDepth = context.maxDepth ?? DEFAULT_MAX_DEPTH;
  if (!Number.isSafeInteger(activeMaxDepth) || activeMaxDepth < 1) {
    return err({
      kind: 'invalid_schema',
      message: `Invalid maxDepth "${sanitizeInline(String(activeMaxDepth))}". Maximum depth must be a positive integer.`,
    });
  }

  const activeMaxNodes = context.maxNodes ?? DEFAULT_CLI_MAX_NODES;
  if (!Number.isSafeInteger(activeMaxNodes) || activeMaxNodes < 1) {
    return err({
      kind: 'invalid_schema',
      message: `Invalid maxNodes "${sanitizeInline(String(activeMaxNodes))}". Maximum nodes must be a positive integer.`,
    });
  }

  const resolvedOptions = resolveGenerationOptions(request.options, context);
  if (!resolvedOptions.ok) return resolvedOptions;

  const activeMaxCount = context.maxCount ?? DEFAULT_CLI_MAX_COUNT;
  const root = parseSchemaNode(request.schema, context.catalog, '', 0, {
    maxDepth: activeMaxDepth,
    maxCount: activeMaxCount,
  });
  if (!root.ok) return root;

  return ok({
    root: root.value,
    ...resolvedOptions.value,
    maxNodes: activeMaxNodes,
  });
};
