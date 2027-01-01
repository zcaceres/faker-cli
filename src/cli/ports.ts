import type { Result } from '../shared/types.ts';
import type { SchemaIoError } from './types.ts';

export type ReadSchemaFile = (path: string, maxBytes: number) => Promise<Result<string, SchemaIoError>>;

export type ReadStdin = (maxBytes: number) => Promise<Result<string, SchemaIoError>>;
