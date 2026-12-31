import { MethodPath } from '../shared/types.ts';
import {
  type Catalog,
  type CatalogListing,
  type DiscoveryCommandSummary,
  type DiscoveryFormat,
  type DiscoveryPayload,
  getModuleDescription,
  type MetadataCatalog,
  type MethodDescription,
  type ModuleMethodSummary,
  type ModuleSummary,
  type ParamMetadata,
  type SearchMatch,
  type ToolCapability,
} from './nouns.ts';

export type CatalogListingQuery =
  | { readonly kind: 'modules'; readonly catalog: Catalog }
  | { readonly kind: 'methods'; readonly catalog: Catalog; readonly module: string }
  | { readonly kind: 'locales'; readonly catalog: Catalog }
  | {
      readonly kind: 'search';
      readonly catalog: Catalog;
      readonly metadata: MetadataCatalog;
      readonly query: string;
      readonly module?: string;
    };

export type MethodDescriptionQuery =
  | { readonly kind: 'tool'; readonly catalog: Catalog }
  | { readonly kind: 'module'; readonly catalog: Catalog; readonly metadata: MetadataCatalog; readonly module: string }
  | {
      readonly kind: 'method';
      readonly catalog: Catalog;
      readonly metadata: MetadataCatalog;
      readonly module: string;
      readonly method: string;
    };

const UNIQUE_ARRAY_NOTE = 'First argument must be a JSON array (callback functions are not supported).';

const TOOL_CAPABILITIES: readonly ToolCapability[] = [
  { label: 'Generate single values', example: 'faker person.fullName' },
  { label: 'Generate with args', example: 'faker number.int \'{"min":1,"max":100}\'' },
  {
    label: 'Structured schemas',
    example: 'faker --schema \'{"name":"person.fullName","email":"internet.email"}\'',
  },
  { label: 'Batch generation', example: 'faker person.fullName --count 10' },
  { label: 'Streaming NDJSON / CSV', example: 'faker person.fullName --count 100 --format ndjson' },
  { label: 'Deterministic output', example: 'faker person.fullName --seed 42' },
  { label: 'Locale fallback chains', example: 'faker person.firstName --locale de_CH,de' },
];

const TOOL_DISCOVERY_COMMANDS: readonly DiscoveryCommandSummary[] = [
  { command: 'faker --list', description: 'All modules' },
  { command: 'faker --list <module>', description: 'Callable methods in a module' },
  { command: 'faker --list --locales', description: 'All supported locales' },
  { command: 'faker --describe', description: 'Tool overview' },
  { command: 'faker --describe <module>', description: 'Module overview with method signatures' },
  { command: 'faker --describe <mod.meth>', description: 'Method parameters, return type, and examples' },
];

const formatParamList = (params: readonly ParamMetadata[]): string =>
  params.map((p) => `${p.name}${p.optional ? '?' : ''}`).join(', ');

const buildModuleSummaries = (catalog: Catalog): readonly ModuleSummary[] =>
  Object.keys(catalog.modules)
    .sort()
    .map((name) => {
      const methods = catalog.modules[name] ?? [];
      return {
        name,
        description: getModuleDescription(name),
        methodCount: methods.length,
      };
    });

export const catalogListing = (input: CatalogListingQuery): CatalogListing => {
  switch (input.kind) {
    case 'modules':
      return {
        kind: 'modules',
        modules: buildModuleSummaries(input.catalog),
      };
    case 'methods': {
      const methods = Object.hasOwn(input.catalog.modules, input.module)
        ? (input.catalog.modules[input.module] ?? [])
        : [];
      return {
        kind: 'methods',
        module: input.module,
        description: getModuleDescription(input.module),
        methods: [...methods].sort(),
      };
    }
    case 'locales':
      return {
        kind: 'locales',
        locales: [...input.catalog.locales].sort(),
      };
    case 'search': {
      const query = input.query.trim();
      const needle = query.toLowerCase();
      const targetModules =
        input.module !== undefined
          ? Object.hasOwn(input.catalog.modules, input.module)
            ? [input.module]
            : []
          : Object.keys(input.catalog.modules).sort();
      const matches: SearchMatch[] = [];

      for (const modName of targetModules) {
        const methods = [...(input.catalog.modules[modName] ?? [])].sort();
        for (const methodName of methods) {
          const fullPath = `${modName}.${methodName}`;
          const meta = Object.hasOwn(input.metadata.methods, fullPath) ? input.metadata.methods[fullPath] : undefined;
          const description = meta?.description ?? '';
          if (
            modName.toLowerCase().includes(needle) ||
            methodName.toLowerCase().includes(needle) ||
            fullPath.toLowerCase().includes(needle) ||
            description.toLowerCase().includes(needle)
          ) {
            matches.push({ methodPath: MethodPath(fullPath), description });
          }
        }
      }

      return {
        kind: 'search',
        query,
        ...(input.module !== undefined ? { module: input.module } : {}),
        matches,
      };
    }
    default: {
      const exhaustive: never = input;
      return exhaustive;
    }
  }
};

export const methodDescription = (input: MethodDescriptionQuery): MethodDescription => {
  switch (input.kind) {
    case 'tool': {
      const modules = buildModuleSummaries(input.catalog);
      const methodCount = modules.reduce((sum, mod) => sum + mod.methodCount, 0);
      return {
        kind: 'tool',
        name: 'faker',
        summary: 'Agent-friendly CLI and MCP server for generating fake data',
        moduleCount: modules.length,
        methodCount,
        localeCount: input.catalog.locales.length,
        capabilities: TOOL_CAPABILITIES,
        discovery: TOOL_DISCOVERY_COMMANDS,
        modules,
      };
    }
    case 'module': {
      const metadataMethods = input.metadata.methods;
      const rawMethods = Object.hasOwn(input.catalog.modules, input.module)
        ? (input.catalog.modules[input.module] ?? [])
        : [];
      const sortedMethods = [...rawMethods].sort();
      const methods: ModuleMethodSummary[] = sortedMethods.map((methodName) => {
        const fullPath = `${input.module}.${methodName}`;
        const meta = Object.hasOwn(metadataMethods, fullPath) ? metadataMethods[fullPath] : undefined;
        const paramList = meta !== undefined ? formatParamList(meta.params) : '';
        return {
          name: methodName,
          signature: `${methodName}(${paramList})`,
          description: meta?.description ?? '',
        };
      });
      return {
        kind: 'module',
        module: input.module,
        description: getModuleDescription(input.module),
        methodCount: methods.length,
        methods,
      };
    }
    case 'method': {
      const fullPath = `${input.module}.${input.method}`;
      const meta = Object.hasOwn(input.metadata.methods, fullPath) ? input.metadata.methods[fullPath] : undefined;
      const params = meta?.params ?? [];
      const signature = `${fullPath}(${formatParamList(params)})`;
      const note = fullPath === 'helpers.uniqueArray' ? UNIQUE_ARRAY_NOTE : undefined;
      return {
        kind: 'method',
        methodPath: MethodPath(fullPath),
        signature,
        description: meta?.description ?? '',
        params,
        returnType: meta?.returnType ?? 'unknown',
        examples: meta?.examples ?? [],
        ...(note !== undefined ? { note } : {}),
      };
    }
    default: {
      const exhaustive: never = input;
      return exhaustive;
    }
  }
};

const sanitizeInline = (raw: string): string => raw.replace(/\r/g, '\\r').replace(/\n/g, '\\n');

const formatAlignedPairs = (rows: readonly (readonly [string, string])[]): readonly string[] => {
  const maxKeyLen = rows.reduce((max, [k]) => Math.max(max, k.length), 0);
  return rows.map(([key, value]) => (value.length > 0 ? `  ${key.padEnd(maxKeyLen + 2)}${value}` : `  ${key}`));
};

const formatModuleSummaryLines = (modules: readonly ModuleSummary[]): readonly string[] =>
  formatAlignedPairs(modules.map((mod) => [mod.name, mod.description] as const));

const formatDiscoveryText = (payload: DiscoveryPayload): string => {
  switch (payload.kind) {
    case 'modules':
      return [`Modules (${payload.modules.length}):`, ...formatModuleSummaryLines(payload.modules)].join('\n');
    case 'methods': {
      const noun = payload.methods.length === 1 ? 'method' : 'methods';
      const lines: string[] = [`${payload.module} (${payload.methods.length} ${noun}):`];
      for (const method of payload.methods) {
        lines.push(`  ${method}`);
      }
      return lines.join('\n');
    }
    case 'locales': {
      const lines: string[] = [`Locales (${payload.locales.length}):`];
      for (const locale of payload.locales) {
        lines.push(`  ${locale}`);
      }
      return lines.join('\n');
    }
    case 'search': {
      const scope = payload.module !== undefined ? ` in ${payload.module}` : '';
      return [
        `Matches for "${sanitizeInline(payload.query)}"${scope} (${payload.matches.length}):`,
        ...formatAlignedPairs(payload.matches.map((m) => [m.methodPath, m.description] as const)),
      ].join('\n');
    }
    case 'tool': {
      const lines: string[] = [
        `${payload.name} — ${payload.summary}`,
        `${payload.moduleCount} modules, ${payload.methodCount} methods, ${payload.localeCount} locales.`,
        'Capabilities:',
        ...formatAlignedPairs(payload.capabilities.map((c) => [c.label, c.example] as const)),
        'Discovery:',
        ...formatAlignedPairs(payload.discovery.map((d) => [d.command, d.description] as const)),
        `Modules (${payload.modules.length}):`,
        ...formatModuleSummaryLines(payload.modules),
      ];
      return lines.join('\n');
    }
    case 'module': {
      const noun = payload.methodCount === 1 ? 'method' : 'methods';
      const header = payload.description.length > 0 ? `${payload.module} — ${payload.description}` : payload.module;
      const lines: string[] = [
        header,
        `${payload.methodCount} ${noun}:`,
        ...formatAlignedPairs(payload.methods.map((m) => [m.signature, m.description] as const)),
      ];
      return lines.join('\n');
    }
    case 'method': {
      const lines: string[] = [payload.signature];
      if (payload.description.length > 0) {
        lines.push(`  ${payload.description}`);
      }
      if (payload.params.length > 0) {
        lines.push('Parameters:');
        for (const param of payload.params) {
          lines.push(`  ${param.name}${param.optional ? ' (optional)' : ''}: ${param.type}`);
        }
      }
      lines.push(`Returns: ${payload.returnType}`);
      if (payload.note !== undefined && payload.note.length > 0) {
        lines.push('Note:');
        lines.push(`  ${payload.note}`);
      }
      if (payload.examples.length > 0) {
        lines.push('Examples:');
        for (const example of payload.examples) {
          lines.push(`  ${example}`);
        }
      }
      return lines.join('\n');
    }
    default: {
      const exhaustive: never = payload;
      return exhaustive;
    }
  }
};

export const serializedOutput = (payload: DiscoveryPayload, format: DiscoveryFormat): string => {
  switch (format) {
    case 'json':
      return JSON.stringify(payload);
    case 'text':
      return formatDiscoveryText(payload);
    default: {
      const exhaustive: never = format;
      return exhaustive;
    }
  }
};
