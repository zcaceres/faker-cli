#!/usr/bin/env node
import { runFakerCli } from '../app/faker-cli.ts';
import { readPackageVersion } from '../app/version.ts';
import { createFakerEngine } from '../integrations/faker/engine.ts';
import { createNodeIo } from '../integrations/io/node.ts';
import { getStaticMetadataCatalog } from '../integrations/metadata/static.ts';

const engine = createFakerEngine();
const io = createNodeIo();
const output = await runFakerCli(process.argv.slice(2), {
  env: process.env,
  version: readPackageVersion(),
  now: () => new Date(),
  getCatalog: engine.getCatalog,
  execute: engine.execute,
  executeSchema: engine.executeSchema,
  readSchemaFile: io.readSchemaFile,
  readStdin: io.readStdin,
  getMetadataCatalog: getStaticMetadataCatalog,
});

if (output.exitCode === 0) {
  process.stdout.write(`${output.stdout}\n`);
} else {
  process.stderr.write(`${output.stderr}\n`);
}
process.exitCode = output.exitCode;
