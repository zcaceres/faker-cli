import { err, ok, type Result } from '../shared/types.ts';
import {
  type Catalog,
  type CatalogError,
  type DescribeRequest,
  type DescribeResult,
  DISCOVERY_FORMATS,
  type DiscoveryFormat,
  type ListCatalogRequest,
  type ListCatalogResult,
  type MetadataCatalog,
} from './nouns.ts';
import { catalogListing, methodDescription } from './queries.ts';

export type ListCatalogRead = {
  readonly catalog: Catalog;
  readonly metadata?: MetadataCatalog;
};

export type DescribeRead = {
  readonly catalog: Catalog;
  readonly metadata?: MetadataCatalog;
};

const sanitizeInline = (raw: string): string => raw.replace(/\r/g, '\\r').replace(/\n/g, '\\n');

const parseDiscoveryFormat = (raw: string | undefined): Result<DiscoveryFormat, CatalogError> => {
  if (raw === undefined) return ok('text');
  if (raw === 'text' || raw === 'json') return ok(raw);
  return err({
    kind: 'invalid_format',
    value: raw,
    message: `Unknown format "${sanitizeInline(raw)}". Available: ${DISCOVERY_FORMATS.join(', ')}.`,
  });
};

export const listCatalog = (
  request: ListCatalogRequest,
  read: ListCatalogRead,
): Result<ListCatalogResult, CatalogError> => {
  const formatResult = parseDiscoveryFormat(request.format);
  if (!formatResult.ok) return formatResult;
  const format = formatResult.value;

  if (request.locales === true && request.search !== undefined) {
    return err({
      kind: 'conflicting_options',
      message: 'Cannot combine locales listing with a keyword search.',
    });
  }

  if (request.locales === true && request.module !== undefined) {
    return err({
      kind: 'conflicting_options',
      message: 'Cannot combine locales listing with a module filter.',
    });
  }

  if (request.search !== undefined) {
    const query = request.search.trim();
    if (query === '') {
      return err({
        kind: 'invalid_search',
        query: request.search,
        message: 'Search query must be non-empty.',
      });
    }

    if (request.module !== undefined && !Object.hasOwn(read.catalog.modules, request.module)) {
      return err({
        kind: 'unknown_module',
        module: request.module,
        message: `Unknown module "${sanitizeInline(request.module)}".`,
      });
    }

    if (read.metadata === undefined) {
      return err({
        kind: 'metadata_unavailable',
        message: 'Metadata catalog is unavailable.',
      });
    }

    return ok({
      format,
      listing: catalogListing({
        kind: 'search',
        catalog: read.catalog,
        metadata: read.metadata,
        query,
        ...(request.module !== undefined ? { module: request.module } : {}),
      }),
    });
  }

  if (request.locales === true) {
    return ok({
      format,
      listing: catalogListing({ kind: 'locales', catalog: read.catalog }),
    });
  }

  if (request.module !== undefined) {
    const modName = request.module;
    if (!Object.hasOwn(read.catalog.modules, modName)) {
      return err({
        kind: 'unknown_module',
        module: modName,
        message: `Unknown module "${sanitizeInline(modName)}".`,
      });
    }
    return ok({
      format,
      listing: catalogListing({ kind: 'methods', catalog: read.catalog, module: modName }),
    });
  }

  return ok({
    format,
    listing: catalogListing({ kind: 'modules', catalog: read.catalog }),
  });
};

export const describe = (request: DescribeRequest, read: DescribeRead): Result<DescribeResult, CatalogError> => {
  const formatResult = parseDiscoveryFormat(request.format);
  if (!formatResult.ok) return formatResult;
  const format = formatResult.value;

  const { target } = request;
  if (target === undefined) {
    if (read.metadata === undefined) {
      return err({
        kind: 'metadata_unavailable',
        message: 'Metadata catalog is unavailable.',
      });
    }
    return ok({
      format,
      description: methodDescription({ kind: 'tool', catalog: read.catalog }),
    });
  }

  if (target.trim() === '') {
    return err({
      kind: 'invalid_target',
      target,
      message: `Invalid target "${sanitizeInline(target)}". Expected <module> or <module.method>.`,
    });
  }

  if (!target.includes('.')) {
    if (!Object.hasOwn(read.catalog.modules, target)) {
      return err({
        kind: 'unknown_module',
        module: target,
        message: `Unknown module "${sanitizeInline(target)}".`,
      });
    }
    if (read.metadata === undefined) {
      return err({
        kind: 'metadata_unavailable',
        message: 'Metadata catalog is unavailable.',
      });
    }
    return ok({
      format,
      description: methodDescription({
        kind: 'module',
        catalog: read.catalog,
        metadata: read.metadata,
        module: target,
      }),
    });
  }

  const parts = target.split('.');
  const modName = parts[0];
  const methodName = parts[1];
  if (parts.length !== 2 || modName === undefined || methodName === undefined || modName === '' || methodName === '') {
    return err({
      kind: 'invalid_target',
      target,
      message: `Invalid target "${sanitizeInline(target)}". Expected <module> or <module.method>.`,
    });
  }

  if (!Object.hasOwn(read.catalog.modules, modName)) {
    return err({
      kind: 'unknown_module',
      module: modName,
      message: `Unknown module "${sanitizeInline(modName)}".`,
    });
  }

  if (modName === 'helpers' && read.catalog.excludedHelpers.includes(methodName)) {
    const fullExcluded = `${modName}.${methodName}`;
    return err({
      kind: 'excluded_helper',
      method: fullExcluded,
      message: `Method "${fullExcluded}" requires a callback function and is not callable.`,
    });
  }

  const callableMethods = read.catalog.modules[modName] ?? [];
  if (!callableMethods.includes(methodName)) {
    return err({
      kind: 'unknown_method',
      module: modName,
      method: methodName,
      message: `Unknown method "${sanitizeInline(modName)}.${sanitizeInline(methodName)}".`,
    });
  }

  if (read.metadata === undefined) {
    return err({
      kind: 'metadata_unavailable',
      message: 'Metadata catalog is unavailable.',
    });
  }

  return ok({
    format,
    description: methodDescription({
      kind: 'method',
      catalog: read.catalog,
      metadata: read.metadata,
      module: modName,
      method: methodName,
    }),
  });
};
