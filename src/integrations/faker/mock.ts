import { DEFAULT_CLI_MAX_COUNT } from '../../generation/nouns.ts';
import type { ExecuteGeneration, GetCatalog } from '../../generation/ports.ts';
import { err } from '../../shared/types.ts';
import { executeFakerPlan, getFakerCatalog } from './engine.ts';

export const defaultHarnessSeed = 12345;

export type FakerMock = {
  readonly getCatalog: GetCatalog;
  readonly execute: ExecuteGeneration;
  readonly setDefaultSeed: (seed: number) => number;
  readonly failNext: (message: string) => string;
  readonly getMaxCount: () => number;
  readonly setMaxCount: (cap: number) => number;
};

export const createFakerMock = (initialSeed: number = defaultHarnessSeed): FakerMock => {
  let defaultSeed = initialSeed;
  let pendingFailure: string | undefined;
  let maxCount = DEFAULT_CLI_MAX_COUNT;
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
  };
};
