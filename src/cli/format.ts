import { DEFAULT_CLI_MAX_COUNT, DEFAULT_CLI_MAX_NODES, DEFAULT_MAX_DEPTH } from '../shared/limits.ts';

const HELP_TEXT = [
  'faker - Agent-friendly CLI for @faker-js/faker',
  '',
  'Usage:',
  '  faker <module.method> [args...] [options]',
  '  faker --schema <json|file|-> [options]',
  '  faker --list [module] [--locales | --search <query>] [--json]',
  '  faker --describe [target] [--json]',
  '',
  'Options:',
  '  -n, --count <N>          Generate N values (default: 1)',
  '  -s, --seed <N|N,N,...>   Seed for reproducible output',
  '  -L, --locale <L|L,...>   Locale fallback chain (default: en)',
  '      --ref-date <ISO>     Reference date for date methods (ISO 8601)',
  '  -f, --format <FMT>       Generation format: json (default), ndjson, csv',
  '      --schema <SRC>       Generate from inline JSON, file path, or stdin (-)',
  '  -l, --list [MODULE]      List modules, module methods, locales, or matches',
  '      --locales            List supported locale codes (requires --list)',
  '      --search <QUERY>     Search methods by keyword (requires --list)',
  '      --describe [TARGET]  Describe tool, module, or method',
  '      --json               Emit structured JSON for --list or --describe',
  '  -v, -V, --version        Show version',
  '  -h, --help               Show this help',
  '',
  'Environment:',
  `  FAKER_MAX_COUNT          Maximum batch count (default: ${DEFAULT_CLI_MAX_COUNT})`,
  `  FAKER_MAX_DEPTH          Maximum schema nesting depth (default: ${DEFAULT_MAX_DEPTH})`,
  `  FAKER_MAX_NODES          Maximum resolved schema nodes (default: ${DEFAULT_CLI_MAX_NODES})`,
  '',
  'Use -- before positional arguments that start with -.',
].join('\n');

/**
 * Renders deterministic usage, options, and environment reference text for `--help` and `-h` (D27, D29, D31).
 */
export const renderHelp = (): string => HELP_TEXT;

/**
 * Renders the trimmed package version string for `--version`, `-v`, and `-V` (D31).
 */
export const renderVersion = (version: string): string => version.trim();

/**
 * Flattens any embedded line breaks so CLI stderr always contains one concise `Error: ` line (D31, I4).
 */
export const renderError = (message: string): string => {
  const collapsed = message
    .replace(/\r\n|\r|\n|\u2028|\u2029/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `Error: ${collapsed === '' ? 'Unknown error.' : collapsed}`;
};
