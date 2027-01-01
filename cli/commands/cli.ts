import { runFakerCli } from '../../src/app/faker-cli.ts';
import { readPackageVersion } from '../../src/app/version.ts';
import { ok } from '../../src/shared/types.ts';
import type { Command } from '../command.ts';

const unwrapShellToken = (raw: string): string => {
  if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) {
    return raw.slice(1, -1).replace(/\\(["\\])/g, '$1');
  }
  return raw;
};

export const cli: Command = {
  kind: 'domain',
  usage: 'cli [args...]',
  summary: 'run the faker CLI entrypoint against mocked world ports and inspect exit code, stdout, and stderr',
  run: async (tokens, world) => {
    const argv = tokens.map(unwrapShellToken);
    const output = await runFakerCli(argv, {
      env: world.env.getEnv(),
      version: readPackageVersion(),
      now: world.clock.now,
      getCatalog: world.faker.getCatalog,
      execute: world.faker.execute,
      executeSchema: world.faker.executeSchema,
      readSchemaFile: world.io.readSchemaFile,
      readStdin: world.io.readStdin,
      getMetadataCatalog: world.metadata.getMetadataCatalog,
    });

    const lines: string[] = [`exit: ${output.exitCode}`];
    if (output.exitCode === 0 || output.stdout !== '') {
      for (const line of output.stdout.split('\n')) {
        lines.push(line === '' ? 'stdout:' : `stdout: ${line}`);
      }
    }
    if (output.stderr !== '') {
      for (const line of output.stderr.split('\n')) {
        lines.push(line === '' ? 'stderr:' : `stderr: ${line}`);
      }
    }
    return ok(lines);
  },
};
