import type { Result } from '../shared/types.ts';
import type { Catalog, CatalogError, MetadataCatalog } from './nouns.ts';

export type GetCatalog = () => Catalog;

export type GetMetadataCatalog = () => Result<MetadataCatalog, CatalogError>;
