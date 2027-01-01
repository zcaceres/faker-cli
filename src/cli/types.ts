export type CliEnv = Readonly<Record<string, string | undefined>>;

export type CliLimits = {
  readonly maxCount: number;
  readonly maxDepth: number;
  readonly maxNodes: number;
};

export type CliRawGenerationOptions = {
  readonly count?: number;
  readonly seed?: number | readonly number[];
  readonly localeChain?: readonly string[];
  readonly refDate?: string;
  readonly format?: string;
};

export type CliCommand =
  | { readonly kind: 'help' }
  | { readonly kind: 'version' }
  | {
      readonly kind: 'generate';
      readonly methodPath: string;
      readonly args: readonly unknown[];
      readonly options: CliRawGenerationOptions;
      readonly limits: CliLimits;
    }
  | {
      readonly kind: 'generate_schema';
      readonly source: string;
      readonly options: CliRawGenerationOptions;
      readonly limits: CliLimits;
    }
  | {
      readonly kind: 'list_catalog';
      readonly module?: string;
      readonly locales?: boolean;
      readonly search?: string;
      readonly json: boolean;
      readonly limits: CliLimits;
    }
  | {
      readonly kind: 'describe';
      readonly target?: string;
      readonly json: boolean;
      readonly limits: CliLimits;
    };

export type SchemaReadPlan =
  | { readonly kind: 'inline'; readonly schema: unknown }
  | { readonly kind: 'read_stdin' }
  | { readonly kind: 'read_file'; readonly path: string; readonly looksLikeInlineJson: boolean };

export type SchemaIoError =
  | { readonly kind: 'not_found'; readonly message: string }
  | { readonly kind: 'size_exceeded'; readonly maxBytes: number; readonly message: string }
  | { readonly kind: 'read_failed'; readonly message: string };

export type CliOutput = {
  readonly exitCode: 0 | 1;
  readonly stdout: string;
  readonly stderr: string;
};

export type CliError =
  | { readonly kind: 'missing_command'; readonly message: string }
  | { readonly kind: 'unknown_flag'; readonly flag: string; readonly message: string }
  | { readonly kind: 'missing_flag_value'; readonly flag: string; readonly message: string }
  | { readonly kind: 'duplicate_flag'; readonly flag: string; readonly message: string }
  | { readonly kind: 'conflicting_mode'; readonly message: string }
  | { readonly kind: 'invalid_option'; readonly message: string }
  | { readonly kind: 'invalid_env'; readonly message: string }
  | { readonly kind: 'unexpected_argument'; readonly argument: string; readonly message: string }
  | { readonly kind: 'schema_io_error'; readonly message: string };
