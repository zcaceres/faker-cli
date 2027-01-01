import { type ClockMock, createClockMock } from '../src/integrations/clock/mock.ts';
import { createEnvMock, type EnvMock } from '../src/integrations/env/mock.ts';
import { createFakerMock, type FakerMock } from '../src/integrations/faker/mock.ts';
import { createIoMock, type IoMock } from '../src/integrations/io/mock.ts';
import { createMetadataMock, type MetadataMock } from '../src/integrations/metadata/mock.ts';

/**
 * The outside world, as the harness plays it: one in-memory mock per external system, each in
 * `src/integrations/<system>/mock.ts`, starting from its fixtures. A mock implements the ports the contexts declare and
 * adds the controls that world commands drive (`clock advance 14d`, `faker default-seed 42`). Contexts never see the
 * world; a command hands each verb or query only the ports and payloads it needs.
 */
export type World = {
  readonly clock: ClockMock;
  readonly env: EnvMock;
  readonly faker: FakerMock;
  readonly io: IoMock;
  readonly metadata: MetadataMock;
};

export const createWorld = (): World => ({
  clock: createClockMock(),
  env: createEnvMock(),
  faker: createFakerMock(),
  io: createIoMock(),
  metadata: createMetadataMock(),
});
