import { readFileSync } from 'node:fs';

let cachedVersion: string | undefined;

/**
 * Reads the package version from `package.json` relative to this module (D31).
 */
export const readPackageVersion = (): string => {
  if (cachedVersion !== undefined) return cachedVersion;
  const raw = readFileSync(new URL('../../package.json', import.meta.url), 'utf8');
  const parsed: unknown = JSON.parse(raw);
  cachedVersion =
    typeof parsed === 'object' && parsed !== null && 'version' in parsed && typeof parsed.version === 'string'
      ? parsed.version
      : '0.0.0';
  return cachedVersion;
};
