import type { Result } from '../shared/types.ts';
import type { Catalog, GenerationError, GenerationPlan } from './nouns.ts';

export type Now = () => Date;

export type GetCatalog = () => Catalog;

export type ExecuteGeneration = (plan: GenerationPlan) => Result<readonly unknown[], GenerationError>;
