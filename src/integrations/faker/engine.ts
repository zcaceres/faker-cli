import { allLocales, Faker, type LocaleDefinition } from '@faker-js/faker';
import type {
  Catalog,
  GenerationError,
  GenerationPlan,
  LocaleChain,
  SchemaArgNode,
  SchemaGenerationPlan,
  SchemaTemplateNode,
  TemplateStringPart,
} from '../../generation/nouns.ts';
import type { ExecuteGeneration, ExecuteSchemaGeneration, GetCatalog } from '../../generation/ports.ts';
import { formatInterpolatedValue } from '../../shared/normalize.ts';
import { err, type MethodPath, ok, type Result } from '../../shared/types.ts';

const SKIP_MODULES = new Set(['rawDefinitions', 'definitions', 'defaultRefDate']);
const SKIP_METHODS = new Set(['constructor', 'faker']);

export const EXCLUDED_HELPER_METHODS: readonly string[] = ['maybe', 'multiple'];

const excludedHelperSet = new Set(EXCLUDED_HELPER_METHODS);

const localeDefinitions: ReadonlyMap<string, LocaleDefinition> = new Map(Object.entries(allLocales));

const enumerateMethods = (mod: object): string[] => {
  const methods = new Set<string>();
  let proto: object | null = Object.getPrototypeOf(mod);
  while (proto !== null && proto !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (SKIP_METHODS.has(name) || name.startsWith('_')) continue;
      const descriptor = Object.getOwnPropertyDescriptor(proto, name);
      if (descriptor !== undefined && typeof descriptor.value === 'function') {
        methods.add(name);
      }
    }
    proto = Object.getPrototypeOf(proto);
  }
  return [...methods].sort();
};

const enumerateModules = (instance: Faker): Readonly<Record<string, readonly string[]>> => {
  const keys = new Set<string>();
  let proto: object | null = instance;
  while (proto !== null && proto !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      keys.add(name);
    }
    proto = Object.getPrototypeOf(proto);
  }

  const modules: Record<string, readonly string[]> = {};
  for (const key of [...keys].sort()) {
    if (SKIP_MODULES.has(key) || key.startsWith('_')) continue;
    let val: unknown;
    try {
      val = Reflect.get(instance, key);
    } catch {
      continue;
    }
    if (typeof val !== 'object' || val === null) continue;
    const ctor: unknown = Reflect.get(val, 'constructor');
    if (typeof ctor !== 'function' || ctor.name === 'Object') continue;
    const rawMethods = enumerateMethods(val);
    modules[key] = key === 'helpers' ? rawMethods.filter((method) => !excludedHelperSet.has(method)) : rawMethods;
  }
  return modules;
};

let cachedCatalog: Catalog | undefined;

export const getFakerCatalog: GetCatalog = (): Catalog => {
  if (cachedCatalog === undefined) {
    const enLocale = localeDefinitions.get('en');
    const baseLocale = localeDefinitions.get('base');
    const initialLocales = [enLocale, baseLocale].filter((loc): loc is LocaleDefinition => loc !== undefined);
    const reference = new Faker({ locale: initialLocales });
    cachedCatalog = {
      modules: enumerateModules(reference),
      excludedHelpers: EXCLUDED_HELPER_METHODS,
      locales: [...localeDefinitions.keys()].sort(),
    };
  }
  return cachedCatalog;
};

const sanitizeInline = (raw: string): string => raw.replace(/\r/g, '\\r').replace(/\n/g, '\\n');

const createIsolatedFaker = (
  localeChain: LocaleChain,
  refDate: Date,
  effectiveSeed: number | readonly number[] | undefined,
  errorMethodPath?: MethodPath,
): Result<Faker, GenerationError> => {
  const locales: LocaleDefinition[] = [];
  for (const code of localeChain) {
    const def = localeDefinitions.get(code);
    if (def === undefined) {
      return err({
        kind: 'invalid_locale_chain',
        locales: [...localeChain],
        message: `Unknown locale "${sanitizeInline(code)}".`,
      });
    }
    locales.push(def);
  }

  try {
    const instance = new Faker({ locale: locales });
    if (effectiveSeed !== undefined) {
      instance.seed(typeof effectiveSeed === 'number' ? effectiveSeed : [...effectiveSeed]);
    }
    instance.setDefaultRefDate(refDate);
    return ok(instance);
  } catch (caught: unknown) {
    const rawReason = caught instanceof Error ? caught.message : String(caught);
    const reason = rawReason.replace(/\s+/g, ' ').trim();
    return err({
      kind: 'engine_error',
      ...(errorMethodPath !== undefined ? { methodPath: errorMethodPath } : {}),
      message: `${errorMethodPath ?? 'generate schema'} failed: ${reason}`,
    });
  }
};

const invokeFakerMethod = (
  instance: Faker,
  module: string,
  method: string,
  methodPath: MethodPath,
  args: readonly unknown[],
): Result<unknown, GenerationError> => {
  const mod: unknown = Reflect.get(instance, module);
  if (typeof mod !== 'object' || mod === null) {
    return err({
      kind: 'engine_error',
      methodPath,
      message: `${methodPath} failed: module "${module}" is unavailable.`,
    });
  }

  const fn: unknown = Reflect.get(mod, method);
  if (typeof fn !== 'function') {
    return err({
      kind: 'engine_error',
      methodPath,
      message: `${methodPath} failed: method "${method}" is not callable.`,
    });
  }

  try {
    const clonedArgs = structuredClone(args);
    return ok(Reflect.apply(fn, mod, [...clonedArgs]));
  } catch (caught: unknown) {
    const rawReason = caught instanceof Error ? caught.message : String(caught);
    const reason = rawReason.replace(/\s+/g, ' ').trim();
    return err({
      kind: 'engine_error',
      methodPath,
      message: `${methodPath} failed: ${reason}`,
    });
  }
};

export const executeFakerPlan = (
  plan: GenerationPlan,
  seedOverride?: number | readonly number[],
): Result<readonly unknown[], GenerationError> => {
  const created = createIsolatedFaker(plan.localeChain, plan.refDate, seedOverride ?? plan.seed, plan.methodPath);
  if (!created.ok) return created;

  const values: unknown[] = [];
  for (let i = 0; i < plan.count; i++) {
    const invoked = invokeFakerMethod(created.value, plan.module, plan.method, plan.methodPath, plan.args);
    if (!invoked.ok) return invoked;
    values.push(invoked.value);
  }
  return ok(values);
};

const INTERPOLATED_CHARS_PER_NODE = 64;

type NodeBudget = {
  count: number;
  readonly maxNodes: number;
  interpolatedChars: number;
  readonly maxInterpolatedChars: number;
};

const consumeNodeBudget = (budget: NodeBudget, amount = 1): Result<void, GenerationError> => {
  budget.count += amount;
  if (budget.count > budget.maxNodes) {
    return err({
      kind: 'max_nodes_exceeded',
      maxNodes: budget.maxNodes,
      message: `Schema expansion exceeds maximum resolved nodes (${budget.maxNodes}).`,
    });
  }
  return ok(undefined);
};

const consumeInterpolatedChars = (budget: NodeBudget, chars: number): Result<void, GenerationError> => {
  budget.interpolatedChars += chars;
  if (budget.interpolatedChars > budget.maxInterpolatedChars) {
    return err({
      kind: 'max_nodes_exceeded',
      maxNodes: budget.maxNodes,
      message: `Schema expansion exceeds maximum resolved nodes (${budget.maxNodes}).`,
    });
  }
  return ok(undefined);
};

const countValueNodesBounded = (value: unknown, limit: number): number => {
  if (limit <= 0) return 1;
  if (value === null || typeof value !== 'object' || value instanceof Date) return 1;
  if (Array.isArray(value)) {
    let total = 1;
    for (const item of value) {
      if (total > limit) return total;
      total += countValueNodesBounded(item, limit - total + 1);
    }
    return total;
  }
  let total = 1;
  for (const val of Object.values(value)) {
    if (total > limit) return total;
    total += countValueNodesBounded(val, limit - total + 1);
  }
  return total;
};

type ObjectScopeEntry = {
  readonly key: string;
  readonly node: SchemaTemplateNode;
  state: 'pending' | 'resolving' | 'resolved';
  value: unknown;
  childScope?: ObjectScope;
};

type ObjectScope = {
  readonly labelPrefix: string;
  readonly entries: ReadonlyMap<string, ObjectScopeEntry>;
  readonly orderedKeys: readonly string[];
};

const CANONICAL_ARRAY_INDEX_RE = /^(0|[1-9]\d*)$/;

const unresolvedRefError = (rawPath: string): Result<never, GenerationError> =>
  err({
    kind: 'unresolved_reference',
    reference: rawPath,
    message: `Unresolved cross-field reference "{{${sanitizeInline(rawPath)}}}".`,
  });

const ensureChildScope = (entry: ObjectScopeEntry, parentLabelPrefix: string): ObjectScope | undefined => {
  if (entry.node.kind !== 'object') return undefined;
  if (entry.childScope !== undefined) return entry.childScope;
  const entries = new Map<string, ObjectScopeEntry>();
  const orderedKeys: string[] = [];
  for (const [key, child] of entry.node.entries) {
    orderedKeys.push(key);
    entries.set(key, { key, node: child, state: 'pending', value: undefined });
  }
  const labelPrefix = parentLabelPrefix === '' ? entry.key : `${parentLabelPrefix}.${entry.key}`;
  const scope: ObjectScope = { labelPrefix, entries, orderedKeys };
  entry.childScope = scope;
  return scope;
};

const resolveScopeEntry = (
  instance: Faker,
  scope: ObjectScope,
  key: string,
  scopes: readonly ObjectScope[],
  budget: NodeBudget,
  resolvingStack: string[],
): Result<unknown, GenerationError> => {
  const entry = scope.entries.get(key);
  if (entry === undefined) return unresolvedRefError(key);
  if (entry.state === 'resolved') return ok(entry.value);

  const label = scope.labelPrefix === '' ? key : `${scope.labelPrefix}.${key}`;
  if (entry.state === 'resolving') {
    const startIdx = resolvingStack.indexOf(label);
    const cycle = startIdx >= 0 ? [...resolvingStack.slice(startIdx), label] : [label, label];
    return err({
      kind: 'circular_reference',
      cycle,
      message: `Circular cross-field reference detected: ${cycle.map(sanitizeInline).join(' -> ')}.`,
    });
  }

  entry.state = 'resolving';
  resolvingStack.push(label);
  const resolved = resolveSchemaNode(instance, entry.node, scopes, budget, resolvingStack, label, entry);
  resolvingStack.pop();
  if (!resolved.ok) return resolved;

  entry.value = resolved.value;
  entry.state = 'resolved';
  return ok(entry.value);
};

const resolveReferencePath = (
  instance: Faker,
  segments: readonly string[],
  rawPath: string,
  scopes: readonly ObjectScope[],
  budget: NodeBudget,
  resolvingStack: string[],
): Result<unknown, GenerationError> => {
  const firstSegment = segments[0];
  if (firstSegment === undefined) return unresolvedRefError(rawPath);

  let foundScopeIdx = -1;
  for (let i = scopes.length - 1; i >= 0; i--) {
    if (scopes[i]?.entries.has(firstSegment)) {
      foundScopeIdx = i;
      break;
    }
  }
  if (foundScopeIdx === -1) return unresolvedRefError(rawPath);

  let activeScopes = scopes.slice(0, foundScopeIdx + 1);
  let activeScope = scopes[foundScopeIdx];
  if (activeScope === undefined) return unresolvedRefError(rawPath);

  let entry = activeScope.entries.get(firstSegment);
  if (entry === undefined) return unresolvedRefError(rawPath);

  let segIdx = 1;
  let current: unknown;
  let haveCurrent = false;

  while (segIdx < segments.length) {
    if (entry.state === 'resolved') {
      current = entry.value;
      haveCurrent = true;
      break;
    }
    const childScope = ensureChildScope(entry, activeScope.labelPrefix);
    if (childScope !== undefined) {
      const nextSeg = segments[segIdx];
      if (nextSeg === undefined) return unresolvedRefError(rawPath);
      const nextEntry = childScope.entries.get(nextSeg);
      if (nextEntry === undefined) return unresolvedRefError(rawPath);
      activeScope = childScope;
      activeScopes = [...activeScopes, activeScope];
      entry = nextEntry;
      segIdx++;
      continue;
    }
    const resolvedEntry = resolveScopeEntry(instance, activeScope, entry.key, activeScopes, budget, resolvingStack);
    if (!resolvedEntry.ok) return resolvedEntry;
    current = resolvedEntry.value;
    haveCurrent = true;
    break;
  }

  if (!haveCurrent) {
    const resolvedEntry = resolveScopeEntry(instance, activeScope, entry.key, activeScopes, budget, resolvingStack);
    if (!resolvedEntry.ok) return resolvedEntry;
    current = resolvedEntry.value;
  }

  for (; segIdx < segments.length; segIdx++) {
    const seg = segments[segIdx];
    if (seg === undefined) return unresolvedRefError(rawPath);
    if (Array.isArray(current)) {
      if (!CANONICAL_ARRAY_INDEX_RE.test(seg)) return unresolvedRefError(rawPath);
      const idx = Number(seg);
      if (!Number.isSafeInteger(idx) || idx < 0 || idx >= current.length) return unresolvedRefError(rawPath);
      current = current[idx];
      continue;
    }
    if (typeof current === 'object' && current !== null && Object.hasOwn(current, seg)) {
      current = Reflect.get(current, seg);
      continue;
    }
    return unresolvedRefError(rawPath);
  }

  return ok(current);
};

const chargeReferenceSubtree = (value: unknown, budget: NodeBudget): Result<void, GenerationError> => {
  if (typeof value !== 'object' || value === null || value instanceof Date) return ok(undefined);
  const remaining = budget.maxNodes - budget.count;
  const totalNodes = countValueNodesBounded(value, remaining + 1);
  const extra = totalNodes - 1;
  if (extra > 0) {
    return consumeNodeBudget(budget, extra);
  }
  return ok(undefined);
};

const cloneAndChargeReferenceValue = (value: unknown, budget: NodeBudget): Result<unknown, GenerationError> => {
  if (value instanceof Date) return ok(new Date(value.getTime()));
  if (typeof value === 'object' && value !== null) {
    const charged = chargeReferenceSubtree(value, budget);
    if (!charged.ok) return charged;
    return ok(structuredClone(value));
  }
  return ok(value);
};

const resolveTemplateParts = (
  instance: Faker,
  parts: readonly TemplateStringPart[],
  scopes: readonly ObjectScope[],
  budget: NodeBudget,
  resolvingStack: string[],
): Result<string, GenerationError> => {
  let out = '';
  for (const part of parts) {
    switch (part.kind) {
      case 'text': {
        const chargedChars = consumeInterpolatedChars(budget, part.value.length);
        if (!chargedChars.ok) return chargedChars;
        out += part.value;
        break;
      }
      case 'ref': {
        const resolved = resolveReferencePath(instance, part.path, part.rawPath, scopes, budget, resolvingStack);
        if (!resolved.ok) return resolved;
        const chargedSubtree = chargeReferenceSubtree(resolved.value, budget);
        if (!chargedSubtree.ok) return chargedSubtree;
        const formatted = formatInterpolatedValue(resolved.value);
        const chargedChars = consumeInterpolatedChars(budget, formatted.length);
        if (!chargedChars.ok) return chargedChars;
        out += formatted;
        break;
      }
      default: {
        const exhaustive: never = part;
        return exhaustive;
      }
    }
  }
  return ok(out);
};

const resolveArgNode = (
  instance: Faker,
  node: SchemaArgNode,
  scopes: readonly ObjectScope[],
  budget: NodeBudget,
  resolvingStack: string[],
): Result<unknown, GenerationError> => {
  switch (node.kind) {
    case 'literal':
      return ok(node.value);
    case 'reference': {
      const resolved = resolveReferencePath(instance, node.path, node.rawPath, scopes, budget, resolvingStack);
      if (!resolved.ok) return resolved;
      return cloneAndChargeReferenceValue(resolved.value, budget);
    }
    case 'template_string':
      return resolveTemplateParts(instance, node.parts, scopes, budget, resolvingStack);
    case 'array': {
      const items: unknown[] = [];
      for (const item of node.items) {
        const resolved = resolveArgNode(instance, item, scopes, budget, resolvingStack);
        if (!resolved.ok) return resolved;
        items.push(resolved.value);
      }
      return ok(items);
    }
    case 'object': {
      const out: Record<string, unknown> = {};
      for (const [key, child] of node.entries) {
        const resolved = resolveArgNode(instance, child, scopes, budget, resolvingStack);
        if (!resolved.ok) return resolved;
        Object.defineProperty(out, key, {
          value: resolved.value,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return ok(out);
    }
    default: {
      const exhaustive: never = node;
      return exhaustive;
    }
  }
};

const resolveSchemaNode = (
  instance: Faker,
  node: SchemaTemplateNode,
  scopes: readonly ObjectScope[],
  budget: NodeBudget,
  resolvingStack: string[],
  labelPrefix: string,
  ownerEntry?: ObjectScopeEntry,
): Result<unknown, GenerationError> => {
  const budgeted = consumeNodeBudget(budget);
  if (!budgeted.ok) return budgeted;

  switch (node.kind) {
    case 'literal':
      return ok(node.value);
    case 'reference': {
      const resolved = resolveReferencePath(instance, node.path, node.rawPath, scopes, budget, resolvingStack);
      if (!resolved.ok) return resolved;
      return cloneAndChargeReferenceValue(resolved.value, budget);
    }
    case 'template_string':
      return resolveTemplateParts(instance, node.parts, scopes, budget, resolvingStack);
    case 'method_call': {
      const resolvedArgs: unknown[] = [];
      for (const argNode of node.args) {
        const resolvedArg = resolveArgNode(instance, argNode, scopes, budget, resolvingStack);
        if (!resolvedArg.ok) return resolvedArg;
        resolvedArgs.push(resolvedArg.value);
      }
      if (node.module === 'helpers' && node.method === 'uniqueArray' && !Array.isArray(resolvedArgs[0])) {
        return err({
          kind: 'invalid_arguments',
          methodPath: node.methodPath,
          message: 'Method "helpers.uniqueArray" requires a JSON array as its first argument.',
        });
      }
      return invokeFakerMethod(instance, node.module, node.method, node.methodPath, resolvedArgs);
    }
    case 'array': {
      const items: unknown[] = [];
      for (let i = 0; i < node.items.length; i++) {
        const item = node.items[i];
        if (item === undefined) continue;
        const resolved = resolveSchemaNode(instance, item, scopes, budget, resolvingStack, `${labelPrefix}[${i}]`);
        if (!resolved.ok) return resolved;
        items.push(resolved.value);
      }
      return ok(items);
    }
    case 'object': {
      let scope: ObjectScope;
      if (ownerEntry?.childScope !== undefined) {
        scope = ownerEntry.childScope;
      } else {
        const entries = new Map<string, ObjectScopeEntry>();
        const orderedKeys: string[] = [];
        for (const [key, child] of node.entries) {
          orderedKeys.push(key);
          entries.set(key, { key, node: child, state: 'pending', value: undefined });
        }
        scope = { labelPrefix, entries, orderedKeys };
        if (ownerEntry !== undefined) {
          ownerEntry.childScope = scope;
        }
      }
      const nextScopes = [...scopes, scope];

      for (const key of scope.orderedKeys) {
        const resolved = resolveScopeEntry(instance, scope, key, nextScopes, budget, resolvingStack);
        if (!resolved.ok) return resolved;
      }

      const out: Record<string, unknown> = {};
      for (const key of scope.orderedKeys) {
        const entry = scope.entries.get(key);
        Object.defineProperty(out, key, {
          value: entry?.value,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return ok(out);
    }
    case 'repeat': {
      const length = node.min === node.max ? node.min : instance.number.int({ min: node.min, max: node.max });
      const items: unknown[] = [];
      for (let i = 0; i < length; i++) {
        const resolved = resolveSchemaNode(instance, node.item, scopes, budget, resolvingStack, `${labelPrefix}[${i}]`);
        if (!resolved.ok) return resolved;
        items.push(resolved.value);
      }
      return ok(items);
    }
    default: {
      const exhaustive: never = node;
      return exhaustive;
    }
  }
};

export const executeFakerSchemaPlan = (
  plan: SchemaGenerationPlan,
  seedOverride?: number | readonly number[],
): Result<readonly unknown[], GenerationError> => {
  if (!Number.isSafeInteger(plan.maxNodes) || plan.maxNodes < 1) {
    return err({
      kind: 'invalid_schema',
      message: `Invalid maxNodes "${sanitizeInline(String(plan.maxNodes))}". Maximum nodes must be a positive integer.`,
    });
  }

  const created = createIsolatedFaker(plan.localeChain, plan.refDate, seedOverride ?? plan.seed);
  if (!created.ok) return created;

  const budget: NodeBudget = {
    count: 0,
    maxNodes: plan.maxNodes,
    interpolatedChars: 0,
    maxInterpolatedChars: plan.maxNodes * INTERPOLATED_CHARS_PER_NODE,
  };
  const values: unknown[] = [];
  for (let i = 0; i < plan.count; i++) {
    const resolved = resolveSchemaNode(created.value, plan.root, [], budget, [], '');
    if (!resolved.ok) return resolved;
    values.push(resolved.value);
  }
  return ok(values);
};

export type FakerEngine = {
  readonly getCatalog: GetCatalog;
  readonly execute: ExecuteGeneration;
  readonly executeSchema: ExecuteSchemaGeneration;
};

export const createFakerEngine = (): FakerEngine => ({
  getCatalog: getFakerCatalog,
  execute: (plan) => executeFakerPlan(plan),
  executeSchema: (plan) => executeFakerSchemaPlan(plan),
});
