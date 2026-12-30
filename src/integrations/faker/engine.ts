import { allLocales, Faker, type LocaleDefinition } from '@faker-js/faker';
import type { Catalog, GenerationError, GenerationPlan } from '../../generation/nouns.ts';
import type { ExecuteGeneration, GetCatalog } from '../../generation/ports.ts';
import { err, ok, type Result } from '../../shared/types.ts';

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

export const executeFakerPlan = (
  plan: GenerationPlan,
  seedOverride?: number | readonly number[],
): Result<readonly unknown[], GenerationError> => {
  const locales: LocaleDefinition[] = [];
  for (const code of plan.localeChain) {
    const def = localeDefinitions.get(code);
    if (def === undefined) {
      return err({
        kind: 'invalid_locale_chain',
        locales: [...plan.localeChain],
        message: `Unknown locale "${code}".`,
      });
    }
    locales.push(def);
  }

  let instance: Faker;
  try {
    instance = new Faker({ locale: locales });
    const effectiveSeed = seedOverride ?? plan.seed;
    if (effectiveSeed !== undefined) {
      instance.seed(typeof effectiveSeed === 'number' ? effectiveSeed : [...effectiveSeed]);
    }
    instance.setDefaultRefDate(plan.refDate);
  } catch (caught: unknown) {
    const rawReason = caught instanceof Error ? caught.message : String(caught);
    const reason = rawReason.replace(/\s+/g, ' ').trim();
    return err({
      kind: 'engine_error',
      methodPath: plan.methodPath,
      message: `${plan.methodPath} failed: ${reason}`,
    });
  }

  const mod: unknown = Reflect.get(instance, plan.module);
  if (typeof mod !== 'object' || mod === null) {
    return err({
      kind: 'engine_error',
      methodPath: plan.methodPath,
      message: `${plan.methodPath} failed: module "${plan.module}" is unavailable.`,
    });
  }

  const fn: unknown = Reflect.get(mod, plan.method);
  if (typeof fn !== 'function') {
    return err({
      kind: 'engine_error',
      methodPath: plan.methodPath,
      message: `${plan.methodPath} failed: method "${plan.method}" is not callable.`,
    });
  }

  const values: unknown[] = [];
  try {
    for (let i = 0; i < plan.count; i++) {
      const iterationArgs = structuredClone(plan.args);
      values.push(Reflect.apply(fn, mod, [...iterationArgs]));
    }
  } catch (caught: unknown) {
    const rawReason = caught instanceof Error ? caught.message : String(caught);
    const reason = rawReason.replace(/\s+/g, ' ').trim();
    return err({
      kind: 'engine_error',
      methodPath: plan.methodPath,
      message: `${plan.methodPath} failed: ${reason}`,
    });
  }
  return ok(values);
};

export type FakerEngine = {
  readonly getCatalog: GetCatalog;
  readonly execute: ExecuteGeneration;
};

export const createFakerEngine = (): FakerEngine => ({
  getCatalog: getFakerCatalog,
  execute: (plan) => executeFakerPlan(plan),
});
