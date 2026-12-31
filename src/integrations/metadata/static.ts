import type { GetMetadataCatalog } from '../../catalog/ports.ts';
import { ok } from '../../shared/types.ts';
import { STATIC_METADATA } from './metadata.generated.ts';

export const getStaticMetadataCatalog: GetMetadataCatalog = () => ok(STATIC_METADATA);
