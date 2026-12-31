import type { MethodPath } from '../shared/types.ts';

export type DiscoveryFormat = 'text' | 'json';

export const DISCOVERY_FORMATS: readonly DiscoveryFormat[] = ['text', 'json'];

export type Catalog = {
  readonly modules: Readonly<Record<string, readonly string[]>>;
  readonly excludedHelpers: readonly string[];
  readonly locales: readonly string[];
};

export type ParamMetadata = {
  readonly name: string;
  readonly type: string;
  readonly optional: boolean;
};

export type MethodMetadata = {
  readonly params: readonly ParamMetadata[];
  readonly returnType: string;
  readonly description: string;
  readonly examples: readonly string[];
};

export type MetadataCatalog = {
  readonly methods: Readonly<Record<string, MethodMetadata>>;
};

export type ModuleSummary = {
  readonly name: string;
  readonly description: string;
  readonly methodCount: number;
};

export type SearchMatch = {
  readonly methodPath: MethodPath;
  readonly description: string;
};

export type CatalogListing =
  | { readonly kind: 'modules'; readonly modules: readonly ModuleSummary[] }
  | {
      readonly kind: 'methods';
      readonly module: string;
      readonly description: string;
      readonly methods: readonly string[];
    }
  | { readonly kind: 'locales'; readonly locales: readonly string[] }
  | {
      readonly kind: 'search';
      readonly query: string;
      readonly module?: string;
      readonly matches: readonly SearchMatch[];
    };

export type ListCatalogRequest = {
  readonly module?: string;
  readonly locales?: boolean;
  readonly search?: string;
  readonly format?: string;
};

export type ListCatalogResult = {
  readonly listing: CatalogListing;
  readonly format: DiscoveryFormat;
};

export type ToolCapability = {
  readonly label: string;
  readonly example: string;
};

export type DiscoveryCommandSummary = {
  readonly command: string;
  readonly description: string;
};

export type ModuleMethodSummary = {
  readonly name: string;
  readonly signature: string;
  readonly description: string;
};

export type MethodDescription =
  | {
      readonly kind: 'tool';
      readonly name: string;
      readonly summary: string;
      readonly moduleCount: number;
      readonly methodCount: number;
      readonly localeCount: number;
      readonly capabilities: readonly ToolCapability[];
      readonly discovery: readonly DiscoveryCommandSummary[];
      readonly modules: readonly ModuleSummary[];
    }
  | {
      readonly kind: 'module';
      readonly module: string;
      readonly description: string;
      readonly methodCount: number;
      readonly methods: readonly ModuleMethodSummary[];
    }
  | {
      readonly kind: 'method';
      readonly methodPath: MethodPath;
      readonly signature: string;
      readonly description: string;
      readonly params: readonly ParamMetadata[];
      readonly returnType: string;
      readonly examples: readonly string[];
      readonly note?: string;
    };

export type DescribeRequest = {
  readonly target?: string;
  readonly format?: string;
};

export type DescribeResult = {
  readonly description: MethodDescription;
  readonly format: DiscoveryFormat;
};

export type DiscoveryPayload = CatalogListing | MethodDescription;

export type CatalogError =
  | { readonly kind: 'invalid_target'; readonly target: string; readonly message: string }
  | { readonly kind: 'unknown_module'; readonly module: string; readonly message: string }
  | { readonly kind: 'unknown_method'; readonly module: string; readonly method: string; readonly message: string }
  | { readonly kind: 'excluded_helper'; readonly method: string; readonly message: string }
  | { readonly kind: 'invalid_format'; readonly value: string; readonly message: string }
  | { readonly kind: 'invalid_search'; readonly query: string; readonly message: string }
  | { readonly kind: 'conflicting_options'; readonly message: string }
  | { readonly kind: 'metadata_unavailable'; readonly message: string };

export const MODULE_DESCRIPTIONS: Readonly<Record<string, string>> = {
  airline: 'Airlines, airports, and flight data',
  animal: 'Animal types and breeds',
  book: 'Books, authors, genres, publishers',
  color: 'Colors in various formats (hex, rgb, hsl)',
  commerce: 'Products, prices, departments',
  company: 'Company names and catch phrases',
  database: 'Database engines, columns, types',
  datatype: 'Basic data types (boolean)',
  date: 'Dates, timestamps, and time ranges',
  finance: 'Accounts, currencies, transactions',
  food: 'Food items, ingredients, descriptions',
  git: 'Git commits, branches, messages',
  hacker: 'Hacker-style phrases and abbreviations',
  helpers: 'Utility methods: pick from arrays, templates, regex',
  image: 'Placeholder image URLs',
  internet: 'Emails, URLs, IPs, usernames, passwords',
  location: 'Addresses, cities, countries, coordinates',
  lorem: 'Lorem ipsum text generation',
  music: 'Music genres and instruments',
  number: 'Integers, floats, binary, hex, bigint',
  person: 'Names, jobs, bios, genders',
  phone: 'Phone numbers in various formats',
  science: 'Chemical elements and scientific units',
  string: 'UUIDs, alphanumeric, nanoid, and more',
  system: 'File paths, MIME types, extensions',
  vehicle: 'Makes, models, VINs, colors',
  word: 'Random words: nouns, verbs, adjectives',
};

export const getModuleDescription = (moduleName: string): string =>
  Object.hasOwn(MODULE_DESCRIPTIONS, moduleName) ? (MODULE_DESCRIPTIONS[moduleName] ?? '') : '';
