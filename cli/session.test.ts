import { describe, expect, it } from 'vitest';
import { createSession } from './session.ts';

describe('a harness session', () => {
  it('names an unknown command', async () => {
    expect(await createSession().exec('teleport')).toEqual(['error: unknown command "teleport"; try help']);
    expect(await createSession().exec('toString')).toEqual(['error: unknown command "toString"; try help']);
  });

  it('ignores blank lines and comments', async () => {
    expect(await createSession().exec('   ')).toEqual([]);
    expect(await createSession().exec('# a note')).toEqual([]);
  });

  it('lists every command, by who does it', async () => {
    const help = await createSession().exec('help');
    expect(help.indexOf('What users do:')).toBeLessThan(help.indexOf('What the world does:'));
    expect(help).toContain('  clock | clock advance <30m|3h|14d> | clock set <ISO time>');
  });

  it('starts the world over on reset', async () => {
    const session = createSession();
    await session.exec('clock advance 1d');
    expect(await session.exec('reset')).toEqual(['the world is back to its fixtures']);
    expect(await session.exec('clock')).toEqual(['2026-01-05T09:00:00.000Z']);
  });

  it('preserves consecutive internal whitespace and handles JSON quoting edge cases', async () => {
    const session = createSession();
    expect(await session.exec('generate-schema {"text":"a   b","spaced":"hello   world"}')).toEqual([
      '{"text":"a   b","spaced":"hello   world"}',
    ]);
    expect(await session.exec('generate-schema {"a": 1, "b": "x   y"}')).toEqual(['{"a":1,"b":"x   y"}']);
    expect(await session.exec('generate-schema "a   b"')).toEqual(['"a   b"']);
    expect(await session.exec('generate-schema {"quote":"a \\"  \\" b"}')).toEqual(['{"quote":"a \\"  \\" b"}']);
    expect(await session.exec('generate-schema {} {}')).toEqual([
      'error: Invalid schema JSON. Expected a valid JSON value.',
    ]);
  });

  it('parses generation options flags on generate-schema and refuses missing or unknown flags (SG-7, SG-8, SG-19, SG-20, SG-21)', async () => {
    const session = createSession();
    expect(
      await session.exec('generate-schema {"name":"person.firstName"} --count 2 --seed 42 --format ndjson'),
    ).toEqual(['{"name":"Nikita"}', '{"name":"Chase"}']);
    expect(await session.exec('generate-schema {"name":"person.firstName"} --count')).toEqual([
      'error: Missing value for --count.',
    ]);
    expect(await session.exec('generate-schema {"name":"person.firstName"} --seed')).toEqual([
      'error: Missing value for --seed.',
    ]);
    expect(await session.exec('generate-schema {"name":"person.firstName"} --locale')).toEqual([
      'error: Missing value for --locale.',
    ]);
    expect(await session.exec('generate-schema {"name":"person.firstName"} --ref-date')).toEqual([
      'error: Missing value for --ref-date.',
    ]);
    expect(await session.exec('generate-schema {"name":"person.firstName"} --format')).toEqual([
      'error: Missing value for --format.',
    ]);
    expect(await session.exec('generate-schema {"name":"person.firstName"} --bogus 1')).toEqual([
      'error: Unknown flag "--bogus".',
    ]);
    expect(await session.exec('generate-schema {"name":"person.firstName"} extra --seed 42')).toEqual([
      'error: Invalid schema JSON. Expected a valid JSON value.',
    ]);
    expect(await session.exec('generate-schema --count 2')).toEqual([
      'error: Invalid schema JSON. Expected a valid JSON value.',
    ]);
  });
});
