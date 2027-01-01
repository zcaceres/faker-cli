import { err, ok, type Result } from './types.ts';

const BASE_10_INT_RE = /^-?\d+$/;

/**
 * Parses a raw text-boundary argument JSON-first, falling back to the raw string when JSON parsing fails (D15).
 */
export const parseTextArgument = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
};

/**
 * Parses a strict base-10 safe integer literal at a text boundary, rejecting hex, scientific notation, floats, and
 * out-of-range integers that lose IEEE-754 precision (D13, D9).
 */
export const parseBase10SafeInt = (raw: string): number | undefined => {
  if (!BASE_10_INT_RE.test(raw)) return undefined;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed)) return undefined;
  return parsed;
};

const sanitizeInline = (raw: string): string => raw.replace(/\r/g, '\\r').replace(/\n/g, '\\n');

/**
 * Parses the FAKER_MAX_COUNT environment variable strictly with a surface-specific fallback when unset (D3, D9).
 */
export const parseMaxCountEnv = (raw: string | undefined, fallback: number): Result<number, string> => {
  if (raw === undefined) return ok(fallback);
  const parsed = parseBase10SafeInt(raw);
  if (parsed === undefined || parsed < 1) {
    return err(`Invalid FAKER_MAX_COUNT "${sanitizeInline(raw)}". Must be a positive integer.`);
  }
  return ok(parsed);
};

/**
 * Parses the FAKER_MAX_DEPTH environment variable strictly with a default fallback when unset (D3, D21).
 */
export const parseMaxDepthEnv = (raw: string | undefined, fallback: number): Result<number, string> => {
  if (raw === undefined) return ok(fallback);
  const parsed = parseBase10SafeInt(raw);
  if (parsed === undefined || parsed < 1) {
    return err(`Invalid FAKER_MAX_DEPTH "${sanitizeInline(raw)}". Must be a positive integer.`);
  }
  return ok(parsed);
};

/**
 * Parses the FAKER_MAX_NODES environment variable strictly with a surface-specific fallback when unset (D3, D21, D29).
 */
export const parseMaxNodesEnv = (raw: string | undefined, fallback: number): Result<number, string> => {
  if (raw === undefined) return ok(fallback);
  const parsed = parseBase10SafeInt(raw);
  if (parsed === undefined || parsed < 1) {
    return err(`Invalid FAKER_MAX_NODES "${sanitizeInline(raw)}". Must be a positive integer.`);
  }
  return ok(parsed);
};
