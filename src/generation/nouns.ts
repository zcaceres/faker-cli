import type { LocaleCode, MethodPath } from '../shared/types.ts';

export type LocaleChain = readonly [LocaleCode, ...LocaleCode[]];

export type Seed = number | readonly [number, ...number[]];

export type OutputFormat = 'json' | 'ndjson' | 'csv';

export const OUTPUT_FORMATS: readonly OutputFormat[] = ['json', 'ndjson', 'csv'];

export const DEFAULT_CLI_MAX_COUNT = 100_000;
export const DEFAULT_MCP_MAX_COUNT = 1_000;

export type Catalog = {
  readonly modules: Readonly<Record<string, readonly string[]>>;
  readonly excludedHelpers: readonly string[];
  readonly locales: readonly string[];
};

export type GenerationOptions = {
  readonly count?: number;
  readonly seed?: number | readonly number[];
  readonly localeChain?: readonly string[];
  readonly refDate?: string | Date;
  readonly format?: string;
};

export type GenerationRequest = {
  readonly methodPath: string;
  readonly args?: readonly unknown[];
  readonly options?: GenerationOptions;
};

export type GenerationPlan = {
  readonly module: string;
  readonly method: string;
  readonly methodPath: MethodPath;
  readonly args: readonly unknown[];
  readonly count: number;
  readonly seed?: Seed;
  readonly localeChain: LocaleChain;
  readonly refDate: Date;
  readonly format: OutputFormat;
};

export type GenerationError =
  | { readonly kind: 'invalid_method_path'; readonly path: string; readonly message: string }
  | { readonly kind: 'unknown_module'; readonly module: string; readonly message: string }
  | { readonly kind: 'unknown_method'; readonly module: string; readonly method: string; readonly message: string }
  | { readonly kind: 'excluded_helper'; readonly method: string; readonly message: string }
  | { readonly kind: 'invalid_arguments'; readonly methodPath: MethodPath; readonly message: string }
  | { readonly kind: 'invalid_count'; readonly value: unknown; readonly maxCount: number; readonly message: string }
  | { readonly kind: 'invalid_format'; readonly value: string; readonly message: string }
  | { readonly kind: 'invalid_seed'; readonly value: unknown; readonly message: string }
  | { readonly kind: 'invalid_locale_chain'; readonly locales: readonly string[]; readonly message: string }
  | { readonly kind: 'invalid_ref_date'; readonly value: string; readonly message: string }
  | { readonly kind: 'engine_error'; readonly methodPath: MethodPath; readonly message: string };
