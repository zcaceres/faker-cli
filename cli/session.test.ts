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

  it('runs list-catalog with modules, methods, locales, text/json output, and strict flag refusals (CD-1, CD-2, CD-4, CD-9, CD-10, CD-11, CD-16)', async () => {
    const session = createSession();
    const datatypeText = await session.exec('list-catalog datatype');
    expect(datatypeText).toEqual(['datatype (1 method):', '  boolean']);

    const localesText = await session.exec('list-catalog --locales');
    expect(localesText[0]).toBe('Locales (77):');
    expect(localesText).toContain('  en');
    expect(localesText).toContain('  ja');

    expect(await session.exec('list-catalog airline --json --format text')).toEqual([
      'error: Cannot combine --json with --format.',
    ]);
    expect(await session.exec('list-catalog airline extra')).toEqual(['error: Unexpected argument "extra".']);
    expect(await session.exec('list-catalog -l')).toEqual(['error: Unknown flag "-l".']);
    expect(await session.exec('list-catalog -')).toEqual(['error: Unknown flag "-".']);
    expect(await session.exec('list-catalog --format ""')).toEqual([
      'error: Unknown format "". Available: text, json.',
    ]);
  });

  it('runs describe for tool, module, and method targets with strict flag refusals (CD-4, CD-5, CD-6, CD-13, CD-14, CD-15, CD-16)', async () => {
    const session = createSession();
    const toolJson = await session.exec('describe --json');
    expect(toolJson).toHaveLength(1);
    const parsedTool: unknown = JSON.parse(toolJson[0] ?? '');
    expect(typeof parsedTool).toBe('object');
    if (typeof parsedTool === 'object' && parsedTool !== null) {
      expect(Reflect.get(parsedTool, 'kind')).toBe('tool');
      expect(Reflect.get(parsedTool, 'moduleCount')).toBe(27);
      expect(Reflect.get(parsedTool, 'methodCount')).toBe(260);
    }

    expect(await session.exec('describe airline --json --format text')).toEqual([
      'error: Cannot combine --json with --format.',
    ]);
    expect(await session.exec('describe airline extra')).toEqual(['error: Unexpected argument "extra".']);
    expect(await session.exec('describe ""')).toEqual([
      'error: Invalid target "". Expected <module> or <module.method>.',
    ]);
    expect(await session.exec('describe "   "')).toEqual([
      'error: Invalid target "   ". Expected <module> or <module.method>.',
    ]);
    expect(await session.exec('describe --format "   "')).toEqual([
      'error: Unknown format "   ". Available: text, json.',
    ]);
    expect(await session.exec('list-catalog "   "')).toEqual(['error: Unknown module "   ".']);
  });

  it('supports list-catalog --search and metadata world commands with strict error handling (CD-2, CD-3, CD-7, CD-8, CD-12, CD-15)', async () => {
    const session = createSession();
    expect(await session.exec('list-catalog --search "credit card" --json')).toEqual([
      '{"kind":"search","query":"credit card","matches":[{"methodPath":"finance.creditCardCVV","description":"Generates a random credit card CVV."},{"methodPath":"finance.creditCardIssuer","description":"Returns a random credit card issuer."},{"methodPath":"finance.creditCardNumber","description":"Generates a random credit card number."},{"methodPath":"helpers.replaceCreditCardSymbols","description":"Replaces the symbols and patterns in a credit card schema including Luhn checksum."}]}',
    ]);
    expect(await session.exec('metadata')).toEqual([
      'error: usage: metadata fail-next <message> | metadata omit <module.method>',
    ]);
    expect(await session.exec('metadata bogus')).toEqual([
      'error: usage: metadata fail-next <message> | metadata omit <module.method>',
    ]);
    expect(await session.exec('metadata omit')).toEqual([
      'error: usage: metadata fail-next <message> | metadata omit <module.method>',
    ]);
    expect(await session.exec('metadata fail-next')).toEqual([
      'error: usage: metadata fail-next <message> | metadata omit <module.method>',
    ]);

    await session.exec('metadata fail-next armed failure');
    expect(await session.exec('list-catalog --search email --format yaml')).toEqual([
      'error: Unknown format "yaml". Available: text, json.',
    ]);
    expect(await session.exec('list-catalog fakemod --search email')).toEqual(['error: Unknown module "fakemod".']);
    expect(await session.exec('describe --format yaml')).toEqual([
      'error: Unknown format "yaml". Available: text, json.',
    ]);
    expect(await session.exec('describe fakemod')).toEqual(['error: Unknown module "fakemod".']);
    expect(await session.exec('describe person.first.name')).toEqual([
      'error: Invalid target "person.first.name". Expected <module> or <module.method>.',
    ]);
    expect(await session.exec('describe helpers.multiple')).toEqual([
      'error: Method "helpers.multiple" requires a callback function and is not callable.',
    ]);
    expect(await session.exec('describe airline.seat')).toEqual(['error: Metadata catalog failed: armed failure']);
  });
});
