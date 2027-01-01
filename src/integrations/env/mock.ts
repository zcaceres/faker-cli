import type { CliEnv } from '../../cli/types.ts';

export type EnvMock = {
  readonly getEnv: () => CliEnv;
  readonly set: (key: string, value: string) => void;
  readonly unset: (key: string) => void;
};

/**
 * In-memory process environment mock for harness scenarios and deterministic CLI tests (D29).
 */
export const createEnvMock = (initial: CliEnv = {}): EnvMock => {
  const vars = new Map<string, string>();
  for (const [key, value] of Object.entries(initial)) {
    if (value !== undefined) vars.set(key, value);
  }
  return {
    getEnv: () => {
      const snapshot: Record<string, string> = {};
      for (const [key, value] of vars) {
        snapshot[key] = value;
      }
      return snapshot;
    },
    set: (key, value) => {
      vars.set(key, value);
    },
    unset: (key) => {
      vars.delete(key);
    },
  };
};
