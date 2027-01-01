import type { GetMetadataCatalog } from '../catalog/ports.ts';
import { serializedOutput as serializeDiscovery } from '../catalog/queries.ts';
import { describe as describeCatalog, listCatalog as listCatalogVerb } from '../catalog/verbs.ts';
import { renderError, renderHelp, renderVersion } from '../cli/format.ts';
import { classifySchemaSource, parseCliInvocation, resolveSchemaInput } from '../cli/parse.ts';
import type { ReadSchemaFile, ReadStdin } from '../cli/ports.ts';
import type { CliEnv, CliOutput } from '../cli/types.ts';
import type { ExecuteGeneration, ExecuteSchemaGeneration, GetCatalog, Now } from '../generation/ports.ts';
import { serializedOutput as serializeGeneration } from '../generation/queries.ts';
import { generate as generatePlan, generateSchema as generateSchemaPlan } from '../generation/verbs.ts';
import { MAX_SCHEMA_INPUT_BYTES } from '../shared/limits.ts';

export type FakerCliDeps = {
  readonly env: CliEnv;
  readonly version: string;
  readonly now: Now;
  readonly getCatalog: GetCatalog;
  readonly execute: ExecuteGeneration;
  readonly executeSchema: ExecuteSchemaGeneration;
  readonly readSchemaFile: ReadSchemaFile;
  readonly readStdin: ReadStdin;
  readonly getMetadataCatalog: GetMetadataCatalog;
};

const fail = (message: string): CliOutput => ({
  exitCode: 1,
  stdout: '',
  stderr: renderError(message),
});

/**
 * Application entrypoint wiring CLI parsing, schema I/O, domain generation, catalog discovery, and deterministic
 * stream formatting (D1, D2, D6, D23, D26, D27, D28, D29, D30, D31, I4).
 */
export const runFakerCli = async (argv: readonly string[], deps: FakerCliDeps): Promise<CliOutput> => {
  const parsed = parseCliInvocation(argv, deps.env);
  if (!parsed.ok) {
    return fail(parsed.error.message);
  }

  const command = parsed.value;
  switch (command.kind) {
    case 'help':
      return { exitCode: 0, stdout: renderHelp(), stderr: '' };
    case 'version':
      return { exitCode: 0, stdout: renderVersion(deps.version), stderr: '' };
    case 'generate': {
      const catalog = deps.getCatalog();
      const planned = generatePlan(
        {
          methodPath: command.methodPath,
          args: command.args,
          options: command.options,
        },
        {
          catalog,
          now: deps.now,
          maxCount: command.limits.maxCount,
        },
      );
      if (!planned.ok) {
        return fail(planned.error.message);
      }

      const executed = deps.execute(planned.value);
      if (!executed.ok) {
        return fail(executed.error.message);
      }

      return {
        exitCode: 0,
        stdout: serializeGeneration(executed.value, planned.value.format),
        stderr: '',
      };
    }
    case 'generate_schema': {
      const sourcePlan = classifySchemaSource(command.source);
      let schema: unknown;
      if (sourcePlan.kind === 'inline') {
        schema = sourcePlan.schema;
      } else {
        const loaded =
          sourcePlan.kind === 'read_stdin'
            ? await deps.readStdin(MAX_SCHEMA_INPUT_BYTES)
            : await deps.readSchemaFile(sourcePlan.path, MAX_SCHEMA_INPUT_BYTES);
        const resolved = resolveSchemaInput(sourcePlan, loaded);
        if (!resolved.ok) {
          return fail(resolved.error.message);
        }
        schema = resolved.value;
      }

      const catalog = deps.getCatalog();
      const planned = generateSchemaPlan(
        {
          schema,
          options: command.options,
        },
        {
          catalog,
          now: deps.now,
          maxCount: command.limits.maxCount,
          maxDepth: command.limits.maxDepth,
          maxNodes: command.limits.maxNodes,
        },
      );
      if (!planned.ok) {
        return fail(planned.error.message);
      }

      const executed = deps.executeSchema(planned.value);
      if (!executed.ok) {
        return fail(executed.error.message);
      }

      return {
        exitCode: 0,
        stdout: serializeGeneration(executed.value, planned.value.format),
        stderr: '',
      };
    }
    case 'list_catalog': {
      const catalog = deps.getCatalog();
      const request = {
        ...(command.module !== undefined ? { module: command.module } : {}),
        ...(command.locales ? { locales: true } : {}),
        ...(command.search !== undefined ? { search: command.search } : {}),
        format: command.json ? 'json' : 'text',
      };
      let listed = listCatalogVerb(request, { catalog });
      if (!listed.ok && listed.error.kind === 'metadata_unavailable') {
        const loaded = deps.getMetadataCatalog();
        if (!loaded.ok) {
          return fail(loaded.error.message);
        }
        listed = listCatalogVerb(request, { catalog, metadata: loaded.value });
      }
      if (!listed.ok) {
        return fail(listed.error.message);
      }
      return {
        exitCode: 0,
        stdout: serializeDiscovery(listed.value.listing, listed.value.format),
        stderr: '',
      };
    }
    case 'describe': {
      const catalog = deps.getCatalog();
      const request = {
        ...(command.target !== undefined ? { target: command.target } : {}),
        format: command.json ? 'json' : 'text',
      };
      let described = describeCatalog(request, { catalog });
      if (!described.ok && described.error.kind === 'metadata_unavailable') {
        const loaded = deps.getMetadataCatalog();
        if (!loaded.ok) {
          return fail(loaded.error.message);
        }
        described = describeCatalog(request, { catalog, metadata: loaded.value });
      }
      if (!described.ok) {
        return fail(described.error.message);
      }
      return {
        exitCode: 0,
        stdout: serializeDiscovery(described.value.description, described.value.format),
        stderr: '',
      };
    }
    default: {
      const exhaustive: never = command;
      return exhaustive;
    }
  }
};
