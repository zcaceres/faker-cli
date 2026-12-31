/**
 * Recursively normalizes runtime values for JSON serialization: converts BigInt values to decimal strings and Date
 * values to ISO 8601 strings (or null for invalid Dates), while preserving own keys including "__proto__" safely (I3).
 */
export const normalizeForJson = (value: unknown): unknown => {
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (Array.isArray(value)) return value.map(normalizeForJson);
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      Object.defineProperty(out, key, {
        value: normalizeForJson(entry),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  }
  return value;
};

/**
 * Formats any resolved cross-field value safely for embedded string interpolation (D18, I3).
 */
export const formatInterpolatedValue = (value: unknown): string => {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? 'null' : value.toISOString();
  }
  if (typeof value === 'object') {
    const serialized = JSON.stringify(normalizeForJson(value));
    return serialized === undefined ? 'null' : serialized;
  }
  return String(value);
};
