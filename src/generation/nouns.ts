import type { LocaleCode, MethodPath } from '../shared/types.ts';

export type LocaleChain = readonly [LocaleCode, ...LocaleCode[]];

export type Seed = number | readonly [number, ...number[]];

export type OutputFormat = 'json' | 'ndjson' | 'csv';

export const OUTPUT_FORMATS: readonly OutputFormat[] = ['json', 'ndjson', 'csv'];

export const DEFAULT_CLI_MAX_COUNT = 100_000;
export const DEFAULT_MCP_MAX_COUNT = 1_000;
export const DEFAULT_MAX_DEPTH = 32;
export const DEFAULT_CLI_MAX_NODES = 1_000_000;
export const DEFAULT_MCP_MAX_NODES = 50_000;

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

export type TemplateStringPart =
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'ref'; readonly path: readonly string[]; readonly rawPath: string };

export type SchemaArgNode =
  | { readonly kind: 'literal'; readonly value: unknown }
  | { readonly kind: 'reference'; readonly path: readonly string[]; readonly rawPath: string }
  | { readonly kind: 'template_string'; readonly parts: readonly TemplateStringPart[] }
  | { readonly kind: 'array'; readonly items: readonly SchemaArgNode[] }
  | { readonly kind: 'object'; readonly entries: readonly (readonly [string, SchemaArgNode])[] };

export type SchemaTemplateNode =
  | { readonly kind: 'literal'; readonly value: unknown }
  | { readonly kind: 'reference'; readonly path: readonly string[]; readonly rawPath: string }
  | { readonly kind: 'template_string'; readonly parts: readonly TemplateStringPart[] }
  | {
      readonly kind: 'method_call';
      readonly module: string;
      readonly method: string;
      readonly methodPath: MethodPath;
      readonly args: readonly SchemaArgNode[];
    }
  | { readonly kind: 'array'; readonly items: readonly SchemaTemplateNode[] }
  | { readonly kind: 'object'; readonly entries: readonly (readonly [string, SchemaTemplateNode])[] }
  | {
      readonly kind: 'repeat';
      readonly min: number;
      readonly max: number;
      readonly item: SchemaTemplateNode;
    };

export type SchemaGenerationRequest = {
  readonly schema: unknown;
  readonly options?: GenerationOptions;
};

export type SchemaGenerationPlan = {
  readonly root: SchemaTemplateNode;
  readonly count: number;
  readonly seed?: Seed;
  readonly localeChain: LocaleChain;
  readonly refDate: Date;
  readonly format: OutputFormat;
  readonly maxNodes: number;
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
  | { readonly kind: 'invalid_schema'; readonly message: string }
  | { readonly kind: 'max_depth_exceeded'; readonly maxDepth: number; readonly message: string }
  | { readonly kind: 'max_nodes_exceeded'; readonly maxNodes: number; readonly message: string }
  | { readonly kind: 'unresolved_reference'; readonly reference: string; readonly message: string }
  | { readonly kind: 'circular_reference'; readonly cycle: readonly string[]; readonly message: string }
  | { readonly kind: 'engine_error'; readonly methodPath?: MethodPath; readonly message: string };
