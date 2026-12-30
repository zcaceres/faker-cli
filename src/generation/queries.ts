import type { OutputFormat } from './nouns.ts';

const normalizeValue = (value: unknown): unknown => {
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (Array.isArray(value)) return value.map(normalizeValue);
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      Object.defineProperty(out, key, {
        value: normalizeValue(entry),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  }
  return value;
};

const isPlainObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const csvEscape = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  const str = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
};

const serializeCsv = (values: readonly unknown[]): string => {
  if (values.length === 0) return '';
  const normalized = values.map(normalizeValue);

  if (normalized.every(isPlainObject)) {
    const headers: string[] = [];
    const seen = new Set<string>();
    for (const row of normalized) {
      for (const key of Object.keys(row)) {
        if (!seen.has(key)) {
          seen.add(key);
          headers.push(key);
        }
      }
    }
    if (headers.length === 0) return '';

    const lines: string[] = [headers.map(csvEscape).join(',')];
    for (const row of normalized) {
      const cells = headers.map((key) => (Object.hasOwn(row, key) ? csvEscape(Reflect.get(row, key)) : ''));
      lines.push(cells.join(','));
    }
    return lines.join('\n');
  }

  return normalized.map(csvEscape).join('\n');
};

const serializeJsonValue = (value: unknown): string => {
  const normalized = normalizeValue(value);
  return normalized === undefined ? 'null' : JSON.stringify(normalized);
};

export const serializedOutput = (values: readonly unknown[], format: OutputFormat): string => {
  switch (format) {
    case 'json': {
      const target = values.length === 1 ? values[0] : values;
      return serializeJsonValue(target);
    }
    case 'ndjson':
      return values.map(serializeJsonValue).join('\n');
    case 'csv':
      return serializeCsv(values);
    default:
      return format satisfies never;
  }
};
