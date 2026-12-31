import type { MetadataCatalog, MethodMetadata } from '../../catalog/nouns.ts';
import type { GetMetadataCatalog } from '../../catalog/ports.ts';
import { err, ok } from '../../shared/types.ts';
import { getStaticMetadataCatalog } from './static.ts';

export type MetadataMock = {
  readonly getMetadataCatalog: GetMetadataCatalog;
  readonly failNext: (message: string) => string;
  readonly omit: (methodPath: string) => string;
};

export const createMetadataMock = (): MetadataMock => {
  let pendingFailure: string | undefined;
  const omitted = new Set<string>();

  return {
    getMetadataCatalog: () => {
      if (pendingFailure !== undefined) {
        const reason = pendingFailure;
        pendingFailure = undefined;
        return err({
          kind: 'metadata_unavailable',
          message: `Metadata catalog failed: ${reason}`,
        });
      }
      const base = getStaticMetadataCatalog();
      if (!base.ok || omitted.size === 0) return base;

      const filtered: Record<string, MethodMetadata> = {};
      for (const [key, value] of Object.entries(base.value.methods)) {
        if (!omitted.has(key)) {
          filtered[key] = value;
        }
      }
      const catalog: MetadataCatalog = { methods: filtered };
      return ok(catalog);
    },
    failNext: (message) => {
      pendingFailure = message.replace(/\s+/g, ' ').trim();
      return pendingFailure;
    },
    omit: (methodPath) => {
      const cleaned = methodPath.trim();
      omitted.add(cleaned);
      return cleaned;
    },
  };
};
