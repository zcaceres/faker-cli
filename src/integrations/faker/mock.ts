import { DEFAULT_CLI_MAX_COUNT, DEFAULT_CLI_MAX_NODES, DEFAULT_MAX_DEPTH } from '../../generation/nouns.ts';
import type { ExecuteGeneration, ExecuteSchemaGeneration, GetCatalog } from '../../generation/ports.ts';
import { err } from '../../shared/types.ts';
import { executeFakerPlan, executeFakerSchemaPlan, getFakerCatalog } from './engine.ts';

export const defaultHarnessSeed = 12345;

export type FakerMock = {
  readonly getCatalog: GetCatalog;
  readonly execute: ExecuteGeneration;
  readonly executeSchema: ExecuteSchemaGeneration;
  readonly setDefaultSeed: (seed: number) => number;
  readonly failNext: (message: string) => string;
  readonly getMaxCount: () => number;
  readonly setMaxCount: (cap: number) => number;
  readonly getMaxDepth: () => number;
  readonly setMaxDepth: (cap: number) => number;
  readonly getMaxNodes: () => number;
  readonly setMaxNodes: (cap: number) => number;
};

export const createFakerMock = (initialSeed: number = defaultHarnessSeed): FakerMock => {
  let defaultSeed = initialSeed;
  let pendingFailure: string | undefined;
  let maxCount = DEFAULT_CLI_MAX_COUNT;
  let maxDepth = DEFAULT_MAX_DEPTH;
  let maxNodes = DEFAULT_CLI_MAX_NODES;
  return {
    getCatalog: getFakerCatalog,
    execute: (plan) => {
      if (pendingFailure !== undefined) {
        const reason = pendingFailure;
        pendingFailure = undefined;
        return err({
          kind: 'engine_error',
          methodPath: plan.methodPath,
          message: `${plan.methodPath} failed: ${reason}`,
        });
      }
      return executeFakerPlan(plan, plan.seed ?? defaultSeed);
    },
    executeSchema: (plan) => {
      if (pendingFailure !== undefined) {
        const reason = pendingFailure;
        pendingFailure = undefined;
        return err({
          kind: 'engine_error',
          message: `generate schema failed: ${reason}`,
        });
      }
      return executeFakerSchemaPlan(plan, plan.seed ?? defaultSeed);
    },
    setDefaultSeed: (seed) => {
      defaultSeed = seed;
      return defaultSeed;
    },
    failNext: (message) => {
      pendingFailure = message.replace(/\s+/g, ' ').trim();
      return pendingFailure;
    },
    getMaxCount: () => maxCount,
    setMaxCount: (cap) => {
      maxCount = cap;
      return maxCount;
    },
    getMaxDepth: () => maxDepth,
    setMaxDepth: (cap) => {
      maxDepth = cap;
      return maxDepth;
    },
    getMaxNodes: () => maxNodes,
    setMaxNodes: (cap) => {
      maxNodes = cap;
      return maxNodes;
    },
  };
};
